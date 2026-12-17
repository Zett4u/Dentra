<?php

namespace Tests\Feature\Appointment;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Actions\CreateAppointmentAction;
use App\Domains\Appointment\Actions\CreateOpenTimeAppointmentAction;
use App\Domains\Appointment\Actions\RescheduleAppointmentAction;
use App\Domains\Appointment\Services\DentistAvailabilityService;
use App\Domains\Patient\Services\PatientCryptoService;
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
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Exceptions\HttpResponseException;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class BranchScheduleAvailabilityTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenant;

    private Branch $branchA;

    private Branch $branchB;

    private User $receptionist;

    private User $orgOwner;

    private User $doctor;

    private Patient $patientA;

    private Patient $patientB;

    protected function setUp(): void
    {
        parent::setUp();
        MockSubscriptionProvider::clearOverrides();

        $this->tenant = Tenant::create([
            'name' => 'Phase 9.4 Dental Clinic',
            'slug' => 'p94-dental-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        // Branch A: 10:00 AM - 6:00 PM (Mon-Sat, Sunday closed)
        $this->branchA = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Branch A (10-6)',
            'slug' => 'branch-a-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'operating_hours' => [
                'mon' => ['open' => true, 'start' => '10:00', 'end' => '18:00'],
                'tue' => ['open' => true, 'start' => '10:00', 'end' => '18:00'],
                'wed' => ['open' => true, 'start' => '10:00', 'end' => '18:00'],
                'thu' => ['open' => true, 'start' => '10:00', 'end' => '18:00'],
                'fri' => ['open' => true, 'start' => '10:00', 'end' => '18:00'],
                'sat' => ['open' => true, 'start' => '10:00', 'end' => '18:00'],
                'sun' => ['open' => false, 'start' => null, 'end' => null],
            ],
        ]);

        // Branch B: 8:00 AM - 5:00 PM (Mon-Fri, Sat/Sun closed)
        $this->branchB = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Branch B (8-5)',
            'slug' => 'branch-b-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'operating_hours' => [
                'mon' => ['open' => true, 'start' => '08:00', 'end' => '17:00'],
                'tue' => ['open' => true, 'start' => '08:00', 'end' => '17:00'],
                'wed' => ['open' => true, 'start' => '08:00', 'end' => '17:00'],
                'thu' => ['open' => true, 'start' => '08:00', 'end' => '17:00'],
                'fri' => ['open' => true, 'start' => '08:00', 'end' => '17:00'],
                'sat' => ['open' => false, 'start' => null, 'end' => null],
                'sun' => ['open' => false, 'start' => null, 'end' => null],
            ],
        ]);

        $this->receptionist = User::create([
            'first_name' => 'Pat',
            'last_name' => 'Reception',
            'email' => 'rec.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);

        $this->doctor = User::create([
            'first_name' => 'Cruz',
            'last_name' => 'Dentist',
            'email' => 'doc.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        foreach ([$this->receptionist, $this->doctor] as $user) {
            TenantMembership::create([
                'tenant_id' => $this->tenant->id,
                'user_id' => $user->id,
                'role' => $user->role,
                'status' => 'active',
                'joined_at' => now(),
            ]);
            foreach ([$this->branchA, $this->branchB] as $branch) {
                BranchMembership::create([
                    'tenant_id' => $this->tenant->id,
                    'branch_id' => $branch->id,
                    'user_id' => $user->id,
                    'role' => $user->role,
                    'status' => 'active',
                ]);
            }
        }

        $this->orgOwner = User::create([
            'first_name' => 'Vic',
            'last_name' => 'Owner',
            'email' => 'owner.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->orgOwner->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        TenantContext::set(new TenantContext($this->tenant->id, $this->tenant->slug, $this->tenant->name, 'active', $this->receptionist->id, 'staff'));

        $dentistProfile = DentistProfile::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctor->id,
            'license_number' => 'PRC-94001',
            'specialization' => 'General Dentistry',
        ]);
        $dentistProfile->verify($this->orgOwner);

        $this->patientA = $this->createPatient($this->branchA, 'Patient', 'Alpha');
        $this->patientB = $this->createPatient($this->branchB, 'Patient', 'Beta');
    }

    protected function tearDown(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        MockSubscriptionProvider::clearOverrides();
        parent::tearDown();
    }

    private function createPatient(Branch $branch, string $first, string $last): Patient
    {
        $crypto = app(PatientCryptoService::class);
        $rand = rand(1000000, 9999999);
        $phoneEnc = $crypto->encryptPhone("0917{$rand}");
        $emailEnc = $crypto->encryptEmail("p94.{$rand}@example.local");

        $patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'P94-'.uniqid(),
            'first_name' => $first,
            'last_name' => $last,
            'dob' => '1994-05-10',
            'gender' => 'other',
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
            'status' => 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenant->id,
            'patient_id' => $patient->id,
            'branch_id' => $branch->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);

        return $patient;
    }

    private function nextWeekday(int $isoDayOfWeek): string
    {
        $d = Carbon::now('Asia/Manila')->addDays(7);
        while ($d->dayOfWeekIso !== $isoDayOfWeek) {
            $d->addDay();
        }

        return $d->toDateString();
    }

    public function test_branch_a_and_branch_b_return_distinct_slots_without_custom_doctor_schedule(): void
    {
        $service = app(DentistAvailabilityService::class);
        $monday = $this->nextWeekday(Carbon::MONDAY);

        $slotsA = $service->getAvailableSlots($this->tenant->id, $this->branchA->id, $this->doctor->id, $monday);
        $slotsB = $service->getAvailableSlots($this->tenant->id, $this->branchB->id, $this->doctor->id, $monday);

        $timesA = array_column($slotsA['slots'], 'time');
        $timesB = array_column($slotsB['slots'], 'time');

        $this->assertSame('10:00:00', $timesA[0]);
        $this->assertSame('17:00:00', end($timesA));
        $this->assertNotContains('08:00:00', $timesA);
        $this->assertNotContains('09:00:00', $timesA);

        $this->assertSame('08:00:00', $timesB[0]);
        $this->assertSame('16:00:00', end($timesB));
        $this->assertNotContains('17:00:00', $timesB);
    }

    public function test_saturday_follows_per_branch_open_state_and_blocks_out_of_hours_booking(): void
    {
        $service = app(DentistAvailabilityService::class);
        $action = app(CreateAppointmentAction::class);
        $monday = $this->nextWeekday(Carbon::MONDAY);
        $saturday = $this->nextWeekday(Carbon::SATURDAY);

        $satA = $service->getAvailableSlots($this->tenant->id, $this->branchA->id, $this->doctor->id, $saturday);
        $satB = $service->getAvailableSlots($this->tenant->id, $this->branchB->id, $this->doctor->id, $saturday);

        $this->assertTrue($satA['is_working_day']);
        $this->assertFalse($satB['is_working_day']);
        $this->assertSame('branch_closed', $satB['reason']);

        $tenantCtx = new TenantContext($this->tenant->id, $this->tenant->slug, $this->tenant->name, 'active', $this->receptionist->id, 'staff');
        $branchACtx = new BranchContext($this->branchA->id, $this->tenant->id, $this->branchA->name, 'active', $this->receptionist->id, 'staff');

        try {
            $action->execute([
                'patient_id' => $this->patientA->id,
                'dentist_user_id' => $this->doctor->id,
                'scheduling_type' => 'fixed_one_hour',
                'appointment_day' => $monday,
                'selected_slot' => '08:00:00',
            ], $this->receptionist, $tenantCtx, $branchACtx);
            $this->fail('Expected out-of-hours booking at 08:00 for Branch A (10:00-18:00) to fail.');
        } catch (HttpResponseException $e) {
            $payload = $e->getResponse()->getData(true);
            $this->assertSame('OUTSIDE_BRANCH_OPERATING_HOURS', $payload['error'] ?? null);
        }
    }

    public function test_open_time_and_reschedule_enforce_branch_operating_hours(): void
    {
        $openAction = app(CreateOpenTimeAppointmentAction::class);
        $fixedAction = app(CreateAppointmentAction::class);
        $rescheduleAction = app(RescheduleAppointmentAction::class);

        $monday = $this->nextWeekday(Carbon::MONDAY);
        $saturday = $this->nextWeekday(Carbon::SATURDAY);
        $tenantCtx = new TenantContext($this->tenant->id, $this->tenant->slug, $this->tenant->name, 'active', $this->receptionist->id, 'staff');
        $branchACtx = new BranchContext($this->branchA->id, $this->tenant->id, $this->branchA->name, 'active', $this->receptionist->id, 'staff');
        $branchBCtx = new BranchContext($this->branchB->id, $this->tenant->id, $this->branchB->name, 'active', $this->receptionist->id, 'staff');

        // Open-Time on closed Saturday at Branch B must fail
        try {
            $openAction->execute([
                'patient_id' => $this->patientB->id,
                'dentist_user_id' => $this->doctor->id,
                'appointment_day' => $saturday,
            ], $this->receptionist, $tenantCtx, $branchBCtx);
            $this->fail('Expected open-time booking on closed Branch B Saturday to fail.');
        } catch (HttpResponseException $e) {
            $payload = $e->getResponse()->getData(true);
            $this->assertSame('BRANCH_CLOSED_ON_DAY', $payload['error'] ?? null);
        }

        // Reschedule into 17:00 slot on Branch A must succeed even with no custom DentistSchedule row
        $appt = $fixedAction->execute([
            'patient_id' => $this->patientA->id,
            'dentist_user_id' => $this->doctor->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $monday,
            'selected_slot' => '11:00:00',
        ], $this->receptionist, $tenantCtx, $branchACtx);

        $rescheduled = $rescheduleAction->execute($appt, [
            'appointment_day' => $monday,
            'selected_slot' => '17:00:00',
            'dentist_user_id' => $this->doctor->id,
            'expected_revision' => (int) ($appt->revision ?? 1),
            'reason' => 'Late afternoon move',
        ], $this->receptionist, $tenantCtx, $branchACtx);

        $this->assertSame("{$monday} 17:00:00", Carbon::parse($rescheduled->scheduled_start_at)->format('Y-m-d H:i:s'));

        // Doctor custom intersection: 09:00-15:00 on Branch A (10:00-18:00) with default 12:00-13:00 lunch yields 10:00, 11:00, 13:00, 14:00
        DentistSchedule::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'dentist_user_id' => $this->doctor->id,
            'mon_working' => true,
            'mon_start' => '09:00:00',
            'mon_end' => '15:00:00',
            'slot_duration_minutes' => 60,
        ]);

        $intersected = app(DentistAvailabilityService::class)->getAvailableSlots(
            $this->tenant->id,
            $this->branchA->id,
            $this->doctor->id,
            $monday
        );
        $intersectedTimes = array_column($intersected['slots'], 'time');
        $this->assertSame(['10:00:00', '11:00:00', '13:00:00', '14:00:00'], $intersectedTimes);
    }
}
