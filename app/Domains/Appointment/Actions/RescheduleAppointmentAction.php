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
use App\Models\AppointmentRescheduleRequest;
use App\Models\AppointmentStatusHistory;
use App\Models\AppointmentToken;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\ReminderInstance;
use App\Models\User;
use App\Services\Audit\SecurityAuditService;
use Carbon\Carbon;
use Carbon\CarbonImmutable;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;

class RescheduleAppointmentAction
{
    /** Statuses that cannot be rescheduled (completed, checked-in, or seated encounters). */
    public const NON_RESCHEDULABLE_STATUSES = ['completed', 'checked_in', 'seated'];

    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
        private readonly EntitlementResolver $entitlementResolver,
        private readonly SecurityAuditService $auditService,
        private readonly CalendarChangePublisher $changePublisher,
        private readonly AppointmentTokenService $tokenService,
        private readonly BranchCapacityService $branchCapacityService
    ) {}

    /**
     * Atomically reschedule a fixed-time appointment (drawer "Move Appointment" or calendar drag-and-drop).
     *
     * Guarantees: tenant/branch isolation, resource-level authorization, optimistic concurrency
     * (integer revision), practitioner-row locking with half-open interval overlap checks,
     * bounded idempotency, PHI-free audit + outbox publication inside the same commit.
     *
     * Dentist, branch, patient, scheduling type and duration are preserved. Never altered here.
     *
     * @param  array{
     *     appointment_day: string,
     *     expected_revision: int,
     *     scheduling_type?: ?string,
     *     purpose?: ?string,
     *     selected_slot?: ?string,
     *     notes?: ?string,
     *     idempotency_key?: ?string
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

        // 1. Subscription write-state
        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        if ($effectiveAccess->getSubscriptionState()->isReadOnlyMode()) {
            $this->fail(403, 'Subscription expired. System is running in read-only mode.', 'SUBSCRIPTION_EXPIRED_READ_ONLY');
        }

        // 2. Capability
        if (! $this->capabilityResolver->can($actor, 'appointments.reschedule', $tenantContext, $branchContext)) {
            $this->fail(403, 'Unauthorized: User lacks appointments.reschedule capability.', 'UNAUTHORIZED_CAPABILITY');
        }

        // 3. Branch context
        if (! $branchContext) {
            $this->fail(403, 'Branch context is required for rescheduling appointments.', 'BRANCH_CONTEXT_REQUIRED');
        }
        $branchId = (int) $branchContext->getBranchId();

        if ((int) $appointment->tenant_id !== $tenantId || (int) $appointment->branch_id !== $branchId) {
            $this->fail(404, 'Appointment not found in active branch.', 'APPOINTMENT_NOT_FOUND');
        }

        if (! $branchContext->isOrgAdminBypass()) {
            $actorMembership = BranchMembership::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('user_id', $actor->id)
                ->where('status', 'active')
                ->first();

            if (! $actorMembership) {
                $this->fail(403, 'Actor is not assigned to the active branch.', 'ACTOR_BRANCH_MISMATCH');
            }
        }

        $targetBranchId = $branchId;
        if (! empty($data['branch_id']) && (int) $data['branch_id'] !== $branchId) {
            $this->fail(403, 'Appointments must be rescheduled within the active branch context.', 'UNAUTHORIZED_BRANCH');
        }

        // 4. Scheduling type rules
        $requestedType = $data['scheduling_type'] ?? null;
        if ($requestedType !== null && $requestedType !== $appointment->scheduling_type) {
            $this->fail(422, 'Changing the scheduling type is not allowed during reschedule.', 'SCHEDULING_TYPE_CHANGE_NOT_ALLOWED');
        }

        if ($appointment->scheduling_type === 'open_time' && (! empty($data['selected_slot']) || ! empty($data['selected_slots']))) {
            $this->fail(422, 'Open-time appointments cannot be rescheduled through drag-and-drop or Move Appointment.', 'OPEN_TIME_NOT_RESCHEDULABLE');
        }

        $effectiveType = $appointment->scheduling_type;
        $isOpenTime = $effectiveType === 'open_time';

        $dentistUserId = ! empty($data['dentist_user_id']) ? (int) $data['dentist_user_id'] : (int) $appointment->dentist_user_id;
        if ($dentistUserId !== (int) $appointment->dentist_user_id) {
            $actorRole = strtolower((string) ($tenantContext->getRole() ?: ($actor->role ?? '')));
            if ($actorRole === 'doctor') {
                $this->fail(403, 'Doctors cannot reassign an appointment to another practitioner.', 'DOCTOR_REASSIGN_FORBIDDEN');
            }
            $hasTargetDocBranch = BranchMembership::where('tenant_id', $tenantId)
                ->where('branch_id', $targetBranchId)
                ->where('user_id', $dentistUserId)
                ->where('status', 'active')
                ->exists();
            if (! $hasTargetDocBranch) {
                $this->fail(422, 'Selected dentist is not assigned to the target branch.', 'DENTIST_NOT_ASSIGNED_TO_BRANCH');
            }
        }
        $patientId = (int) $appointment->patient_id;

        // 5. Normalize and validate the proposed date/time
        $branch = Branch::where('tenant_id', $tenantId)->where('id', $targetBranchId)->first();
        if (! $branch) {
            $this->fail(404, 'Target branch not found in clinic.', 'BRANCH_NOT_FOUND');
        }

        $appointmentDay = trim((string) $data['appointment_day']);
        $window = $this->validateScheduleWindow($appointment, $branch, $dentistUserId, $appointmentDay, $data, $isOpenTime);
        $timezone = $window['timezone'];
        $scheduledStartAt = $window['scheduled_start_at'];
        $scheduledEndAt = $window['scheduled_end_at'];

        $idempotencyKey = isset($data['idempotency_key']) ? (string) $data['idempotency_key'] : null;
        $requestHash = hash('sha256', implode('|', [
            $appointment->id, $targetBranchId, $dentistUserId, $appointmentDay, (string) $scheduledStartAt, (string) $scheduledEndAt, (int) $data['expected_revision'],
        ]));

        // 6. Atomic section shared with patient self-service reschedule.
        return $this->commitReschedule(
            appointment: $appointment,
            branch: $branch,
            sourceBranchId: $branchId,
            dentistUserId: $dentistUserId,
            appointmentDay: $appointmentDay,
            window: $window,
            data: $data,
            actorMeta: [
                'actor_type' => 'user',
                'actor_user_id' => $actor->id,
                'actor_patient_id' => null,
                'source' => 'staff_portal',
                'reason_code' => 'rescheduled',
                'audit_action' => 'appointment.rescheduled',
                'allowed_statuses' => null,
                'cancel_pending_requests' => true,
                'idempotency_key' => $idempotencyKey,
                'request_hash' => $requestHash,
            ],
            afterLockedUpdate: function (Appointment $locked, string $prevScheduleLabel) use ($actor, $tenantId, $data) {
                $explicitRequiresConfirmation = (bool) ($data['requires_confirmation'] ?? false);

                if ($explicitRequiresConfirmation) {
                    $tokenData = $this->tokenService->createConfirmationToken($locked, $actor->id);
                    $rescheduleTokenData = $this->tokenService->createRescheduleToken($locked, $actor->id);
                    $delivery = app(TransactionalEmailService::class)->createAppointmentConfirmationDelivery(
                        $locked,
                        (int) $tokenData['token_id'],
                        $actor->id,
                        true,
                        (int) $rescheduleTokenData['token_id'],
                    );
                    DB::afterCommit(function () use ($locked, $tokenData, $rescheduleTokenData, $tenantId, $delivery) {
                        SendAppointmentConfirmationEmailJob::dispatch(
                            (int) $locked->id,
                            (int) $tokenData['token_id'],
                            (string) $tokenData['raw_token'],
                            $tenantId,
                            (int) $delivery->id,
                            true,
                            (string) $rescheduleTokenData['raw_token'],
                        );
                    });
                } else {
                    $rescheduleTokenData = ($locked->scheduling_type !== 'open_time'
                        && in_array((string) $locked->status, config('appointments.reschedulable_statuses', ['pending_confirmation', 'confirmed']), true))
                        ? $this->tokenService->createRescheduleToken($locked, $actor->id)
                        : null;
                    app(TransactionalEmailService::class)->dispatchAppointmentEmail(
                        appointment: $locked,
                        eventType: 'appointment.rescheduled',
                        actorUserId: $actor->id,
                        extra: [
                            'previous_schedule' => $prevScheduleLabel,
                            'reschedule_url' => $rescheduleTokenData['reschedule_url'] ?? null,
                            'reschedule_token_id' => $rescheduleTokenData['token_id'] ?? null,
                        ]
                    );
                }

                app(\App\Domains\Notification\Services\DomainNotificationDispatcher::class)->dispatchAppointmentEvent(
                    $locked,
                    'appointment.rescheduled',
                    $actor->id
                );
            }
        );
    }

    /**
     * Validate branch/dentist hours, breaks, horizon, lead time and slot geometry for rescheduling.
     *
     * @return array{
     *     timezone: string,
     *     scheduled_start_at: ?string,
     *     scheduled_end_at: ?string,
     *     duration_minutes: ?int,
     *     start_dt: ?CarbonImmutable,
     *     end_dt: ?CarbonImmutable,
     *     is_open_time: bool
     * }
     */
    public function validateScheduleWindow(
        Appointment $appointment,
        Branch $branch,
        int $dentistUserId,
        string $appointmentDay,
        array $data,
        bool $isOpenTime
    ): array {
        $tenantId = (int) $branch->tenant_id;
        $targetBranchId = (int) $branch->id;
        $timezone = $branch->getTimezone();

        $dayDate = CarbonImmutable::parse($appointmentDay, $timezone)->startOfDay();
        if ($dayDate->lessThan(CarbonImmutable::now($timezone)->startOfDay())) {
            $this->fail(422, 'Cannot reschedule an appointment to a past date.', 'PAST_DATE_NOT_ALLOWED');
        }

        $dayCode = strtolower($dayDate->format('D'));

        $schedule = DentistSchedule::where('tenant_id', $tenantId)
            ->where('dentist_user_id', $dentistUserId)
            ->where(function ($q) use ($targetBranchId) {
                $q->where('branch_id', $targetBranchId)->orWhereNull('branch_id');
            })
            ->orderByRaw('branch_id IS NULL ASC')
            ->first();

        $resolved = DentistAvailabilityService::resolveEffectiveDaySchedule($branch, $schedule, $dayCode, $appointmentDay);

        if (! $resolved['is_branch_open']) {
            $branchName = $branch->name;
            $this->fail(409, "The branch '{$branchName}' is closed on this day.", 'BRANCH_CLOSED_ON_DAY');
        }

        if (! $resolved['is_doctor_working']) {
            $this->fail(409, 'Dentist is off-duty on this day.', 'DENTIST_OFF_DUTY');
        }

        $branchStartStr = substr($resolved['branch_start'], 0, 5);
        $branchEndStr = substr($resolved['branch_end'], 0, 5);

        $scheduledStartAt = null;
        $scheduledEndAt = null;
        $durationMinutes = null;
        $startDt = null;
        $endDt = null;
        $occupancyEndDt = null;

        if ($isOpenTime) {
            $this->branchCapacityService->assertBranchDateAndLeadTimeRules($branch, $appointmentDay);
        } else {
            // Preserve existing appointment duration when only a single start slot is supplied without duration/multi-slot overrides.
            $existingDuration = $appointment->getDurationMinutesResolved();
            $defaultDurationForReschedule = ($existingDuration && empty($data['selected_slots']))
                ? $existingDuration
                : ($schedule && ! empty($schedule->slot_duration_minutes)
                    ? max(15, (int) $schedule->slot_duration_minutes)
                    : $branch->getBookingIntervalMinutes());

            $resolvedRange = $this->branchCapacityService->resolveSelectedTimeRange($data, $branch, $defaultDurationForReschedule);
            $startDt = $resolvedRange['start_dt'];
            $endDt = $resolvedRange['end_dt'];
            $durationMinutes = $resolvedRange['duration_minutes'];
            $occupancyEndDt = $this->branchCapacityService->resolveAppointmentOccupancyEnd($startDt, (int) $durationMinutes, $timezone);

            if ($startDt->lessThan(CarbonImmutable::now($timezone))) {
                $this->fail(422, 'Cannot move an appointment to a time that has already passed.', 'PAST_TIME_NOT_ALLOWED');
            }

            $this->branchCapacityService->assertBranchDateAndLeadTimeRules($branch, $appointmentDay, $startDt);

            $scheduledStartAt = $startDt->format('Y-m-d H:i:s');
            $scheduledEndAt = $endDt->format('Y-m-d H:i:s');

            $branchOpenDt = CarbonImmutable::parse("{$appointmentDay} {$resolved['branch_start']}", $timezone);
            $branchCloseDt = CarbonImmutable::parse("{$appointmentDay} {$resolved['branch_end']}", $timezone);

            if ($startDt->lessThan($branchOpenDt) || $endDt->greaterThan($branchCloseDt)) {
                $this->fail(409, "The selected time is outside branch operating hours ({$branchStartStr} - {$branchEndStr}).", 'OUTSIDE_BRANCH_OPERATING_HOURS');
            }

            if ($resolved['branch_break_start'] && $resolved['branch_break_end']) {
                $branchBreakStart = CarbonImmutable::parse("{$appointmentDay} {$resolved['branch_break_start']}", $timezone);
                $branchBreakEnd = CarbonImmutable::parse("{$appointmentDay} {$resolved['branch_break_end']}", $timezone);
                if ($startDt->lessThan($branchBreakEnd) && $endDt->greaterThan($branchBreakStart)) {
                    $this->fail(409, 'The selected slot overlaps with the branch break period.', 'BRANCH_BREAK_CONFLICT');
                }
            }

            $workStart = CarbonImmutable::parse("{$appointmentDay} {$resolved['dentist_start']}", $timezone);
            $workEnd = CarbonImmutable::parse("{$appointmentDay} {$resolved['dentist_end']}", $timezone);
            if ($startDt->lessThan($workStart) || $endDt->greaterThan($workEnd)) {
                $this->fail(409, 'The selected time is outside the dentist\'s working hours.', 'OUTSIDE_WORKING_HOURS');
            }

            if ($resolved['lunch_start'] && $resolved['lunch_end']) {
                $lunchStart = CarbonImmutable::parse("{$appointmentDay} {$resolved['lunch_start']}", $timezone);
                $lunchEnd = CarbonImmutable::parse("{$appointmentDay} {$resolved['lunch_end']}", $timezone);
                if ($startDt->lessThan($lunchEnd) && $endDt->greaterThan($lunchStart)) {
                    $this->fail(409, 'The selected slot overlaps with the scheduled lunch break.', 'LUNCH_BREAK_CONFLICT');
                }
            }
        }

        return [
            'timezone' => $timezone,
            'scheduled_start_at' => $scheduledStartAt,
            'scheduled_end_at' => $scheduledEndAt,
            'duration_minutes' => $durationMinutes,
            'start_dt' => $startDt,
            'end_dt' => $endDt,
            'occupancy_end_dt' => $occupancyEndDt,
            'is_open_time' => $isOpenTime,
        ];
    }

    /**
     * Execute locked transaction with consistent lock ordering:
     * Branch -> DentistProfile -> Appointment -> (optional Token) -> Patient overlap checks.
     *
     * @param  array{
     *     actor_type: string,
     *     actor_user_id: ?int,
     *     actor_patient_id: ?int,
     *     source: string,
     *     reason_code: string,
     *     audit_action: string,
     *     allowed_statuses: ?array<int, string>,
     *     token_id?: ?int,
     *     idempotency_key?: ?string,
     *     request_hash?: ?string,
     *     custom_note?: ?string
     * }  $actorMeta
     */
    public function commitReschedule(
        Appointment $appointment,
        Branch $branch,
        int $sourceBranchId,
        int $dentistUserId,
        string $appointmentDay,
        array $window,
        array $data,
        array $actorMeta,
        ?callable $afterLockedUpdate = null
    ): Appointment {
        $tenantId = (int) $branch->tenant_id;
        $targetBranchId = (int) $branch->id;
        $patientId = (int) $appointment->patient_id;
        $timezone = $window['timezone'];
        $scheduledStartAt = $window['scheduled_start_at'];
        $scheduledEndAt = $window['scheduled_end_at'];
        $durationMinutes = $window['duration_minutes'];
        $startDt = $window['start_dt'];
        $endDt = $window['end_dt'];
        $occupancyEndDt = $window['occupancy_end_dt'] ?? $endDt;
        $isOpenTime = $window['is_open_time'];
        $effectiveType = $appointment->scheduling_type;
        $maxBranchPerHour = $branch->getMaxAppointmentsPerHour();
        $idempotencyKey = $actorMeta['idempotency_key'] ?? null;
        $requestHash = $actorMeta['request_hash'] ?? null;
        $tokenId = isset($actorMeta['token_id']) ? (int) $actorMeta['token_id'] : null;

        return DB::transaction(function () use (
            $appointment, $tenantId, $sourceBranchId, $targetBranchId, $patientId, $dentistUserId, $appointmentDay,
            $scheduledStartAt, $scheduledEndAt, $durationMinutes, $startDt, $endDt, $occupancyEndDt, $data, $actorMeta,
            $idempotencyKey, $requestHash, $tokenId, $isOpenTime, $effectiveType, $maxBranchPerHour, $timezone, $afterLockedUpdate
        ) {
            if (! $isOpenTime && $startDt !== null && $endDt !== null) {
                try {
                    $this->branchCapacityService->lockBranchAndAssertHourlyCapacity(
                        tenantId: $tenantId,
                        branchId: $targetBranchId,
                        startDt: $startDt,
                        endDt: $endDt,
                        excludeAppointmentId: (int) $appointment->id,
                        occupancyEndDt: $occupancyEndDt
                    );
                } catch (HttpResponseException $capEx) {
                    if ($maxBranchPerHour <= 1) {
                        $hasOverlap = Appointment::where('tenant_id', $tenantId)
                            ->where('dentist_user_id', $dentistUserId)
                            ->where('id', '!=', (int) $appointment->id)
                            ->openOrInFlight()
                            ->where('scheduled_start_at', '<', $scheduledEndAt)
                            ->where('scheduled_end_at', '>', $scheduledStartAt)
                            ->lockForUpdate()
                            ->exists();

                        if ($hasOverlap) {
                            $this->fail(409, 'The selected time overlaps an existing appointment. Please choose a different time.', 'overlapping_appointment');
                        }
                    }

                    throw $capEx;
                }
            } else {
                Branch::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('id', $targetBranchId)
                    ->lockForUpdate()
                    ->first();
            }

            $lockedProfile = DentistProfile::where('tenant_id', $tenantId)
                ->where('user_id', $dentistUserId)
                ->lockForUpdate()
                ->first();

            if (! $lockedProfile || ! $lockedProfile->isVerified()) {
                $this->fail(422, 'Dentist credential check failed under lock.', 'DENTIST_NOT_VERIFIED');
            }

            if (is_array($lockedProfile->leave_dates) && in_array($appointmentDay, $lockedProfile->leave_dates, true)) {
                $this->fail(422, 'Selected dentist is on scheduled leave on that date.', 'DENTIST_ON_LEAVE');
            }

            if ($idempotencyKey !== null && ! empty($actorMeta['actor_user_id'])) {
                $existingKey = DB::table('appointment_idempotency_keys')
                    ->where('tenant_id', $tenantId)->where('user_id', (int) $actorMeta['actor_user_id'])
                    ->where('idempotency_key', $idempotencyKey)->lockForUpdate()->first();

                if ($existingKey) {
                    if ($existingKey->request_hash !== $requestHash || (int) $existingKey->appointment_id !== (int) $appointment->id) {
                        $this->fail(422, 'Idempotency key was already used for a different request.', 'IDEMPOTENCY_KEY_REUSED');
                    }

                    $replayed = Appointment::where('tenant_id', $tenantId)->where('id', $appointment->id)->firstOrFail();
                    $replayed->setAttribute('idempotent_replay', true);

                    return $replayed;
                }
            }

            $locked = Appointment::where('tenant_id', $tenantId)
                ->where('branch_id', $sourceBranchId)
                ->where('id', $appointment->id)
                ->lockForUpdate()
                ->first();

            if (! $locked) {
                $this->fail(404, 'Appointment not found in active branch.', 'APPOINTMENT_NOT_FOUND');
            }

            $lockedToken = null;
            if ($tokenId !== null && $tokenId > 0) {
                $lockedToken = AppointmentToken::where('id', $tokenId)
                    ->where('tenant_id', $tenantId)
                    ->where('appointment_id', $locked->id)
                    ->lockForUpdate()
                    ->first();

                if (! $lockedToken || $lockedToken->token_type !== AppointmentTokenService::TOKEN_TYPE_RESCHEDULE) {
                    $this->fail(404, 'This reschedule link is invalid or no longer available.', 'TOKEN_NOT_FOUND');
                }
                if ($lockedToken->isUsed()) {
                    $this->fail(409, 'This reschedule link has already been used for an updated appointment request.', 'TOKEN_ALREADY_USED');
                }
                if ($lockedToken->isRevoked()) {
                    $this->fail(410, 'This reschedule link is no longer active because the appointment was modified or superseded by a newer link.', 'TOKEN_REVOKED');
                }
                if ($lockedToken->isExpired()) {
                    $this->fail(410, 'This reschedule link has expired. Please contact the clinic front desk to reschedule.', 'TOKEN_EXPIRED');
                }
            }

            if ((int) $locked->revision !== (int) $data['expected_revision']) {
                $this->fail(409, 'This appointment was changed by someone else. The schedule has been refreshed.', 'STALE_REVISION');
            }

            if (in_array($locked->status, self::NON_RESCHEDULABLE_STATUSES, true)) {
                $this->fail(422, "Cannot reschedule {$locked->status} appointments.", 'INVALID_STATUS_FOR_RESCHEDULE');
            }

            if (! empty($actorMeta['allowed_statuses']) && ! in_array((string) $locked->status, $actorMeta['allowed_statuses'], true)) {
                $this->fail(422, 'This appointment can no longer be rescheduled online based on its current status.', 'APPOINTMENT_INVALID_STATE');
            }

            if ($isOpenTime) {
                $fromDay = $locked->appointment_day instanceof \DateTimeInterface
                    ? $locked->appointment_day->format('Y-m-d')
                    : (string) $locked->appointment_day;
                if ($fromDay === $appointmentDay && $locked->scheduling_type === 'open_time' && (int) $locked->branch_id === $targetBranchId && (int) $locked->dentist_user_id === $dentistUserId) {
                    $this->fail(422, 'The appointment is already scheduled on that date.', 'NO_CHANGE');
                }
            } else {
                if (
                    $locked->scheduled_start_at?->format('Y-m-d H:i:s') === $scheduledStartAt
                    && $locked->scheduled_end_at?->format('Y-m-d H:i:s') === $scheduledEndAt
                    && (int) $locked->branch_id === $targetBranchId
                    && (int) $locked->dentist_user_id === $dentistUserId
                ) {
                    $this->fail(422, 'The appointment is already scheduled at that time.', 'NO_CHANGE');
                }
            }

            $this->branchCapacityService->assertNoDuplicatePatientOrSameNameConflict(
                tenantId: $tenantId,
                branchId: $targetBranchId,
                patientId: $patientId,
                appointmentDay: $appointmentDay,
                startDt: $startDt,
                endDt: $endDt,
                excludeAppointmentId: (int) $locked->id,
                sameDayMessage: 'This patient already has another active appointment scheduled on this day.'
            );

            if (! $isOpenTime && $maxBranchPerHour <= 1) {
                $hasOverlap = Appointment::where('tenant_id', $tenantId)
                    ->where('dentist_user_id', $dentistUserId)
                    ->where('id', '!=', $locked->id)
                    ->openOrInFlight()
                    ->where('scheduled_start_at', '<', $scheduledEndAt)
                    ->where('scheduled_end_at', '>', $scheduledStartAt)
                    ->lockForUpdate()
                    ->exists();

                if ($hasOverlap) {
                    $this->fail(409, 'The selected time overlaps an existing appointment. Please choose a different time.', 'overlapping_appointment');
                }
            }

            $fromStart = $locked->scheduled_start_at?->format('Y-m-d H:i:s');
            $fromAppointmentDay = $locked->appointment_day instanceof \DateTimeInterface
                ? $locked->appointment_day->format('Y-m-d')
                : (string) $locked->appointment_day;
            $fromRevision = (int) $locked->revision;
            $newRevision = $fromRevision + 1;

            $updates = [
                'branch_id' => $targetBranchId,
                'dentist_user_id' => $dentistUserId,
                'appointment_day' => $appointmentDay,
                'scheduling_type' => $effectiveType,
                'scheduled_start_at' => $scheduledStartAt,
                'scheduled_end_at' => $scheduledEndAt,
                'duration_minutes' => $durationMinutes,
                'revision' => $newRevision,
            ];
            if (array_key_exists('notes', $data)) {
                $updates['notes'] = trim((string) $data['notes']) ?: null;
            }
            if (array_key_exists('purpose', $data)) {
                $updates['purpose'] = trim((string) $data['purpose']) ?: null;
            }

            if ($lockedToken !== null) {
                $lockedToken->update(['used_at' => now()]);
            }

            // Invalidate all remaining unused confirmation/reschedule tokens & scheduled reminders for the prior slot
            $this->tokenService->revokeActiveTokens((int) $locked->id);
            ReminderInstance::withoutGlobalScopes()
                ->where('appointment_id', $locked->id)
                ->where('status', 'scheduled')
                ->update(['status' => 'invalidated']);

            if (! empty($actorMeta['cancel_pending_requests'])) {
                AppointmentRescheduleRequest::where('appointment_id', $locked->id)
                    ->where('status', AppointmentRescheduleRequest::STATUS_PENDING)
                    ->update([
                        'status' => AppointmentRescheduleRequest::STATUS_CANCELLED,
                        'reviewed_by_user_id' => $actorMeta['actor_user_id'],
                        'reviewed_at' => now(),
                        'rejection_reason' => 'Superseded by staff reschedule.',
                    ]);
            }

            // Rescheduling a Confirmed or Pending appointment MUST return it to Pending confirmation
            // unless explicitly approving a patient reschedule request to 'confirmed'.
            $fromStatus = (string) $locked->status;
            $approveToConfirmed = (bool) ($data['approve_to_confirmed'] ?? false);
            $explicitRequiresConfirmation = (bool) ($data['requires_confirmation'] ?? false);
            $returnsToPending = $explicitRequiresConfirmation || in_array($fromStatus, ['confirmed', 'pending_confirmation'], true);
            if ($approveToConfirmed) {
                $updates['status'] = 'confirmed';
            } elseif (in_array($fromStatus, ['no_show', 'cancelled'], true) && ! $explicitRequiresConfirmation) {
                $updates['status'] = 'needs_reschedule';
            } elseif ($returnsToPending) {
                $updates['status'] = 'pending_confirmation';
            }

            $locked->update($updates);

            $prevScheduleLabel = $fromAppointmentDay.($fromStart ? ' '.Carbon::parse($fromStart, $timezone)->format('g:i A') : ' (Open-Time)');
            $newScheduleLabel = $appointmentDay.($scheduledStartAt ? ' '.Carbon::parse($scheduledStartAt, $timezone)->format('g:i A') : ' (Open-Time)');

            $historyNote = $actorMeta['custom_note'] ?? "Rescheduled from {$prevScheduleLabel} to {$newScheduleLabel}.";

            AppointmentStatusHistory::create([
                'tenant_id' => $tenantId,
                'branch_id' => $targetBranchId,
                'appointment_id' => $locked->id,
                'from_status' => $fromStatus,
                'to_status' => (string) $locked->status,
                'actor_user_id' => $actorMeta['actor_user_id'],
                'actor_type' => $actorMeta['actor_type'],
                'actor_patient_id' => $actorMeta['actor_patient_id'],
                'source' => $actorMeta['source'],
                'revision' => $newRevision,
                'reason_code' => $actorMeta['reason_code'],
                'notes' => $historyNote,
                'created_at' => now(),
            ]);

            if ($idempotencyKey !== null && ! empty($actorMeta['actor_user_id'])) {
                DB::table('appointment_idempotency_keys')->insert([
                    'tenant_id' => $tenantId,
                    'user_id' => (int) $actorMeta['actor_user_id'],
                    'idempotency_key' => $idempotencyKey,
                    'appointment_id' => $locked->id,
                    'request_hash' => $requestHash,
                    'created_at' => now(),
                ]);
            }

            $auditActorId = $actorMeta['actor_type'] === 'patient'
                ? (int) ($actorMeta['actor_patient_id'] ?? 0)
                : (int) ($actorMeta['actor_user_id'] ?? 0);

            $this->auditService->logSecurityEvent(
                actorType: $actorMeta['actor_type'],
                actorId: $auditActorId,
                action: $actorMeta['audit_action'],
                tenantId: $tenantId,
                resourceType: 'appointment',
                resourceId: $locked->id,
                context: array_filter([
                    'appointment_id' => $locked->id,
                    'tenant_id' => $tenantId,
                    'branch_id' => $sourceBranchId,
                    'dentist_user_id' => $dentistUserId,
                    'patient_id' => $patientId,
                    'source' => $actorMeta['source'],
                    'token_id' => $tokenId,
                    'scheduling_type' => $locked->scheduling_type,
                    'appointment_day' => $appointmentDay,
                    'from_start_at' => $fromStart,
                    'scheduled_start_at' => $scheduledStartAt,
                    'scheduled_end_at' => $scheduledEndAt,
                    'from_revision' => $fromRevision,
                    'to_revision' => $newRevision,
                ], static fn ($v) => $v !== null)
            );

            $this->changePublisher->record(
                $tenantId,
                $targetBranchId,
                CalendarChangePublisher::RESCHEDULED,
                (int) $locked->id,
                $newRevision,
                $fromAppointmentDay,
                $appointmentDay,
                $dentistUserId
            );
            if ($targetBranchId !== $sourceBranchId) {
                $this->changePublisher->record(
                    $tenantId,
                    $sourceBranchId,
                    CalendarChangePublisher::RESCHEDULED,
                    (int) $locked->id,
                    $newRevision,
                    $fromAppointmentDay,
                    $appointmentDay,
                    $dentistUserId
                );
            }

            if ($afterLockedUpdate !== null) {
                $afterLockedUpdate($locked, $prevScheduleLabel, $newScheduleLabel);
            }

            return $locked->fresh();
        }, 3);
    }

    private function fail(int $status, string $message, string $error): never
    {
        throw new HttpResponseException(response()->json(['message' => $message, 'error' => $error], $status));
    }
}
