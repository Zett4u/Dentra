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
    public static function resolveEffectiveDaySchedule(?Branch $branch, ?DentistSchedule $schedule, string $dayCode): array
    {
        $day = strtolower(substr($dayCode, 0, 3));
        $branchHours = $branch?->getDaySchedule($day);
        $isBranchOpen = $branch ? $branch->isDayOpen($day) : ($day !== 'sun');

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

        $tenant = \App\Models\Tenant::withoutGlobalScopes()->find($tenantId);
        $branch = Branch::where('tenant_id', $tenantId)->where('id', $branchId)->first();
        $effectiveMode = ($branch?->operations_mode && $branch->operations_mode !== 'inherited')
            ? $branch->operations_mode
            : ($tenant?->operations_mode ?? 'team_based');
        $isSoloPractice = ($effectiveMode === 'solo_practice');

        $profile = DentistProfile::where('tenant_id', $tenantId)
            ->where('user_id', $dentistUserId)
            ->first();

        if ($isSoloPractice && (! $profile || ! $profile->isVerified())) {
            $tenantMembership = $dentist->getActiveTenantMembership($tenantId);
            if ($tenantMembership && in_array($tenantMembership->role, ['org_owner', 'admin', 'branch_admin', 'doctor'], true)) {
                $profile = DentistProfile::ensureSoloPracticeProfile($tenantId, $dentistUserId, $branchId);
            }
        }

        if (! $profile || ! $profile->isVerified()) {
            throw new DomainException('DENTIST_NOT_VERIFIED');
        }

        // 2. Verify branch membership
        $branchMembership = BranchMembership::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('user_id', $dentistUserId)
            ->where('status', 'active')
            ->first();

        if (! $branchMembership) {
            throw new DomainException('DENTIST_NOT_ASSIGNED_TO_BRANCH');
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
        $leaveDates = is_array($profile->leave_dates) ? $profile->leave_dates : [];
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

        $resolved = self::resolveEffectiveDaySchedule($branch, $schedule, $dayCode);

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
        $earliestAllowedLocal = $minAdvanceMinutes > 0
            ? CarbonImmutable::now($timezone)->addMinutes($minAdvanceMinutes)
            : null;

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
}
