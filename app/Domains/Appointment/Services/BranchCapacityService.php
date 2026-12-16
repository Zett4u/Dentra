<?php

namespace App\Domains\Appointment\Services;

use App\Models\Appointment;
use App\Models\Branch;
use App\Models\Patient;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Http\Exceptions\HttpResponseException;

class BranchCapacityService
{
    public const MIN_CAPACITY_OCCUPANCY_MINUTES = 60;

    /**
     * Resolve effective capacity occupancy end time using a minimum 60-minute window
     * while preserving actual configured appointment duration when >= 60 minutes.
     */
    public function resolveAppointmentOccupancyEnd(CarbonInterface $startDt, int $actualDurationMinutes, ?string $timezone = null): CarbonImmutable
    {
        $tz = $timezone ?? $startDt->getTimezone()->getName();
        $localStart = CarbonImmutable::parse($startDt->format('Y-m-d H:i:s'), $tz);
        $occupancyMinutes = max(self::MIN_CAPACITY_OCCUPANCY_MINUTES, $actualDurationMinutes);

        return $localStart->addMinutes($occupancyMinutes);
    }

    /**
     * Resolve consecutive wall-clock hourly windows overlapping [start, end) using half-open intervals.
     *
     * @return list<array{hour_key: string, label: string, short_label: string, start_at: string, end_at: string}>
     */
    public function getHourlyIntervalsForRange(CarbonInterface $start, CarbonInterface $end, string $timezone): array
    {
        $startLocal = CarbonImmutable::parse($start->format('Y-m-d H:i:s'), $timezone);
        $endLocal = CarbonImmutable::parse($end->format('Y-m-d H:i:s'), $timezone);

        if ($endLocal->lessThanOrEqualTo($startLocal)) {
            return [];
        }

        $intervals = [];
        $cursor = $startLocal->startOfHour();

        while ($cursor->lessThan($endLocal)) {
            $hourEnd = $cursor->addHour();
            if ($startLocal->lessThan($hourEnd) && $endLocal->greaterThan($cursor)) {
                $intervals[] = [
                    'hour_key' => $cursor->format('H:i'),
                    'label' => $cursor->format('h:i A').' - '.$hourEnd->format('h:i A'),
                    'short_label' => $cursor->format('H:i').'–'.$hourEnd->format('H:i'),
                    'start_at' => $cursor->format('Y-m-d H:i:s'),
                    'end_at' => $hourEnd->format('Y-m-d H:i:s'),
                ];
            }
            $cursor = $hourEnd;
        }

        return $intervals;
    }

