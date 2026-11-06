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
    /**
     * Compute available 1-hour appointment slots for a dentist at a branch on a given date.
     *
     * @return array{
     *     appointment_day: string,
     *     dentist_user_id: int,
     *     dentist_name: string,
     *     is_working_day: bool,
     *     reason: ?string,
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

        $profile = DentistProfile::where('tenant_id', $tenantId)
            ->where('user_id', $dentistUserId)
            ->first();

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

        $dentistName = trim("Dr. {$dentist->first_name} {$dentist->last_name}");

        // Check if date is in the past
        if ($dayDate->lessThan($today)) {
            return [
                'appointment_day' => $appointmentDay,
                'dentist_user_id' => $dentistUserId,
                'dentist_name' => $dentistName,
                'is_working_day' => false,
                'reason' => 'past_date',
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
                'slots' => [],
            ];
        }

        // 4. Resolve dentist schedule (custom or default Mon-Sat 09:00-17:00, lunch 12:00-13:00, Sun off)
        $schedule = DentistSchedule::where('tenant_id', $tenantId)
            ->where('dentist_user_id', $dentistUserId)
            ->where(function ($q) use ($branchId) {
                $q->where('branch_id', $branchId)->orWhereNull('branch_id');
            })
            ->orderByRaw('branch_id IS NULL ASC')
            ->first();

        $dayCode = strtolower($dayDate->format('D')); // 'mon', 'tue', etc.

        $isWorking = $schedule
            ? $schedule->isWorkingDay($dayCode)
            : ($dayCode !== 'sun');

        if (! $isWorking) {
            return [
                'appointment_day' => $appointmentDay,
                'dentist_user_id' => $dentistUserId,
                'dentist_name' => $dentistName,
                'is_working_day' => false,
                'reason' => 'off_duty',
                'slots' => [],
            ];
        }

        $startTimeStr = $schedule ? $schedule->getDayStart($dayCode) : '09:00:00';
        $endTimeStr = $schedule ? $schedule->getDayEnd($dayCode) : '17:00:00';
        $lunchStartStr = $schedule ? (string) $schedule->lunch_start : '12:00:00';
        $lunchEndStr = $schedule ? (string) $schedule->lunch_end : '13:00:00';
        $slotDurationMinutes = $schedule ? $schedule->slot_duration_minutes : 60;

        // 5. Query existing active appointments for interval conflict evaluation
        $existingAppointmentsQuery = Appointment::where('tenant_id', $tenantId)
            ->where('dentist_user_id', $dentistUserId)
            ->whereDate('appointment_day', $appointmentDay)
            ->active();

        if ($excludeAppointmentId !== null && $excludeAppointmentId > 0) {
            $existingAppointmentsQuery->where('id', '!=', $excludeAppointmentId);
        }

        $existingAppointments = $existingAppointmentsQuery->get(['id', 'scheduled_start_at', 'scheduled_end_at']);

        // 6. Generate fixed slots
        $slotStart = Carbon::parse("{$appointmentDay} {$startTimeStr}", $timezone);
        $dayEnd = Carbon::parse("{$appointmentDay} {$endTimeStr}", $timezone);
        $lunchStart = Carbon::parse("{$appointmentDay} {$lunchStartStr}", $timezone);
        $lunchEnd = Carbon::parse("{$appointmentDay} {$lunchEndStr}", $timezone);

        $slots = [];

        while ($slotStart->copy()->addMinutes($slotDurationMinutes)->lessThanOrEqualTo($dayEnd)) {
            $slotEnd = $slotStart->copy()->addMinutes($slotDurationMinutes);
            $timeCode = $slotStart->format('H:i:s');
            $startAtStr = $slotStart->format('Y-m-d H:i:s');
            $endAtStr = $slotEnd->format('Y-m-d H:i:s');
            $label = $slotStart->format('h:i A').' - '.$slotEnd->format('h:i A');

            // Check lunch break overlap: [slotStart, slotEnd) overlaps [lunchStart, lunchEnd)
            $isLunchBreak = ($slotStart->lessThan($lunchEnd) && $slotEnd->greaterThan($lunchStart));

            if ($isLunchBreak) {
                $slotStart->addMinutes($slotDurationMinutes);

                continue; // Do not offer lunch break as a bookable slot
            }

            // Check appointment conflict: interval overlap [slotStart, slotEnd) with any active appointment
            $hasConflict = false;
            foreach ($existingAppointments as $existing) {
                if ($existing->scheduled_start_at && $existing->scheduled_end_at) {
                    $exStartStr = $existing->scheduled_start_at instanceof \DateTimeInterface
                        ? $existing->scheduled_start_at->format('Y-m-d H:i:s')
                        : (string) $existing->scheduled_start_at;
                    $exEndStr = $existing->scheduled_end_at instanceof \DateTimeInterface
                        ? $existing->scheduled_end_at->format('Y-m-d H:i:s')
                        : (string) $existing->scheduled_end_at;

                    if ($startAtStr < $exEndStr && $endAtStr > $exStartStr) {
                        $hasConflict = true;
                        break;
                    }
                }
            }

            $slots[] = [
                'time' => $timeCode,
                'start_at' => $startAtStr,
                'end_at' => $endAtStr,
                'label' => $label,
                'available' => ! $hasConflict,
                'conflict_reason' => $hasConflict ? 'booked' : null,
            ];

            $slotStart->addMinutes($slotDurationMinutes);
        }

        return [
            'appointment_day' => $appointmentDay,
            'dentist_user_id' => $dentistUserId,
            'dentist_name' => $dentistName,
            'is_working_day' => true,
            'reason' => null,
            'slots' => $slots,
        ];
    }
}
