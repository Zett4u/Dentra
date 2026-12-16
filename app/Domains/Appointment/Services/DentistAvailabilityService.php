<?php

namespace App\Domains\Appointment\Services;

use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\User;
use Carbon\Carbon;
use Carbon\CarbonImmutable;
use DomainException;

class DentistAvailabilityService
{
    private static function normalizeTimeString(string $time): string
    {
        $trimmed = trim($time);

        return strlen($trimmed) === 5 ? "{$trimmed}:00" : $trimmed;
    }

    /**
     * Resolve effective co-availability schedule for a dentist at a branch on a weekday.
     * When no custom DentistSchedule row exists for the branch, the doctor inherits the branch's
     * configured open status and operating hours so branch schedule changes take effect immediately.
     *
     * @return array{
     *     is_branch_open: bool,
     *     is_doctor_working: bool,
     *     is_working_day: bool,
     *     reason: ?string,
     *     branch_start: string,
     *     branch_end: string,
     *     branch_break_start: ?string,
     *     branch_break_end: ?string,
     *     dentist_start: string,
     *     dentist_end: string,
     *     lunch_start: ?string,
     *     lunch_end: ?string,
     *     effective_start: string,
     *     effective_end: string,
     *     slot_duration_minutes: int
     * }
     */
    public static function resolveEffectiveDaySchedule(?Branch $branch, ?DentistSchedule $schedule, string $dayCode, ?string $dateYmd = null): array
    {
        $day = strtolower(substr($dayCode, 0, 3));
        if ($branch && $dateYmd !== null) {
            $branchHours = $branch->getDayScheduleForDate($dateYmd);
            $isBranchOpen = (bool) ($branchHours['open'] ?? false);
        } else {
            $branchHours = $branch?->getDaySchedule($day);
            $isBranchOpen = $branch ? $branch->isDayOpen($day) : ($day !== 'sun');
        }

        $branchStart = self::normalizeTimeString(
            ($branchHours && ! empty($branchHours['start'])) ? (string) $branchHours['start'] : '09:00'
        );
        $branchEnd = self::normalizeTimeString(
            ($branchHours && ! empty($branchHours['end'])) ? (string) $branchHours['end'] : '18:00'
        );
        $branchBreakStart = ! empty($branchHours['break_start']) ? self::normalizeTimeString((string) $branchHours['break_start']) : null;
        $branchBreakEnd = ! empty($branchHours['break_end']) ? self::normalizeTimeString((string) $branchHours['break_end']) : null;

        // No custom doctor schedule -> inherit branch operating days & hours directly
        $isDoctorWorking = $schedule ? $schedule->isWorkingDay($day) : $isBranchOpen;
        $dentistStart = $schedule ? self::normalizeTimeString($schedule->getDayStart($day)) : $branchStart;
        $dentistEnd = $schedule ? self::normalizeTimeString($schedule->getDayEnd($day)) : $branchEnd;
        $lunchStart = ($schedule && ! empty($schedule->lunch_start)) ? self::normalizeTimeString((string) $schedule->lunch_start) : null;
        $lunchEnd = ($schedule && ! empty($schedule->lunch_end)) ? self::normalizeTimeString((string) $schedule->lunch_end) : null;
        $slotDurationMinutes = $schedule
            ? max(15, (int) ($schedule->slot_duration_minutes ?? ($branch?->getBookingIntervalMinutes() ?? 60)))
            : ($branch?->getBookingIntervalMinutes() ?? 60);

        $effectiveStart = max($branchStart, $dentistStart);
        $effectiveEnd = min($branchEnd, $dentistEnd);

        $reason = null;
        if (! $isBranchOpen) {
            $reason = 'branch_closed';
        } elseif (! $isDoctorWorking) {
            $reason = 'off_duty';
        } elseif ($effectiveStart >= $effectiveEnd) {
            $reason = 'outside_branch_hours';
        }

        return [
            'is_branch_open' => $isBranchOpen,
            'is_doctor_working' => $isDoctorWorking,
            'is_working_day' => $reason === null,
            'reason' => $reason,
            'branch_start' => $branchStart,
            'branch_end' => $branchEnd,
            'branch_break_start' => $branchBreakStart,
            'branch_break_end' => $branchBreakEnd,
            'dentist_start' => $dentistStart,
            'dentist_end' => $dentistEnd,
            'lunch_start' => $lunchStart,
            'lunch_end' => $lunchEnd,
            'effective_start' => $effectiveStart,
            'effective_end' => $effectiveEnd,
            'slot_duration_minutes' => $slotDurationMinutes,
        ];
    }

