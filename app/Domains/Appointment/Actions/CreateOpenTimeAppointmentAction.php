<?php

namespace App\Domains\Appointment\Actions;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Services\AppointmentTokenService;
use App\Domains\Appointment\Services\BranchCapacityService;
use App\Domains\Appointment\Services\CalendarChangePublisher;
use App\Domains\Appointment\Services\DentistAvailabilityService;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Jobs\SendAppointmentConfirmationEmailJob;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\Tenant;
use App\Models\User;
use App\Services\Audit\SecurityAuditService;
use Carbon\CarbonImmutable;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;

class CreateOpenTimeAppointmentAction
{
    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
        private readonly EntitlementResolver $entitlementResolver,
        private readonly SecurityAuditService $auditService,
        private readonly CalendarChangePublisher $changePublisher,
        private readonly AppointmentTokenService $tokenService
    ) {}

    /**
     * Atomically create an Open-Time appointment.
     * Open-Time appointments represent expected visits on a specific date without
     * reserving an exact hourly slot on the dentist's timeGrid.
     *
     * @param  array{
     *     patient_id: int,
     *     dentist_user_id: int,
     *     appointment_day: string,
     *     purpose?: ?string,
     *     notes?: ?string
     * }  $data
     */
    public function execute(
        array $data,
        User $actor,
        TenantContext $tenantContext,
        ?BranchContext $branchContext
    ): Appointment {
        $tenantId = (int) $tenantContext->getTenantId();

        // 1. Subscription Check (Expired subscription blocks mutations)
        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        if ($effectiveAccess->getSubscriptionState()->isReadOnlyMode()) {
            throw new HttpResponseException(response()->json([
                'message' => 'Subscription expired. System is running in read-only mode.',
                'error' => 'SUBSCRIPTION_EXPIRED_READ_ONLY',
            ], 403));
        }

        // 2. Capability Check
        if (! $this->capabilityResolver->can($actor, 'appointments.create', $tenantContext, $branchContext)) {
            throw new HttpResponseException(response()->json([
                'message' => 'Unauthorized: User lacks appointments.create capability.',
                'error' => 'UNAUTHORIZED_CAPABILITY',
            ], 403));
        }

        // 3. Branch Context Validation
        if (! $branchContext) {
            throw new HttpResponseException(response()->json([
                'message' => 'Branch context is required for booking appointments.',
                'error' => 'BRANCH_CONTEXT_REQUIRED',
            ], 403));
        }
        $branchId = (int) $branchContext->getBranchId();

        // Check actor branch assignment unless actor has org-admin bypass
        if (! $branchContext->isOrgAdminBypass()) {
            $actorMembership = BranchMembership::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('user_id', $actor->id)
                ->where('status', 'active')
                ->first();

            if (! $actorMembership) {
                throw new HttpResponseException(response()->json([
                    'message' => 'Actor is not assigned to the active branch.',
                    'error' => 'ACTOR_BRANCH_MISMATCH',
                ], 403));
            }
        }

        // 4. Patient Validation (Strict Tenant Scoping)
        $patientId = (int) $data['patient_id'];
        $patient = Patient::where('tenant_id', $tenantId)->where('id', $patientId)->first();
        if (! $patient) {
            throw new HttpResponseException(response()->json([
                'message' => 'Patient not found in active clinic.',
                'error' => 'PATIENT_NOT_FOUND',
            ], 404));
        }

        // Check Patient Branch Assignment if branch assignments exist for patient
        $patientAssignmentsCount = PatientBranchAssignment::where('patient_id', $patientId)->count();
        if ($patientAssignmentsCount > 0) {
            $isAssignedToBranch = PatientBranchAssignment::where('patient_id', $patientId)
                ->where('branch_id', $branchId)
                ->exists();

            if (! $isAssignedToBranch && ! $branchContext->isOrgAdminBypass()) {
                throw new HttpResponseException(response()->json([
                    'message' => 'Patient is not assigned to the active branch.',
                    'error' => 'PATIENT_BRANCH_MISMATCH',
                ], 403));
            }
        }

        // 5. Dentist Validation (Verified Profile + Active Branch Membership)
        $dentistUserId = (int) $data['dentist_user_id'];

        // Gate B Parity Rule (Manual p. 28): Doctor can only book for themselves
        $actorRole = $tenantContext->getRole() ?: $actor->role;
        if ($actorRole === 'doctor' && $dentistUserId !== (int) $actor->id) {
            throw new HttpResponseException(response()->json([
                'message' => 'Doctors may only book appointments assigned to themselves.',
                'error' => 'DOCTOR_BOOKING_ROLE_LOCKED',
            ], 403));
        }

        $dentistUser = User::where('id', $dentistUserId)->first();
        if (! $dentistUser || $dentistUser->status !== 'active') {
            throw new HttpResponseException(response()->json([
                'message' => 'Dentist not found or inactive.',
                'error' => 'INVALID_DENTIST_USER',
            ], 422));
        }

        $dentistBranchMembership = BranchMembership::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('user_id', $dentistUserId)
            ->where('status', 'active')
            ->first();

        if (! $dentistBranchMembership) {
            throw new HttpResponseException(response()->json([
                'message' => 'Dentist is not assigned to this branch.',
                'error' => 'DENTIST_NOT_ASSIGNED_TO_BRANCH',
            ], 422));
        }

        $dentistProfile = DentistProfile::where('tenant_id', $tenantId)
            ->where('user_id', $dentistUserId)
            ->first();

        if (! DentistProfile::canOperateClinicalWorkflow($tenantId, $dentistUserId, $branchId)) {
            throw new HttpResponseException(response()->json([
                'message' => 'Dentist must hold an active, verified credential or All-in-One workflow access in this clinic.',
                'error' => 'DENTIST_NOT_VERIFIED',
            ], 422));
        }

        // 6. Time and Date Normalization
        $branch = Branch::where('tenant_id', $tenantId)->where('id', $branchId)->first();
        $timezone = $branch?->getTimezone() ?? 'Asia/Manila';

        $appointmentDay = trim((string) $data['appointment_day']);
        $dayDate = CarbonImmutable::parse($appointmentDay, $timezone)->startOfDay();
        $today = CarbonImmutable::now($timezone)->startOfDay();

        if ($dayDate->lessThan($today)) {
            throw new HttpResponseException(response()->json([
                'message' => 'Appointments cannot be booked for past dates.',
                'error' => 'PAST_DATE_NOT_ALLOWED',
            ], 422));
        }

        // Enforce branch open day, doctor working day intersection, and leave dates
        $dayCode = strtolower($dayDate->format('D'));
        $schedule = DentistSchedule::where('tenant_id', $tenantId)
            ->where('dentist_user_id', $dentistUserId)
            ->where(function ($q) use ($branchId) {
                $q->where('branch_id', $branchId)->orWhereNull('branch_id');
            })
            ->orderByRaw('branch_id IS NULL ASC')
            ->first();

        $resolved = DentistAvailabilityService::resolveEffectiveDaySchedule($branch, $schedule, $dayCode);

        if (! $resolved['is_branch_open']) {
            $branchName = $branch ? $branch->name : 'Branch';
            throw new HttpResponseException(response()->json([
                'message' => "The branch '{$branchName}' is closed on this day.",
                'error' => 'BRANCH_CLOSED_ON_DAY',
            ], 409));
        }

        if (! $resolved['is_doctor_working']) {
            throw new HttpResponseException(response()->json([
                'message' => 'Dentist is off-duty on this day.',
                'error' => 'DENTIST_OFF_DUTY',
            ], 409));
        }

        if ($resolved['effective_start'] >= $resolved['effective_end']) {
            throw new HttpResponseException(response()->json([
                'message' => 'Dentist working hours do not overlap with branch operating hours on this day.',
                'error' => 'OUTSIDE_BRANCH_OPERATING_HOURS',
            ], 409));
        }

        if (is_array($dentistProfile->leave_dates ?? null) && in_array($appointmentDay, $dentistProfile->leave_dates, true)) {
            throw new HttpResponseException(response()->json([
                'message' => 'Dentist is on scheduled leave on this date.',
                'error' => 'DENTIST_ON_LEAVE',
            ], 409));
        }

        // 7. Transactional Concurrency Control & Duplicate Prevention
        return DB::transaction(function () use (
            $tenantId,
            $branchId,
            $patientId,
            $dentistUserId,
            $appointmentDay,
            $data,
            $actor
        ) {
            Branch::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('id', $branchId)
                ->lockForUpdate()
                ->first();

            // Lock dentist profile row to maintain tenant-level integrity
            $lockedProfile = DentistProfile::where('tenant_id', $tenantId)
                ->where('user_id', $dentistUserId)
                ->lockForUpdate()
                ->first();

            if (! $lockedProfile || ! $lockedProfile->isVerified()) {
                throw new HttpResponseException(response()->json([
                    'message' => 'Dentist credential check failed under lock.',
                    'error' => 'DENTIST_NOT_VERIFIED',
                ], 422));
            }

            // Invariant: Duplicate Patient-Day & Same-Name Check (with Patient row lock)
            app(BranchCapacityService::class)->assertNoDuplicatePatientOrSameNameConflict(
                tenantId: $tenantId,
                branchId: $branchId,
                patientId: $patientId,
                appointmentDay: $appointmentDay
            );

            // 8. Persist Open-Time Appointment
            // Notice: scheduled_start_at and scheduled_end_at remain NULL because no exact hour is reserved.
            $purpose = isset($data['purpose']) ? trim((string) $data['purpose']) : null;
            if ($purpose === '') {
                $purpose = null;
            }

            $notes = isset($data['notes']) ? trim((string) $data['notes']) : null;
            if ($notes === '') {
                $notes = null;
            }

            $initialStatus = $data['status'] ?? (($data['requires_confirmation'] ?? false) ? 'pending_confirmation' : 'confirmed');
            if (! in_array($initialStatus, ['pending_confirmation', 'confirmed'], true)) {
                $initialStatus = 'confirmed';
            }

            $appointment = Appointment::create([
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'patient_id' => $patientId,
                'dentist_user_id' => $dentistUserId,
                'scheduling_type' => 'open_time',
                'purpose' => $purpose,
                'appointment_day' => $appointmentDay,
                'scheduled_start_at' => null,
                'scheduled_end_at' => null,
                'status' => $initialStatus,
                'revision' => 1,
                'notes' => $notes,
                'booked_by_user_id' => $actor->id,
            ]);

            // S1-07.4: Transactional confirmation + reschedule tokens & queued email delivery
            if ($initialStatus === 'pending_confirmation') {
                $tokenData = $this->tokenService->createConfirmationToken($appointment, $actor->id);
                $rescheduleTokenData = $this->tokenService->createRescheduleToken($appointment, $actor->id);
                $delivery = app(TransactionalEmailService::class)->createAppointmentConfirmationDelivery(
                    $appointment,
                    (int) $tokenData['token_id'],
                    $actor->id,
                    false,
                    (int) $rescheduleTokenData['token_id']
                );
                DB::afterCommit(function () use ($appointment, $tokenData, $rescheduleTokenData, $tenantId, $delivery) {
                    SendAppointmentConfirmationEmailJob::dispatch(
                        (int) $appointment->id,
                        (int) $tokenData['token_id'],
                        (string) $tokenData['raw_token'],
                        $tenantId,
                        (int) $delivery->id,
                        false,
                        (string) $rescheduleTokenData['raw_token']
                    );
                });
            } else {
                $rescheduleTokenData = in_array((string) $appointment->status, config('appointments.reschedulable_statuses', ['pending_confirmation', 'confirmed']), true)
                    ? $this->tokenService->createRescheduleToken($appointment, $actor->id)
                    : null;
                app(TransactionalEmailService::class)->dispatchAppointmentEmail(
                    appointment: $appointment,
                    eventType: 'appointment.confirmed',
                    actorUserId: $actor->id,
                    extra: [
                        'reschedule_url' => $rescheduleTokenData['reschedule_url'] ?? null,
                        'reschedule_token_id' => $rescheduleTokenData['token_id'] ?? null,
                    ]
                );
            }

            // 9. Structured Security Audit Event (ISO 27001 / ASVS 5.0.x - ZERO PHI plaintext)
            $this->auditService->logSecurityEvent(
                actorType: 'user',
                actorId: $actor->id,
                action: 'appointment.open_time_created',
                tenantId: $tenantId,
                resourceType: 'appointment',
                resourceId: $appointment->id,
                context: [
                    'appointment_id' => $appointment->id,
                    'tenant_id' => $tenantId,
                    'branch_id' => $branchId,
                    'dentist_user_id' => $dentistUserId,
                    'patient_id' => $patientId,
                    'scheduling_type' => 'open_time',
                    'appointment_day' => $appointmentDay,
                    'scheduled_start_at' => null,
                    'scheduled_end_at' => null,
                ]
            );

            // 10. Outbox record for SSE publication (PHI-free)
            $this->changePublisher->record(
                $tenantId,
                $branchId,
                CalendarChangePublisher::CREATED,
                (int) $appointment->id,
                (int) $appointment->revision,
                null,
                $appointmentDay,
                $dentistUserId
            );

            app(\App\Domains\Notification\Services\DomainNotificationDispatcher::class)->dispatchAppointmentEvent(
                $appointment,
                $initialStatus === 'pending_confirmation' ? 'appointment.pending_confirmation' : 'appointment.confirmed',
                $actor->id
            );

            return $appointment;
        }, 3);
    }
}
