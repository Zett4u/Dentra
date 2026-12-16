<?php

namespace App\Domains\Appointment\Actions;

use App\Context\TenantContext;
use App\Domains\Appointment\Services\AppointmentTokenService;
use App\Domains\Appointment\Services\BranchCapacityService;
use App\Domains\Notification\Services\DomainNotificationDispatcher;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Models\Appointment;
use App\Models\AppointmentRescheduleRequest;
use App\Models\AppointmentStatusHistory;
use App\Models\AppointmentToken;
use App\Models\Branch;
use App\Models\DentistProfile;
use App\Services\Audit\SecurityAuditService;
use Carbon\CarbonImmutable;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

class PatientSelfServiceRescheduleAction
{
    private const DATE_UNAVAILABLE_MESSAGE = 'The selected date is no longer available for your full appointment duration. Please select another available green date.';

    public function __construct(
        private readonly AppointmentTokenService $tokenService,
        private readonly RescheduleAppointmentAction $rescheduleAction,
        private readonly BranchCapacityService $branchCapacityService,
        private readonly SecurityAuditService $auditService,
        private readonly TransactionalEmailService $transactionalEmailService,
        private readonly DomainNotificationDispatcher $domainNotificationDispatcher
    ) {}

    /**
     * Validate a patient's reschedule token and create a pending clinic approval request
     * for the requested date while preserving the original appointment's date, time,
     * duration, dentist, branch, and status unchanged until clinic approval.
     *
     * @param  array{
     *     token: string,
     *     requested_day: string,
     *     expected_revision: int,
     *     reason?: ?string
     * }  $data
     * @return array{
     *     request: AppointmentRescheduleRequest,
     *     appointment: Appointment,
     *     original_day: string,
     *     requested_day: string,
     *     time_label: string,
     *     duration_minutes: int
     * }
     */
    public function execute(array $data): array
    {
        $validation = $this->tokenService->validateRescheduleToken((string) ($data['token'] ?? ''));
        if (! $validation['valid']) {
            $this->fail(
                (int) ($validation['status_code'] ?? 400),
                (string) ($validation['message'] ?? 'This reschedule link is invalid or no longer available.'),
                (string) ($validation['error'] ?? 'TOKEN_INVALID')
            );
        }

        /** @var AppointmentToken $token */
        $token = $validation['token'];
        /** @var Appointment $appointment */
        $appointment = $validation['appointment'];
        $tenant = $appointment->tenant ?? $token->tenant;

        if (! $tenant) {
            $this->fail(404, 'Clinic account could not be resolved.', 'TENANT_NOT_FOUND');
        }

        $prevContext = TenantContext::current();
        TenantContext::set(new TenantContext(
            tenantId: (int) $tenant->id,
            tenantSlug: (string) $tenant->slug,
            tenantName: (string) $tenant->name,
            status: (string) $tenant->status,
            userId: 0,
            role: 'guest',
            timezone: $tenant->timezone ?? 'Asia/Manila',
            currency: $tenant->currency ?? 'PHP',
            tenant: $tenant,
        ));

        try {
            $tenantId = (int) $appointment->tenant_id;
            $branchId = (int) $appointment->branch_id;
            $dentistUserId = (int) $appointment->dentist_user_id;

            $branch = Branch::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('id', $branchId)
                ->first();

            if (! $branch || $branch->status !== 'active') {
                $this->fail(404, 'Clinic branch is currently unavailable.', 'BRANCH_NOT_FOUND');
            }

            $timezone = $this->tokenService->resolveBranchTimezone($appointment);
            $requestedDay = trim((string) $data['requested_day']);
            $origDayStr = $appointment->appointment_day instanceof \DateTimeInterface
                ? $appointment->appointment_day->format('Y-m-d')
                : substr((string) $appointment->appointment_day, 0, 10);

            if ($requestedDay === $origDayStr) {
                $this->fail(422, 'Your appointment is already scheduled on this date. Please choose another available green date.', 'NO_CHANGE');
            }

            $isOpenTime = $appointment->scheduling_type === 'open_time';
            if ($isOpenTime && trim((string) ($data['alternative_slot'] ?? '')) !== '') {
                $this->fail(
                    422,
                    'Open-time appointments do not accept fixed time slots. Please choose an available clinic date.',
                    'APPOINTMENT_ATTRIBUTES_IMMUTABLE'
                );
            }

            $origStartDt = null;
            $origEndDt = null;
            $actualDuration = null;
            $chosenSlotHis = null;
            $timeChanged = false;

            if (! $isOpenTime) {
                $origStartDt = $this->tokenService->resolveAppointmentStartInTimezone($appointment, $timezone);
                if (! $origStartDt) {
                    $this->fail(422, 'This appointment does not have a fixed scheduled start time.', 'APPOINTMENT_OPEN_TIME_UNSUPPORTED');
                }

                $actualDuration = max(1, (int) ($appointment->getDurationMinutesResolved() ?? $branch->getDefaultAppointmentDurationMinutes()));
                $origStartTimeHis = $origStartDt->format('H:i:s');
                $origEndDt = $origStartDt->addMinutes($actualDuration);

                $rawSlot = trim((string) ($data['alternative_slot'] ?? ''));
                $chosenSlotHis = $rawSlot !== ''
                    ? (strlen($rawSlot) === 5 ? "{$rawSlot}:00" : $rawSlot)
                    : $origStartTimeHis;
                $timeChanged = $chosenSlotHis !== $origStartTimeHis;

                if ($timeChanged) {
                    $dateOptions = app(\App\Domains\Appointment\Services\DentistAvailabilityService::class)
                        ->evaluateDateRescheduleOptions($appointment, $requestedDay);
                    if (! empty($dateOptions['original_time_available'])) {
                        $this->fail(
                            422,
                            'Your original appointment time is available on this date and must be preserved.',
                            'APPOINTMENT_ATTRIBUTES_IMMUTABLE'
                        );
                    }
                }
            }

            // Reconstruct the proposed full interval on the requested date (fixed-time) or clinic-open date (open-time).
            try {
                $windowData = [
                    'appointment_day' => $requestedDay,
                    'expected_revision' => (int) $data['expected_revision'],
                ];
                if (! $isOpenTime) {
                    $windowData['selected_slot'] = $chosenSlotHis;
                    $windowData['duration_minutes'] = $actualDuration;
                }
                $window = $this->rescheduleAction->validateScheduleWindow(
                    appointment: $appointment,
                    branch: $branch,
                    dentistUserId: $dentistUserId,
                    appointmentDay: $requestedDay,
                    data: $windowData,
                    isOpenTime: $isOpenTime
                );
            } catch (HttpResponseException $e) {
                throw $this->translateConflictException($e);
            }

            $startDt = $window['start_dt'];
            $endDt = $window['end_dt'];
            $occupancyEndDt = (! $isOpenTime && $startDt !== null && $actualDuration !== null)
                ? ($window['occupancy_end_dt'] ?? $this->branchCapacityService->resolveAppointmentOccupancyEnd($startDt, $actualDuration, $timezone))
                : null;
            $scheduledStartStr = $window['scheduled_start_at'];
            $scheduledEndStr = $window['scheduled_end_at'];
            $maxBranchPerHour = $branch->getMaxAppointmentsPerHour();

            $reasonNote = trim((string) ($data['reason'] ?? ''));
            $cleanReason = $reasonNote !== ''
                ? mb_substr(trim((string) preg_replace('/\s+/', ' ', strip_tags($reasonNote))), 0, 250)
                : null;

            $timeLabel = ($isOpenTime || $startDt === null || $endDt === null)
                ? 'Open Time — Visit Anytime'
                : $startDt->format('g:i A').' - '.$endDt->format('g:i A');
            $requestedScheduleLabel = $isOpenTime
                ? CarbonImmutable::parse($requestedDay, $timezone)->format('M j, Y').' (Open Time — Visit Anytime)'
                : CarbonImmutable::parse($requestedDay, $timezone)->format('M j, Y').' '.$timeLabel;

            try {
                /** @var AppointmentRescheduleRequest $requestRow */
                $requestRow = DB::transaction(function () use (
                    $tenantId,
                    $branchId,
                    $dentistUserId,
                    $appointment,
                    $token,
                    $data,
                    $isOpenTime,
                    $requestedDay,
                    $origDayStr,
                    $origStartDt,
                    $origEndDt,
                    $timeChanged,
                    $actualDuration,
                    $startDt,
                    $endDt,
                    $occupancyEndDt,
                    $scheduledStartStr,
                    $scheduledEndStr,
                    $maxBranchPerHour,
                    $cleanReason,
                    $timeLabel
                ) {
                    // Canonical lock order matching Create & Staff Reschedule:
                    // Branch -> DentistProfile -> Appointment -> AppointmentToken -> Patient
                    if (! $isOpenTime && $startDt !== null && $endDt !== null) {
                        try {
                            $this->branchCapacityService->lockBranchAndAssertHourlyCapacity(
                                tenantId: $tenantId,
                                branchId: $branchId,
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
                                    ->where('scheduled_start_at', '<', $scheduledEndStr)
                                    ->where('scheduled_end_at', '>', $scheduledStartStr)
                                    ->lockForUpdate()
                                    ->exists();

                                if ($hasOverlap) {
                                    $this->fail(409, self::DATE_UNAVAILABLE_MESSAGE, 'overlapping_appointment');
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

                    $lockedProfile = DentistProfile::where('tenant_id', $tenantId)
                        ->where('user_id', $dentistUserId)
                        ->lockForUpdate()
                        ->first();

                    if (! $isOpenTime) {
                        if (! $lockedProfile || ! $lockedProfile->isVerified()) {
                            $this->fail(422, 'Attending dentist availability could not be verified.', 'DENTIST_NOT_VERIFIED');
                        }

                        if (is_array($lockedProfile->leave_dates) && in_array($requestedDay, $lockedProfile->leave_dates, true)) {
                            $this->fail(409, self::DATE_UNAVAILABLE_MESSAGE, 'DENTIST_ON_LEAVE');
                        }
                    }

                    $locked = Appointment::where('tenant_id', $tenantId)
                        ->where('branch_id', $branchId)
                        ->where('id', $appointment->id)
                        ->lockForUpdate()
                        ->first();

                    if (! $locked) {
                        $this->fail(404, 'Appointment could not be located.', 'APPOINTMENT_NOT_FOUND');
                    }

                    $lockedToken = AppointmentToken::where('id', $token->id)
                        ->where('tenant_id', $tenantId)
                        ->where('appointment_id', $locked->id)
                        ->lockForUpdate()
                        ->first();

                    if (! $lockedToken || $lockedToken->token_type !== AppointmentTokenService::TOKEN_TYPE_RESCHEDULE) {
                        $this->fail(404, 'This reschedule link is invalid or no longer available.', 'TOKEN_NOT_FOUND');
                    }
                    if ($lockedToken->isUsed()) {
                        $this->fail(409, 'This reschedule link has already been used for a reschedule request.', 'TOKEN_ALREADY_USED');
                    }
                    if ($lockedToken->isRevoked()) {
                        $this->fail(410, 'This reschedule link is no longer active because the appointment was updated.', 'TOKEN_REVOKED');
                    }
                    if ($lockedToken->isExpired()) {
                        $this->fail(410, 'This reschedule link has expired. Please contact the clinic front desk.', 'TOKEN_EXPIRED');
                    }

                    if ((int) $locked->revision !== (int) $data['expected_revision']) {
                        $this->fail(409, 'Your appointment was recently updated by the clinic. We refreshed your calendar.', 'STALE_REVISION');
                    }

                    $allowedStatuses = config('appointments.reschedulable_statuses', ['pending_confirmation', 'confirmed']);
                    if (! in_array((string) $locked->status, $allowedStatuses, true)) {
                        $this->fail(422, 'This appointment can no longer be rescheduled online based on its current status.', 'APPOINTMENT_INVALID_STATE');
                    }

                    $existingPending = AppointmentRescheduleRequest::where('appointment_id', $locked->id)
                        ->where('status', AppointmentRescheduleRequest::STATUS_PENDING)
                        ->lockForUpdate()
                        ->first();

                    if ($existingPending) {
                        $this->fail(409, 'A reschedule request for this appointment is already awaiting clinic approval.', 'RESCHEDULE_REQUEST_ALREADY_PENDING');
                    }

                    // Same-patient & same-name overlap check (excluding self)
                    $this->branchCapacityService->assertNoDuplicatePatientOrSameNameConflict(
                        tenantId: $tenantId,
                        branchId: $branchId,
                        patientId: (int) $locked->patient_id,
                        appointmentDay: $requestedDay,
                        startDt: $startDt,
                        endDt: $endDt,
                        excludeAppointmentId: (int) $locked->id,
                        sameDayMessage: 'You already have another active appointment scheduled on this date.'
                    );

                    if (! $isOpenTime && $maxBranchPerHour <= 1) {
                        $hasOverlap = Appointment::where('tenant_id', $tenantId)
                            ->where('dentist_user_id', $dentistUserId)
                            ->where('id', '!=', $locked->id)
                            ->openOrInFlight()
                            ->where('scheduled_start_at', '<', $scheduledEndStr)
                            ->where('scheduled_end_at', '>', $scheduledStartStr)
                            ->lockForUpdate()
                            ->exists();

                        if ($hasOverlap) {
                            $this->fail(409, self::DATE_UNAVAILABLE_MESSAGE, 'overlapping_appointment');
                        }
                    }

                    // Consume token and create pending approval request; original Appointment row remains UNCHANGED until staff approval
                    $lockedToken->update(['used_at' => now()]);

                    $req = AppointmentRescheduleRequest::create([
                        'tenant_id' => $tenantId,
                        'branch_id' => $branchId,
                        'appointment_id' => (int) $locked->id,
                        'appointment_token_id' => (int) $lockedToken->id,
                        'patient_id' => (int) $locked->patient_id,
                        'scheduling_type' => $isOpenTime ? 'open_time' : 'fixed_one_hour',
                        'original_day' => $origDayStr,
                        'original_start_at' => $isOpenTime ? null : $origStartDt?->format('Y-m-d H:i:s'),
                        'original_end_at' => $isOpenTime ? null : $origEndDt?->format('Y-m-d H:i:s'),
                        'original_duration_minutes' => $isOpenTime ? null : $actualDuration,
                        'original_status' => (string) $locked->status,
                        'expected_revision' => (int) $locked->revision,
                        'requested_day' => $requestedDay,
                        'requested_start_at' => $isOpenTime ? null : $scheduledStartStr,
                        'requested_end_at' => $isOpenTime ? null : $scheduledEndStr,
                        'time_changed' => $timeChanged,
                        'status' => AppointmentRescheduleRequest::STATUS_PENDING,
                        'patient_reason' => $cleanReason,
                    ]);

                    $historyNotes = $isOpenTime
                        ? "Patient requested open-time date change from {$origDayStr} to {$requestedDay} (Open Time — Visit Anytime; awaiting clinic approval)."
                            .($cleanReason ? " Reason: {$cleanReason}" : '')
                        : "Patient requested date change from {$origDayStr} to {$requestedDay} ({$timeLabel}, {$actualDuration} mins; awaiting clinic approval)."
                            .($cleanReason ? " Reason: {$cleanReason}" : '');

                    AppointmentStatusHistory::create([
                        'tenant_id' => $tenantId,
                        'branch_id' => $branchId,
                        'appointment_id' => (int) $locked->id,
                        'from_status' => (string) $locked->status,
                        'to_status' => (string) $locked->status,
                        'actor_user_id' => null,
                        'actor_type' => 'patient',
                        'actor_patient_id' => (int) $locked->patient_id,
                        'source' => 'patient_email_link',
                        'revision' => (int) $locked->revision,
                        'reason_code' => 'patient_reschedule_requested',
                        'notes' => $historyNotes,
                        'created_at' => now(),
                    ]);

                    $this->auditService->logSecurityEvent(
                        actorType: 'patient',
                        actorId: (int) $locked->patient_id,
                        action: 'appointment.patient_reschedule_requested',
                        tenantId: $tenantId,
                        resourceType: 'appointment',
                        resourceId: $locked->id,
                        context: [
                            'appointment_id' => (int) $locked->id,
                            'reschedule_request_id' => (int) $req->id,
                            'tenant_id' => $tenantId,
                            'branch_id' => $branchId,
                            'patient_id' => (int) $locked->patient_id,
                            'token_id' => (int) $lockedToken->id,
                            'original_day' => $origDayStr,
                            'requested_day' => $requestedDay,
                            'original_duration_minutes' => $actualDuration,
                            'expected_revision' => (int) $locked->revision,
                        ]
                    );

                    return $req->fresh();
                }, 3);
            } catch (HttpResponseException $e) {
                throw $this->translateConflictException($e);
            }

            $freshAppt = $appointment->fresh(['patient', 'dentist', 'branch', 'tenant']);

            $this->dispatchPostCommitSideEffects(
                appointment: $freshAppt,
                requestRow: $requestRow,
                origDayStr: $origDayStr,
                requestedDay: $requestedDay,
                requestedScheduleLabel: $requestedScheduleLabel,
                timeLabel: $timeLabel,
                durationMinutes: $actualDuration,
                patientReason: $cleanReason
            );

            return [
                'request' => $requestRow,
                'appointment' => $freshAppt,
                'original_day' => $origDayStr,
                'requested_day' => $requestedDay,
                'time_label' => $timeLabel,
                'duration_minutes' => $actualDuration,
            ];
        } finally {
            if ($prevContext !== null) {
                TenantContext::set($prevContext);
            } else {
                TenantContext::clear();
            }
        }
    }

    private function dispatchPostCommitSideEffects(
        Appointment $appointment,
        AppointmentRescheduleRequest $requestRow,
        string $origDayStr,
        string $requestedDay,
        string $requestedScheduleLabel,
        string $timeLabel,
        ?int $durationMinutes,
        ?string $patientReason
    ): void {
        $requestedScheduleEmailValue = ($durationMinutes !== null && $durationMinutes > 0)
            ? "{$requestedScheduleLabel} ({$durationMinutes} mins)"
            : $requestedScheduleLabel;

        try {
            $this->transactionalEmailService->dispatchAppointmentEmail(
                appointment: $appointment,
                eventType: 'appointment.reschedule_requested',
                actorUserId: null,
                customIdempotencyKey: "resched_req_ack:{$appointment->tenant_id}:{$requestRow->id}",
                extra: [
                    'requested_schedule' => $requestedScheduleEmailValue,
                ]
            );
        } catch (Throwable $e) {
            Log::error('Patient reschedule request acknowledgment email failed post-commit', [
                'appointment_id' => $appointment->id,
                'reschedule_request_id' => $requestRow->id,
                'error' => $e->getMessage(),
            ]);
        }

        try {
            $this->domainNotificationDispatcher->dispatchAppointmentEvent(
                appointment: $appointment,
                eventType: 'appointment.rescheduled',
                actorUserId: null,
                extra: [
                    'source' => 'patient_email_link',
                    'patient_initiated' => true,
                    'pending_approval_request' => true,
                    'reschedule_request_id' => (int) $requestRow->id,
                    'original_day' => $origDayStr,
                    'requested_day' => $requestedDay,
                    'requested_schedule_label' => $requestedScheduleLabel,
                    'time_label' => $timeLabel,
                    'duration_minutes' => $durationMinutes,
                    'patient_reason' => $patientReason,
                ]
            );
        } catch (Throwable $e) {
            Log::error('Patient reschedule request staff notification dispatch failed post-commit', [
                'appointment_id' => $appointment->id,
                'reschedule_request_id' => $requestRow->id,
                'error' => $e->getMessage(),
            ]);
        }
    }

    private function translateConflictException(HttpResponseException $exception): HttpResponseException
    {
        $response = $exception->getResponse();
        $payload = json_decode((string) $response->getContent(), true);
        if (! is_array($payload)) {
            return $exception;
        }

        $errorCode = (string) ($payload['error'] ?? '');
        if (in_array($errorCode, [
            'branch_hourly_capacity_exceeded',
            'overlapping_appointment',
            'BRANCH_CLOSED_ON_DAY',
            'DENTIST_OFF_DUTY',
            'DENTIST_ON_LEAVE',
            'OUTSIDE_BRANCH_OPERATING_HOURS',
            'BRANCH_BREAK_CONFLICT',
            'OUTSIDE_WORKING_HOURS',
            'LUNCH_BREAK_CONFLICT',
            'BRANCH_DATE_BLOCKED',
        ], true)) {
            return new HttpResponseException(response()->json([
                'success' => false,
                'message' => self::DATE_UNAVAILABLE_MESSAGE,
                'error' => $errorCode,
            ], 409));
        }

        return $exception;
    }

    private function fail(int $status, string $message, string $error): never
    {
        throw new HttpResponseException(response()->json([
            'success' => false,
            'message' => $message,
            'error' => $error,
        ], $status));
    }
}