    /**
     * Compute available appointment slots for a dentist at a branch on a given date.
     *
     * @return array{
     *     appointment_day: string,
     *     dentist_user_id: int,
     *     dentist_name: string,
     *     is_working_day: bool,
     *     reason: ?string,
     *     branch_timezone?: string,
     *     slot_duration_minutes?: int,
     *     effective_hours?: array{start: string, end: string},
     *     slots: array<int, array{
     *         time: string,
     *         start_at: string,
     *         end_at: string,
     *         label: string,
     *         available: bool,
     *         conflict_reason: ?string
     *     }>
     * }
     */
    public function getAvailableSlots(int $tenantId, int $branchId, int $dentistUserId, string $appointmentDay, ?int $excludeAppointmentId = null): array
    {
        // 1. Verify dentist user and verified profile in tenant
        $dentist = User::where('id', $dentistUserId)->first();
        if (! $dentist || $dentist->status !== 'active') {
            throw new DomainException('DENTIST_NOT_FOUND_OR_INACTIVE');
        }

        // 1. Verify active branch membership before clinical standing so unassigned practitioners report branch mismatch
        $branchMembership = BranchMembership::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('user_id', $dentistUserId)
            ->where('status', 'active')
            ->first();

        if (! $branchMembership) {
            throw new DomainException('DENTIST_NOT_ASSIGNED_TO_BRANCH');
        }

        // 2. Verify dentist profile or All-in-One clinical workflow access
        $profile = DentistProfile::where('tenant_id', $tenantId)
            ->where('user_id', $dentistUserId)
            ->first();

        if (! DentistProfile::canOperateClinicalWorkflow($tenantId, $dentistUserId, $branchId)) {
            throw new DomainException('DENTIST_NOT_VERIFIED');
        }

        // 3. Resolve branch timezone
        $branch = Branch::where('tenant_id', $tenantId)->where('id', $branchId)->first();
        $timezone = $branch?->getTimezone() ?? 'Asia/Manila';

        $dayDate = CarbonImmutable::parse($appointmentDay, $timezone)->startOfDay();
        $today = CarbonImmutable::now($timezone)->startOfDay();

        $dentistName = User::formatDoctorName($dentist);
        $branchConfig = $branch ? [
            'branch_id' => (int) $branch->id,
            'max_appointments_per_hour' => $branch->getMaxAppointmentsPerHour(),
            'default_appointment_duration_minutes' => $branch->getDefaultAppointmentDurationMinutes(),
            'booking_interval_minutes' => $branch->getBookingIntervalMinutes(),
            'min_advance_booking_minutes' => $branch->getMinAdvanceBookingMinutes(),
            'max_booking_horizon_days' => $branch->getMaxBookingHorizonDays(),
            'blocked_dates' => $branch->getNormalizedBlockedDates(),
        ] : null;

        // Check if date is in the past
        if ($dayDate->lessThan($today)) {
            return [
                'appointment_day' => $appointmentDay,
                'dentist_user_id' => $dentistUserId,
                'dentist_name' => $dentistName,
                'is_working_day' => false,
                'reason' => 'past_date',
                'branch_timezone' => $timezone,
                'branch_config' => $branchConfig,
                'hourly_capacity' => [],
                'slots' => [],
            ];
        }

        // Check if branch blocked this date (holiday / maintenance)
        if ($branch && $branch->isDateBlocked($appointmentDay)) {
            return [
                'appointment_day' => $appointmentDay,
                'dentist_user_id' => $dentistUserId,
                'dentist_name' => $dentistName,
                'is_working_day' => false,
                'reason' => 'branch_holiday',
                'blocked_reason' => $branch->getBlockedDateReason($appointmentDay),
                'branch_timezone' => $timezone,
                'branch_config' => $branchConfig,
                'hourly_capacity' => [],
                'slots' => [],
            ];
        }

        // Check max booking horizon
        if ($branch && $dayDate->greaterThan($today->addDays($branch->getMaxBookingHorizonDays()))) {
            return [
                'appointment_day' => $appointmentDay,
                'dentist_user_id' => $dentistUserId,
                'dentist_name' => $dentistName,
                'is_working_day' => false,
                'reason' => 'beyond_booking_horizon',
                'branch_timezone' => $timezone,
                'branch_config' => $branchConfig,
                'hourly_capacity' => [],
                'slots' => [],
            ];
        }

        // Check if date is on doctor's configured leave / unavailable dates
        $leaveDates = is_array($profile?->leave_dates) ? $profile->leave_dates : [];
        if (in_array($appointmentDay, $leaveDates, true)) {
            return [
                'appointment_day' => $appointmentDay,
                'dentist_user_id' => $dentistUserId,
                'dentist_name' => $dentistName,
                'is_working_day' => false,
                'reason' => 'on_leave',
                'branch_timezone' => $timezone,
                'branch_config' => $branchConfig,
                'hourly_capacity' => [],
                'slots' => [],
            ];
        }

        $dayCode = strtolower($dayDate->format('D')); // 'mon', 'tue', etc.

        // 4. Resolve branch operating schedule & dentist schedule (branch hours inherited if no custom doctor schedule)
        $schedule = DentistSchedule::where('tenant_id', $tenantId)
            ->where('dentist_user_id', $dentistUserId)
            ->where(function ($q) use ($branchId) {
                $q->where('branch_id', $branchId)->orWhereNull('branch_id');
            })
            ->orderByRaw('branch_id IS NULL ASC')
            ->first();

        $resolved = self::resolveEffectiveDaySchedule($branch, $schedule, $dayCode, $appointmentDay);

        if (! $resolved['is_working_day']) {
            return [
                'appointment_day' => $appointmentDay,
                'dentist_user_id' => $dentistUserId,
                'dentist_name' => $dentistName,
                'is_working_day' => false,
                'reason' => $resolved['reason'],
                'branch_timezone' => $timezone,
                'slot_duration_minutes' => $resolved['slot_duration_minutes'],
                'branch_config' => $branchConfig,
                'hourly_capacity' => [],
                'slots' => [],
            ];
        }

        $effectiveStartStr = $resolved['effective_start'];
        $effectiveEndStr = $resolved['effective_end'];
        $branchBreakStartStr = $resolved['branch_break_start'];
        $branchBreakEndStr = $resolved['branch_break_end'];
        $lunchStartStr = $resolved['lunch_start'];
        $lunchEndStr = $resolved['lunch_end'];
        $slotDurationMinutes = $resolved['slot_duration_minutes'];

        // 5. Query existing active appointments for doctor overlap + shared branch hourly capacity
        $capacityService = app(BranchCapacityService::class);
        $capacityReport = $branch
            ? $capacityService->getBranchDayHourlyCapacity($branch, $appointmentDay, $excludeAppointmentId)
            : null;
        $maxPerHour = $branch ? $branch->getMaxAppointmentsPerHour() : 3;
        $minAdvanceMinutes = $branch ? $branch->getMinAdvanceBookingMinutes() : 0;
        $earliestAllowedLocal = CarbonImmutable::now($timezone)->addMinutes(max(0, $minAdvanceMinutes));

        $existingAppointmentsQuery = Appointment::where('tenant_id', $tenantId)
            ->where('dentist_user_id', $dentistUserId)
            ->where('appointment_day', $appointmentDay)
            ->openOrInFlight();

        if ($excludeAppointmentId !== null && $excludeAppointmentId > 0) {
            $existingAppointmentsQuery->where('id', '!=', $excludeAppointmentId);
        }

        $existingAppointments = $existingAppointmentsQuery->get(['id', 'scheduled_start_at', 'scheduled_end_at']);

        // 6. Generate co-validated slots within operating intersection
        $slotStart = Carbon::parse("{$appointmentDay} {$effectiveStartStr}", $timezone);
        $dayEnd = Carbon::parse("{$appointmentDay} {$effectiveEndStr}", $timezone);
        $lunchStart = $lunchStartStr ? Carbon::parse("{$appointmentDay} {$lunchStartStr}", $timezone) : null;
        $lunchEnd = $lunchEndStr ? Carbon::parse("{$appointmentDay} {$lunchEndStr}", $timezone) : null;
        $branchBreakStart = $branchBreakStartStr ? Carbon::parse("{$appointmentDay} {$branchBreakStartStr}", $timezone) : null;
        $branchBreakEnd = $branchBreakEndStr ? Carbon::parse("{$appointmentDay} {$branchBreakEndStr}", $timezone) : null;

        $slots = [];

        while ($slotStart->copy()->addMinutes($slotDurationMinutes)->lessThanOrEqualTo($dayEnd)) {
            $slotEnd = $slotStart->copy()->addMinutes($slotDurationMinutes);
            $timeCode = $slotStart->format('H:i:s');
            $startAtStr = $slotStart->format('Y-m-d H:i:s');
            $endAtStr = $slotEnd->format('Y-m-d H:i:s');
            $label = $slotStart->format('h:i A').' - '.$slotEnd->format('h:i A');

            // Check doctor lunch break overlap: [slotStart, slotEnd) overlaps [lunchStart, lunchEnd)
            if ($lunchStart && $lunchEnd && $slotStart->lessThan($lunchEnd) && $slotEnd->greaterThan($lunchStart)) {
                $slotStart->addMinutes($slotDurationMinutes);
                continue; // Do not offer lunch break as a bookable slot
            }

            // Check branch break overlap: [slotStart, slotEnd) overlaps [branchBreakStart, branchBreakEnd)
            $isBranchBreak = false;
            if ($branchBreakStart && $branchBreakEnd) {
                $isBranchBreak = ($slotStart->lessThan($branchBreakEnd) && $slotEnd->greaterThan($branchBreakStart));
            }
            if ($isBranchBreak) {
                $slotStart->addMinutes($slotDurationMinutes);
                continue; // Do not offer branch break as a bookable slot
            }

            // Check doctor appointment conflict: interval overlap [slotStart, slotEnd) with any active appointment for this doctor
            $hasDoctorConflict = false;
            foreach ($existingAppointments as $existing) {
                if ($existing->scheduled_start_at && $existing->scheduled_end_at) {
                    $exStartStr = $existing->scheduled_start_at instanceof \DateTimeInterface
                        ? $existing->scheduled_start_at->format('Y-m-d H:i:s')
                        : (string) $existing->scheduled_start_at;
                    $exEndStr = $existing->scheduled_end_at instanceof \DateTimeInterface
                        ? $existing->scheduled_end_at->format('Y-m-d H:i:s')
                        : (string) $existing->scheduled_end_at;

                    if ($startAtStr < $exEndStr && $endAtStr > $exStartStr) {
                        $hasDoctorConflict = true;
                        break;
                    }
                }
            }

            // Compute shared branch hourly capacity across every hour touched by [slotStart, slotEnd)
            $usedInBucket = 0;
            if ($capacityReport !== null) {
                $touchedHours = $capacityService->getHourlyIntervalsForRange($slotStart, $slotEnd, $timezone);
                foreach ($touchedHours as $interval) {
                    $bucketStats = $capacityReport['hours'][$interval['hour_key']] ?? null;
                    if ($bucketStats !== null) {
                        $usedInBucket = max($usedInBucket, (int) $bucketStats['used']);
                    }
                }
            }
            $remainingInBucket = max(0, $maxPerHour - $usedInBucket);
            $isBranchFull = $remainingInBucket <= 0;
            $isLeadTimeRestricted = $earliestAllowedLocal !== null
                && CarbonImmutable::parse($startAtStr, $timezone)->lessThan($earliestAllowedLocal);

            $conflictReason = null;
            if ($maxPerHour <= 1 && $hasDoctorConflict) {
                $conflictReason = 'booked';
            } elseif ($isBranchFull) {
                $conflictReason = 'branch_capacity_full';
            } elseif ($isLeadTimeRestricted) {
                $conflictReason = 'lead_time_restricted';
            }

            $slots[] = [
                'time' => $timeCode,
                'start_at' => $startAtStr,
                'end_at' => $endAtStr,
                'label' => $label,
                'hour_key' => $slotStart->format('H:00'),
                'duration_minutes' => $slotDurationMinutes,
                'capacity' => $maxPerHour,
                'used' => $usedInBucket,
                'remaining' => $remainingInBucket,
                'available' => $conflictReason === null,
                'conflict_reason' => $conflictReason,
            ];

            $slotStart->addMinutes($slotDurationMinutes);
        }

        return [
            'appointment_day' => $appointmentDay,
            'dentist_user_id' => $dentistUserId,
            'dentist_name' => $dentistName,
            'is_working_day' => true,
            'reason' => null,
            'branch_timezone' => $timezone,
            'slot_duration_minutes' => $slotDurationMinutes,
            'effective_hours' => [
                'start' => substr($effectiveStartStr, 0, 5),
                'end' => substr($effectiveEndStr, 0, 5),
            ],
            'branch_config' => $branchConfig,
                'hourly_capacity' => $capacityReport ? array_values($capacityReport['hours']) : [],
            'slots' => $slots,
        ];
    }

