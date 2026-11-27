<?php

namespace Tests\Unit\Appointment;

use App\Domains\Appointment\Services\DentistAvailabilityService;
use App\Models\Branch;
use App\Models\DentistSchedule;
use PHPUnit\Framework\TestCase;

class DentistAvailabilityScheduleResolutionTest extends TestCase
{
    private function makeBranch(array|string $operatingHours): Branch
    {
        $branch = new Branch;
        $branch->timezone = 'Asia/Manila';
        $branch->operating_hours = $operatingHours;

        return $branch;
    }

    private function makeWeeklyHours(bool $open = true, ?string $start = '10:00', ?string $end = '18:00'): array
    {
        $days = [];
        foreach (['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as $day) {
            $days[$day] = [
                'open' => $day === 'sun' ? false : $open,
                'start' => $day === 'sun' ? null : $start,
                'end' => $day === 'sun' ? null : $end,
            ];
        }

        return $days;
    }

    public function test_doctor_without_custom_schedule_inherits_branch_10_to_18_hours(): void
    {
        $branch = $this->makeBranch($this->makeWeeklyHours(true, '10:00', '18:00'));

        $resolved = DentistAvailabilityService::resolveEffectiveDaySchedule($branch, null, 'mon');

        $this->assertTrue($resolved['is_branch_open']);
        $this->assertTrue($resolved['is_working_day']);
        $this->assertNull($resolved['reason']);
        $this->assertSame('10:00:00', $resolved['effective_start']);
        $this->assertSame('18:00:00', $resolved['effective_end']);
        $this->assertNull($resolved['lunch_start']);
        $this->assertNull($resolved['lunch_end']);
    }

    public function test_doctor_without_custom_schedule_inherits_branch_08_to_17_hours(): void
    {
        $branch = $this->makeBranch($this->makeWeeklyHours(true, '08:00', '17:00'));

        $resolved = DentistAvailabilityService::resolveEffectiveDaySchedule($branch, null, 'tue');

        $this->assertTrue($resolved['is_branch_open']);
        $this->assertTrue($resolved['is_working_day']);
        $this->assertSame('08:00:00', $resolved['effective_start']);
        $this->assertSame('17:00:00', $resolved['effective_end']);
    }

    public function test_closed_branch_day_blocks_even_when_doctor_custom_schedule_is_open(): void
    {
        $hours = $this->makeWeeklyHours(true, '10:00', '18:00');
        $hours['wed'] = ['open' => false, 'start' => null, 'end' => null];
        $branch = $this->makeBranch($hours);

        $schedule = new DentistSchedule;
        $schedule->wed_working = true;
        $schedule->wed_start = '10:00:00';
        $schedule->wed_end = '18:00:00';
        $schedule->slot_duration_minutes = 60;

        $resolved = DentistAvailabilityService::resolveEffectiveDaySchedule($branch, $schedule, 'wed');

        $this->assertFalse($resolved['is_branch_open']);
        $this->assertFalse($resolved['is_working_day']);
        $this->assertSame('branch_closed', $resolved['reason']);
    }

    public function test_doctor_off_duty_day_is_blocked_even_when_branch_is_open(): void
    {
        $branch = $this->makeBranch($this->makeWeeklyHours(true, '10:00', '18:00'));

        $schedule = new DentistSchedule;
        $schedule->thu_working = false;
        $schedule->thu_start = '10:00:00';
        $schedule->thu_end = '18:00:00';
        $schedule->slot_duration_minutes = 60;

        $resolved = DentistAvailabilityService::resolveEffectiveDaySchedule($branch, $schedule, 'thu');

        $this->assertTrue($resolved['is_branch_open']);
        $this->assertFalse($resolved['is_doctor_working']);
        $this->assertFalse($resolved['is_working_day']);
        $this->assertSame('off_duty', $resolved['reason']);
    }

    public function test_effective_hours_intersect_branch_operating_hours_and_doctor_hours(): void
    {
        $branch = $this->makeBranch($this->makeWeeklyHours(true, '10:00', '18:00'));

        $schedule = new DentistSchedule;
        $schedule->fri_working = true;
        $schedule->fri_start = '08:00:00';
        $schedule->fri_end = '16:00:00';
        $schedule->slot_duration_minutes = 60;

        $resolved = DentistAvailabilityService::resolveEffectiveDaySchedule($branch, $schedule, 'fri');

        $this->assertTrue($resolved['is_working_day']);
        $this->assertSame('10:00:00', $resolved['effective_start']);
        $this->assertSame('16:00:00', $resolved['effective_end']);
    }

    public function test_non_overlapping_doctor_hours_report_outside_branch_hours(): void
    {
        $branch = $this->makeBranch($this->makeWeeklyHours(true, '10:00', '18:00'));

        $schedule = new DentistSchedule;
        $schedule->mon_working = true;
        $schedule->mon_start = '06:00:00';
        $schedule->mon_end = '09:00:00';
        $schedule->slot_duration_minutes = 60;

        $resolved = DentistAvailabilityService::resolveEffectiveDaySchedule($branch, $schedule, 'mon');

        $this->assertFalse($resolved['is_working_day']);
        $this->assertSame('outside_branch_hours', $resolved['reason']);
    }

    public function test_legacy_string_operating_hours_are_parsed_into_structured_hours(): void
    {
        $branch = new Branch;
        $branch->timezone = 'Asia/Manila';
        $branch->setRawAttributes(['operating_hours' => 'Mon–Fri • 10:00 AM – 7:00 PM']);

        $structured = $branch->getStructuredOperatingHours();

        $this->assertTrue($structured['mon']['open']);
        $this->assertSame('10:00', $structured['mon']['start']);
        $this->assertSame('19:00', $structured['mon']['end']);
        $this->assertFalse($structured['sat']['open']);
        $this->assertFalse($structured['sun']['open']);
    }
}
