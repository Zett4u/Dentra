<?php

namespace Tests\Feature\Admin;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Actions\CreateAppointmentAction;
use App\Domains\Appointment\Actions\RescheduleAppointmentAction;
use App\Domains\Appointment\Services\DentistAvailabilityService;
use App\Domains\Notification\Services\ClinicEmailIdentityResolver;
use App\Mail\ClinicalReceiptMail;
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
use App\Models\TenantSubscription;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Exceptions\HttpResponseException;
use Tests\TestCase;

class BranchSourceOfTruthTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;
    private Branch $makatiBranch;
    private Branch $bgcBranch;
    private User $admin;
    private User $doctor;
    private User $reception;
    private Patient $patient;
    private DentistProfile $doctorProfile;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenant = Tenant::create([
            'name' => 'Dentra Smile Group',
            'slug' => 'dentra-smile-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'reply_to_email' => 'general.help@dentra.ph',
            'operations_mode' => 'team_based',
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'pro',
            'status' => 'active',
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addDays(25),
        ]);

        // Branch 1: Makati Flagship
        $this->makatiBranch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Makati Flagship Branch',
            'slug' => 'makati-' . uniqid(),
            'status' => 'active',
            'address' => '123 Ayala Ave, Makati City',
            'phone' => '+63 2 8123 4567',
            'reply_to_email' => 'makati.desk@dentra.ph',
            'timezone' => 'Asia/Manila',
            'operating_hours' => [
                'mon' => ['open' => true, 'start' => '09:00', 'end' => '18:00', 'break_start' => '12:00', 'break_end' => '13:00'],
                'tue' => ['open' => true, 'start' => '09:00', 'end' => '18:00', 'break_start' => '12:00', 'break_end' => '13:00'],
                'wed' => ['open' => true, 'start' => '09:00', 'end' => '18:00', 'break_start' => '12:00', 'break_end' => '13:00'],
                'thu' => ['open' => true, 'start' => '09:00', 'end' => '18:00', 'break_start' => '12:00', 'break_end' => '13:00'],
                'fri' => ['open' => true, 'start' => '09:00', 'end' => '18:00', 'break_start' => '12:00', 'break_end' => '13:00'],
                'sat' => ['open' => true, 'start' => '09:00', 'end' => '18:00', 'break_start' => '12:00', 'break_end' => '13:00'],
                'sun' => ['open' => false, 'start' => '09:00', 'end' => '18:00', 'break_start' => null, 'break_end' => null],
            ],
        ]);

        // Branch 2: BGC Satellite
        $this->bgcBranch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'BGC Satellite Branch',
            'slug' => 'bgc-' . uniqid(),
            'status' => 'active',
            'address' => '456 High Street, BGC, Taguig City',
            'phone' => '+63 2 8999 8888',
            'reply_to_email' => 'bgc.care@dentra.ph',
            'timezone' => 'Asia/Manila',
            'operating_hours' => [
                'mon' => ['open' => true, 'start' => '10:00', 'end' => '19:00', 'break_start' => '13:00', 'break_end' => '14:00'],
                'tue' => ['open' => true, 'start' => '10:00', 'end' => '19:00', 'break_start' => '13:00', 'break_end' => '14:00'],
                'wed' => ['open' => true, 'start' => '10:00', 'end' => '19:00', 'break_start' => '13:00', 'break_end' => '14:00'],
                'thu' => ['open' => true, 'start' => '10:00', 'end' => '19:00', 'break_start' => '13:00', 'break_end' => '14:00'],
                'fri' => ['open' => true, 'start' => '10:00', 'end' => '19:00', 'break_start' => '13:00', 'break_end' => '14:00'],
                'sat' => ['open' => true, 'start' => '10:00', 'end' => '17:00', 'break_start' => null, 'break_end' => null],
                'sun' => ['open' => false, 'start' => '10:00', 'end' => '17:00', 'break_start' => null, 'break_end' => null],
            ],
        ]);

        $this->admin = User::create([
            'first_name' => 'Maria',
            'last_name' => 'Santos',
            'name' => 'Dr. Maria Santos',
            'email' => 'admin.' . uniqid() . '@dentra.ph',
            'password' => bcrypt('password'),
            'role' => 'admin',
            'status' => 'active',
        ]);

        $this->doctor = User::create([
            'first_name' => 'David',
            'last_name' => 'Domingo',
            'name' => 'Dr. David Domingo',
            'email' => 'doctor.' . uniqid() . '@dentra.ph',
            'password' => bcrypt('password'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $this->reception = User::create([
            'first_name' => 'Carla',
            'last_name' => 'Lim',
            'name' => 'Carla Lim',
            'email' => 'reception.' . uniqid() . '@dentra.ph',
            'password' => bcrypt('password'),
            'role' => 'staff',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->admin->id,
            'role' => 'org_owner',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctor->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->reception->id,
            'role' => 'staff',
            'staff_category' => 'receptionist',
            'status' => 'active',
        ]);

        // Assign to both branches
        foreach ([$this->makatiBranch, $this->bgcBranch] as $b) {
            BranchMembership::create([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $b->id,
                'user_id' => $this->admin->id,
                'role' => 'branch_admin',
                'status' => 'active',
            ]);
            BranchMembership::create([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $b->id,
                'user_id' => $this->doctor->id,
                'role' => 'doctor',
                'status' => 'active',
            ]);
            BranchMembership::create([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $b->id,
                'user_id' => $this->reception->id,
                'role' => 'staff',
                'status' => 'active',
            ]);
        }

        $this->doctorProfile = DentistProfile::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctor->id,
            'primary_branch_id' => $this->makatiBranch->id,
            'license_number' => 'PRC-0099881',
            'specialization' => 'Orthodontics & General Dentistry',
            'can_prescribe' => true,
            'status' => 'active',
            'queue_status' => 'available',
        ]);
        $this->doctorProfile->verify($this->admin);

        // Doctor schedule across 08:00 - 19:00 Mon-Sat
        DentistSchedule::create([
            'tenant_id' => $this->tenant->id,
            'dentist_user_id' => $this->doctor->id,
            'branch_id' => null, // clinic-wide availability
            'mon_working' => true, 'mon_start' => '08:00:00', 'mon_end' => '19:00:00',
            'tue_working' => true, 'tue_start' => '08:00:00', 'tue_end' => '19:00:00',
            'wed_working' => true, 'wed_start' => '08:00:00', 'wed_end' => '19:00:00',
            'thu_working' => true, 'thu_start' => '08:00:00', 'thu_end' => '19:00:00',
            'fri_working' => true, 'fri_start' => '08:00:00', 'fri_end' => '19:00:00',
            'sat_working' => true, 'sat_start' => '08:00:00', 'sat_end' => '19:00:00',
            'sun_working' => false,
            'lunch_start' => '12:00:00',
            'lunch_end' => '13:00:00',
            'slot_duration_minutes' => 60,
        ]);

        $this->patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'DNT-2026-001',
            'first_name' => 'Roberto',
            'last_name' => 'Gomez',
            'email' => 'roberto.patient@example.com',
            'phone' => '+63 917 111 2222',
            'dob' => '1990-05-15',
            'gender' => 'male',
            'status' => 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenant->id,
            'patient_id' => $this->patient->id,
            'branch_id' => $this->makatiBranch->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);
        PatientBranchAssignment::create([
            'tenant_id' => $this->tenant->id,
            'patient_id' => $this->patient->id,
            'branch_id' => $this->bgcBranch->id,
            'assignment_type' => 'secondary',
            'assigned_at' => now(),
        ]);
    }

    private function actingInBranch(User $user, ?Branch $branch = null)
    {
        $targetBranch = $branch ?? $this->makatiBranch;
        $membership = TenantMembership::where('tenant_id', $this->tenant->id)->where('user_id', $user->id)->firstOrFail();
        $branchMem = BranchMembership::where('tenant_id', $this->tenant->id)
            ->where('branch_id', $targetBranch->id)
            ->where('user_id', $user->id)
            ->firstOrFail();

        TenantContext::set(new TenantContext(
            tenantId: (int) $this->tenant->id,
            tenantSlug: $this->tenant->slug,
            tenantName: $this->tenant->name,
            status: 'active',
            userId: (int) $user->id,
            role: $membership->role,
            timezone: 'Asia/Manila',
            currency: 'PHP',
            tenant: $this->tenant,
        ));

        BranchContext::set(new BranchContext(
            branchId: (int) $targetBranch->id,
            tenantId: (int) $this->tenant->id,
            branchName: $targetBranch->name,
            status: $targetBranch->status,
            userId: (int) $user->id,
            role: $branchMem->role,
            isOrgAdminBypass: in_array($membership->role, ['org_owner', 'admin'], true),
            branch: $targetBranch,
        ));

        return $this->actingAs($user)->withSession([
            'active_tenant_id' => $this->tenant->id,
            'active_branch_id' => $targetBranch->id,
        ]);
    }

    /**
     * Requirement: Multi-branch identity test.
     * BGC and Makati emails dynamically resolve distinct identity, addresses, phones, and Reply-To routes.
     */
    public function test_multi_branch_identity_and_dynamic_email_sender_and_reply_to(): void
    {
        $this->actingInBranch($this->admin, $this->makatiBranch);
        $resolver = app(ClinicEmailIdentityResolver::class);

        // 1. Resolve Makati Identity
        $makatiIdentity = $resolver->resolve(tenant: $this->tenant, branch: $this->makatiBranch);
        $this->assertEquals('Dentra Smile Group', $makatiIdentity->clinicName);
        $this->assertEquals('Makati Flagship Branch', $makatiIdentity->branchName);
        $this->assertEquals('Dentra Smile Group — Makati Flagship Branch', $makatiIdentity->senderName);
        $this->assertEquals('makati.desk@dentra.ph', $makatiIdentity->replyToEmail);
        $this->assertEquals('123 Ayala Ave, Makati City', $makatiIdentity->clinicAddress);
        $this->assertEquals('+63 2 8123 4567', $makatiIdentity->clinicPhone);

        // 2. Resolve BGC Identity
        $bgcIdentity = $resolver->resolve(tenant: $this->tenant, branch: $this->bgcBranch);
        $this->assertEquals('Dentra Smile Group', $bgcIdentity->clinicName);
        $this->assertEquals('BGC Satellite Branch', $bgcIdentity->branchName);
        $this->assertEquals('Dentra Smile Group — BGC Satellite Branch', $bgcIdentity->senderName);
        $this->assertEquals('bgc.care@dentra.ph', $bgcIdentity->replyToEmail);
        $this->assertEquals('456 High Street, BGC, Taguig City', $bgcIdentity->clinicAddress);
        $this->assertEquals('+63 2 8999 8888', $bgcIdentity->clinicPhone);

        // 3. Fallback when branch reply_to_email is empty: must fall back to tenant reply_to_email
        $fallbackBranch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Ortigas Express Branch',
            'slug' => 'ortigas-' . uniqid(),
            'status' => 'active',
            'reply_to_email' => null,
        ]);
        $fallbackIdentity = $resolver->resolve(tenant: $this->tenant, branch: $fallbackBranch);
        $this->assertEquals('general.help@dentra.ph', $fallbackIdentity->replyToEmail);

        // 4. ClinicalReceiptMail dynamic resolution for BGC visit
        $bgcVisit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->bgcBranch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'treating_doctor_id' => $this->doctor->id,
            'visit_type' => 'consultation',
            'status' => 'completed',
            'started_at' => now(),
            'completed_at' => now(),
            'receipt_number' => 'REC-BGC-1001',
            'total_billed' => 2500,
            'total_paid' => 2500,
            'balance_due' => 0,
        ]);

        $bgcMail = new ClinicalReceiptMail(visit: $bgcVisit);
        $bgcEnvelope = $bgcMail->envelope();
        $this->assertEquals('Dentra Smile Group — BGC Satellite Branch', $bgcEnvelope->from->name);
        $this->assertNotEmpty($bgcEnvelope->replyTo);
        $this->assertEquals('bgc.care@dentra.ph', $bgcEnvelope->replyTo[0]->address);
        $this->assertStringContainsString('Official Treatment Receipt [REC-BGC-1001] — Dentra Smile Group', $bgcEnvelope->subject);

        // 5. ClinicalReceiptMail dynamic resolution for Makati visit
        $makatiVisit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->makatiBranch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'treating_doctor_id' => $this->doctor->id,
            'visit_type' => 'consultation',
            'status' => 'completed',
            'started_at' => now(),
            'completed_at' => now(),
            'receipt_number' => 'REC-MKT-2002',
            'total_billed' => 5000,
            'total_paid' => 5000,
            'balance_due' => 0,
        ]);

        $makatiMail = new ClinicalReceiptMail(visit: $makatiVisit);
        $makatiEnvelope = $makatiMail->envelope();
        $this->assertEquals('Dentra Smile Group — Makati Flagship Branch', $makatiEnvelope->from->name);
        $this->assertEquals('makati.desk@dentra.ph', $makatiEnvelope->replyTo[0]->address);
    }

    /**
     * Requirement: Operating hours integration and doctor availability co-validation.
     */
    public function test_branch_operating_hours_integration_and_doctor_co_availability(): void
    {
        $this->actingInBranch($this->admin, $this->makatiBranch);
        $action = app(CreateAppointmentAction::class);
        $makatiCtx = BranchContext::current();

        // Find upcoming Monday and upcoming Sunday
        $nextMonday = CarbonImmutable::now('Asia/Manila')->next(\Carbon\CarbonInterface::MONDAY)->toDateString();
        $nextSunday = CarbonImmutable::now('Asia/Manila')->next(\Carbon\CarbonInterface::SUNDAY)->toDateString();

        // 1. Booking on Sunday must fail because branch is closed on Sunday
        try {
            $action->execute([
                'patient_id' => $this->patient->id,
                'dentist_user_id' => $this->doctor->id,
                'appointment_day' => $nextSunday,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slot' => '10:00',
            ], $this->admin, TenantContext::current(), $makatiCtx);
            $this->fail('Expected Sunday booking to be rejected due to closed branch.');
        } catch (HttpResponseException $e) {
            $response = $e->getResponse();
            $this->assertEquals(409, $response->getStatusCode());
            $this->assertEquals('BRANCH_CLOSED_ON_DAY', json_decode($response->getContent(), true)['error']);
        }

        // 2. Booking before branch opening time (Makati opens at 09:00; doctor shift starts at 08:00)
        // Attempting 08:00 must fail because branch is closed before 09:00
        try {
            $action->execute([
                'patient_id' => $this->patient->id,
                'dentist_user_id' => $this->doctor->id,
                'appointment_day' => $nextMonday,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slot' => '08:00',
            ], $this->admin, TenantContext::current(), $makatiCtx);
            $this->fail('Expected 08:00 booking to be rejected because Makati branch opens at 09:00.');
        } catch (HttpResponseException $e) {
            $response = $e->getResponse();
            $this->assertEquals(409, $response->getStatusCode());
            $this->assertEquals('OUTSIDE_BRANCH_OPERATING_HOURS', json_decode($response->getContent(), true)['error']);
        }

        // 3. Booking overlapping branch break period (Makati break 12:00 - 13:00)
        try {
            $action->execute([
                'patient_id' => $this->patient->id,
                'dentist_user_id' => $this->doctor->id,
                'appointment_day' => $nextMonday,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slot' => '12:00',
            ], $this->admin, TenantContext::current(), $makatiCtx);
            $this->fail('Expected 12:00 booking to be rejected because of break period.');
        } catch (HttpResponseException $e) {
            $response = $e->getResponse();
            $this->assertEquals(409, $response->getStatusCode());
            $this->assertContains(json_decode($response->getContent(), true)['error'], ['LUNCH_BREAK_CONFLICT', 'BRANCH_BREAK_CONFLICT']);
        }

        // 4. Booking valid open slot at Makati (10:00)
        $appt = $action->execute([
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->doctor->id,
            'appointment_day' => $nextMonday,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '10:00',
        ], $this->admin, TenantContext::current(), $makatiCtx);

        $this->assertInstanceOf(Appointment::class, $appt);
        $this->assertEquals('10:00:00', substr((string) $appt->scheduled_start_at, 11, 8));

        // 5. Test DentistAvailabilityService co-availability slots:
        // At Makati (opens 09:00 - 18:00, break 12:00-13:00), 08:00 slot must not exist!
        $availService = app(DentistAvailabilityService::class);
        $makatiSlots = $availService->getAvailableSlots(
            $this->tenant->id,
            $this->makatiBranch->id,
            $this->doctor->id,
            $nextMonday
        );

        $times = array_column($makatiSlots['slots'], 'time');
        $this->assertNotContains('08:00:00', $times, 'Slot 08:00:00 must not be available when branch opens at 09:00.');
        $this->assertContains('09:00:00', $times);
        $this->assertNotContains('12:00:00', $times, 'Break time 12:00:00 must not be bookable.');
        $this->assertContains('14:00:00', $times);

        // Sunday slots on closed branch must report branch_closed
        $sundaySlots = $availService->getAvailableSlots(
            $this->tenant->id,
            $this->makatiBranch->id,
            $this->doctor->id,
            $nextSunday
        );
        $this->assertFalse($sundaySlots['is_working_day']);
        $this->assertEquals('branch_closed', $sundaySlots['reason']);

        // 6. Rescheduling must also respect branch operating hours
        $rescheduleAction = app(RescheduleAppointmentAction::class);
        try {
            $rescheduleAction->execute($appt, [
                'appointment_day' => $nextSunday,
                'selected_slot' => '10:00',
            ], $this->admin, TenantContext::current(), $makatiCtx);
            $this->fail('Reschedule to Sunday should be rejected.');
        } catch (HttpResponseException $e) {
            $this->assertEquals(409, $e->getResponse()->getStatusCode());
            $this->assertEquals('BRANCH_CLOSED_ON_DAY', json_decode($e->getResponse()->getContent(), true)['error']);
        }
    }

    /**
     * Requirement: Tenant isolation on branches and cross-tenant access blocked.
     */
    public function test_tenant_isolation_on_branches_and_cross_tenant_access_blocked(): void
    {
        TenantContext::clear();
        BranchContext::clear();

        $tenantB = Tenant::create([
            'name' => 'Competitor Dental',
            'slug' => 'competitor-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);
        TenantSubscription::create([
            'tenant_id' => $tenantB->id,
            'plan_code' => 'pro',
            'status' => 'active',
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addDays(25),
        ]);
        $branchB = Branch::create([
            'tenant_id' => $tenantB->id,
            'name' => 'Competitor Main Branch',
            'slug' => 'comp-main-' . uniqid(),
            'status' => 'active',
        ]);

        // Attempting to update Tenant B's branch while authenticated as Tenant A admin
        $response = $this->actingInBranch($this->admin, $this->makatiBranch)
            ->patch("/app/foundation/branches/{$branchB->id}", [
                'name' => 'Malicious Rename Attempt',
            ]);

        // Must fail with 404 ModelNotFoundException (scoped to tenant)
        $this->assertEquals(404, $response->getStatusCode());
        $this->assertEquals('Competitor Main Branch', $branchB->fresh()->name);
    }

    /**
     * Requirement: Canonical Branch Management CRUD with IANA Timezone.
     */
    public function test_admin_branch_crud_lifecycle_with_iana_timezone(): void
    {
        // 1. Create a new branch with IANA timezone 'Asia/Singapore'
        $createRes = $this->actingInBranch($this->admin, $this->makatiBranch)
            ->post('/app/foundation/branches', [
                'name' => 'Cebu IT Park Satellite',
                'address' => 'Tower 1, IT Park, Cebu City',
                'phone' => '+63 32 411 2222',
                'reply_to_email' => 'cebu.desk@dentra.ph',
                'timezone' => 'Asia/Singapore',
                'operating_hours' => Branch::getDefaultOperatingHours(),
            ]);

        $this->assertTrue($createRes->isSuccessful() || $createRes->isRedirection());
        $cebuBranch = Branch::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->where('name', 'Cebu IT Park Satellite')->first();
        $this->assertNotNull($cebuBranch);
        $this->assertEquals('Asia/Singapore', $cebuBranch->timezone);
        $this->assertEquals('Asia/Singapore', $cebuBranch->getTimezone());

        // 2. Update timezone to 'America/New_York'
        $updateRes = $this->actingInBranch($this->admin, $this->makatiBranch)
            ->patch("/app/foundation/branches/{$cebuBranch->id}", [
                'timezone' => 'America/New_York',
            ]);
        $this->assertTrue($updateRes->isSuccessful() || $updateRes->isRedirection());
        $freshCebu = Branch::withoutGlobalScopes()->findOrFail($cebuBranch->id);
        $this->assertEquals('America/New_York', $freshCebu->timezone);
        $this->assertEquals('America/New_York', $freshCebu->getTimezone());

        // 3. Invalid IANA timezone must be rejected
        $invalidRes = $this->actingInBranch($this->admin, $this->makatiBranch)
            ->patch("/app/foundation/branches/{$cebuBranch->id}", [
                'timezone' => 'Invalid/Fake_Zone',
            ]);
        $invalidRes->assertSessionHasErrors('timezone');
    }

    /**
     * Requirement: Address and Reply-To Email are required while Phone is optional for operational branches.
     */
    public function test_branch_creation_and_update_requires_address_and_reply_to_email_while_phone_is_optional(): void
    {
        // 1. Missing address and reply_to_email on creation fails validation; missing phone does not
        $invalidCreateRes = $this->actingInBranch($this->admin, $this->makatiBranch)
            ->post('/app/foundation/branches', [
                'name' => 'Incomplete Satellite Branch',
            ]);
        $invalidCreateRes->assertSessionHasErrors(['address', 'reply_to_email']);
        $invalidCreateRes->assertSessionDoesntHaveErrors(['phone']);

        // 2. Invalid reply-to email format fails validation
        $invalidEmailRes = $this->actingInBranch($this->admin, $this->makatiBranch)
            ->post('/app/foundation/branches', [
                'name' => 'Incomplete Satellite Branch',
                'address' => 'Some Address St',
                'reply_to_email' => 'not-an-email',
            ]);
        $invalidEmailRes->assertSessionHasErrors('reply_to_email');

        // 3. Creating without phone persists null phone cleanly
        $createdWithoutPhone = $this->actingInBranch($this->admin, $this->makatiBranch)
            ->post('/app/foundation/branches', [
                'name' => 'No Phone Satellite Branch',
                'address' => '123 Satellite Rd',
                'reply_to_email' => 'nophone@dentra.ph',
            ]);
        $this->assertTrue($createdWithoutPhone->isSuccessful() || $createdWithoutPhone->isRedirection());
        $noPhoneBranch = Branch::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->where('name', 'No Phone Satellite Branch')->firstOrFail();
        $this->assertNull($noPhoneBranch->phone);

        // 4. Empty string on update still fails for address/reply_to_email, while empty phone clears cleanly
        $emptyUpdateRes = $this->actingInBranch($this->admin, $this->makatiBranch)
            ->patch("/app/foundation/branches/{$this->makatiBranch->id}", [
                'address' => '',
                'phone' => '',
                'reply_to_email' => '',
            ]);
        $emptyUpdateRes->assertSessionHasErrors(['address', 'reply_to_email']);
        $emptyUpdateRes->assertSessionDoesntHaveErrors(['phone']);
    }
}