    /**
     * Evaluate date-only availability for rescheduling an existing fixed-slot appointment
     * across [rangeStartDay, rangeEndDay] preserving its original time and full duration.
     *
     * Uses two availability states only: 'available' and 'unavailable'. Zero PHI or capacity counts returned.
     *
     * @return array{
     *     branch_timezone: string,
     *     duration_minutes: int,
     *     min_date: string,
     *     max_date: string,
     *     dates: list<array{date: string, status: 'available'|'unavailable', is_current_date: bool}>
     * }
     */
    public function evaluateAppointmentRescheduleDates(
        Appointment $appointment,
        string $rangeStartDay,
        string $rangeEndDay
    ): array {
        $tenantId = (int) $appointment->tenant_id;
        $branchId = (int) $appointment->branch_id;
        $dentistUserId = (int) $appointment->dentist_user_id;
        $isOpenTime = $appointment->scheduling_type === 'open_time';

        $branch = $appointment->branch ?? Branch::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->find($branchId);

        $timezone = $branch?->getTimezone() ?? ($appointment->tenant?->timezone ?? 'Asia/Manila');
        $todayLocal = CarbonImmutable::now($timezone)->startOfDay();
        $nowLocal = CarbonImmutable::now($timezone);

        $horizonDays = $branch ? $branch->getMaxBookingHorizonDays() : 90;
        $maxBookableDay = $todayLocal->addDays($horizonDays);

        $origDayStr = $appointment->appointment_day instanceof \DateTimeInterface
            ? $appointment->appointment_day->format('Y-m-d')
            : substr((string) $appointment->appointment_day, 0, 10);

        $rawStart = $appointment->getRawOriginal('scheduled_start_at');
        $origStartStr = is_string($rawStart) && trim($rawStart) !== ''
            ? $rawStart
            : ($appointment->scheduled_start_at?->format('Y-m-d H:i:s') ?? "{$origDayStr} 09:00:00");
        $origStartTimeHis = CarbonImmutable::parse($origStartStr, $timezone)->format('H:i:s');

        $actualDuration = $isOpenTime
            ? 0
            : max(1, (int) ($appointment->getDurationMinutesResolved()
                ?? ($branch ? $branch->getDefaultAppointmentDurationMinutes() : 60)));

        $rangeStart = CarbonImmutable::parse($rangeStartDay, $timezone)->startOfDay();
        $rangeEnd = CarbonImmutable::parse($rangeEndDay, $timezone)->startOfDay();
        if ($rangeEnd->lessThan($rangeStart)) {
            $rangeEnd = $rangeStart;
        }
        // Guard against unbounded range queries
        if ($rangeStart->diffInDays($rangeEnd) > 45) {
            $rangeEnd = $rangeStart->addDays(45);
        }

        if (! $branch || $branch->status !== 'active') {
            return [
                'branch_timezone' => $timezone,
                'duration_minutes' => $actualDuration,
                'min_date' => $todayLocal->toDateString(),
                'max_date' => $maxBookableDay->toDateString(),
                'dates' => $this->buildAllUnavailableDates($rangeStart, $rangeEnd, $origDayStr),
            ];
        }

        $profile = null;
        if (! $isOpenTime) {
            $profile = DentistProfile::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('user_id', $dentistUserId)
                ->first();

            if (! $profile || ! $profile->isVerified()) {
                return [
                    'branch_timezone' => $timezone,
                    'duration_minutes' => $actualDuration,
                    'min_date' => $todayLocal->toDateString(),
                    'max_date' => $maxBookableDay->toDateString(),
                    'dates' => $this->buildAllUnavailableDates($rangeStart, $rangeEnd, $origDayStr),
                ];
            }

            $hasBranchMembership = BranchMembership::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('user_id', $dentistUserId)
                ->where('status', 'active')
                ->exists();

            if (! $hasBranchMembership) {
                return [
                    'branch_timezone' => $timezone,
                    'duration_minutes' => $actualDuration,
                    'min_date' => $todayLocal->toDateString(),
                    'max_date' => $maxBookableDay->toDateString(),
                    'dates' => $this->buildAllUnavailableDates($rangeStart, $rangeEnd, $origDayStr),
                ];
            }
        }

        $schedule = DentistSchedule::where('tenant_id', $tenantId)
            ->where('dentist_user_id', $dentistUserId)
            ->where(function ($q) use ($branchId) {
                $q->where('branch_id', $branchId)->orWhereNull('branch_id');
            })
            ->orderByRaw('branch_id IS NULL ASC')
            ->first();

        $capacityService = app(BranchCapacityService::class);
        $maxPerHour = $branch->getMaxAppointmentsPerHour();
        $minAdvanceMinutes = $branch->getMinAdvanceBookingMinutes();
        $earliestAllowedLocal = $minAdvanceMinutes > 0
            ? $nowLocal->addMinutes($minAdvanceMinutes)
            : $nowLocal;
        $leaveDates = ($profile && is_array($profile->leave_dates)) ? $profile->leave_dates : [];

        $queryWindowStart = $rangeStart->subDay()->format('Y-m-d H:i:s');
        $queryWindowEnd = $rangeEnd->addDays(2)->format('Y-m-d H:i:s');

        // Preload branch capacity-consuming appointments across the range (excluding self)
        $branchAppointments = $isOpenTime
            ? collect()
            : Appointment::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('id', '!=', (int) $appointment->id)
                ->consumesBranchCapacity()
                ->where('scheduled_start_at', '<', $queryWindowEnd)
                ->where('scheduled_end_at', '>', $queryWindowStart)
                ->get(['id', 'patient_id', 'dentist_user_id', 'scheduling_type', 'appointment_day', 'scheduled_start_at', 'scheduled_end_at']);

        // Preload dentist active appointments across ALL tenant branches (for cap <= 1 strict dentist check)
        $dentistAppointments = (! $isOpenTime && $maxPerHour <= 1)
            ? Appointment::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('dentist_user_id', $dentistUserId)
                ->where('id', '!=', (int) $appointment->id)
                ->openOrInFlight()
                ->where('scheduled_start_at', '<', $queryWindowEnd)
                ->where('scheduled_end_at', '>', $queryWindowStart)
                ->get(['id', 'scheduled_start_at', 'scheduled_end_at'])
            : collect();

        // Preload same-patient active days (excluding self)
        $patientDays = Appointment::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('patient_id', (int) $appointment->patient_id)
            ->where('id', '!=', (int) $appointment->id)
            ->openOrInFlight()
            ->whereBetween('appointment_day', [$rangeStart->toDateString(), $rangeEnd->toDateString()])
            ->pluck('appointment_day')
            ->map(fn ($d) => $d instanceof \DateTimeInterface ? $d->format('Y-m-d') : substr((string) $d, 0, 10))
            ->flip()
            ->all();

        // Preload same-normalized-name patients overlap candidates within this branch
        $sameNameAppointments = collect();
        $patient = $appointment->patient;
        if ($patient) {
            $normFirst = mb_strtolower(preg_replace('/\s+/', ' ', trim((string) $patient->first_name)) ?? '');
            $normLast = mb_strtolower(preg_replace('/\s+/', ' ', trim((string) $patient->last_name)) ?? '');
            if ($normFirst !== '' && $normLast !== '') {
                $sameNameIds = \App\Models\Patient::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('id', '!=', (int) $patient->id)
                    ->whereRaw('LOWER(TRIM(first_name)) = ?', [$normFirst])
                    ->whereRaw('LOWER(TRIM(last_name)) = ?', [$normLast])
                    ->pluck('id')
                    ->all();

                if ($sameNameIds !== []) {
                    $sameNameAppointments = Appointment::withoutGlobalScopes()
                        ->where('tenant_id', $tenantId)
                        ->where('branch_id', $branchId)
                        ->where('id', '!=', (int) $appointment->id)
                        ->whereIn('patient_id', $sameNameIds)
                        ->whereBetween('appointment_day', [$rangeStart->toDateString(), $rangeEnd->toDateString()])
                        ->openOrInFlight()
                        ->get(['id', 'scheduling_type', 'appointment_day', 'scheduled_start_at', 'scheduled_end_at']);
                }
            }
        }

        $dates = [];
        $cursor = $rangeStart;
        while ($cursor->lessThanOrEqualTo($rangeEnd)) {
            $dayStr = $cursor->toDateString();
            $isCurrentDate = ($dayStr === $origDayStr);
            $available = false;

            if ($isOpenTime) {
                if (! $isCurrentDate
                    && ! $cursor->lessThan($todayLocal)
                    && ! $cursor->greaterThan($maxBookableDay)
                    && ! isset($patientDays[$dayStr])
                ) {
                    $daySched = $branch->getDayScheduleForDate($dayStr);
                    $available = (bool) ($daySched['open'] ?? false);
                }
            } elseif (! $isCurrentDate
                && ! $cursor->lessThan($todayLocal)
                && ! $cursor->greaterThan($maxBookableDay)
                && ! $branch->isDateBlocked($dayStr)
                && ! in_array($dayStr, $leaveDates, true)
                && ! isset($patientDays[$dayStr])
            ) {
                $dayCode = strtolower($cursor->format('D'));
                $resolved = self::resolveEffectiveDaySchedule($branch, $schedule, $dayCode, $dayStr);

                if ($resolved['is_branch_open'] && $resolved['is_doctor_working']) {
                    $startDt = CarbonImmutable::parse("{$dayStr} {$origStartTimeHis}", $timezone);
                    $actualEndDt = $startDt->addMinutes($actualDuration);
                    $occupancyEndDt = $capacityService->resolveAppointmentOccupancyEnd($startDt, $actualDuration, $timezone);

                    $branchOpenDt = CarbonImmutable::parse("{$dayStr} {$resolved['branch_start']}", $timezone);
                    $branchCloseDt = CarbonImmutable::parse("{$dayStr} {$resolved['branch_end']}", $timezone);
                    $workStartDt = CarbonImmutable::parse("{$dayStr} {$resolved['dentist_start']}", $timezone);
                    $workEndDt = CarbonImmutable::parse("{$dayStr} {$resolved['dentist_end']}", $timezone);

                    $passesTiming = $startDt->greaterThan($nowLocal)
                        && ! $startDt->lessThan($earliestAllowedLocal)
                        && ! $startDt->lessThan($branchOpenDt)
                        && ! $actualEndDt->greaterThan($branchCloseDt)
                        && ! $startDt->lessThan($workStartDt)
                        && ! $actualEndDt->greaterThan($workEndDt);

                    if ($passesTiming && $resolved['branch_break_start'] && $resolved['branch_break_end']) {
                        $bStart = CarbonImmutable::parse("{$dayStr} {$resolved['branch_break_start']}", $timezone);
                        $bEnd = CarbonImmutable::parse("{$dayStr} {$resolved['branch_break_end']}", $timezone);
                        if ($startDt->lessThan($bEnd) && $actualEndDt->greaterThan($bStart)) {
                            $passesTiming = false;
                        }
                    }

                    if ($passesTiming && $resolved['lunch_start'] && $resolved['lunch_end']) {
                        $lStart = CarbonImmutable::parse("{$dayStr} {$resolved['lunch_start']}", $timezone);
                        $lEnd = CarbonImmutable::parse("{$dayStr} {$resolved['lunch_end']}", $timezone);
                        if ($startDt->lessThan($lEnd) && $actualEndDt->greaterThan($lStart)) {
                            $passesTiming = false;
                        }
                    }

                    $startStr = $startDt->format('Y-m-d H:i:s');
                    $actualEndStr = $actualEndDt->format('Y-m-d H:i:s');

                    // Same-name active overlap check
                    if ($passesTiming && $sameNameAppointments->isNotEmpty()) {
                        foreach ($sameNameAppointments as $sn) {
                            $snDay = $sn->appointment_day instanceof \DateTimeInterface
                                ? $sn->appointment_day->format('Y-m-d')
                                : substr((string) $sn->appointment_day, 0, 10);
                            if ($snDay !== $dayStr) {
                                continue;
                            }
                            if ($sn->scheduling_type === 'open_time') {
                                $passesTiming = false;
                                break;
                            }
                            $snStart = $sn->scheduled_start_at?->format('Y-m-d H:i:s');
                            $snEnd = $sn->scheduled_end_at?->format('Y-m-d H:i:s');
                            if ($snStart && $snEnd && $snStart < $actualEndStr && $snEnd > $startStr) {
                                $passesTiming = false;
                                break;
                            }
                        }
                    }

                    // Strict single-chair dentist overlap check (cap <= 1)
                    if ($passesTiming && $maxPerHour <= 1) {
                        foreach ($dentistAppointments as $da) {
                            $daStart = $da->scheduled_start_at?->format('Y-m-d H:i:s');
                            $daEnd = $da->scheduled_end_at?->format('Y-m-d H:i:s');
                            if ($daStart && $daEnd && $daStart < $actualEndStr && $daEnd > $startStr) {
                                $passesTiming = false;
                                break;
                            }
                        }
                    }

                    // Complete-interval branch hourly capacity check across EVERY intersected hour
                    if ($passesTiming) {
                        $intervals = $capacityService->getHourlyIntervalsForRange($startDt, $occupancyEndDt, $timezone);
                        $capacityOk = $intervals !== [];
                        foreach ($intervals as $bucket) {
                            $used = 0;
                            foreach ($branchAppointments as $ba) {
                                $baStart = $ba->scheduled_start_at?->format('Y-m-d H:i:s');
                                $baEnd = $ba->scheduled_end_at?->format('Y-m-d H:i:s');
                                if ($baStart && $baEnd && $baStart < $bucket['end_at'] && $baEnd > $bucket['start_at']) {
                                    $used++;
                                }
                            }
                            if ($used >= $maxPerHour) {
                                $capacityOk = false;
                                break;
                            }
                        }
                        $available = $capacityOk;
                    }
                }
            }

            $dates[] = [
                'date' => $dayStr,
                'status' => $available ? 'available' : 'unavailable',
                'is_current_date' => $isCurrentDate,
            ];

            $cursor = $cursor->addDay();
        }

        return [
            'branch_timezone' => $timezone,
            'duration_minutes' => $actualDuration,
            'min_date' => $todayLocal->toDateString(),
            'max_date' => $maxBookableDay->toDateString(),
            'dates' => $dates,
        ];
    }

