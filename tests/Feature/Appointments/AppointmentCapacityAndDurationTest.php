<?php

namespace Tests\Feature\Appointments;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Actions\CreateAppointmentAction;
use App\Domains\Appointment\Actions\RescheduleAppointmentAction;
use App\Domains\Appointment\Services\AppointmentLifecycleService;
use App\Domains\Appointment\Services\BranchCapacityService;
use App\Domains\Appointment\Services\DentistAvailabilityService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Patient\Services\PatientProfileService;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class AppointmentCapacityAndDurationTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenant;

    private Branch $branchA; // cap 3, 09:00-18:00 Asia/Manila

    private Branch $branchB; // cap 2, 08:00-17:00 Asia/Tokyo

    private Branch $branchC; // cap 5, 08:00-20:00 Asia/Manila

    private Branch $branchSingle; // cap 1, 09:00-18:00 Asia/Manila

    private User $admin;

    private User $receptionist;

    /** @var array<int, User> */
    private array $dentists = [];

    /** @var array<int, Patient> */
    private array $patients = [];

    private PatientCryptoService $cryptoService;

    private bool $wasCommitted = false;

    protected function setUp(): void
    {
        parent::setUp();
        static::enforceSafeTestDatabase();
        static::verifyConnectedDatabaseInstance();
        MockSubscriptionProvider::clearOverrides();

        $this->cryptoService = app(PatientCryptoService::class);

        $this->tenant = Tenant::create([
            'name' => 'Dentra Scheduling Matrix Clinic',
            'slug' => 'matrix-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $hoursA = [
            'mon' => ['open' => true, 'start' => '09:00', 'end' => '18:00'],
            'tue' => ['open' => true, 'start' => '09:00', 'end' => '18:00'],
            'wed' => ['open' => true, 'start' => '09:00', 'end' => '18:00'],
            'thu' => ['open' => true, 'start' => '09:00', 'end' => '18:00'],
            'fri' => ['open' => true, 'start' => '09:00', 'end' => '18:00'],
            'sat' => ['open' => true, 'start' => '09:00', 'end' => '18:00'],
            'sun' => ['open' => false, 'start' => null, 'end' => null],
        ];
        $hoursB = [
            'mon' => ['open' => true, 'start' => '08:00', 'end' => '17:00'],
            'tue' => ['open' => true, 'start' => '08:00', 'end' => '17:00'],
            'wed' => ['open' => true, 'start' => '08:00', 'end' => '17:00'],
            'thu' => ['open' => true, 'start' => '08:00', 'end' => '17:00'],
            'fri' => ['open' => true, 'start' => '08:00', 'end' => '17:00'],
            'sat' => ['open' => false, 'start' => null, 'end' => null],
            'sun' => ['open' => false, 'start' => null, 'end' => null],
        ];
        $hoursC = [
            'mon' => ['open' => true, 'start' => '08:00', 'end' => '20:00'],
            'tue' => ['open' => true, 'start' => '08:00', 'end' => '20:00'],
            'wed' => ['open' => true, 'start' => '08:00', 'end' => '20:00'],
            'thu' => ['open' => true, 'start' => '08:00', 'end' => '20:00'],
            'fri' => ['open' => true, 'start' => '08:00', 'end' => '20:00'],
            'sat' => ['open' => true, 'start' => '08:00', 'end' => '20:00'],
            'sun' => ['open' => false, 'start' => null, 'end' => null],
        ];

        $this->branchA = $this->makeBranch('Makati Flagship', 'Asia/Manila', $hoursA, 3);
        $this->branchB = $this->makeBranch('BGC Satellite', 'Asia/Tokyo', $hoursB, 2);
        $this->branchC = $this->makeBranch('Cebu Hub', 'Asia/Manila', $hoursC, 5);
        $this->branchSingle = $this->makeBranch('Single Chair Clinic', 'Asia/Manila', $hoursA, 1);

        $this->admin = User::factory()->create(['first_name' => 'Admin', 'last_name' => 'Owner', 'status' => 'active']);
        TenantMembership::create(['tenant_id' => $this->tenant->id, 'user_id' => $this->admin->id, 'role' => 'org_owner', 'status' => 'active']);

        $this->receptionist = User::factory()->create(['first_name' => 'Desk', 'last_name' => 'Staff', 'status' => 'active']);
        TenantMembership::create(['tenant_id' => $this->tenant->id, 'user_id' => $this->receptionist->id, 'role' => 'staff', 'status' => 'active']);
        foreach ([$this->branchA, $this->branchB, $this->branchC, $this->branchSingle] as $br) {
            BranchMembership::create(['tenant_id' => $this->tenant->id, 'branch_id' => $br->id, 'user_id' => $this->receptionist->id, 'role' => 'staff', 'status' => 'active']);
        }

        for ($i = 1; $i <= 6; $i++) {
            $doc = User::factory()->create(['first_name' => 'Doctor', 'last_name' => "Num{$i}", 'status' => 'active']);
            TenantMembership::create(['tenant_id' => $this->tenant->id, 'user_id' => $doc->id, 'role' => 'doctor', 'status' => 'active']);
            $profile = DentistProfile::create([
                'tenant_id' => $this->tenant->id,
                'user_id' => $doc->id,
                'license_number' => "PRC-M-{$i}",
                'specialization' => 'General',
            ]);
            $profile->verify($this->admin);
            foreach ([$this->branchA, $this->branchB, $this->branchC, $this->branchSingle] as $br) {
                BranchMembership::create(['tenant_id' => $this->tenant->id, 'branch_id' => $br->id, 'user_id' => $doc->id, 'role' => 'doctor', 'status' => 'active']);
                DentistSchedule::create([
                    'tenant_id' => $this->tenant->id,
                    'dentist_user_id' => $doc->id,
                    'branch_id' => $br->id,
                    'mon_working' => true, 'mon_start' => '08:00:00', 'mon_end' => '20:00:00',
                    'tue_working' => true, 'tue_start' => '08:00:00', 'tue_end' => '20:00:00',
                    'wed_working' => true, 'wed_start' => '08:00:00', 'wed_end' => '20:00:00',
                    'thu_working' => true, 'thu_start' => '08:00:00', 'thu_end' => '20:00:00',
                    'fri_working' => true, 'fri_start' => '08:00:00', 'fri_end' => '20:00:00',
                    'sat_working' => true, 'sat_start' => '08:00:00', 'sat_end' => '20:00:00',
                    'sun_working' => false,
                    'lunch_start' => '21:00:00',
                    'lunch_end' => '21:30:00',
                ]);
            }
            $this->dentists[$i] = $doc;
        }

        for ($i = 1; $i <= 10; $i++) {
            $p = Patient::create([
                'tenant_id' => $this->tenant->id,
                'chart_number' => sprintf('MX-%04d-%s', $i, substr(uniqid(), -3)),
                'first_name' => 'Patient',
                'last_name' => "Case{$i}",
                'status' => 'active',
            ]);
            foreach ([$this->branchA, $this->branchB, $this->branchC, $this->branchSingle] as $br) {
                PatientBranchAssignment::create([
                    'tenant_id' => $this->tenant->id,
                    'patient_id' => $p->id,
                    'branch_id' => $br->id,
                    'assignment_type' => $br->id === $this->branchA->id ? 'primary' : 'secondary',
                    'assigned_at' => now(),
                ]);
            }
            $this->patients[$i] = $p;
        }

        TenantContext::set($this->getTenantContext());
        BranchContext::set($this->getBranchContext($this->branchA));
    }

    protected function tearDown(): void
    {
        if ($this->wasCommitted) {
            DB::table('calendar_change_events')->where('tenant_id', $this->tenant->id)->delete();
            DB::table('appointment_idempotency_keys')->where('tenant_id', $this->tenant->id)->delete();
            DB::table('appointment_status_histories')->whereIn('appointment_id', function ($q) {
                $q->select('id')->from('appointments')->where('tenant_id', $this->tenant->id);
            })->delete();
            Appointment::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->forceDelete();
            PatientBranchAssignment::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->delete();
            Patient::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->forceDelete();
            DentistSchedule::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->delete();
            DentistProfile::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->delete();
            BranchMembership::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->delete();
            TenantMembership::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->delete();
            Branch::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->delete();
            DB::table('tenant_chart_sequences')->where('tenant_id', $this->tenant->id)->delete();
            DB::table('tenant_subscriptions')->where('tenant_id', $this->tenant->id)->delete();
            Tenant::where('id', $this->tenant->id)->delete();
        }
        TenantContext::clear();
        BranchContext::clear();
        MockSubscriptionProvider::clearOverrides();
        parent::tearDown();
    }

    private function makeBranch(string $name, string $tz, array $hours, int $maxPerHour): Branch
    {
        return Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => $name,
            'slug' => strtolower(str_replace(' ', '-', $name)).'-'.uniqid(),
            'status' => 'active',
            'timezone' => $tz,
            'address' => '100 Clinic St',
            'phone' => '+63 2 8888 0000',
            'reply_to_email' => 'desk@matrix.local',
            'operating_hours' => $hours,
            'max_appointments_per_hour' => $maxPerHour,
            'default_appointment_duration_minutes' => 60,
            'booking_interval_minutes' => 60,
            'min_advance_booking_minutes' => 0,
            'max_booking_horizon_days' => 365,
        ]);
    }

    private function getTenantContext(?User $actor = null, string $role = 'staff'): TenantContext
    {
        $user = $actor ?? $this->receptionist;

        return new TenantContext(
            tenantId: (int) $this->tenant->id,
            tenantSlug: $this->tenant->slug,
            tenantName: $this->tenant->name,
            status: 'active',
            userId: (int) $user->id,
            role: $role,
            timezone: 'Asia/Manila',
            currency: 'PHP',
            tenant: $this->tenant
        );
    }

    private function getBranchContext(Branch $branch, ?User $actor = null, string $role = 'staff', bool $bypass = false): BranchContext
    {
        $user = $actor ?? $this->receptionist;

        return new BranchContext(
            branchId: (int) $branch->id,
            tenantId: (int) $this->tenant->id,
            branchName: $branch->name,
            status: 'active',
            userId: (int) $user->id,
            role: $role,
            isOrgAdminBypass: $bypass,
            branch: $branch
        );
    }

    private function getFutureWorkingDay(int $offsetDays = 5, string $tz = 'Asia/Manila'): string
    {
        // Advance strictly by working days (Mon-Fri) so distinct offsets never collapse onto the same Monday.
        $d = CarbonImmutable::now($tz)->startOfDay();
        $remaining = max(1, $offsetDays);
        while ($remaining > 0) {
            $d = $d->addDay();
            if (! in_array((int) $d->dayOfWeek, [0, 6], true)) {
                $remaining--;
            }
        }

        return $d->format('Y-m-d');
    }

    /**
     * Section 6A: Duration coverage (1h, 2h, 3h, 4h, 5h, closing boundary, beyond closing rejected, stale 60m ignored).
     */
    public function test_durations_from_one_to_five_hours_and_boundaries_propagate_consistently(): void
    {
        $day1 = $this->getFutureWorkingDay(5);
        $day2 = $this->getFutureWorkingDay(8);
        $day3 = $this->getFutureWorkingDay(11);
        $tCtx = $this->getTenantContext();
        $bCtxC = $this->getBranchContext($this->branchC); // 08:00-20:00 cap=5
        BranchContext::set($bCtxC);

        // 1-hour (08:00-09:00), 2-hour (09:00-11:00), 3-hour (15:00-18:00, passing stale duration_minutes=60!), 4-hour (08:00-12:00), 5-hour (13:00-18:00)
        $res3h = $this->actingAs($this->receptionist)
            ->withSession(['active_tenant_id' => $this->tenant->id, 'active_branch_id' => $this->branchC->id])
            ->postJson('/app/appointments', [
                'patient_id' => $this->patients[1]->id,
                'dentist_user_id' => $this->dentists[1]->id,
                'appointment_day' => $day1,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slots' => ['15:00:00', '16:00:00', '17:00:00'],
                'duration_minutes' => 60, // Stale client duration must never shrink 3 slots -> 60m!
                'purpose' => 'Full Mouth Restoration',
            ]);
        $res3h->assertStatus(201);
        $res3h->assertJsonPath('appointment.duration_minutes', 180);
        $res3h->assertJsonPath('appointment.scheduled_start_at', "{$day1} 15:00:00");
        $res3h->assertJsonPath('appointment.scheduled_end_at', "{$day1} 18:00:00");
        $res3h->assertJsonPath('appointment.time_label', '03:00 PM – 06:00 PM');

        // Open-time booking with empty selected_slots=[] (from legacy/empty client payload) must succeed (201),
        // while fixed_one_hour with selected_slots=[] must still fail validation (422).
        $resOpen = $this->actingAs($this->receptionist)
            ->withSession(['active_tenant_id' => $this->tenant->id, 'active_branch_id' => $this->branchC->id])
            ->postJson('/app/appointments', [
                'patient_id' => $this->patients[10]->id,
                'dentist_user_id' => $this->dentists[6]->id,
                'appointment_day' => $day2,
                'scheduling_type' => 'open_time',
                'selected_slots' => [],
                'purpose' => 'Open Time Walk-In Queue',
            ]);
        $resOpen->assertStatus(201);

        $resEmptyFixed = $this->actingAs($this->receptionist)
            ->withSession(['active_tenant_id' => $this->tenant->id, 'active_branch_id' => $this->branchC->id])
            ->postJson('/app/appointments', [
                'patient_id' => $this->patients[9]->id,
                'dentist_user_id' => $this->dentists[6]->id,
                'appointment_day' => $day2,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slots' => [],
            ]);
        $resEmptyFixed->assertStatus(422);

        TenantContext::set($tCtx);
        BranchContext::set($bCtxC);

        // Verify patient profile service exposes 180 duration_minutes too
        $profileData = app(PatientProfileService::class)->getProfile(
            $this->patients[1]->fresh(),
            $this->receptionist,
            $tCtx,
            $bCtxC
        );
        $this->assertSame(180, $profileData['appointments'][0]['duration_minutes']);

        $createAction = app(CreateAppointmentAction::class);

        $a1 = $createAction->execute([
            'patient_id' => $this->patients[2]->id,
            'dentist_user_id' => $this->dentists[2]->id,
            'appointment_day' => $day1,
            'selected_slots' => ['08:00:00'],
        ], $this->receptionist, $tCtx, $bCtxC);
        $this->assertSame(60, $a1->duration_minutes);

        $a2 = $createAction->execute([
            'patient_id' => $this->patients[3]->id,
            'dentist_user_id' => $this->dentists[3]->id,
            'appointment_day' => $day1,
            'selected_slots' => ['09:00:00', '10:00:00'],
        ], $this->receptionist, $tCtx, $bCtxC);
        $this->assertSame(120, $a2->duration_minutes);

        $a4 = $createAction->execute([
            'patient_id' => $this->patients[4]->id,
            'dentist_user_id' => $this->dentists[4]->id,
            'appointment_day' => $day2,
            'selected_slots' => ['08:00:00', '09:00:00', '10:00:00', '11:00:00'],
        ], $this->receptionist, $tCtx, $bCtxC);
        $this->assertSame(240, $a4->duration_minutes);

        // 5-hour booking ending right at branch closing 20:00
        $a5 = $createAction->execute([
            'patient_id' => $this->patients[5]->id,
            'dentist_user_id' => $this->dentists[5]->id,
            'appointment_day' => $day3,
            'selected_slots' => ['15:00:00', '16:00:00', '17:00:00', '18:00:00', '19:00:00'],
        ], $this->receptionist, $tCtx, $bCtxC);
        $this->assertSame(300, $a5->duration_minutes);
        $this->assertSame("{$day3} 20:00:00", $a5->scheduled_end_at->format('Y-m-d H:i:s'));

        // Extending beyond closing time (Branch A closes 18:00) must fail
        BranchContext::set($this->getBranchContext($this->branchA));
        try {
            $createAction->execute([
                'patient_id' => $this->patients[6]->id,
                'dentist_user_id' => $this->dentists[6]->id,
                'appointment_day' => $day1,
                'selected_slots' => ['16:00:00', '17:00:00', '18:00:00'],
            ], $this->receptionist, $tCtx, $this->getBranchContext($this->branchA));
            $this->fail('Expected BEYOND closing time to fail');
        } catch (HttpResponseException $e) {
            $this->assertSame(409, $e->getResponse()->getStatusCode());
        }
    }

    /**
     * Section 6B & 6C: Complete 8 mixed-duration scenarios (cap=3/hr) + cap=1,2,5 checks.
     */
    public function test_exhaustive_mixed_duration_combinations_and_capacity_tiers(): void
    {
        $createAction = app(CreateAppointmentAction::class);
        $capService = app(BranchCapacityService::class);
        $tCtx = $this->getTenantContext();

        // --- Capacity 3/hr Matrix (Branch A) ---
        $bCtxA = $this->getBranchContext($this->branchA);
        BranchContext::set($bCtxA);

        // Scenarios 1, 2, 3, 4: One 3h (09-12), two more 1h/3h combinations up to 3/hr, 4th rejected
        $dayM1 = $this->getFutureWorkingDay(6);
        $createAction->execute([
            'patient_id' => $this->patients[1]->id, 'dentist_user_id' => $this->dentists[1]->id,
            'appointment_day' => $dayM1, 'selected_slots' => ['09:00:00', '10:00:00', '11:00:00'],
        ], $this->receptionist, $tCtx, $bCtxA);
        // Immediately check table matches Section 2.4
        $r1 = $capService->getBranchDayHourlyCapacity($this->branchA, $dayM1);
        $this->assertSame([1, 2], [$r1['hours']['09:00']['used'], $r1['hours']['09:00']['remaining']]);
        $this->assertSame([1, 2], [$r1['hours']['10:00']['used'], $r1['hours']['10:00']['remaining']]);
        $this->assertSame([1, 2], [$r1['hours']['11:00']['used'], $r1['hours']['11:00']['remaining']]);
        $this->assertSame([0, 3], [$r1['hours']['12:00']['used'], $r1['hours']['12:00']['remaining']]);

        // Scenario 1 + Section 2.5 mixed duration: add B(9-10), C(10-11), D(11-12) -> 2/3 in each
        $createAction->execute([
            'patient_id' => $this->patients[2]->id, 'dentist_user_id' => $this->dentists[2]->id,
            'appointment_day' => $dayM1, 'selected_slots' => ['09:00:00'],
        ], $this->receptionist, $tCtx, $bCtxA);
        $createAction->execute([
            'patient_id' => $this->patients[3]->id, 'dentist_user_id' => $this->dentists[3]->id,
            'appointment_day' => $dayM1, 'selected_slots' => ['10:00:00'],
        ], $this->receptionist, $tCtx, $bCtxA);
        $createAction->execute([
            'patient_id' => $this->patients[4]->id, 'dentist_user_id' => $this->dentists[4]->id,
            'appointment_day' => $dayM1, 'selected_slots' => ['11:00:00'],
        ], $this->receptionist, $tCtx, $bCtxA);

        $r2 = $capService->getBranchDayHourlyCapacity($this->branchA, $dayM1);
        $this->assertSame([2, 1], [$r2['hours']['09:00']['used'], $r2['hours']['09:00']['remaining']]);
        $this->assertSame([2, 1], [$r2['hours']['10:00']['used'], $r2['hours']['10:00']['remaining']]);
        $this->assertSame([2, 1], [$r2['hours']['11:00']['used'], $r2['hours']['11:00']['remaining']]);

        // Scenario 3: 3rd overlapping 3-hour (09-12) -> ACCEPTED (hits 3/3)!
        $createAction->execute([
            'patient_id' => $this->patients[5]->id, 'dentist_user_id' => $this->dentists[5]->id,
            'appointment_day' => $dayM1, 'selected_slots' => ['09:00:00', '10:00:00', '11:00:00'],
        ], $this->receptionist, $tCtx, $bCtxA);

        // Scenario 4 & 6: 4th overlapping (09-12 OR single 10-11) -> REJECTED!
        foreach ([['09:00:00', '10:00:00', '11:00:00'], ['10:00:00']] as $slotsAttempt) {
            try {
                $createAction->execute([
                    'patient_id' => $this->patients[6]->id, 'dentist_user_id' => $this->dentists[6]->id,
                    'appointment_day' => $dayM1, 'selected_slots' => $slotsAttempt,
                ], $this->receptionist, $tCtx, $bCtxA);
                $this->fail('Expected capacity overflow 409');
            } catch (HttpResponseException $e) {
                $this->assertSame(409, $e->getResponse()->getStatusCode());
            }
        }

        // Scenario 7: Three staggered durations (09-12, 10-12, 11-14) + fourth at 11-12 rejected
        $dayM2 = $this->getFutureWorkingDay(9);
        $createAction->execute([
            'patient_id' => $this->patients[1]->id, 'dentist_user_id' => $this->dentists[1]->id,
            'appointment_day' => $dayM2, 'selected_slots' => ['09:00:00', '10:00:00', '11:00:00'],
        ], $this->receptionist, $tCtx, $bCtxA);
        $createAction->execute([
            'patient_id' => $this->patients[2]->id, 'dentist_user_id' => $this->dentists[2]->id,
            'appointment_day' => $dayM2, 'selected_slots' => ['10:00:00', '11:00:00'],
        ], $this->receptionist, $tCtx, $bCtxA);
        $createAction->execute([
            'patient_id' => $this->patients[3]->id, 'dentist_user_id' => $this->dentists[3]->id,
            'appointment_day' => $dayM2, 'selected_slots' => ['11:00:00', '12:00:00', '13:00:00'],
        ], $this->receptionist, $tCtx, $bCtxA);
        $rStaggered = $capService->getBranchDayHourlyCapacity($this->branchA, $dayM2);
        $this->assertSame(1, $rStaggered['hours']['09:00']['used']);
        $this->assertSame(2, $rStaggered['hours']['10:00']['used']);
        $this->assertSame(3, $rStaggered['hours']['11:00']['used']);
        $this->assertSame(1, $rStaggered['hours']['12:00']['used']);

        // Scenario 9: Same dentist can take up to cap=3 concurrent 3h appointments in branchA; 4th rejected cleanly
        $daySameDoc = $this->getFutureWorkingDay(16);
        for ($idx = 1; $idx <= 3; $idx++) {
            $created = $createAction->execute([
                'patient_id' => $this->patients[$idx]->id,
                'dentist_user_id' => $this->dentists[1]->id,
                'appointment_day' => $daySameDoc,
                'selected_slots' => ['15:00:00', '16:00:00', '17:00:00'],
            ], $this->receptionist, $tCtx, $bCtxA);
            $this->assertSame(180, $created->duration_minutes);
            $avail = app(DentistAvailabilityService::class)->getAvailableSlots(
                (int) $this->tenant->id,
                (int) $this->branchA->id,
                (int) $this->dentists[1]->id,
                $daySameDoc
            );
            $slot15 = collect($avail['slots'])->firstWhere('time', '15:00:00');
            $this->assertSame(3 - $idx, $slot15['remaining']);
            $this->assertSame($idx < 3, $slot15['available']);
        }
        try {
            $createAction->execute([
                'patient_id' => $this->patients[4]->id,
                'dentist_user_id' => $this->dentists[1]->id,
                'appointment_day' => $daySameDoc,
                'selected_slots' => ['15:00:00'],
            ], $this->receptionist, $tCtx, $bCtxA);
            $this->fail('Expected 4th same-doctor overlapping appointment to fail when cap=3 is full');
        } catch (HttpResponseException $e) {
            $this->assertSame(409, $e->getResponse()->getStatusCode());
        }

        // --- Capacity 1/hr & Scenario 8: Adjacent end@10:00 + start@10:00 accepted ---
        $daySingle = $this->getFutureWorkingDay(11);
        $bCtx1 = $this->getBranchContext($this->branchSingle);
        BranchContext::set($bCtx1);
        $createAction->execute([
            'patient_id' => $this->patients[7]->id, 'dentist_user_id' => $this->dentists[1]->id,
            'appointment_day' => $daySingle, 'selected_slots' => ['09:00:00'],
        ], $this->receptionist, $tCtx, $bCtx1);
        $adjacent = $createAction->execute([
            'patient_id' => $this->patients[8]->id, 'dentist_user_id' => $this->dentists[2]->id,
            'appointment_day' => $daySingle, 'selected_slots' => ['10:00:00'],
        ], $this->receptionist, $tCtx, $bCtx1);
        $this->assertNotNull($adjacent->id);

        // --- Capacity 5/hr (Branch C) ---
        $bCtxC = $this->getBranchContext($this->branchC);
        BranchContext::set($bCtxC);
        $dayC = $this->getFutureWorkingDay(13);
        for ($d = 1; $d <= 5; $d++) {
            $createAction->execute([
                'patient_id' => $this->patients[$d]->id, 'dentist_user_id' => $this->dentists[$d]->id,
                'appointment_day' => $dayC, 'selected_slots' => ['10:00:00', '11:00:00'],
            ], $this->receptionist, $tCtx, $bCtxC);
        }
        try {
            $createAction->execute([
                'patient_id' => $this->patients[6]->id, 'dentist_user_id' => $this->dentists[6]->id,
                'appointment_day' => $dayC, 'selected_slots' => ['11:00:00'],
            ], $this->receptionist, $tCtx, $bCtxC);
            $this->fail('Expected 6th appointment in cap=5 branch to fail');
        } catch (HttpResponseException $e) {
            $this->assertSame(409, $e->getResponse()->getStatusCode());
        }
    }

    /**
     * Section 3 & 6D: Every appointment status, edit/reschedule across day/hour preserving duration, and cancel/rebook.
     */
    public function test_all_appointment_statuses_and_reschedule_lifecycle_capacity_rules(): void
    {
        $day1 = $this->getFutureWorkingDay(15);
        $day2 = $this->getFutureWorkingDay(18);
        $tCtx = $this->getTenantContext();
        $bCtx1 = $this->getBranchContext($this->branchSingle); // cap=1 for crystal clear assertions
        BranchContext::set($bCtx1);

        $createAction = app(CreateAppointmentAction::class);
        $rescheduleAction = app(RescheduleAppointmentAction::class);
        $lifecycleService = app(AppointmentLifecycleService::class);
        $capService = app(BranchCapacityService::class);

        // 1. All active / in-consultation statuses consume capacity
        $appt = $createAction->execute([
            'patient_id' => $this->patients[1]->id,
            'dentist_user_id' => $this->dentists[1]->id,
            'appointment_day' => $day1,
            'selected_slots' => ['10:00:00', '11:00:00', '12:00:00'], // 3 hours
            'requires_confirmation' => true,
        ], $this->receptionist, $tCtx, $bCtx1);

        foreach (['pending_confirmation', 'confirmed', 'checked_in', 'seated', 'needs_reschedule'] as $st) {
            $appt->update(['status' => $st]);
            $report = $capService->getBranchDayHourlyCapacity($this->branchSingle, $day1);
            $this->assertSame(1, $report['hours']['10:00']['used'], "Status {$st} must consume 10:00");
            $this->assertSame(1, $report['hours']['11:00']['used'], "Status {$st} must consume 11:00");
            $this->assertSame(1, $report['hours']['12:00']['used'], "Status {$st} must consume 12:00");
        }
        foreach (['in_consultation', 'in_progress', 'in_chair', 'in_treatment', 'started'] as $alias) {
            $this->assertContains($alias, Appointment::CAPACITY_CONSUMING_STATUSES);
        }

        // 2. Reschedule to Day 2 with single-slot drag-and-drop -> preserves 180-minute duration AND frees Day 1!
        $appt->update(['status' => 'confirmed']);
        $movedDay2 = $rescheduleAction->execute($appt->fresh(), [
            'appointment_day' => $day2,
            'selected_slot' => '13:00:00',
            'expected_revision' => (int) $appt->fresh()->revision,
        ], $this->receptionist, $tCtx, $bCtx1);
        $this->assertSame(180, $movedDay2->duration_minutes);
        $this->assertSame("{$day2} 16:00:00", $movedDay2->scheduled_end_at->format('Y-m-d H:i:s'));
        $this->assertSame(0, $capService->getBranchDayHourlyCapacity($this->branchSingle, $day1)['hours']['10:00']['used']);
        $this->assertSame(1, $capService->getBranchDayHourlyCapacity($this->branchSingle, $day2)['hours']['15:00']['used']);

        // 3. Cancel releases Day 2 capacity & rebooking re-reserves it
        $cancelled = $lifecycleService->cancel(
            $movedDay2->id,
            'patient_request',
            $this->receptionist,
            $tCtx,
            $bCtx1,
            (int) $movedDay2->revision
        );
        $this->assertSame('cancelled', $cancelled->status);
        $this->assertSame(0, $capService->getBranchDayHourlyCapacity($this->branchSingle, $day2)['hours']['13:00']['used']);

        $rebooked = $rescheduleAction->execute($cancelled, [
            'appointment_day' => $day2,
            'selected_slots' => ['09:00:00', '10:00:00'],
            'expected_revision' => (int) $cancelled->revision,
        ], $this->receptionist, $tCtx, $bCtx1);
        $this->assertSame('needs_reschedule', $rebooked->status);
        $this->assertSame(120, $rebooked->duration_minutes);
        $this->assertSame(1, $capService->getBranchDayHourlyCapacity($this->branchSingle, $day2)['hours']['09:00']['used']);

        // 4. Mark completed -> releases both branch capacity AND doctor slot availability!
        $rebooked->update(['status' => 'completed']);
        $this->assertSame(0, $capService->getBranchDayHourlyCapacity($this->branchSingle, $day2)['hours']['09:00']['used']);
        $slotsAfterComplete = app(DentistAvailabilityService::class)->getAvailableSlots(
            (int) $this->tenant->id,
            (int) $this->branchSingle->id,
            (int) $this->dentists[1]->id,
            $day2
        );
        $slot09 = collect($slotsAfterComplete['slots'])->firstWhere('time', '09:00:00');
        $this->assertTrue((bool) ($slot09['available'] ?? false));
    }

    /**
     * Section 6E: Branch B Tokyo timezone & capacity=2 complete isolation + shrinking existing limit preserves existing bookings.
     */
    public function test_branch_timezone_and_capacity_isolation_and_config_preservation(): void
    {
        $day = $this->getFutureWorkingDay(7, 'Asia/Tokyo');
        $tCtx = $this->getTenantContext();
        $bCtxB = $this->getBranchContext($this->branchB);
        BranchContext::set($bCtxB);

        $createAction = app(CreateAppointmentAction::class);
        $a1 = $createAction->execute([
            'patient_id' => $this->patients[1]->id, 'dentist_user_id' => $this->dentists[1]->id,
            'appointment_day' => $day, 'selected_slots' => ['08:00:00', '09:00:00'],
        ], $this->receptionist, $tCtx, $bCtxB);
        $a2 = $createAction->execute([
            'patient_id' => $this->patients[2]->id, 'dentist_user_id' => $this->dentists[2]->id,
            'appointment_day' => $day, 'selected_slots' => ['08:00:00', '09:00:00'],
        ], $this->receptionist, $tCtx, $bCtxB);

        // Shrink branchB capacity 2 -> 1 cleanly: existing 2 appointments MUST stay intact
        $this->branchB->update(['max_appointments_per_hour' => 1]);
        $this->assertNotNull($a1->fresh());
        $this->assertNotNull($a2->fresh());
        $this->assertSame(2, Appointment::where('branch_id', $this->branchB->id)->where('appointment_day', $day)->count());

        // Switching to Branch A still has its own independent 3/hr Manila schedule
        BranchContext::set($this->getBranchContext($this->branchA));
        $branchAReport = app(BranchCapacityService::class)->getBranchDayHourlyCapacity($this->branchA->fresh(), $day);
        $this->assertSame('Asia/Manila', $branchAReport['timezone']);
        $this->assertSame(3, $branchAReport['max_appointments_per_hour']);
        $this->assertSame(0, $branchAReport['hours']['09:00']['used']);
    }

    /**
     * Section 6F: Mandatory real forked-process concurrency race against final branch hourly capacity unit.
     */
    public function test_concurrent_forked_workers_race_for_final_branch_hourly_capacity_unit(): void
    {
        if (! function_exists('pcntl_fork')) {
            $this->markTestSkipped('pcntl extension is not available.');
        }

        $day = $this->getFutureWorkingDay(21);
        $createAction = app(CreateAppointmentAction::class);
        $tCtx = $this->getTenantContext();
        $bCtx = $this->getBranchContext($this->branchA);

        // Fill 2 of 3 capacity in branchA at 09:00-10:00 using dentists 1 and 2
        $createAction->execute([
            'patient_id' => $this->patients[1]->id,
            'dentist_user_id' => $this->dentists[1]->id,
            'appointment_day' => $day,
            'selected_slots' => ['09:00:00'],
        ], $this->receptionist, $tCtx, $bCtx);
        $createAction->execute([
            'patient_id' => $this->patients[2]->id,
            'dentist_user_id' => $this->dentists[2]->id,
            'appointment_day' => $day,
            'selected_slots' => ['09:00:00'],
        ], $this->receptionist, $tCtx, $bCtx);

        // Commit fixtures so forked child sees committed branchA & 2/3 used capacity
        while (DB::transactionLevel() > 0) {
            DB::commit();
        }
        $this->wasCommitted = true;
        DB::disconnect();

        $tenantId = (int) $this->tenant->id;
        $branchId = (int) $this->branchA->id;
        $actorId = (int) $this->receptionist->id;
        $dentist3Id = (int) $this->dentists[3]->id;
        $dentist4Id = (int) $this->dentists[4]->id;
        $patient3Id = (int) $this->patients[3]->id;
        $patient4Id = (int) $this->patients[4]->id;

        $pid = pcntl_fork();
        if ($pid === -1) {
            $this->markTestSkipped('Could not fork child process.');
        }

        if ($pid > 0) {
            DB::reconnect();
            $actor = User::findOrFail($actorId);
            $pTCtx = $this->getTenantContext($actor);
            $pBCtx = $this->getBranchContext($this->branchA, $actor);
            TenantContext::set($pTCtx);
            BranchContext::set($pBCtx);

            $parentSuccess = false;
            try {
                app(CreateAppointmentAction::class)->execute([
                    'patient_id' => $patient3Id,
                    'dentist_user_id' => $dentist3Id,
                    'appointment_day' => $day,
                    'selected_slots' => ['09:00:00', '10:00:00'], // 2-hr overlapping final capacity unit in 09:00
                ], $actor, $pTCtx, $pBCtx);
                $parentSuccess = true;
            } catch (\Throwable) {
                $parentSuccess = false;
            }

            pcntl_waitpid($pid, $childStatus);
            $childSuccess = (pcntl_wexitstatus($childStatus) === 0);

            $this->assertTrue(
                ($parentSuccess && ! $childSuccess) || (! $parentSuccess && $childSuccess),
                "Exactly one concurrent worker must acquire final capacity unit (parent={$parentSuccess}, child={$childSuccess})."
            );

            $totalAt9 = Appointment::withoutGlobalScopes()
                ->where('branch_id', $branchId)
                ->where('appointment_day', $day)
                ->consumesBranchCapacity()
                ->where('scheduled_start_at', '<', "{$day} 10:00:00")
                ->where('scheduled_end_at', '>', "{$day} 09:00:00")
                ->count();
            $this->assertSame(3, $totalAt9);
        } else {
            DB::reconnect();
            $actor = User::findOrFail($actorId);
            $cTCtx = new TenantContext($tenantId, 's', 'n', 'active', $actorId, 'staff', 'Asia/Manila', 'PHP');
            $cBCtx = new BranchContext($branchId, $tenantId, 'b', 'active', $actorId, 'staff');
            TenantContext::set($cTCtx);
            BranchContext::set($cBCtx);

            try {
                app(CreateAppointmentAction::class)->execute([
                    'patient_id' => $patient4Id,
                    'dentist_user_id' => $dentist4Id,
                    'appointment_day' => $day,
                    'selected_slots' => ['09:00:00'],
                ], $actor, $cTCtx, $cBCtx);
                exit(0);
            } catch (\Throwable) {
                exit(1);
            }
        }
    }

    /**
     * Prevents same patient name (even across distinct duplicate patient charts) in the same hourly booking.
     */
    public function test_same_name_in_same_hour_is_rejected_across_duplicate_patient_charts(): void
    {
        $day = $this->getFutureWorkingDay(24);
        $createAction = app(CreateAppointmentAction::class);
        $tCtx = $this->getTenantContext();
        $bCtx = $this->getBranchContext($this->branchA); // cap=3
        BranchContext::set($bCtx);

        $pOrig = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'DUPN-1-'.uniqid(),
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
            'status' => 'active',
        ]);
        $pDupName = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'DUPN-2-'.uniqid(),
            'first_name' => '  juan  ',
            'last_name' => ' DELA CRUZ ',
            'status' => 'active',
        ]);
        foreach ([$pOrig, $pDupName] as $p) {
            PatientBranchAssignment::create([
                'tenant_id' => $this->tenant->id,
                'patient_id' => $p->id,
                'branch_id' => $this->branchA->id,
                'assignment_type' => 'primary',
                'assigned_at' => now(),
            ]);
        }

        // First booking at 09:00-11:00 succeeds
        $createAction->execute([
            'patient_id' => $pOrig->id,
            'dentist_user_id' => $this->dentists[1]->id,
            'appointment_day' => $day,
            'selected_slots' => ['09:00:00', '10:00:00'],
        ], $this->receptionist, $tCtx, $bCtx);

        // Same name overlapping hour 10:00-11:00 (even diff doctor & diff patient chart) must fail 409!
        try {
            $createAction->execute([
                'patient_id' => $pDupName->id,
                'dentist_user_id' => $this->dentists[2]->id,
                'appointment_day' => $day,
                'selected_slots' => ['10:00:00'],
            ], $this->receptionist, $tCtx, $bCtx);
            $this->fail('Expected same patient name in overlapping hour to fail with 409 duplicate_appointment');
        } catch (HttpResponseException $e) {
            $this->assertSame(409, $e->getResponse()->getStatusCode());
            $json = json_decode($e->getResponse()->getContent(), true);
            $this->assertSame('duplicate_appointment', $json['error'] ?? null);
        }

        // Non-overlapping hour (13:00-14:00) for separate chart with same name (e.g. Jr/Sr) succeeds cleanly
        $later = $createAction->execute([
            'patient_id' => $pDupName->id,
            'dentist_user_id' => $this->dentists[2]->id,
            'appointment_day' => $day,
            'selected_slots' => ['13:00:00'],
        ], $this->receptionist, $tCtx, $bCtx);
        $this->assertNotNull($later->id);
    }

    /**
     * Four real forked PHP workers racing simultaneously against MySQL for:
     * (A) 4 different patients against cap=3 (same doctor): exactly 3 succeed, 1 rejects 409.
     * (B) 4 requests for the SAME patient across doctors: exactly 1 succeeds, 3 reject 409.
     * (C) 4 simultaneous reschedules of the same appointment: exactly 1 succeeds, 3 reject 409 STALE_REVISION.
     */
    public function test_four_simultaneous_workers_enforce_branch_cap_same_patient_lock_and_optimistic_reschedule(): void
    {
        if (! function_exists('pcntl_fork')) {
            $this->markTestSkipped('pcntl extension is not available.');
        }

        $dayCap = $this->getFutureWorkingDay(25);
        $daySame = $this->getFutureWorkingDay(26);
        $dayMove = $this->getFutureWorkingDay(27);

        $tCtx = $this->getTenantContext();
        $bCtx = $this->getBranchContext($this->branchA); // cap=3
        $targetAppt = app(CreateAppointmentAction::class)->execute([
            'patient_id' => $this->patients[10]->id,
            'dentist_user_id' => $this->dentists[1]->id,
            'appointment_day' => $dayMove,
            'selected_slots' => ['09:00:00'],
        ], $this->receptionist, $tCtx, $bCtx);

        while (DB::transactionLevel() > 0) {
            DB::commit();
        }
        $this->wasCommitted = true;
        DB::disconnect();

        $tenantId = (int) $this->tenant->id;
        $branchId = (int) $this->branchA->id;
        $actorId = (int) $this->receptionist->id;
        $doc1Id = (int) $this->dentists[1]->id;
        $docIds = [1 => (int) $this->dentists[1]->id, 2 => (int) $this->dentists[2]->id, 3 => (int) $this->dentists[3]->id, 4 => (int) $this->dentists[4]->id];
        $diffPatients = [1 => (int) $this->patients[1]->id, 2 => (int) $this->patients[2]->id, 3 => (int) $this->patients[3]->id, 4 => (int) $this->patients[4]->id];
        $samePatientId = (int) $this->patients[9]->id;
        $targetApptId = (int) $targetAppt->id;

        // Run 4-worker fork barrier helper
        $runFourWorkers = function (callable $workerFn) use ($actorId, $tenantId, $branchId): int {
            $pids = [];
            for ($w = 1; $w <= 4; $w++) {
                $pid = pcntl_fork();
                if ($pid === -1) {
                    $this->fail('Failed to fork worker '.$w);
                }
                if ($pid === 0) {
                    DB::reconnect();
                    $actor = User::findOrFail($actorId);
                    $cTCtx = new TenantContext($tenantId, 's', 'n', 'active', $actorId, 'staff', 'Asia/Manila', 'PHP');
                    $cBCtx = new BranchContext($branchId, $tenantId, 'b', 'active', $actorId, 'staff');
                    TenantContext::set($cTCtx);
                    BranchContext::set($cBCtx);
                    try {
                        $workerFn($w, $actor, $cTCtx, $cBCtx);
                        exit(0);
                    } catch (\Throwable) {
                        exit(1);
                    }
                }
                $pids[$w] = $pid;
            }
            $wins = 0;
            foreach ($pids as $pid) {
                pcntl_waitpid($pid, $status);
                if (pcntl_wexitstatus($status) === 0) {
                    $wins++;
                }
            }

            return $wins;
        };

        // (A) 4 diff patients at 10:00 (cap=3, same doctor) -> 3 wins, 1 reject
        $winsDiff = $runFourWorkers(function (int $w, User $actor, TenantContext $cTCtx, BranchContext $cBCtx) use ($diffPatients, $doc1Id, $dayCap) {
            app(CreateAppointmentAction::class)->execute([
                'patient_id' => $diffPatients[$w],
                'dentist_user_id' => $doc1Id,
                'appointment_day' => $dayCap,
                'selected_slots' => ['10:00:00'],
            ], $actor, $cTCtx, $cBCtx);
        });
        DB::reconnect();
        TenantContext::set($this->getTenantContext());
        BranchContext::set($this->getBranchContext($this->branchA));
        $this->assertSame(3, $winsDiff, 'Exactly 3 of 4 simultaneous different-patient bookings must succeed for cap=3.');

        // (B) 4 requests for the SAME patient across doctors -> 1 win, 3 reject
        DB::disconnect();
        $winsSame = $runFourWorkers(function (int $w, User $actor, TenantContext $cTCtx, BranchContext $cBCtx) use ($samePatientId, $docIds, $daySame) {
            app(CreateAppointmentAction::class)->execute([
                'patient_id' => $samePatientId,
                'dentist_user_id' => $docIds[$w],
                'appointment_day' => $daySame,
                'selected_slots' => ['11:00:00'],
            ], $actor, $cTCtx, $cBCtx);
        });
        DB::reconnect();
        TenantContext::set($this->getTenantContext());
        BranchContext::set($this->getBranchContext($this->branchA));
        $this->assertSame(1, $winsSame, 'Exactly 1 of 4 simultaneous bookings for the same patient must succeed.');

        // (C) 4 simultaneous reschedules on same appointment revision -> 1 win, 3 reject
        DB::disconnect();
        $winsEdit = $runFourWorkers(function (int $w, User $actor, TenantContext $cTCtx, BranchContext $cBCtx) use ($targetApptId, $dayMove) {
            $apptModel = Appointment::withoutGlobalScopes()->findOrFail($targetApptId);
            $targetSlot = sprintf('%02d:00:00', 12 + $w);
            app(RescheduleAppointmentAction::class)->execute($apptModel, [
                'appointment_day' => $dayMove,
                'selected_slot' => $targetSlot,
                'expected_revision' => 1,
            ], $actor, $cTCtx, $cBCtx);
        });
        DB::reconnect();
        TenantContext::set($this->getTenantContext());
        BranchContext::set($this->getBranchContext($this->branchA));
        $this->assertSame(1, $winsEdit, 'Exactly 1 of 4 simultaneous reschedules on the same appointment must succeed.');
        $this->assertSame(2, (int) Appointment::withoutGlobalScopes()->findOrFail($targetApptId)->revision);
    }
}
