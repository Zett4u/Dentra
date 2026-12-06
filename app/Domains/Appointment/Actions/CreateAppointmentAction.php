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
use Carbon\Carbon;
use Carbon\CarbonImmutable;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;

class CreateAppointmentAction
{
    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
        private readonly EntitlementResolver $entitlementResolver,
        private readonly SecurityAuditService $auditService,
        private readonly CalendarChangePublisher $changePublisher,
        private readonly CreateOpenTimeAppointmentAction $openTimeAction,
        private readonly AppointmentTokenService $tokenService,
        private readonly BranchCapacityService $branchCapacityService
    ) {}

    /**
     * Atomically create an appointment with transactional double-booking prevention,
     * tenant/branch isolation, verified dentist credentialing, and PHI-scrubbed audit log.
     *
     * @param  array{
     *     patient_id: int,
     *     dentist_user_id: int,
     *     appointment_day: string,
     *     scheduling_type?: string,
     *     purpose?: ?string,
     *     selected_slot?: ?string,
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

        // 3. Branch Context Validation (strictly bound to authoritative global active branch)
        if (! $branchContext) {
            throw new HttpResponseException(response()->json([
                'message' => 'Branch context is required for booking appointments.',
                'error' => 'BRANCH_CONTEXT_REQUIRED',
            ], 403));
        }
        $branchId = (int) $branchContext->getBranchId();
        if (! empty($data['branch_id']) && (int) $data['branch_id'] !== $branchId) {
            throw new HttpResponseException(response()->json([
                'message' => 'Appointments must be scheduled under the currently active branch context.',
                'error' => 'UNAUTHORIZED_BRANCH',
            ], 403));
        }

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

        $dentistProfile = DentistProfile::where('tenant_id', $tenantId)
            ->where('user_id', $dentistUserId)
            ->first();

        $tenantOperationsMode = $tenantContext->getOperationsMode() ?? Tenant::withoutGlobalScopes()->find($tenantId)?->operations_mode ?? 'team_based';
        $branchOperationsMode = $branchContext->getOperationsMode();
        $effectiveMode = ($branchOperationsMode && $branchOperationsMode !== 'inherited') ? $branchOperationsMode : $tenantOperationsMode;
        if ($effectiveMode === 'solo_practice' && (! $dentistProfile || ! $dentistProfile->isVerified())) {
            $dentistMembership = $dentistUser->getActiveTenantMembership($tenantId);
            if ($dentistMembership && in_array($dentistMembership->role, ['org_owner', 'admin', 'branch_admin', 'doctor'], true)) {
                $dentistProfile = DentistProfile::ensureSoloPracticeProfile($tenantId, $dentistUserId, $branchId);
            }
        }

        if (! $dentistProfile || ! $dentistProfile->isVerified()) {
            throw new HttpResponseException(response()->json([
                'message' => 'Dentist must hold an active, verified credential in this clinic.',
                'error' => 'DENTIST_NOT_VERIFIED',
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

        $schedulingType = $data['scheduling_type'] ?? 'fixed_one_hour';
        if (! in_array($schedulingType, ['fixed_one_hour', 'open_time'], true)) {
            $schedulingType = 'fixed_one_hour';
        }

        if ($schedulingType === 'open_time') {
            return $this->openTimeAction->execute($data, $actor, $tenantContext, $branchContext);
        }

        $scheduledStartAt = null;
        $scheduledEndAt = null;
        $durationMinutes = null;
        $startDt = null;
        $endDt = null;

        if (! $branch) {
            throw new HttpResponseException(response()->json([
                'message' => 'Selected branch not found for this clinic.',
                'error' => 'BRANCH_NOT_FOUND',
            ], 404));
        }

        if ($schedulingType === 'fixed_one_hour') {
            // Resolve Dentist Schedule early so configured slot_duration_minutes drives interval steps when no override supplied
            $schedule = DentistSchedule::where('tenant_id', $tenantId)
                ->where('dentist_user_id', $dentistUserId)
                ->where(function ($q) use ($branchId) {
                    $q->where('branch_id', $branchId)->orWhereNull('branch_id');
                })
                ->orderByRaw('branch_id IS NULL ASC')
                ->first();

            $doctorSlotStep = $schedule && ! empty($schedule->slot_duration_minutes)
                ? max(15, (int) $schedule->slot_duration_minutes)
                : null;

            $resolvedRange = $this->branchCapacityService->resolveSelectedTimeRange($data, $branch, $doctorSlotStep);
            $startDt = $resolvedRange['start_dt'];
            $endDt = $resolvedRange['end_dt'];
            $durationMinutes = $resolvedRange['duration_minutes'];

            if ($startDt->lessThan(CarbonImmutable::now($timezone))) {
                throw new HttpResponseException(response()->json([
                    'message' => 'Please select a future appointment date and time.',
                    'error' => 'PAST_TIME_NOT_ALLOWED',
                    'errors' => [
                        'selected_slot' => ['Please select a future appointment date and time.'],
                    ],
                ], 422));
            }

            $this->branchCapacityService->assertBranchDateAndLeadTimeRules($branch, $appointmentDay, $startDt);

            $scheduledStartAt = $startDt->format('Y-m-d H:i:s');
            $scheduledEndAt = $endDt->format('Y-m-d H:i:s');

            // Verify branch operating schedule and dentist working hours using shared resolver
            $dayCode = strtolower($dayDate->format('D'));
            $resolved = DentistAvailabilityService::resolveEffectiveDaySchedule($branch, $schedule, $dayCode);

            // 6a. Branch Operating Schedule Validation (Canonical Branch Source of Truth)
            if (! $resolved['is_branch_open']) {
                $branchName = $branch->name;
                throw new HttpResponseException(response()->json([
                    'message' => "The branch '{$branchName}' is closed on this day.",
                    'error' => 'BRANCH_CLOSED_ON_DAY',
                ], 409));
            }

            $branchStartStr = substr($resolved['branch_start'], 0, 5);
            $branchEndStr = substr($resolved['branch_end'], 0, 5);
            $branchOpenDt = CarbonImmutable::parse("{$appointmentDay} {$resolved['branch_start']}", $timezone);
            $branchCloseDt = CarbonImmutable::parse("{$appointmentDay} {$resolved['branch_end']}", $timezone);

            if ($startDt->lessThan($branchOpenDt) || $endDt->greaterThan($branchCloseDt)) {
                throw new HttpResponseException(response()->json([
                    'message' => "The selected time is outside branch operating hours ({$branchStartStr} - {$branchEndStr}).",
                    'error' => 'OUTSIDE_BRANCH_OPERATING_HOURS',
                ], 409));
            }

            if ($resolved['branch_break_start'] && $resolved['branch_break_end']) {
                $branchBreakStart = CarbonImmutable::parse("{$appointmentDay} {$resolved['branch_break_start']}", $timezone);
                $branchBreakEnd = CarbonImmutable::parse("{$appointmentDay} {$resolved['branch_break_end']}", $timezone);
                if ($startDt->lessThan($branchBreakEnd) && $endDt->greaterThan($branchBreakStart)) {
                    throw new HttpResponseException(response()->json([
                        'message' => 'The selected slot overlaps with the branch break period.',
                        'error' => 'BRANCH_BREAK_CONFLICT',
                    ], 409));
                }
            }

            // 6b. Dentist Working Shift & Leave Validation
            if (! $resolved['is_doctor_working']) {
                throw new HttpResponseException(response()->json([
                    'message' => 'Dentist is off-duty on this day.',
                    'error' => 'DENTIST_OFF_DUTY',
                ], 409));
            }

            $dentistShiftStart = CarbonImmutable::parse("{$appointmentDay} {$resolved['dentist_start']}", $timezone);
            $dentistShiftEnd = CarbonImmutable::parse("{$appointmentDay} {$resolved['dentist_end']}", $timezone);
            if ($startDt->lessThan($dentistShiftStart) || $endDt->greaterThan($dentistShiftEnd)) {
                $docStartLabel = substr($resolved['dentist_start'], 0, 5);
                $docEndLabel = substr($resolved['dentist_end'], 0, 5);
                throw new HttpResponseException(response()->json([
                    'message' => "The selected time is outside the dentist's working shift ({$docStartLabel} - {$docEndLabel}).",
                    'error' => 'OUTSIDE_DENTIST_SHIFT',
                ], 409));
            }

            if ($dentistProfile && is_array($dentistProfile->leave_dates ?? null) && in_array($appointmentDay, $dentistProfile->leave_dates, true)) {
                throw new HttpResponseException(response()->json([
                    'message' => 'Dentist is on scheduled leave on this date.',
                    'error' => 'DENTIST_ON_LEAVE',
                ], 409));
            }

            if ($resolved['lunch_start'] && $resolved['lunch_end']) {
                $lunchStart = CarbonImmutable::parse("{$appointmentDay} {$resolved['lunch_start']}", $timezone);
                $lunchEnd = CarbonImmutable::parse("{$appointmentDay} {$resolved['lunch_end']}", $timezone);

                if ($startDt->lessThan($lunchEnd) && $endDt->greaterThan($lunchStart)) {
                    throw new HttpResponseException(response()->json([
                        'message' => 'The selected slot overlaps with the scheduled lunch break.',
                        'error' => 'LUNCH_BREAK_CONFLICT',
                    ], 409));
                }
            }
        }

        $idempotencyKey = ! empty($data['idempotency_key']) ? trim((string) $data['idempotency_key']) : null;
        $requestHash = hash('sha256', implode('|', [
            'create', $branchId, $patientId, $dentistUserId, $appointmentDay, $schedulingType, (string) $scheduledStartAt, (string) $scheduledEndAt,
        ]));

        $maxBranchPerHour = $branch ? $branch->getMaxAppointmentsPerHour() : 1;

        // 7. Transactional Concurrency Control, Branch Capacity Lock & Double-Booking Prevention
        return DB::transaction(function () use (
            $tenantId,
            $branchId,
            $patientId,
            $dentistUserId,
            $schedulingType,
            $appointmentDay,
            $scheduledStartAt,
            $scheduledEndAt,
            $durationMinutes,
            $startDt,
            $endDt,
            $idempotencyKey,
            $requestHash,
            $data,
            $actor,
            $maxBranchPerHour
        ) {
            if ($idempotencyKey !== null) {
                $existingKey = DB::table('appointment_idempotency_keys')
                    ->where('tenant_id', $tenantId)
                    ->where('user_id', $actor->id)
                    ->where('idempotency_key', $idempotencyKey)
                    ->lockForUpdate()
                    ->first();

                if ($existingKey) {
                    if ($existingKey->request_hash !== $requestHash) {
                        throw new HttpResponseException(response()->json([
                            'message' => 'Idempotency key was already used for a different booking request.',
                            'error' => 'IDEMPOTENCY_KEY_REUSED',
                        ], 422));
                    }

                    $replayed = Appointment::where('tenant_id', $tenantId)->where('id', $existingKey->appointment_id)->firstOrFail();
                    $replayed->setAttribute('idempotent_replay', true);

                    return $replayed;
                }
            }

            if ($schedulingType === 'fixed_one_hour' && $startDt !== null && $endDt !== null) {
                try {
                    $this->branchCapacityService->lockBranchAndAssertHourlyCapacity(
                        tenantId: $tenantId,
                        branchId: $branchId,
                        startDt: $startDt,
                        endDt: $endDt
                    );
                } catch (HttpResponseException $capEx) {
                    if ($maxBranchPerHour <= 1) {
                        $hasOverlap = Appointment::where('tenant_id', $tenantId)
                            ->where('dentist_user_id', $dentistUserId)
                            ->openOrInFlight()
                            ->where('scheduled_start_at', '<', $scheduledEndAt)
                            ->where('scheduled_end_at', '>', $scheduledStartAt)
                            ->lockForUpdate()
                            ->exists();

                        if ($hasOverlap) {
                            throw new HttpResponseException(response()->json([
                                'message' => 'The selected time overlaps an existing appointment. Please choose a different time.',
                                'error' => 'overlapping_appointment',
                            ], 409));
                        }
                    }

                    throw $capEx;
                }
            } else {
                Branch::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('id', $branchId)
                    ->lockForUpdate()
                    ->first();
            }

            // Lock dentist profile row for update across concurrent PHP workers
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

            // Invariant A: Duplicate Patient-Day & Same-Name Same-Hour Check (with Patient row lock)
            $this->branchCapacityService->assertNoDuplicatePatientOrSameNameConflict(
                tenantId: $tenantId,
                branchId: $branchId,
                patientId: $patientId,
                appointmentDay: $appointmentDay,
                startDt: $startDt,
                endDt: $endDt
            );

            // Invariant B: Half-Open Interval Overlap Check for Dentist (single-chair cap=1 branches only;
            // multi-appointment capacity branches cap>1 are enforced atomically by BranchCapacityService above)
            if ($schedulingType === 'fixed_one_hour' && $maxBranchPerHour <= 1) {
                $hasOverlap = Appointment::where('tenant_id', $tenantId)
                    ->where('dentist_user_id', $dentistUserId)
                    ->openOrInFlight()
                    ->where('scheduled_start_at', '<', $scheduledEndAt)
                    ->where('scheduled_end_at', '>', $scheduledStartAt)
                    ->lockForUpdate()
                    ->exists();

                if ($hasOverlap) {
                    throw new HttpResponseException(response()->json([
                        'message' => 'The selected time overlaps an existing appointment. Please choose a different time.',
                        'error' => 'overlapping_appointment',
                    ], 409));
                }
            }

            // 8. Persist Appointment
            $purpose = isset($data['purpose']) ? trim((string) $data['purpose']) : null;
            if ($purpose === '') {
                $purpose = null;
            }

            $notes = isset($data['notes']) ? trim((string) $data['notes']) : null;
            if ($notes === '') {
                $notes = null;
            }

            $initialStatus = ! empty($data['reschedule_ticket_id'])
                ? 'needs_reschedule'
                : ($data['status'] ?? (($data['requires_confirmation'] ?? false) ? 'pending_confirmation' : 'confirmed'));
            if (! in_array($initialStatus, ['pending_confirmation', 'confirmed', 'needs_reschedule'], true)) {
                $initialStatus = 'confirmed';
            }

            $appointment = Appointment::create([
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'patient_id' => $patientId,
                'dentist_user_id' => $dentistUserId,
                'scheduling_type' => $schedulingType,
                'purpose' => $purpose,
                'appointment_day' => $appointmentDay,
                'scheduled_start_at' => $scheduledStartAt,
                'scheduled_end_at' => $scheduledEndAt,
                'duration_minutes' => $durationMinutes,
                'status' => $initialStatus,
                'revision' => 1,
                'notes' => $notes,
                'booked_by_user_id' => $actor->id,
            ]);

            if ($idempotencyKey !== null) {
                DB::table('appointment_idempotency_keys')->insert([
                    'tenant_id' => $tenantId,
                    'user_id' => $actor->id,
                    'idempotency_key' => $idempotencyKey,
                    'appointment_id' => $appointment->id,
                    'request_hash' => $requestHash,
                    'created_at' => now(),
                ]);
            }

            // S1-07.4: Transactional confirmation token & post-commit email delivery
            if ($initialStatus === 'pending_confirmation') {
                $tokenData = $this->tokenService->createConfirmationToken($appointment, $actor->id);
                $delivery = app(TransactionalEmailService::class)->createAppointmentConfirmationDelivery(
                    $appointment,
                    (int) $tokenData['token_id'],
                    $actor->id
                );
                DB::afterCommit(function () use ($appointment, $tokenData, $tenantId, $delivery) {
                    SendAppointmentConfirmationEmailJob::dispatch(
                        (int) $appointment->id,
                        (int) $tokenData['token_id'],
                        (string) $tokenData['raw_token'],
                        $tenantId,
                        (int) $delivery->id
                    );
                });
            } else {
                app(TransactionalEmailService::class)->dispatchAppointmentEmail(
                    $appointment,
                    'appointment.confirmed',
                    $actor->id
                );
            }

            // 9. Structured Security Audit Event (ISO 27001 / ASVS 5.0.x - ZERO PHI plaintext)
            $this->auditService->logSecurityEvent(
                actorType: 'user',
                actorId: $actor->id,
                action: 'appointment.created',
                tenantId: $tenantId,
                resourceType: 'appointment',
                resourceId: $appointment->id,
                context: [
                    'appointment_id' => $appointment->id,
                    'tenant_id' => $tenantId,
                    'branch_id' => $branchId,
                    'dentist_user_id' => $dentistUserId,
                    'patient_id' => $patientId,
                    'scheduling_type' => $schedulingType,
                    'appointment_day' => $appointmentDay,
                    'scheduled_start_at' => $scheduledStartAt,
                    'scheduled_end_at' => $scheduledEndAt,
                ]
            );

            // Outbox row commits atomically with the booking (PHI-free; rolled back with it on failure).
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