    /**
     * Compute per-hour capacity usage and remaining count across an entire branch day.
     *
     * @return array{
     *     branch_id: int,
     *     appointment_day: string,
     *     timezone: string,
     *     max_appointments_per_hour: int,
     *     is_open: bool,
     *     is_blocked: bool,
     *     blocked_reason: ?string,
     *     hours: array<string, array{
     *         hour_key: string,
     *         label: string,
     *         short_label: string,
     *         start_at: string,
     *         end_at: string,
     *         used: int,
     *         capacity: int,
     *         remaining: int,
     *         available: bool
     *     }>
     * }
     */
    public function getBranchDayHourlyCapacity(
        Branch $branch,
        string $appointmentDay,
        ?int $excludeAppointmentId = null,
        bool $lockRows = false
    ): array {
        $tenantId = (int) $branch->tenant_id;
        $branchId = (int) $branch->id;
        $timezone = $branch->getTimezone();
        $maxPerHour = $branch->getMaxAppointmentsPerHour();

        $dayDate = CarbonImmutable::parse($appointmentDay, $timezone)->startOfDay();
        $dayCode = strtolower($dayDate->format('D'));
        $daySchedule = $branch->getDaySchedule($dayCode);
        $isDayOpen = $branch->isDayOpen($dayCode);
        $blockedReason = $branch->getBlockedDateReason($appointmentDay);
        $isBlocked = $blockedReason !== null;

        $startStr = ($daySchedule && ! empty($daySchedule['start'])) ? (string) $daySchedule['start'] : '09:00';
        $endStr = ($daySchedule && ! empty($daySchedule['end'])) ? (string) $daySchedule['end'] : '18:00';
        if (strlen($startStr) === 5) {
            $startStr .= ':00';
        }
        if (strlen($endStr) === 5) {
            $endStr .= ':00';
        }

        $dayOpen = CarbonImmutable::parse("{$appointmentDay} {$startStr}", $timezone);
        $dayClose = CarbonImmutable::parse("{$appointmentDay} {$endStr}", $timezone);

        $windowStart = $dayOpen->startOfHour();
        $windowEnd = $dayClose->copy();
        if ($windowEnd->minute > 0 || $windowEnd->second > 0) {
            $windowEnd = $windowEnd->startOfHour()->addHour();
        }

        $appointmentsQuery = Appointment::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->consumesBranchCapacity()
            ->where('scheduled_start_at', '<', $dayDate->addDay()->format('Y-m-d H:i:s'))
            ->where('scheduled_end_at', '>', $dayDate->format('Y-m-d H:i:s'));

        if ($excludeAppointmentId !== null && $excludeAppointmentId > 0) {
            $appointmentsQuery->where('id', '!=', $excludeAppointmentId);
        }

        if ($lockRows) {
            $appointmentsQuery->lockForUpdate();
        }

        $consumingAppointments = $appointmentsQuery->get(['id', 'scheduled_start_at', 'scheduled_end_at']);

        $hours = [];
        if ($isDayOpen && ! $isBlocked && $dayClose->greaterThan($dayOpen)) {
            $cursor = $windowStart;
            while ($cursor->lessThan($dayClose)) {
                $hourEnd = $cursor->addHour();
                $bucketStartStr = $cursor->format('Y-m-d H:i:s');
                $bucketEndStr = $hourEnd->format('Y-m-d H:i:s');

                $used = 0;
                foreach ($consumingAppointments as $appt) {
                    $apptStart = $appt->scheduled_start_at?->format('Y-m-d H:i:s');
                    $apptEnd = $appt->scheduled_end_at?->format('Y-m-d H:i:s');
                    if ($apptStart && $apptEnd && $apptStart < $bucketEndStr && $apptEnd > $bucketStartStr) {
                        $used++;
                    }
                }

                $remaining = max(0, $maxPerHour - $used);
                $hourKey = $cursor->format('H:i');

                $hours[$hourKey] = [
                    'hour_key' => $hourKey,
                    'label' => $cursor->format('h:i A').' - '.$hourEnd->format('h:i A'),
                    'short_label' => $cursor->format('H:i').'–'.$hourEnd->format('H:i'),
                    'start_at' => $bucketStartStr,
                    'end_at' => $bucketEndStr,
                    'used' => $used,
                    'capacity' => $maxPerHour,
                    'remaining' => $remaining,
                    'available' => $remaining > 0,
                ];

                $cursor = $hourEnd;
            }
        }

        return [
            'branch_id' => $branchId,
            'appointment_day' => $appointmentDay,
            'timezone' => $timezone,
            'max_appointments_per_hour' => $maxPerHour,
            'is_open' => $isDayOpen,
            'is_blocked' => $isBlocked,
            'blocked_reason' => $blockedReason,
            'hours' => $hours,
        ];
    }

