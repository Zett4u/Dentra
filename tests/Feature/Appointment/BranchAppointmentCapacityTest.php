<?php

namespace Tests\Feature\Appointment;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Actions\CreateAppointmentAction;
use App\Domains\Appointment\Actions\RescheduleAppointmentAction;
use App\Domains\Appointment\Services\BranchCapacityService;
use App\Domains\Clinical\Actions\CompleteClinicalEncounterAction;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientVisit;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class BranchAppointmentCapacityTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenant;

    private Branch $branchA;

    private Branch $branchB;

    private User $admin;

    private User $receptionist;

    /** @var array<int, User> */
    private array $dentists = [];

    /** @var array<int, Patient> */
    private array $patients = [];

    private PatientCryptoService $cryptoService;

    protected function setUp(): void
    {
        parent::setUp();
        static::enforceSafeTestDatabase();
        static::verifyConnectedDatabaseInstance();
        MockSubscriptionProvider::clearOverrides();

        $this->cryptoService = app(PatientCryptoService::class);

        $this->tenant = Tenant::create([
            'name' => 'Dentra Capacity Clinic',
            'slug' => 'dentra-cap-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $hoursConfig = [
            'mon' => ['open' => true, 'start' => '08:00', 'end' => '18:00'],
            'tue' => ['open' => true, 'start' => '08:00', 'end' => '18:00'],
            'wed' => ['open' => true, 'start' => '08:00', 'end' => '18:00'],
            'thu' => ['open' => true, 'start' => '08:00', 'end' => '18:00'],
            'fri' => ['open' => true, 'start' => '08:00', 'end' => '18:00'],
            'sat' => ['open' => true, 'start' => '08:00', 'end' => '18:00'],
            'sun' => ['open' => false, 'start' => null, 'end' => null],
        ];

        $this->branchA = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Makati Flagship',
            'slug' => 'mkt-cap-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'address' => '123 Ayala Ave, Makati',
            'phone' => '+63 2 8888 0001',
            'reply_to_email' => 'makati@dentra.local',
            'operating_hours' => $hoursConfig,
            'max_appointments_per_hour' => 3,
            'default_appointment_duration_minutes' => 60,
            'booking_interval_minutes' => 60,
            'min_advance_booking_minutes' => 0,
            'max_booking_horizon_days' => 365,
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'BGC Branch',
            'slug' => 'bgc-cap-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'address' => '456 High Street, BGC',
            'phone' => '+63 2 8888 0002',
            'reply_to_email' => 'bgc@dentra.local',
            'operating_hours' => $hoursConfig,
            'max_appointments_per_hour' => 2,
            'default_appointment_duration_minutes' => 60,
            'booking_interval_minutes' => 60,
            'min_advance_booking_minutes' => 0,
            'max_booking_horizon_days' => 365,
        ]);

        $this->admin = User::create([
            'first_name' => 'Owner',
            'last_name' => 'Admin',
            'email' => 'owner.'.uniqid().'@dentra.local',
            'password' => bcrypt('Password123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->admin->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $this->receptionist = User::create([
            'first_name' => 'Staff',
            'last_name' => 'Receptionist',
            'email' => 'staff.'.uniqid().'@dentra.local',
            'password' => bcrypt('Password123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->receptionist->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        foreach ([$this->branchA, $this->branchB] as $branch) {
            BranchMembership::create([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $branch->id,
                'user_id' => $this->receptionist->id,
                'role' => 'staff',
                'status' => 'active',
            ]);
        }

        // Create 4 verified dentists working 08:00-18:00 cleanly
        for ($i = 1; $i <= 4; $i++) {
            $doc = User::create([
                'first_name' => "Doctor{$i}",
                'last_name' => 'Dentist',
                'email' => "doc{$i}.".uniqid().'@dentra.local',
                'password' => bcrypt('Password123!'),
                'role' => 'doctor',
                'status' => 'active',
            ]);
            TenantMembership::create([
                'tenant_id' => $this->tenant->id,
                'user_id' => $doc->id,
                'role' => 'doctor',
                'status' => 'active',
                'joined_at' => now(),
            ]);
            $profile = DentistProfile::create([
                'tenant_id' => $this->tenant->id,
                'user_id' => $doc->id,
                'license_number' => 'PRC-CAP-'.$i,
                'specialization' => 'General',
                'can_prescribe' => true,
                'can_supervise' => true,
            ]);
            $profile->verify($this->admin);

            foreach ([$this->branchA, $this->branchB] as $branch) {
                BranchMembership::create([
                    'tenant_id' => $this->tenant->id,
                    'branch_id' => $branch->id,
                    'user_id' => $doc->id,
                    'role' => 'doctor',
                    'status' => 'active',
                ]);
                DentistSchedule::create([
                    'tenant_id' => $this->tenant->id,
                    'dentist_user_id' => $doc->id,
                    'branch_id' => $branch->id,
                    'mon_working' => true, 'mon_start' => '08:00:00', 'mon_end' => '18:00:00',
                    'tue_working' => true, 'tue_start' => '08:00:00', 'tue_end' => '18:00:00',
                    'wed_working' => true, 'wed_start' => '08:00:00', 'wed_end' => '18:00:00',
                    'thu_working' => true, 'thu_start' => '08:00:00', 'thu_end' => '18:00:00',
                    'fri_working' => true, 'fri_start' => '08:00:00', 'fri_end' => '18:00:00',
                    'sat_working' => true, 'sat_start' => '08:00:00', 'sat_end' => '18:00:00',
                    'sun_working' => false,
                ]);
            }
            $this->dentists[$i] = $doc;
        }

        // Create 5 patients assigned to both branches
        for ($i = 1; $i <= 5; $i++) {
            $phoneEnc = $this->cryptoService->encryptPhone("+63917000000{$i}");
            $emailEnc = $this->cryptoService->encryptEmail("patient{$i}.cap.".uniqid().'@dentra.local');
            $pt = Patient::create([
                'tenant_id' => $this->tenant->id,
                'chart_number' => 'CAP-'.str_pad((string) $i, 4, '0', STR_PAD_LEFT).'-'.rand(100, 999),
                'first_name' => "Patient{$i}",
                'last_name' => 'CapTest',
                'dob' => '1992-05-10',
                'gender' => 'female',
                'phone_ciphertext' => $phoneEnc['ciphertext'],
                'phone_lookup_hmac' => $phoneEnc['hmac'],
                'email_ciphertext' => $emailEnc['ciphertext'],
                'email_lookup_hmac' => $emailEnc['hmac'],
                'status' => 'active',
            ]);
            foreach ([$this->branchA, $this->branchB] as $branch) {
                PatientBranchAssignment::create([
                    'tenant_id' => $this->tenant->id,
                    'branch_id' => $branch->id,
                    'patient_id' => $pt->id,
                    'assignment_type' => $branch->id === $this->branchA->id ? 'primary' : 'secondary',
                    'assigned_at' => now(),
                ]);
            }
            $this->patients[$i] = $pt;
        }

        TenantContext::set($this->getTenantContext());
        BranchContext::set($this->getBranchContext());
    }

    protected function tearDown(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        parent::tearDown();
    }

    private function getTenantContext(?User $actor = null, string $role = 'staff'): TenantContext
    {
        $user = $actor ?? $this->receptionist;

        return new TenantContext(
            $this->tenant->id,
            $this->tenant->slug,
            $this->tenant->name,
            'active',
            $user->id,
            $role
        );
    }

    private function getBranchContext(?Branch $branch = null, ?User $actor = null, string $role = 'staff', bool $bypass = false): BranchContext
    {
        $b = $branch ?? $this->branchA;
        $user = $actor ?? $this->receptionist;

        return new BranchContext(
            $b->id,
            $this->tenant->id,
            $b->name,
            'active',
            $user->id,
            $role,
            $bypass
        );
    }

    private function getFutureWorkingDay(int $offsetDays = 10): string
    {
        $day = CarbonImmutable::now('Asia/Manila')->addDays($offsetDays);
        while ($day->isSunday()) {
            $day = $day->addDay();
        }

        return $day->format('Y-m-d');
    }

    /**
     * Test 1: Branch capacity configuration & authorization.
     */
    public function test_branch_capacity_configuration_persists_and_authorizes_properly(): void
    {
        $response = $this->actingAs($this->admin)
            ->withSession([
                'active_tenant_id' => $this->tenant->id,
                'active_branch_id' => $this->branchA->id,
            ])
            ->patchJson("/app/foundation/branches/{$this->branchA->id}", [
                'name' => 'Makati Flagship',
                'timezone' => 'Asia/Manila',
                'address' => '123 Ayala Ave',
                'phone' => '+63 2 8888 0000',
                'reply_to_email' => 'makati@dentra.local',
                'max_appointments_per_hour' => 5,
                'default_appointment_duration_minutes' => 90,
                'booking_interval_minutes' => 60,
                'min_advance_booking_minutes' => 120,
                'max_booking_horizon_days' => 90,
                'blocked_dates' => [
                    ['date' => '2026-12-25', 'reason' => 'Christmas Holiday'],
                ],
            ]);

        $response->assertStatus(200);
        $fresh = $this->branchA->fresh();
        $this->assertSame(5, $fresh->getMaxAppointmentsPerHour());
        $this->assertSame(90, $fresh->getDefaultAppointmentDurationMinutes());
        $this->assertSame(60, $fresh->getBookingIntervalMinutes());
        $this->assertSame(120, $fresh->getMinAdvanceBookingMinutes());
        $this->assertSame(90, $fresh->getMaxBookingHorizonDays());
        $this->assertTrue($fresh->isDateBlocked('2026-12-25'));
        $this->assertSame('Christmas Holiday', $fresh->getBlockedDateReason('2026-12-25'));

        // Non-admin receptionist cannot modify branch capacity config
        $forbidden = $this->actingAs($this->receptionist)
            ->withSession([
                'active_tenant_id' => $this->tenant->id,
                'active_branch_id' => $this->branchA->id,
            ])
            ->patchJson("/app/foundation/branches/{$this->branchA->id}", [
                'name' => 'Tampered',
                'address' => '123 Ayala Ave',
                'phone' => '+63 2 8888 0000',
                'reply_to_email' => 'makati@dentra.local',
                'max_appointments_per_hour' => 99,
            ]);
        $forbidden->assertStatus(403);
    }

    /**
     * Test 2 & 3: Max 3/hour allows 3 appointments and rejects 4th across doctors.
     */
    public function test_three_one_hour_appointments_succeed_and_fourth_in_full_hour_rejected(): void
    {
        $day = $this->getFutureWorkingDay(5);
        $createAction = app(CreateAppointmentAction::class);
        $tCtx = $this->getTenantContext();
        $bCtx = $this->getBranchContext();

        for ($i = 1; $i <= 3; $i++) {
            $appt = $createAction->execute([
                'patient_id' => $this->patients[$i]->id,
                'dentist_user_id' => $this->dentists[$i]->id,
                'appointment_day' => $day,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slot' => '09:00:00',
            ], $this->receptionist, $tCtx, $bCtx);
            $this->assertSame(60, (int) $appt->duration_minutes);
        }

        // Availability endpoint must now report 09:00 as unavailable due to branch_capacity_full
        $availResponse = $this->actingAs($this->receptionist)
            ->withSession([
                'active_tenant_id' => $this->tenant->id,
                'active_branch_id' => $this->branchA->id,
            ])
            ->getJson("/app/calendar/slots?dentist_user_id={$this->dentists[4]->id}&appointment_day={$day}");
        $availResponse->assertStatus(200);
        $slots = collect($availResponse->json('data.slots'));
        $slot09 = $slots->firstWhere('time', '09:00:00');
        $this->assertFalse($slot09['available']);
        $this->assertSame(0, $slot09['remaining']);
        $this->assertSame(3, $slot09['capacity']);
        $this->assertSame('branch_capacity_full', $slot09['conflict_reason']);

        // Restore context cleared by HTTP middleware before direct action call
        TenantContext::set($tCtx);
        BranchContext::set($bCtx);

        // 4th booking attempt at 09:00 with Doctor 4 fails with 409 branch_hourly_capacity_exceeded
        try {
            $createAction->execute([
                'patient_id' => $this->patients[4]->id,
                'dentist_user_id' => $this->dentists[4]->id,
                'appointment_day' => $day,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slot' => '09:00:00',
            ], $this->receptionist, $tCtx, $bCtx);
            $this->fail('Expected 409 branch_hourly_capacity_exceeded');
        } catch (HttpResponseException $e) {
            $this->assertSame(409, $e->getResponse()->getStatusCode());
            $json = json_decode($e->getResponse()->getContent(), true);
            $this->assertSame('branch_hourly_capacity_exceeded', $json['error'] ?? null);
        }
    }

    /**
     * Test 4, 5 & 6: Multi-hour consecutive booking (3 hours) fills all 3 hourly buckets, rejects 4th, and rejects nonconsecutive slots.
     */
    public function test_multi_hour_consecutive_booking_spans_all_hours_and_rejects_nonconsecutive(): void
    {
        $day = $this->getFutureWorkingDay(7);
        $createAction = app(CreateAppointmentAction::class);
        $tCtx = $this->getTenantContext();
        $bCtx = $this->getBranchContext();

        // Book 3x consecutive 3-hour blocks across Doctors 1..3 covering 08:00-11:00
        for ($i = 1; $i <= 3; $i++) {
            $appt = $createAction->execute([
                'patient_id' => $this->patients[$i]->id,
                'dentist_user_id' => $this->dentists[$i]->id,
                'appointment_day' => $day,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slots' => ['08:00:00', '09:00:00', '10:00:00'],
            ], $this->receptionist, $tCtx, $bCtx);
            $this->assertSame(180, (int) $appt->duration_minutes);
            $this->assertSame("{$day} 08:00:00", $appt->scheduled_start_at->format('Y-m-d H:i:s'));
            $this->assertSame("{$day} 11:00:00", $appt->scheduled_end_at->format('Y-m-d H:i:s'));
        }

        $capacityReport = app(BranchCapacityService::class)->getBranchDayHourlyCapacity($this->branchA, $day);
        $this->assertSame(3, $capacityReport['hours']['08:00']['used']);
        $this->assertSame(0, $capacityReport['hours']['08:00']['remaining']);
        $this->assertSame(3, $capacityReport['hours']['09:00']['used']);
        $this->assertSame(3, $capacityReport['hours']['10:00']['used']);
        $this->assertSame(0, $capacityReport['hours']['11:00']['used']);
        $this->assertSame(3, $capacityReport['hours']['11:00']['remaining']);

        // 4th doctor booking at 10:00 rejected (full from 3-hour overlap)
        try {
            $createAction->execute([
                'patient_id' => $this->patients[4]->id,
                'dentist_user_id' => $this->dentists[4]->id,
                'appointment_day' => $day,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slots' => ['10:00:00', '11:00:00'],
            ], $this->receptionist, $tCtx, $bCtx);
            $this->fail('Expected 409 for partial overlap at 10:00');
        } catch (HttpResponseException $e) {
            $this->assertSame(409, $e->getResponse()->getStatusCode());
            $json = json_decode($e->getResponse()->getContent(), true);
            $this->assertSame('branch_hourly_capacity_exceeded', $json['error'] ?? null);
        }

        // Booking at 11:00-12:00 succeeds cleanly
        $appt11 = $createAction->execute([
            'patient_id' => $this->patients[4]->id,
            'dentist_user_id' => $this->dentists[4]->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slots' => ['11:00:00'],
        ], $this->receptionist, $tCtx, $bCtx);
        $this->assertSame(60, (int) $appt11->duration_minutes);

        // Nonconsecutive selection ['13:00:00', '15:00:00'] is rejected with 422 NONCONSECUTIVE_SLOTS
        try {
            $createAction->execute([
                'patient_id' => $this->patients[5]->id,
                'dentist_user_id' => $this->dentists[4]->id,
                'appointment_day' => $day,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slots' => ['13:00:00', '15:00:00'],
            ], $this->receptionist, $tCtx, $bCtx);
            $this->fail('Expected 422 NONCONSECUTIVE_SLOTS');
        } catch (HttpResponseException $e) {
            $this->assertSame(422, $e->getResponse()->getStatusCode());
            $json = json_decode($e->getResponse()->getContent(), true);
            $this->assertSame('NONCONSECUTIVE_SLOTS', $json['error'] ?? null);
        }
    }

    /**
     * Test 7 & 8: Partial-hour overlaps and half-open adjacent boundary accuracy.
     */
    public function test_partial_hour_overlaps_and_adjacent_boundaries_count_accurately(): void
    {
        $day = $this->getFutureWorkingDay(8);

        // Create 90-min (08:30-10:00) and adjacent (08:00-09:00, 09:00-10:00)
        Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patients[1]->id,
            'dentist_user_id' => $this->dentists[1]->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'duration_minutes' => 90,
            'scheduled_start_at' => "{$day} 08:30:00",
            'scheduled_end_at' => "{$day} 10:00:00",
            'status' => 'confirmed',
        ]);
        Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patients[2]->id,
            'dentist_user_id' => $this->dentists[2]->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'duration_minutes' => 60,
            'scheduled_start_at' => "{$day} 08:00:00",
            'scheduled_end_at' => "{$day} 09:00:00",
            'status' => 'confirmed',
        ]);
        Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patients[3]->id,
            'dentist_user_id' => $this->dentists[2]->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'duration_minutes' => 60,
            'scheduled_start_at' => "{$day} 09:00:00",
            'scheduled_end_at' => "{$day} 10:00:00",
            'status' => 'confirmed',
        ]);

        $report = app(BranchCapacityService::class)->getBranchDayHourlyCapacity($this->branchA, $day);
        $this->assertSame(2, $report['hours']['08:00']['used']);
        $this->assertSame(2, $report['hours']['09:00']['used']);
        $this->assertSame(0, $report['hours']['10:00']['used']);
    }

    /**
     * Test 9 & 10: Cancellation, no_show, and completed release or do not consume branch capacity.
     */
    public function test_cancelled_no_show_and_completed_statuses_do_not_consume_capacity(): void
    {
        $day = $this->getFutureWorkingDay(9);
        $createAction = app(CreateAppointmentAction::class);
        $tCtx = $this->getTenantContext();
        $bCtx = $this->getBranchContext();

        $a1 = $createAction->execute([
            'patient_id' => $this->patients[1]->id,
            'dentist_user_id' => $this->dentists[1]->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '14:00:00',
        ], $this->receptionist, $tCtx, $bCtx);
        $a2 = $createAction->execute([
            'patient_id' => $this->patients[2]->id,
            'dentist_user_id' => $this->dentists[2]->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '14:00:00',
        ], $this->receptionist, $tCtx, $bCtx);
        $a3 = $createAction->execute([
            'patient_id' => $this->patients[3]->id,
            'dentist_user_id' => $this->dentists[3]->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '14:00:00',
        ], $this->receptionist, $tCtx, $bCtx);

        $a1->update(['status' => 'cancelled']);
        $a2->update(['status' => 'no_show']);
        $a3->update(['status' => 'completed']);

        $report = app(BranchCapacityService::class)->getBranchDayHourlyCapacity($this->branchA, $day);
        $this->assertSame(0, $report['hours']['14:00']['used']);
        $this->assertSame(3, $report['hours']['14:00']['remaining']);

        $a4 = $createAction->execute([
            'patient_id' => $this->patients[4]->id,
            'dentist_user_id' => $this->dentists[4]->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '14:00:00',
        ], $this->receptionist, $tCtx, $bCtx);
        $this->assertNotNull($a4->id);
    }

    /**
     * Test 11 & 12: Editing duration excludes self & validates newly overlapped hours; rescheduling releases old hours atomically.
     */
    public function test_edit_excludes_self_and_reschedule_releases_and_revalidates_across_hours(): void
    {
        $day = $this->getFutureWorkingDay(10);
        $createAction = app(CreateAppointmentAction::class);
        $rescheduleAction = app(RescheduleAppointmentAction::class);
        $tCtx = $this->getTenantContext();
        $bCtx = $this->getBranchContext();

        // Fill 08:00-09:00 to max 3/3
        $target = $createAction->execute([
            'patient_id' => $this->patients[1]->id,
            'dentist_user_id' => $this->dentists[1]->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '08:00:00',
        ], $this->receptionist, $tCtx, $bCtx);
        $createAction->execute([
            'patient_id' => $this->patients[2]->id,
            'dentist_user_id' => $this->dentists[2]->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '08:00:00',
        ], $this->receptionist, $tCtx, $bCtx);
        $createAction->execute([
            'patient_id' => $this->patients[3]->id,
            'dentist_user_id' => $this->dentists[3]->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '08:00:00',
        ], $this->receptionist, $tCtx, $bCtx);

        // Extend $target in-place from [08:00] to [08:00, 09:00, 10:00]
        $extended = $rescheduleAction->execute($target, [
            'appointment_day' => $day,
            'selected_slots' => ['08:00:00', '09:00:00', '10:00:00'],
            'expected_revision' => (int) $target->revision,
        ], $this->receptionist, $tCtx, $bCtx);
        $this->assertSame(180, (int) $extended->duration_minutes);
        $this->assertSame("{$day} 11:00:00", $extended->scheduled_end_at->format('Y-m-d H:i:s'));

        // Move $extended cleanly to 13:00-15:00 -> releases 08:00/09:00/10:00
        $moved = $rescheduleAction->execute($extended, [
            'appointment_day' => $day,
            'selected_slots' => ['13:00:00', '14:00:00'],
            'expected_revision' => (int) $extended->revision,
        ], $this->receptionist, $tCtx, $bCtx);
        $this->assertSame(120, (int) $moved->duration_minutes);

        $report = app(BranchCapacityService::class)->getBranchDayHourlyCapacity($this->branchA, $day);
        $this->assertSame(2, $report['hours']['08:00']['used']);
        $this->assertSame(0, $report['hours']['09:00']['used']);
        $this->assertSame(1, $report['hours']['13:00']['used']);
        $this->assertSame(1, $report['hours']['14:00']['used']);
    }

    /**
     * Test 13 & 14: Branch independence within tenant and strict tenant isolation.
     */
    public function test_branch_and_tenant_capacity_isolation(): void
    {
        $day = $this->getFutureWorkingDay(11);
        $createAction = app(CreateAppointmentAction::class);
        $tCtx = $this->getTenantContext($this->admin, 'org_owner');
        $bCtxA = $this->getBranchContext($this->branchA, $this->admin, 'org_owner', true);
        $bCtxB = $this->getBranchContext($this->branchB, $this->admin, 'org_owner', true);

        BranchContext::set($bCtxB);
        $createAction->execute([
            'patient_id' => $this->patients[1]->id,
            'dentist_user_id' => $this->dentists[1]->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '09:00:00',
        ], $this->admin, $tCtx, $bCtxB);
        $createAction->execute([
            'patient_id' => $this->patients[2]->id,
            'dentist_user_id' => $this->dentists[2]->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '09:00:00',
        ], $this->admin, $tCtx, $bCtxB);

        // Branch A still succeeds at 09:00 while Branch B is full!
        BranchContext::set($bCtxA);
        $branchABooking = $createAction->execute([
            'patient_id' => $this->patients[3]->id,
            'dentist_user_id' => $this->dentists[3]->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '09:00:00',
        ], $this->admin, $tCtx, $bCtxA);
        $this->assertSame($this->branchA->id, (int) $branchABooking->branch_id);

        // Cross-tenant branch isolation
        TenantContext::clear();
        BranchContext::clear();
        $otherTenant = Tenant::create([
            'name' => 'Foreign Tenant Clinic',
            'slug' => 'foreign-cap-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);
        $otherBranch = Branch::create([
            'tenant_id' => $otherTenant->id,
            'name' => 'Foreign Branch',
            'slug' => 'foreign-br-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'address' => '789 Cebu',
            'phone' => '+63 32 8888 0000',
            'reply_to_email' => 'cebu@foreign.local',
            'max_appointments_per_hour' => 1,
        ]);
        TenantContext::set($this->getTenantContext());
        BranchContext::set($this->getBranchContext());

        // Client-supplied foreign branch_id on capacity endpoint is ignored; capacity remains strictly locked to active session branch A
        $leakResp = $this->actingAs($this->admin)
            ->withSession([
                'active_tenant_id' => $this->tenant->id,
                'active_branch_id' => $this->branchA->id,
            ])
            ->getJson("/app/calendar/capacity?appointment_day={$day}&branch_id={$otherBranch->id}");
        $leakResp->assertStatus(200);
        $this->assertSame($this->branchA->id, (int) $leakResp->json('data.branch_id'));
        $this->assertSame(3, (int) $leakResp->json('data.max_appointments_per_hour'));
    }

    /**
     * Global Active Branch Switcher & Strict Branch Isolation Verification (Requirements 1, 2, 8).
     */
    public function test_global_active_branch_controls_appointments_isolates_org_owner_views_and_blocks_unauthorized_switches(): void
    {
        $day = $this->getFutureWorkingDay(15);
        $createAction = app(CreateAppointmentAction::class);
        $tCtx = $this->getTenantContext($this->admin, 'org_owner');
        $bCtxA = $this->getBranchContext($this->branchA, $this->admin, 'org_owner', true);
        $bCtxB = $this->getBranchContext($this->branchB, $this->admin, 'org_owner', true);

        BranchContext::set($bCtxA);
        $apptA = $createAction->execute([
            'patient_id' => $this->patients[1]->id,
            'dentist_user_id' => $this->dentists[1]->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '09:00:00',
            'purpose' => 'Makati Only Visit',
        ], $this->admin, $tCtx, $bCtxA);

        BranchContext::set($bCtxB);
        $apptB = $createAction->execute([
            'patient_id' => $this->patients[2]->id,
            'dentist_user_id' => $this->dentists[2]->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '10:00:00',
            'purpose' => 'BGC Only Visit',
        ], $this->admin, $tCtx, $bCtxB);

        // Unauthorized staff cannot switch to a branch they do not hold membership in (branch-restricted staff)
        $restrictedUser = User::create([
            'first_name' => 'SingleBranch',
            'last_name' => 'Staff',
            'email' => 'single.'.uniqid().'@dentra.local',
            'password' => bcrypt('Password123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $restrictedUser->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'user_id' => $restrictedUser->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $deniedSwitch = $this->actingAs($restrictedUser)
            ->withSession([
                'active_tenant_id' => $this->tenant->id,
                'active_branch_id' => $this->branchA->id,
            ])
            ->postJson('/app/context/switch-branch', ['branch_id' => $this->branchB->id]);
        $deniedSwitch->assertStatus(403);

        // Authorized org_owner switches via global /app/context/switch-branch to Branch A -> sees ONLY Branch A appointments & capacity=3
        $switchToA = $this->actingAs($this->admin)
            ->withSession([
                'active_tenant_id' => $this->tenant->id,
                'active_branch_id' => $this->branchB->id,
            ])
            ->postJson('/app/context/switch-branch', ['branch_id' => $this->branchA->id]);
        $switchToA->assertStatus(200)
            ->assertJsonPath('active_branch_id', $this->branchA->id);

        $dirA = $this->actingAs($this->admin)
            ->withSession([
                'active_tenant_id' => $this->tenant->id,
                'active_branch_id' => $this->branchA->id,
            ])
            ->getJson('/app/calendar/appointments?filter=all');
        $dirA->assertOk();
        $idsA = collect($dirA->json('data'))->pluck('id')->all();
        $this->assertContains($apptA->id, $idsA);
        $this->assertNotContains($apptB->id, $idsA);

        $slotsA = $this->actingAs($this->admin)
            ->withSession([
                'active_tenant_id' => $this->tenant->id,
                'active_branch_id' => $this->branchA->id,
            ])
            ->getJson("/app/calendar/slots?dentist_user_id={$this->dentists[3]->id}&appointment_day={$day}");
        $slotsA->assertOk()
            ->assertJsonPath('data.branch_config.max_appointments_per_hour', 3);

        // Switch active branch globally to Branch B -> sees ONLY Branch B appointments & capacity=2!
        $switchToB = $this->actingAs($this->admin)
            ->withSession([
                'active_tenant_id' => $this->tenant->id,
                'active_branch_id' => $this->branchA->id,
            ])
            ->postJson('/app/context/switch-branch', ['branch_id' => $this->branchB->id]);
        $switchToB->assertStatus(200)
            ->assertJsonPath('active_branch_id', $this->branchB->id);

        $dirB = $this->actingAs($this->admin)
            ->withSession([
                'active_tenant_id' => $this->tenant->id,
                'active_branch_id' => $this->branchB->id,
            ])
            ->getJson('/app/calendar/appointments?filter=all');
        $dirB->assertOk();
        $idsB = collect($dirB->json('data'))->pluck('id')->all();
        $this->assertContains($apptB->id, $idsB);
        $this->assertNotContains($apptA->id, $idsB);

        // Rescheduling Branch A appointment while Branch B is active fails fail-closed with 404
        $crossResched = $this->actingAs($this->admin)
            ->withSession([
                'active_tenant_id' => $this->tenant->id,
                'active_branch_id' => $this->branchB->id,
            ])
            ->patchJson("/app/appointments/{$apptA->id}/reschedule", [
                'appointment_day' => $day,
                'selected_slot' => '14:00:00',
                'expected_revision' => 1,
            ]);
        $crossResched->assertStatus(404);

        // Updating Branch A capacity preserves existing Branch A appointments intact
        $this->branchA->update(['max_appointments_per_hour' => 1]);
        $this->assertDatabaseHas('appointments', [
            'id' => $apptA->id,
            'branch_id' => $this->branchA->id,
            'status' => 'confirmed',
        ]);
    }

    /**
     * Test 15: Follow-up encounter completion & public online booking enforce branch capacity & blocked dates.
     */
    public function test_followup_and_online_booking_enforce_branch_capacity(): void
    {
        $day = $this->getFutureWorkingDay(12);
        $createAction = app(CreateAppointmentAction::class);
        $tCtx = $this->getTenantContext();
        $bCtx = $this->getBranchContext();

        // Fill 10:00 AM to capacity (3/3) at branchA
        for ($i = 1; $i <= 3; $i++) {
            $createAction->execute([
                'patient_id' => $this->patients[$i]->id,
                'dentist_user_id' => $this->dentists[$i]->id,
                'appointment_day' => $day,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slot' => '10:00:00',
            ], $this->receptionist, $tCtx, $bCtx);
        }

        // Public Online Booking at 10:00 AM must be rejected cleanly with 409 capacity error
        $onlineResp = $this->postJson("/clinic/{$this->tenant->slug}/book", [
            'branch_id' => $this->branchA->id,
            'dentist_user_id' => $this->dentists[4]->id,
            'appointment_day' => $day,
            'preferred_time' => '10:00',
            'first_name' => 'Walk',
            'last_name' => 'WebPatient',
            'email' => 'web@dentra.local',
            'phone' => '+639178889999',
        ]);
        $onlineResp->assertStatus(409);
        $this->assertSame('branch_hourly_capacity_exceeded', $onlineResp->json('error'));

        TenantContext::set($tCtx);
        BranchContext::set($bCtx);
        $this->assertSame(3, Appointment::where('branch_id', $this->branchA->id)->where('appointment_day', $day)->count());

        // Clinical Follow-Up inside CompleteClinicalEncounterAction also enforces 10:00 capacity!
        $todayAppt = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patients[4]->id,
            'dentist_user_id' => $this->dentists[4]->id,
            'appointment_day' => CarbonImmutable::now('Asia/Manila')->format('Y-m-d'),
            'scheduling_type' => 'open_time',
            'status' => 'seated',
        ]);
        $visit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patients[4]->id,
            'doctor_id' => $this->dentists[4]->id,
            'treating_doctor_id' => $this->dentists[4]->id,
            'appointment_id' => $todayAppt->id,
            'status' => 'open',
            'visit_type' => 'walk_in',
            'started_at' => now(),
        ]);

        TenantContext::set($this->getTenantContext($this->dentists[4], 'doctor'));
        BranchContext::set($this->getBranchContext($this->branchA, $this->dentists[4], 'doctor'));

        try {
            app(CompleteClinicalEncounterAction::class)->execute(
                $visit,
                $this->dentists[4],
                [
                    'clinical_summary' => 'Consultation done',
                    'follow_up_decision' => 'scheduled',
                    'follow_up_date' => $day,
                    'follow_up_time' => '10:00:00',
                    'follow_up_scheduling_type' => 'fixed_one_hour',
                    'follow_up_notes' => 'Review',
                ]
            );
            $this->fail('Expected follow-up to fail on full branch hour 10:00');
        } catch (HttpResponseException $e) {
            $this->assertSame(409, $e->getResponse()->getStatusCode());
            $json = json_decode($e->getResponse()->getContent(), true);
            $this->assertSame('branch_hourly_capacity_exceeded', $json['error'] ?? null);
        }
    }

    /**
     * Tests 16-19: Concurrency race, simultaneous multi-hour overlap, atomic rollback, and idempotency replay.
     */
    public function test_atomic_rollback_and_idempotency_under_hourly_capacity_contention(): void
    {
        $day = $this->getFutureWorkingDay(14);
        $createAction = app(CreateAppointmentAction::class);
        $tCtx = $this->getTenantContext();
        $bCtx = $this->getBranchContext();

        // Pre-fill 2 of 3 capacity at 15:00-16:00
        for ($i = 1; $i <= 2; $i++) {
            $createAction->execute([
                'patient_id' => $this->patients[$i]->id,
                'dentist_user_id' => $this->dentists[$i]->id,
                'appointment_day' => $day,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slot' => '15:00:00',
            ], $this->receptionist, $tCtx, $bCtx);
        }

        // Winner books [14:00, 15:00] consuming last 15:00 slot
        $winner = $createAction->execute([
            'patient_id' => $this->patients[3]->id,
            'dentist_user_id' => $this->dentists[3]->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slots' => ['14:00:00', '15:00:00'],
            'idempotency_key' => (string) Str::uuid(),
        ], $this->receptionist, $tCtx, $bCtx);

        $beforeCount = Appointment::where('branch_id', $this->branchA->id)->where('appointment_day', $day)->count();
        $beforeOutboxCount = DB::table('calendar_change_events')->count();

        // Doctor 4 requests [13:00, 14:00, 15:00] -> 15:00 FULL -> ENTIRE booking rolls back atomically!
        try {
            $createAction->execute([
                'patient_id' => $this->patients[4]->id,
                'dentist_user_id' => $this->dentists[4]->id,
                'appointment_day' => $day,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slots' => ['13:00:00', '14:00:00', '15:00:00'],
            ], $this->receptionist, $tCtx, $bCtx);
            $this->fail('Expected atomic rollback when final hour of multi-hour booking is full');
        } catch (HttpResponseException $e) {
            $this->assertSame(409, $e->getResponse()->getStatusCode());
        }

        $this->assertSame($beforeCount, Appointment::where('branch_id', $this->branchA->id)->where('appointment_day', $day)->count());
        $this->assertSame($beforeOutboxCount, DB::table('calendar_change_events')->count());

        // Idempotent HTTP retry with same Idempotency-Key returns same appointment & consumes only once
        $replayKey = (string) Str::uuid();
        $firstReq = $this->actingAs($this->receptionist)
            ->withSession([
                'active_tenant_id' => $this->tenant->id,
                'active_branch_id' => $this->branchA->id,
            ])
            ->withHeader('Idempotency-Key', $replayKey)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patients[5]->id,
                'dentist_user_id' => $this->dentists[4]->id,
                'appointment_day' => $day,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slots' => ['13:00:00', '14:00:00'],
            ]);
        $firstReq->assertStatus(201);
        $firstId = (int) $firstReq->json('appointment.id');

        $retryReq = $this->actingAs($this->receptionist)
            ->withSession([
                'active_tenant_id' => $this->tenant->id,
                'active_branch_id' => $this->branchA->id,
            ])
            ->withHeader('Idempotency-Key', $replayKey)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patients[5]->id,
                'dentist_user_id' => $this->dentists[4]->id,
                'appointment_day' => $day,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slots' => ['13:00:00', '14:00:00'],
            ]);
        $retryReq->assertStatus(201);
        $this->assertSame($firstId, (int) $retryReq->json('appointment.id'));
        $this->assertNotNull($winner->id);

        TenantContext::set($tCtx);
        BranchContext::set($bCtx);
        $report = app(BranchCapacityService::class)->getBranchDayHourlyCapacity($this->branchA, $day);
        $this->assertSame(1, $report['hours']['13:00']['used']);
        $this->assertSame(2, $report['hours']['14:00']['used']);
        $this->assertSame(3, $report['hours']['15:00']['used']);
    }
}
