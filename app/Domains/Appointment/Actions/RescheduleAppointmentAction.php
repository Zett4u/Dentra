<?php

namespace App\Domains\Appointment\Actions;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\User;
use App\Services\Audit\SecurityAuditService;
use Carbon\Carbon;
use Carbon\CarbonImmutable;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;

class RescheduleAppointmentAction
{
    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
        private readonly EntitlementResolver $entitlementResolver,
        private readonly SecurityAuditService $auditService
    ) {}

    /**
     * Atomically reschedule an existing appointment (via drawer or drag-and-drop)
     * with transactional double-booking prevention, tenant/branch isolation,
     * and PHI-scrubbed security audit logging.
     *
     * @param  array{
     *     appointment_day: string,
     *     scheduling_type?: string,
     *     selected_slot?: ?string,
     *     notes?: ?string
     * }  $data
     */
    public function execute(
        Appointment $appointment,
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
                'message' => 'Branch context is required for rescheduling appointments.',
                'error' => 'BRANCH_CONTEXT_REQUIRED',
            ], 403));
        }
        $branchId = (int) $branchContext->getBranchId();

        // Ensure appointment belongs to active tenant and branch
        if ((int) $appointment->tenant_id !== $tenantId || (int) $appointment->branch_id !== $branchId) {
            throw new HttpResponseException(response()->json([
                'message' => 'Appointment not found in active branch.',
                'error' => 'APPOINTMENT_NOT_FOUND',
            ], 404));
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

        // 4. Status Eligibility Check (Legacy V1: Completed, Cancelled, Checked In, In Progress cannot be rescheduled)
        $nonReschedulableStatuses = ['completed', 'cancelled', 'checked_in', 'seated', 'in_progress'];
        if (in_array($appointment->status, $nonReschedulableStatuses, true)) {
            throw new HttpResponseException(response()->json([
                'message' => "Cannot reschedule {$appointment->status} appointments.",
                'error' => 'INVALID_STATUS_FOR_RESCHEDULE',
            ], 422));
        }

        $dentistUserId = (int) $appointment->dentist_user_id;
        $patientId = (int) $appointment->patient_id;

        // 5. Time and Date Normalization
        $branch = Branch::where('tenant_id', $tenantId)->where('id', $branchId)->first();
        $timezone = $branch?->getTimezone() ?? 'Asia/Manila';

        $appointmentDay = trim((string) $data['appointment_day']);
        $dayDate = CarbonImmutable::parse($appointmentDay, $timezone)->startOfDay();
        $today = CarbonImmutable::now($timezone)->startOfDay();

        if ($dayDate->lessThan($today)) {
            throw new HttpResponseException(response()->json([
                'message' => 'Cannot reschedule an appointment to a past date.',
                'error' => 'PAST_DATE_NOT_ALLOWED',
            ], 422));
        }

        $schedulingType = $data['scheduling_type'] ?? $appointment->scheduling_type ?? 'fixed_one_hour';
        if (! in_array($schedulingType, ['fixed_one_hour', 'open_time'], true)) {
            $schedulingType = 'fixed_one_hour';
        }

        $scheduledStartAt = null;
        $scheduledEndAt = null;

        if ($schedulingType === 'fixed_one_hour') {
            $selectedSlot = trim((string) ($data['selected_slot'] ?? ''));
            if ($selectedSlot === '') {
                throw new HttpResponseException(response()->json([
                    'message' => 'A valid time slot is required for Fixed 1-Hour appointments.',
                    'error' => 'MISSING_SLOT',
                ], 422));
            }

            if (strlen($selectedSlot) === 5) {
                $selectedSlot .= ':00';
            }

            $startDt = Carbon::parse("{$appointmentDay} {$selectedSlot}", $timezone);
            $endDt = $startDt->copy()->addHour();

            $scheduledStartAt = $startDt->format('Y-m-d H:i:s');
            $scheduledEndAt = $endDt->format('Y-m-d H:i:s');

            // Verify dentist schedule and working hours
            $dayCode = strtolower($dayDate->format('D'));
            $schedule = DentistSchedule::where('tenant_id', $tenantId)
                ->where('dentist_user_id', $dentistUserId)
                ->where(function ($q) use ($branchId) {
                    $q->where('branch_id', $branchId)->orWhereNull('branch_id');
                })
                ->orderByRaw('branch_id IS NULL ASC')
                ->first();

            $isWorking = $schedule ? $schedule->isWorkingDay($dayCode) : ($dayCode !== 'sun');
            if (! $isWorking) {
                throw new HttpResponseException(response()->json([
                    'message' => 'Dentist is off-duty on this day.',
                    'error' => 'DENTIST_OFF_DUTY',
                ], 409));
            }

            $lunchStart = Carbon::parse("{$appointmentDay} ".($schedule ? (string) $schedule->lunch_start : '12:00:00'), $timezone);
            $lunchEnd = Carbon::parse("{$appointmentDay} ".($schedule ? (string) $schedule->lunch_end : '13:00:00'), $timezone);

            if ($startDt->lessThan($lunchEnd) && $endDt->greaterThan($lunchStart)) {
                throw new HttpResponseException(response()->json([
                    'message' => 'The selected slot overlaps with the scheduled lunch break.',
                    'error' => 'LUNCH_BREAK_CONFLICT',
                ], 409));
            }
        }

        // 6. Transactional Concurrency Control & Double-Booking Prevention (excluding current appointment)
        return DB::transaction(function () use (
            $appointment,
            $tenantId,
            $branchId,
            $patientId,
            $dentistUserId,
            $schedulingType,
            $appointmentDay,
            $scheduledStartAt,
            $scheduledEndAt,
            $data,
            $actor
        ) {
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

            // Invariant A: Duplicate Patient-Day Check (excluding this appointment)
            $existingPatientAppt = Appointment::where('tenant_id', $tenantId)
                ->where('patient_id', $patientId)
                ->where('appointment_day', $appointmentDay)
                ->where('id', '!=', $appointment->id)
                ->active()
                ->lockForUpdate()
                ->first();

            if ($existingPatientAppt) {
                throw new HttpResponseException(response()->json([
                    'message' => 'This patient already has another active appointment scheduled on this day.',
                    'error' => 'duplicate_appointment',
                ], 409));
            }

            // Invariant B: Half-Open Interval Overlap Check for Dentist (excluding this appointment)
            if ($schedulingType === 'fixed_one_hour') {
                $hasOverlap = Appointment::where('tenant_id', $tenantId)
                    ->where('dentist_user_id', $dentistUserId)
                    ->where('id', '!=', $appointment->id)
                    ->active()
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

            $notes = array_key_exists('notes', $data)
                ? (trim((string) $data['notes']) ?: null)
                : $appointment->notes;

            $appointment->update([
                'scheduling_type' => $schedulingType,
                'appointment_day' => $appointmentDay,
                'scheduled_start_at' => $scheduledStartAt,
                'scheduled_end_at' => $scheduledEndAt,
                'notes' => $notes,
            ]);

            $this->auditService->logSecurityEvent(
                actorType: 'user',
                actorId: $actor->id,
                action: 'appointment.rescheduled',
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

            return $appointment->fresh();
        });
    }
}