    /**
     * Evaluate remaining capacity for a specific interval [start, end) without locking.
     *
     * @return array{
     *     capacity: int,
     *     max_used: int,
     *     remaining: int,
     *     available: bool,
     *     intervals: list<array{hour_key: string, label: string, used: int, capacity: int, remaining: int, available: bool}>
     * }
     */
    public function evaluateIntervalCapacity(
        Branch $branch,
        CarbonInterface $startDt,
        CarbonInterface $endDt,
        ?int $excludeAppointmentId = null,
        bool $lockRows = false
    ): array {
        $tenantId = (int) $branch->tenant_id;
        $branchId = (int) $branch->id;
        $timezone = $branch->getTimezone();
        $maxPerHour = $branch->getMaxAppointmentsPerHour();

        $hourlyIntervals = $this->getHourlyIntervalsForRange($startDt, $endDt, $timezone);
        if ($hourlyIntervals === []) {
            return [
                'capacity' => $maxPerHour,
                'max_used' => 0,
                'remaining' => $maxPerHour,
                'available' => false,
                'intervals' => [],
            ];
        }

        $rangeStartStr = $hourlyIntervals[0]['start_at'];
        $rangeEndStr = $hourlyIntervals[count($hourlyIntervals) - 1]['end_at'];

        $query = Appointment::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->consumesBranchCapacity()
            ->where('scheduled_start_at', '<', $rangeEndStr)
            ->where('scheduled_end_at', '>', $rangeStartStr);

        if ($excludeAppointmentId !== null && $excludeAppointmentId > 0) {
            $query->where('id', '!=', $excludeAppointmentId);
        }

        if ($lockRows) {
            $query->lockForUpdate();
        }

        $overlapping = $query->get(['id', 'scheduled_start_at', 'scheduled_end_at']);

        $evaluated = [];
        $maxUsed = 0;

        foreach ($hourlyIntervals as $interval) {
            $used = 0;
            foreach ($overlapping as $appt) {
                $apptStart = $appt->scheduled_start_at?->format('Y-m-d H:i:s');
                $apptEnd = $appt->scheduled_end_at?->format('Y-m-d H:i:s');
                if ($apptStart && $apptEnd && $apptStart < $interval['end_at'] && $apptEnd > $interval['start_at']) {
                    $used++;
                }
            }

            $maxUsed = max($maxUsed, $used);
            $remaining = max(0, $maxPerHour - $used);

            $evaluated[] = [
                'hour_key' => $interval['hour_key'],
                'label' => $interval['label'],
                'used' => $used,
                'capacity' => $maxPerHour,
                'remaining' => $remaining,
                'available' => $remaining > 0,
            ];
        }

        return [
            'capacity' => $maxPerHour,
            'max_used' => $maxUsed,
            'remaining' => max(0, $maxPerHour - $maxUsed),
            'available' => $maxUsed < $maxPerHour,
            'intervals' => $evaluated,
        ];
    }

    /**
     * Validate branch scheduling date restrictions (blocked dates / horizon / min advance time).
     */
    public function assertBranchDateAndLeadTimeRules(
        Branch $branch,
        string $appointmentDay,
        ?CarbonInterface $startDt = null
    ): void {
        $timezone = $branch->getTimezone();
        $dayDate = CarbonImmutable::parse($appointmentDay, $timezone)->startOfDay();
        $today = CarbonImmutable::now($timezone)->startOfDay();

        $blockedReason = $branch->getBlockedDateReason($appointmentDay);
        if ($blockedReason !== null) {
            throw new HttpResponseException(response()->json([
                'message' => "Branch '{$branch->name}' is unavailable on {$appointmentDay}: {$blockedReason}.",
                'error' => 'BRANCH_DATE_BLOCKED',
            ], 409));
        }

        $maxHorizonDays = $branch->getMaxBookingHorizonDays();
        if ($dayDate->greaterThan($today->addDays($maxHorizonDays))) {
            throw new HttpResponseException(response()->json([
                'message' => "Appointments can only be booked up to {$maxHorizonDays} days in advance for this branch.",
                'error' => 'BEYOND_BOOKING_HORIZON',
            ], 422));
        }

        $minAdvanceMinutes = $branch->getMinAdvanceBookingMinutes();
        if ($minAdvanceMinutes > 0 && $startDt !== null) {
            $nowLocal = CarbonImmutable::now($timezone);
            $earliestAllowed = $nowLocal->addMinutes($minAdvanceMinutes);
            $startLocal = CarbonImmutable::parse($startDt->format('Y-m-d H:i:s'), $timezone);
            if ($startLocal->lessThan($earliestAllowed)) {
                throw new HttpResponseException(response()->json([
                    'message' => "This branch requires at least {$minAdvanceMinutes} minutes advance notice before the appointment start time.",
                    'error' => 'MIN_ADVANCE_BOOKING_REQUIRED',
                ], 422));
            }
        }
    }