    /**
     * Evaluate a specific target date for patient rescheduling:
     * 1. Checks whether the original appointment time fits for the full duration (default preserved).
     * 2. If original time is unavailable, returns a clear patient-facing reason and lists all valid
     *    alternative start times on that date (respecting dynamic operating hours, breaks, dentist schedule,
     *    duration, buffers, and capacity) so the patient can explicitly choose one.
     *
     * @return array{
     *     date: string,
     *     branch_timezone: string,
     *     original_time: string,
     *     original_time_label: string,
     *     duration_minutes: int,
     *     original_time_available: bool,
     *     reason_code: ?string,
     *     reason: ?string,
     *     operating_hours: ?array{open: bool, start: string, end: string, break_start: ?string, break_end: ?string},
     *     alternative_slots: array<int, array{time: string, label: string, end_time: string}>
     * }
     */
    public function evaluateDateRescheduleOptions(Appointment $appointment, string $targetDay): array
    {
        $tenantId = (int) $appointment->tenant_id;
        $branchId = (int) $appointment->branch_id;
        $dentistUserId = (int) $appointment->dentist_user_id;
        $isOpenTime = $appointment->scheduling_type === 'open_time';

        $branch = $appointment->branch ?? Branch::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->find($branchId);

        $timezone = $branch?->getTimezone() ?? ($appointment->tenant?->timezone ?? 'Asia/Manila');
        $origDayStr = $appointment->appointment_day instanceof \DateTimeInterface
            ? $appointment->appointment_day->format('Y-m-d')
            : substr((string) $appointment->appointment_day, 0, 10);

        if ($isOpenTime) {
            $origStartTimeHis = 'open_time';
            $actualDuration = 0;
            $origTimeLabel = 'Open Time — Visit Anytime';
        } else {
            $rawStart = $appointment->getRawOriginal('scheduled_start_at');
            $origStartStr = is_string($rawStart) && trim($rawStart) !== ''
                ? $rawStart
                : ($appointment->scheduled_start_at?->format('Y-m-d H:i:s') ?? "{$origDayStr} 09:00:00");
            $origStartTimeHis = CarbonImmutable::parse($origStartStr, $timezone)->format('H:i:s');
            $actualDuration = max(1, (int) ($appointment->getDurationMinutesResolved()
                ?? ($branch ? $branch->getDefaultAppointmentDurationMinutes() : 60)));
            $origStartParsed = CarbonImmutable::parse("{$targetDay} {$origStartTimeHis}", $timezone);
            $origTimeLabel = $origStartParsed->format('g:i A').' - '.$origStartParsed->addMinutes($actualDuration)->format('g:i A');
        }

        $baseResult = [
            'date' => $targetDay,
            'branch_timezone' => $timezone,
            'original_time' => $origStartTimeHis,
            'original_time_label' => $origTimeLabel,
            'duration_minutes' => $actualDuration,
            'original_time_available' => false,
            'reason_code' => null,
            'reason' => null,
            'operating_hours' => null,
            'alternative_slots' => [],
        ];

        $todayLocal = CarbonImmutable::now($timezone)->startOfDay();
        $nowLocal = CarbonImmutable::now($timezone);
        $horizonDays = $branch ? $branch->getMaxBookingHorizonDays() : 90;
        $maxBookableDay = $todayLocal->addDays($horizonDays);
        $targetCarbon = CarbonImmutable::parse($targetDay, $timezone)->startOfDay();

        if (! $branch || $branch->status !== 'active') {
            $baseResult['reason_code'] = 'BRANCH_NOT_FOUND';
            $baseResult['reason'] = 'This clinic branch is currently unavailable.';
            return $baseResult;
        }

        if ($targetDay === $origDayStr) {
            $baseResult['reason_code'] = 'SAME_DATE';
            $baseResult['reason'] = 'This is your current appointment date. Please select another date.';
            return $baseResult;
        }

        if ($targetCarbon->lessThan($todayLocal)) {
            $baseResult['reason_code'] = 'PAST_DATE';
            $baseResult['reason'] = 'Cannot reschedule to a past date.';
            return $baseResult;
        }

        if ($targetCarbon->greaterThan($maxBookableDay)) {
            $baseResult['reason_code'] = 'BEYOND_HORIZON';
            $baseResult['reason'] = "This date is beyond the clinic's {$horizonDays}-day booking window.";
            return $baseResult;
        }

        if ($branch->isDateBlocked($targetDay)) {
            $blockedReason = $branch->getBlockedDateReason($targetDay) ?? 'Clinic holiday or closed date';
            $baseResult['reason_code'] = 'BRANCH_BLOCKED_DATE';
            $baseResult['reason'] = "The clinic is closed on this date ({$blockedReason}). Please select another date.";
            return $baseResult;
        }

        $daySchedule = $branch->getDayScheduleForDate($targetDay);
        $baseResult['operating_hours'] = [
            'open' => (bool) $daySchedule['open'],
            'start' => (string) $daySchedule['start'],
            'end' => (string) $daySchedule['end'],
            'break_start' => $daySchedule['break_start'],
            'break_end' => $daySchedule['break_end'],
        ];

        if ($isOpenTime) {
            if (! $daySchedule['open']) {
                $baseResult['reason_code'] = 'BRANCH_CLOSED';
                $baseResult['reason'] = $daySchedule['reason']
                    ? "The clinic is closed on this date ({$daySchedule['reason']}). Please select another date."
                    : 'The clinic is closed on this day of the week. Please select another date.';

                return $baseResult;
            }

            $hasSamePatientDay = Appointment::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('patient_id', (int) $appointment->patient_id)
                ->where('id', '!=', (int) $appointment->id)
                ->where('appointment_day', $targetDay)
                ->openOrInFlight()
                ->exists();

            if ($hasSamePatientDay) {
                $baseResult['reason_code'] = 'PATIENT_ALREADY_BOOKED';
                $baseResult['reason'] = 'You already have another active appointment scheduled on this date.';

                return $baseResult;
            }

            $baseResult['original_time_available'] = true;

            return $baseResult;
        }

        $dayCode = strtolower($targetCarbon->format('D'));
        $schedule = DentistSchedule::where('tenant_id', $tenantId)
            ->where('dentist_user_id', $dentistUserId)
            ->where(function ($q) use ($branchId) {
                $q->where('branch_id', $branchId)->orWhereNull('branch_id');
            })
            ->orderByRaw('branch_id IS NULL ASC')
            ->first();

        $resolved = self::resolveEffectiveDaySchedule($branch, $schedule, $dayCode, $targetDay);
        if (! $resolved['is_branch_open']) {
            $baseResult['reason_code'] = 'BRANCH_CLOSED';
            $baseResult['reason'] = $daySchedule['reason']
                ? "The clinic is closed on this date ({$daySchedule['reason']}). Please select another date."
                : 'The clinic is closed on this day of the week. Please select another date.';
            return $baseResult;
        }

        $profile = DentistProfile::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('user_id', $dentistUserId)
            ->first();
        $leaveDates = ($profile && is_array($profile->leave_dates)) ? $profile->leave_dates : [];

        if (! $profile || ! $profile->isVerified() || in_array($targetDay, $leaveDates, true) || ! $resolved['is_doctor_working']) {
            $baseResult['reason_code'] = 'DENTIST_UNAVAILABLE';
            $baseResult['reason'] = 'Your attending dentist is not available on this date. Please select another date.';
            return $baseResult;
        }

        $hasSamePatientDay = Appointment::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('patient_id', (int) $appointment->patient_id)
            ->where('id', '!=', (int) $appointment->id)
            ->where('appointment_day', $targetDay)
            ->openOrInFlight()
            ->exists();

        if ($hasSamePatientDay) {
            $baseResult['reason_code'] = 'PATIENT_ALREADY_BOOKED';
            $baseResult['reason'] = 'You already have another active appointment scheduled on this date.';
            return $baseResult;
        }

        $capacityService = app(BranchCapacityService::class);
        $maxPerHour = $branch->getMaxAppointmentsPerHour();
        $minAdvanceMinutes = $branch->getMinAdvanceBookingMinutes();
        $earliestAllowedLocal = $minAdvanceMinutes > 0 ? $nowLocal->addMinutes($minAdvanceMinutes) : $nowLocal;

        $origEval = $this->checkCandidateSlotAvailability(
            $appointment,
            $branch,
            $resolved,
            $capacityService,
            $targetDay,
            $origStartTimeHis,
            $actualDuration,
            $timezone,
            $nowLocal,
            $earliestAllowedLocal,
            $maxPerHour
        );

        if ($origEval['available']) {
            $baseResult['original_time_available'] = true;
            return $baseResult;
        }

        $baseResult['reason_code'] = $origEval['reason_code'];
        $baseResult['reason'] = $origEval['reason'];

        $stepMinutes = $branch->getBookingIntervalMinutes();
        $effStart = CarbonImmutable::parse("{$targetDay} {$resolved['effective_start']}", $timezone);
        $effEnd = CarbonImmutable::parse("{$targetDay} {$resolved['effective_end']}", $timezone);
        $alternatives = [];
        $cursor = $effStart;

        while ($cursor->addMinutes($actualDuration)->lessThanOrEqualTo($effEnd)) {
            $candHis = $cursor->format('H:i:s');
            if ($candHis !== $origStartTimeHis) {
                $check = $this->checkCandidateSlotAvailability(
                    $appointment,
                    $branch,
                    $resolved,
                    $capacityService,
                    $targetDay,
                    $candHis,
                    $actualDuration,
                    $timezone,
                    $nowLocal,
                    $earliestAllowedLocal,
                    $maxPerHour
                );
                if ($check['available']) {
                    $candEnd = $cursor->addMinutes($actualDuration);
                    $alternatives[] = [
                        'time' => $candHis,
                        'label' => $cursor->format('g:i A').' - '.$candEnd->format('g:i A'),
                        'end_time' => $candEnd->format('H:i:s'),
                    ];
                }
            }
            $cursor = $cursor->addMinutes($stepMinutes);
        }

        $baseResult['alternative_slots'] = $alternatives;
        return $baseResult;
    }

