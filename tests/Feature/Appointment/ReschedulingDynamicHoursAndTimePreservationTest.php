<?php

namespace Tests\Feature\Appointment;

use App\Domains\Appointment\Actions\ReviewPatientRescheduleRequestAction;
use App\Domains\Appointment\Services\AppointmentTokenService;
use App\Models\Appointment;
use App\Models\AppointmentRescheduleRequest;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\Tenant;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Notification;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class ReschedulingDynamicHoursAndTimePreservationTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Notification::fake();
    }

    private function seedClinic(string $slug, array $operatingHours, array $blockedDates = []): array
    {
        $tenant = Tenant::create([
            'name' => "Clinic {$slug}",
            'slug' => $slug,
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'subscription_status' => 'active',
        ]);

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Main Branch',
            'slug' => "{$slug}-main",
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'operating_hours' => $operatingHours,
            'blocked_dates' => $blockedDates,
            'max_appointments_per_hour' => 1,
            'default_appointment_duration_minutes' => 60,
            'booking_interval_minutes' => 60,
            'min_advance_booking_minutes' => 0,
            'max_booking_horizon_days' => 90,
        ]);

        $owner = User::factory()->create(['first_name' => 'Owner', 'last_name' => $slug, 'role' => 'admin']);
        $owner->tenants()->attach($tenant->id, ['role' => 'admin', 'status' => 'active', 'joined_at' => now()]);
        BranchMembership::create(['tenant_id' => $tenant->id, 'branch_id' => $branch->id, 'user_id' => $owner->id, 'role' => 'staff', 'status' => 'active']);

        $dentist = User::factory()->create(['first_name' => 'Dr', 'last_name' => $slug, 'role' => 'doctor']);
        $dentist->tenants()->attach($tenant->id, ['role' => 'doctor', 'status' => 'active', 'joined_at' => now()]);
        BranchMembership::create(['tenant_id' => $tenant->id, 'branch_id' => $branch->id, 'user_id' => $dentist->id, 'role' => 'doctor', 'status' => 'active']);
        $profile = DentistProfile::create([
            'tenant_id' => $tenant->id,
            'user_id' => $dentist->id,
            'license_number' => 'PRC-'.strtoupper($slug),
            'specialization' => 'General Dentistry',
        ]);
        $profile->verify($owner);

        $patient = Patient::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'chart_number' => 'CHT-'.strtoupper($slug),
            'first_name' => 'Maria',
            'last_name' => 'Santos',
            'status' => 'active',
        ]);

        return compact('tenant', 'branch', 'owner', 'dentist', 'patient');
    }

    public function test_dynamic_operating_hours_preserve_original_time_or_offer_valid_alternatives(): void
    {
        $mon = CarbonImmutable::now('Asia/Manila')->next(CarbonImmutable::MONDAY);
        $fri = $mon->next(CarbonImmutable::FRIDAY);
        $nextMon = $mon->addWeek();
        $holiday = $mon->addDays(2); // Wednesday

        $hours = [
            'mon' => ['open' => true, 'start' => '08:00', 'end' => '17:00', 'break_start' => '12:00', 'break_end' => '13:00'],
            'tue' => ['open' => true, 'start' => '08:00', 'end' => '17:00', 'break_start' => null, 'break_end' => null],
            'wed' => ['open' => true, 'start' => '08:00', 'end' => '17:00', 'break_start' => null, 'break_end' => null],
            'thu' => ['open' => true, 'start' => '08:00', 'end' => '17:00', 'break_start' => null, 'break_end' => null],
            'fri' => ['open' => true, 'start' => '10:00', 'end' => '16:00', 'break_start' => null, 'break_end' => null],
            'sat' => ['open' => true, 'start' => '09:00', 'end' => '12:00', 'break_start' => null, 'break_end' => null],
            'sun' => ['open' => false, 'start' => '09:00', 'end' => '18:00', 'break_start' => null, 'break_end' => null],
            'date_overrides' => [
                $nextMon->format('Y-m-d') => ['open' => true, 'start' => '09:00', 'end' => '18:00', 'reason' => 'Extended Monday'],
            ],
        ];

        $clinic = $this->seedClinic('dyn-hours', $hours, [
            ['date' => $holiday->format('Y-m-d'), 'reason' => 'National Holiday'],
        ]);

        // Original appointment on Monday at 09:00 AM (60 mins)
        $appt = Appointment::create([
            'tenant_id' => $clinic['tenant']->id,
            'branch_id' => $clinic['branch']->id,
            'patient_id' => $clinic['patient']->id,
            'dentist_user_id' => $clinic['dentist']->id,
            'appointment_day' => $mon->format('Y-m-d'),
            'scheduled_start_at' => $mon->format('Y-m-d').' 09:00:00',
            'scheduled_end_at' => $mon->format('Y-m-d').' 10:00:00',
            'duration_minutes' => 60,
            'status' => 'confirmed',
            'scheduling_type' => 'fixed_one_hour',
            'revision' => 1,
        ]);

        $tokenService = app(AppointmentTokenService::class);
        $tokenData = $tokenService->createRescheduleToken($appt, $clinic['owner']->id);
        $rawToken = $tokenData['raw_token'];

        // 1. Holiday is closed with clear explanation and zero alternative slots
        $this->getJson("/reschedule-appointment/date-options?token={$rawToken}&date={$holiday->format('Y-m-d')}")
            ->assertStatus(200)
            ->assertJsonPath('original_time_available', false)
            ->assertJsonPath('reason_code', 'BRANCH_BLOCKED_DATE')
            ->assertJsonCount(0, 'alternative_slots');

        // 2. Friday opens at 10:00 -> 09:00 is unavailable, alternatives start at 10:00:00
        $friRes = $this->getJson("/reschedule-appointment/date-options?token={$rawToken}&date={$fri->format('Y-m-d')}")
            ->assertStatus(200)
            ->assertJsonPath('original_time_available', false)
            ->assertJsonPath('reason_code', 'OUTSIDE_BRANCH_OPERATING_HOURS');
        $altTimes = collect($friRes->json('alternative_slots'))->pluck('time')->all();
        $this->assertContains('10:00:00', $altTimes);
        $this->assertNotContains('09:00:00', $altTimes);

        // 2b. Appointment crossing closing time (Friday closes at 16:00 -> 15:30:00 for 60 mins rejected)
        $this->postJson('/reschedule-appointment', [
            'token' => $rawToken,
            'requested_day' => $fri->format('Y-m-d'),
            'alternative_slot' => '15:30:00',
            'expected_revision' => 1,
        ])->assertStatus(409);

        // 3. Date-only submit on Friday (forcing 09:00) is rejected without mutating original appointment
        $this->postJson('/reschedule-appointment', [
            'token' => $rawToken,
            'requested_day' => $fri->format('Y-m-d'),
            'expected_revision' => 1,
        ])->assertStatus(409);

        // 4. Next Monday (date override 09:00-18:00) preserves 09:00 AM by default
        $this->getJson("/reschedule-appointment/date-options?token={$rawToken}&date={$nextMon->format('Y-m-d')}")
            ->assertStatus(200)
            ->assertJsonPath('original_time_available', true);

        // 5. Explicit alternative slot selection on Friday (10:00:00) succeeds and updates only upon approval
        $submitRes = $this->postJson('/reschedule-appointment', [
            'token' => $rawToken,
            'requested_day' => $fri->format('Y-m-d'),
            'alternative_slot' => '10:00:00',
            'expected_revision' => 1,
        ])->assertStatus(200);

        $reqId = (int) $submitRes->json('request.id');
        $req = AppointmentRescheduleRequest::withoutGlobalScopes()->findOrFail($reqId);
        $this->assertTrue((bool) $req->time_changed);
        $this->assertSame($fri->format('Y-m-d').' 10:00:00', $req->getRawOriginal('requested_start_at'));
        $this->assertSame($mon->format('Y-m-d'), Appointment::withoutGlobalScopes()->find($appt->id)->appointment_day->format('Y-m-d'));

        // 6. Staff approval updates appointment to Friday 10:00:00 - 11:00:00
        $review = app(ReviewPatientRescheduleRequestAction::class);
        $tenantCtx = new \App\Context\TenantContext(
            tenantId: $clinic['tenant']->id,
            tenantSlug: $clinic['tenant']->slug,
            tenantName: $clinic['tenant']->name,
            status: 'active',
            userId: $clinic['owner']->id,
            role: 'admin',
            timezone: 'Asia/Manila',
            currency: 'PHP',
            tenant: $clinic['tenant']
        );
        $branchCtx = new \App\Context\BranchContext(
            branchId: $clinic['branch']->id,
            tenantId: $clinic['tenant']->id,
            branchName: $clinic['branch']->name,
            status: 'active',
            userId: $clinic['owner']->id,
            role: 'staff',
            branch: $clinic['branch']
        );

        \App\Context\TenantContext::set($tenantCtx);
        \App\Context\BranchContext::set($branchCtx);
        $approved = $review->approve($reqId, $clinic['owner'], $tenantCtx, $branchCtx);
        \App\Context\BranchContext::clear();
        \App\Context\TenantContext::clear();
        $this->assertSame($fri->format('Y-m-d'), $approved['appointment']->appointment_day->format('Y-m-d'));
        $this->assertSame($fri->format('Y-m-d').' 10:00:00', $approved['appointment']->getRawOriginal('scheduled_start_at'));
    }

    public function test_cross_tenant_reschedule_approval_and_approval_after_availability_change_fail_closed(): void
    {
        $mon = CarbonImmutable::now('Asia/Manila')->next(CarbonImmutable::MONDAY);
        $tue = $mon->addDay();
        $hours = \App\Models\Branch::getDefaultOperatingHours();

        $clinicA = $this->seedClinic('tenant-a-058', $hours);
        $clinicB = $this->seedClinic('tenant-b-058', $hours);

        $apptA = Appointment::create([
            'tenant_id' => $clinicA['tenant']->id,
            'branch_id' => $clinicA['branch']->id,
            'patient_id' => $clinicA['patient']->id,
            'dentist_user_id' => $clinicA['dentist']->id,
            'appointment_day' => $mon->format('Y-m-d'),
            'scheduled_start_at' => $mon->format('Y-m-d').' 10:00:00',
            'scheduled_end_at' => $mon->format('Y-m-d').' 11:00:00',
            'duration_minutes' => 60,
            'status' => 'confirmed',
            'scheduling_type' => 'fixed_one_hour',
            'revision' => 1,
        ]);

        $tokenService = app(AppointmentTokenService::class);
        $tokenA = $tokenService->createRescheduleToken($apptA, $clinicA['owner']->id);

        $sub = $this->postJson('/reschedule-appointment', [
            'token' => $tokenA['raw_token'],
            'requested_day' => $tue->format('Y-m-d'),
            'expected_revision' => 1,
        ])->assertStatus(200);
        $reqId = (int) $sub->json('request.id');

        $review = app(ReviewPatientRescheduleRequestAction::class);

        // Tenant B owner cannot approve Tenant A request
        $ctxB = new \App\Context\TenantContext(
            tenantId: $clinicB['tenant']->id,
            tenantSlug: $clinicB['tenant']->slug,
            tenantName: $clinicB['tenant']->name,
            status: 'active',
            userId: $clinicB['owner']->id,
            role: 'admin',
            timezone: 'Asia/Manila',
            currency: 'PHP',
            tenant: $clinicB['tenant']
        );
        $branchCtxB = new \App\Context\BranchContext(
            branchId: $clinicB['branch']->id,
            tenantId: $clinicB['tenant']->id,
            branchName: $clinicB['branch']->name,
            status: 'active',
            userId: $clinicB['owner']->id,
            role: 'staff',
            branch: $clinicB['branch']
        );

        \App\Context\TenantContext::set($ctxB);
        \App\Context\BranchContext::set($branchCtxB);
        try {
            $review->approve($reqId, $clinicB['owner'], $ctxB, $branchCtxB);
            $this->fail('Cross-tenant approval must be rejected.');
        } catch (\Illuminate\Http\Exceptions\HttpResponseException $e) {
            $this->assertSame(404, $e->getResponse()->getStatusCode());
        } finally {
            \App\Context\BranchContext::clear();
            \App\Context\TenantContext::clear();
        }

        // Now close Tuesday on Clinic A and verify approval revalidation fails closed preserving original appointment
        Branch::withoutGlobalScopes()->where('id', $clinicA['branch']->id)->update([
            'blocked_dates' => json_encode([['date' => $tue->format('Y-m-d'), 'reason' => 'Emergency closure']]),
        ]);
        $ctxA = new \App\Context\TenantContext(
            tenantId: $clinicA['tenant']->id,
            tenantSlug: $clinicA['tenant']->slug,
            tenantName: $clinicA['tenant']->name,
            status: 'active',
            userId: $clinicA['owner']->id,
            role: 'admin',
            timezone: 'Asia/Manila',
            currency: 'PHP',
            tenant: $clinicA['tenant']
        );
        $branchA = Branch::withoutGlobalScopes()->find($clinicA['branch']->id);
        $branchCtxA = new \App\Context\BranchContext(
            branchId: $clinicA['branch']->id,
            tenantId: $clinicA['tenant']->id,
            branchName: $clinicA['branch']->name,
            status: 'active',
            userId: $clinicA['owner']->id,
            role: 'staff',
            branch: $branchA
        );

        \App\Context\TenantContext::set($ctxA);
        \App\Context\BranchContext::set($branchCtxA);
        try {
            $review->approve($reqId, $clinicA['owner'], $ctxA, $branchCtxA);
            $this->fail('Approval after closure must fail.');
        } catch (\Illuminate\Http\Exceptions\HttpResponseException $e) {
            $this->assertContains($e->getResponse()->getStatusCode(), [409, 422]);
        } finally {
            \App\Context\BranchContext::clear();
            \App\Context\TenantContext::clear();
        }

        $this->assertSame($mon->format('Y-m-d'), Appointment::withoutGlobalScopes()->find($apptA->id)->appointment_day->format('Y-m-d'));
    }
}