    /**
     * Must be invoked inside DB::transaction().
     * Acquires a row-level lock on Branch to serialize concurrent bookings against shared hourly capacity.
     */
    public function lockBranchAndAssertHourlyCapacity(
        int $tenantId,
        int $branchId,
        CarbonInterface $startDt,
        CarbonInterface $endDt,
        ?int $excludeAppointmentId = null,
        ?CarbonInterface $occupancyEndDt = null
    ): Branch {
        $lockedBranch = Branch::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('id', $branchId)
            ->lockForUpdate()
            ->firstOrFail();

        $appointmentDay = $startDt->format('Y-m-d');
        $this->assertBranchDateAndLeadTimeRules($lockedBranch, $appointmentDay, $startDt);

        $evaluation = $this->evaluateIntervalCapacity(
            branch: $lockedBranch,
            startDt: $startDt,
            endDt: $occupancyEndDt ?? $endDt,
            excludeAppointmentId: $excludeAppointmentId,
            lockRows: true
        );

        foreach ($evaluation['intervals'] as $bucket) {
            if (! $bucket['available']) {
                throw new HttpResponseException(response()->json([
                    'message' => "Branch hourly capacity reached for {$bucket['label']} ({$bucket['used']}/{$bucket['capacity']} booked). Please choose another time or adjust the duration.",
                    'error' => 'branch_hourly_capacity_exceeded',
                    'capacity_conflict' => $bucket,
                ], 409));
            }
        }

        return $lockedBranch;
    }

    /**
     * Normalize single `selected_slot` OR multi-hour `selected_slots` + `duration_minutes`
     * into continuous start/end timestamps & duration, rejecting nonconsecutive gaps.
     *
     * @param  array<string, mixed>  $data
     * @return array{start_dt: CarbonImmutable, end_dt: CarbonImmutable, duration_minutes: int, selected_slots: list<string>}
     */
    public function resolveSelectedTimeRange(
        array $data,
        Branch $branch,
        ?int $doctorSlotDurationMinutes = null
    ): array {
        $appointmentDay = trim((string) ($data['appointment_day'] ?? ''));
        $timezone = $branch->getTimezone();

        $defaultSlotMinutes = $doctorSlotDurationMinutes !== null
            ? max(15, $doctorSlotDurationMinutes)
            : $branch->getDefaultAppointmentDurationMinutes();

        $rawSlots = $data['selected_slots'] ?? null;
        if (is_array($rawSlots) && count($rawSlots) > 0) {
            $stepMinutes = $doctorSlotDurationMinutes !== null
                ? max(15, $doctorSlotDurationMinutes)
                : $branch->getBookingIntervalMinutes();

            $normalized = [];
            foreach ($rawSlots as $slot) {
                $s = trim((string) $slot);
                if ($s === '') {
                    continue;
                }
                if (strlen($s) === 5) {
                    $s .= ':00';
                }
                $normalized[] = $s;
            }
            $normalized = array_values(array_unique($normalized));
            sort($normalized);

            if ($normalized === []) {
                throw new HttpResponseException(response()->json([
                    'message' => 'Select at least one valid appointment time slot.',
                    'error' => 'MISSING_SLOT',
                ], 422));
            }

            $parsedStarts = array_map(
                fn (string $t) => CarbonImmutable::parse("{$appointmentDay} {$t}", $timezone),
                $normalized
            );

            for ($i = 1; $i < count($parsedStarts); $i++) {
                $expectedNext = $parsedStarts[$i - 1]->addMinutes($stepMinutes);
                if (! $parsedStarts[$i]->equalTo($expectedNext)) {
                    throw new HttpResponseException(response()->json([
                        'message' => 'Selected time intervals must be consecutive with no gaps.',
                        'error' => 'NONCONSECUTIVE_SLOTS',
                    ], 422));
                }
            }

            $startDt = $parsedStarts[0];
            $computedMinutes = count($parsedStarts) * $stepMinutes;
            $durationMinutes = count($parsedStarts) > 1
                ? max(15, min(480, $computedMinutes))
                : (! empty($data['duration_minutes'])
                    ? max(15, min(480, (int) $data['duration_minutes']))
                    : $computedMinutes);
            $endDt = $startDt->addMinutes($durationMinutes);

            return [
                'start_dt' => $startDt,
                'end_dt' => $endDt,
                'duration_minutes' => $durationMinutes,
                'selected_slots' => $normalized,
            ];
        }

        $selectedSlot = trim((string) ($data['selected_slot'] ?? ''));
        if ($selectedSlot === '') {
            throw new HttpResponseException(response()->json([
                'message' => 'A valid time slot is required for scheduled appointments.',
                'error' => 'MISSING_SLOT',
            ], 422));
        }

        if (strlen($selectedSlot) === 5) {
            $selectedSlot .= ':00';
        }

        $durationMinutes = ! empty($data['duration_minutes'])
            ? max(15, min(480, (int) $data['duration_minutes']))
            : $defaultSlotMinutes;

        $startDt = CarbonImmutable::parse("{$appointmentDay} {$selectedSlot}", $timezone);
        $endDt = $startDt->addMinutes($durationMinutes);

        return [
            'start_dt' => $startDt,
            'end_dt' => $endDt,
            'duration_minutes' => $durationMinutes,
            'selected_slots' => [$selectedSlot],
        ];
    }