    /**
     * @param  array<string, mixed>  $resolved
     * @return array{available: bool, reason_code: ?string, reason: ?string}
     */
    private function checkCandidateSlotAvailability(
        Appointment $appointment,
        Branch $branch,
        array $resolved,
        BranchCapacityService $capacityService,
        string $dayStr,
        string $slotHis,
        int $durationMinutes,
        string $timezone,
        CarbonImmutable $nowLocal,
        CarbonImmutable $earliestAllowedLocal,
        int $maxPerHour
    ): array {
        $startDt = CarbonImmutable::parse("{$dayStr} {$slotHis}", $timezone);
        $actualEndDt = $startDt->addMinutes($durationMinutes);
        $occupancyEndDt = $capacityService->resolveAppointmentOccupancyEnd($startDt, $durationMinutes, $timezone);
        $origTimeShort = $startDt->format('g:i A');

        if ($startDt->lessThanOrEqualTo($nowLocal) || $startDt->lessThan($earliestAllowedLocal)) {
            return [
                'available' => false,
                'reason_code' => 'PAST_OR_LEAD_TIME',
                'reason' => "Your original appointment time ({$origTimeShort}) does not meet the clinic's advance booking window on this date.",
            ];
        }

        $branchOpenDt = CarbonImmutable::parse("{$dayStr} {$resolved['branch_start']}", $timezone);
        $branchCloseDt = CarbonImmutable::parse("{$dayStr} {$resolved['branch_end']}", $timezone);
        if ($startDt->lessThan($branchOpenDt) || $actualEndDt->greaterThan($branchCloseDt)) {
            return [
                'available' => false,
                'reason_code' => 'OUTSIDE_BRANCH_OPERATING_HOURS',
                'reason' => "Your original appointment time ({$origTimeShort}) is outside clinic operating hours (".substr((string) $resolved['branch_start'], 0, 5).' - '.substr((string) $resolved['branch_end'], 0, 5).') on this date.',
            ];
        }

        $workStartDt = CarbonImmutable::parse("{$dayStr} {$resolved['dentist_start']}", $timezone);
        $workEndDt = CarbonImmutable::parse("{$dayStr} {$resolved['dentist_end']}", $timezone);
        if ($startDt->lessThan($workStartDt) || $actualEndDt->greaterThan($workEndDt)) {
            return [
                'available' => false,
                'reason_code' => 'OUTSIDE_DENTIST_HOURS',
                'reason' => "Your original appointment time ({$origTimeShort}) is outside your attending dentist's hours on this date.",
            ];
        }

        if (! empty($resolved['branch_break_start']) && ! empty($resolved['branch_break_end'])) {
            $bStart = CarbonImmutable::parse("{$dayStr} {$resolved['branch_break_start']}", $timezone);
            $bEnd = CarbonImmutable::parse("{$dayStr} {$resolved['branch_break_end']}", $timezone);
            if ($startDt->lessThan($bEnd) && $actualEndDt->greaterThan($bStart)) {
                return [
                    'available' => false,
                    'reason_code' => 'IN_BRANCH_BREAK',
                    'reason' => "Your original appointment time ({$origTimeShort}) falls during a scheduled clinic break on this date.",
                ];
            }
        }

        if (! empty($resolved['lunch_start']) && ! empty($resolved['lunch_end'])) {
            $lStart = CarbonImmutable::parse("{$dayStr} {$resolved['lunch_start']}", $timezone);
            $lEnd = CarbonImmutable::parse("{$dayStr} {$resolved['lunch_end']}", $timezone);
            if ($startDt->lessThan($lEnd) && $actualEndDt->greaterThan($lStart)) {
                return [
                    'available' => false,
                    'reason_code' => 'IN_DENTIST_LUNCH',
                    'reason' => "Your original appointment time ({$origTimeShort}) falls during the dentist's break on this date.",
                ];
            }
        }

        $startStr = $startDt->format('Y-m-d H:i:s');
        $actualEndStr = $actualEndDt->format('Y-m-d H:i:s');
        $tenantId = (int) $appointment->tenant_id;
        $branchId = (int) $appointment->branch_id;
        $dentistUserId = (int) $appointment->dentist_user_id;

        if ($maxPerHour <= 1) {
            $dentistConflict = Appointment::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('dentist_user_id', $dentistUserId)
                ->where('id', '!=', (int) $appointment->id)
                ->openOrInFlight()
                ->where('scheduled_start_at', '<', $actualEndStr)
                ->where('scheduled_end_at', '>', $startStr)
                ->exists();
            if ($dentistConflict) {
                return [
                    'available' => false,
                    'reason_code' => 'DENTIST_CONFLICT',
                    'reason' => "Your original appointment time ({$origTimeShort}) is already booked on this date.",
                ];
            }
        }

        $intervals = $capacityService->getHourlyIntervalsForRange($startDt, $occupancyEndDt, $timezone);
        foreach ($intervals as $bucket) {
            $used = Appointment::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('id', '!=', (int) $appointment->id)
                ->consumesBranchCapacity()
                ->where('scheduled_start_at', '<', $bucket['end_at'])
                ->where('scheduled_end_at', '>', $bucket['start_at'])
                ->count();
            if ($used >= $maxPerHour) {
                return [
                    'available' => false,
                    'reason_code' => 'BRANCH_CAPACITY_FULL',
                    'reason' => "Your original appointment time ({$origTimeShort}) is fully booked on this date.",
                ];
            }
        }

        return ['available' => true, 'reason_code' => null, 'reason' => null];
    }

    /**
     * @return list<array{date: string, status: 'unavailable', is_current_date: bool}>
     */
    private function buildAllUnavailableDates(CarbonImmutable $start, CarbonImmutable $end, string $origDayStr): array
    {
        $dates = [];
        $cursor = $start;
        while ($cursor->lessThanOrEqualTo($end)) {
            $d = $cursor->toDateString();
            $dates[] = [
                'date' => $d,
                'status' => 'unavailable',
                'is_current_date' => $d === $origDayStr,
            ];
            $cursor = $cursor->addDay();
        }

        return $dates;
    }
}