    /**
     * Acquire row locks on the target patient (and any duplicate-name patient charts in canonical
     * ID order) and reject duplicate bookings for the same patient on the day OR the same normalized
     * patient name overlapping in the same branch hourly interval.
     */
    public function assertNoDuplicatePatientOrSameNameConflict(
        int $tenantId,
        int $branchId,
        int $patientId,
        string $appointmentDay,
        ?CarbonInterface $startDt = null,
        ?CarbonInterface $endDt = null,
        ?int $excludeAppointmentId = null,
        string $sameDayMessage = 'This patient already has an active appointment scheduled on this day.'
    ): void {
        $lockedPatient = Patient::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('id', $patientId)
            ->lockForUpdate()
            ->first();

        $samePatientQuery = Appointment::where('tenant_id', $tenantId)
            ->where('patient_id', $patientId)
            ->where('appointment_day', $appointmentDay)
            ->openOrInFlight()
            ->lockForUpdate();

        if ($excludeAppointmentId !== null && $excludeAppointmentId > 0) {
            $samePatientQuery->where('id', '!=', $excludeAppointmentId);
        }

        if ($samePatientQuery->exists()) {
            throw new HttpResponseException(response()->json([
                'message' => $sameDayMessage,
                'error' => 'duplicate_appointment',
            ], 409));
        }

        if (! $lockedPatient) {
            return;
        }

        $normFirst = mb_strtolower(preg_replace('/\s+/', ' ', trim((string) $lockedPatient->first_name)) ?? '');
        $normLast = mb_strtolower(preg_replace('/\s+/', ' ', trim((string) $lockedPatient->last_name)) ?? '');
        if ($normFirst === '' || $normLast === '') {
            return;
        }

        $sameNamePatientIds = Patient::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('id', '!=', $patientId)
            ->whereRaw('LOWER(TRIM(first_name)) = ?', [$normFirst])
            ->whereRaw('LOWER(TRIM(last_name)) = ?', [$normLast])
            ->orderBy('id')
            ->lockForUpdate()
            ->pluck('id');

        if ($sameNamePatientIds->isEmpty()) {
            return;
        }

        $sameNameOverlap = Appointment::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('appointment_day', $appointmentDay)
            ->whereIn('patient_id', $sameNamePatientIds->all())
            ->openOrInFlight();

        if ($excludeAppointmentId !== null && $excludeAppointmentId > 0) {
            $sameNameOverlap->where('id', '!=', $excludeAppointmentId);
        }

        if ($startDt !== null && $endDt !== null) {
            $startStr = $startDt->format('Y-m-d H:i:s');
            $endStr = $endDt->format('Y-m-d H:i:s');
            $sameNameOverlap->where(function ($q) use ($startStr, $endStr) {
                $q->where('scheduling_type', 'open_time')
                    ->orWhere(function ($overlapQ) use ($startStr, $endStr) {
                        $overlapQ->where('scheduled_start_at', '<', $endStr)
                            ->where('scheduled_end_at', '>', $startStr);
                    });
            });
        }

        if ($sameNameOverlap->lockForUpdate()->exists()) {
            $displayName = trim("{$lockedPatient->last_name}, {$lockedPatient->first_name}");
            throw new HttpResponseException(response()->json([
                'message' => "A patient named \"{$displayName}\" already has an active overlapping appointment in this hourly slot.",
                'error' => 'duplicate_appointment',
            ], 409));
        }
    }
}
