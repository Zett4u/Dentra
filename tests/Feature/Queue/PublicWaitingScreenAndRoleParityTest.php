<?php

namespace Tests\Feature\Queue;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\Patient;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class PublicWaitingScreenAndRoleParityTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    private Tenant $tenantA;
    private Tenant $tenantB;
    private Branch $branchA1;
    private Branch $branchA2;
    private Branch $branchB;
    private User $orgAdminA;
    private User $receptionistA;
    private User $dentistA1;
    private User $dentistA2;
    private User $dentistB;
    private Patient $patientA1;
    private Patient $patientB1;
    private PatientCryptoService $cryptoService;

    protected function setUp(): void
    {
        parent::setUp();
        MockSubscriptionProvider::clearOverrides();
        $this->cryptoService = app(PatientCryptoService::class);

        // 1. Tenants
        $this->tenantA = Tenant::create([
            'name' => 'Dominguez Dental Aesthetics',
            'slug' => 'dominguez-dental-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->tenantB = Tenant::create([
            'name' => 'Cebu Smile Care',
            'slug' => 'cebu-smile-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        // 2. Branches
        $this->branchA1 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Silang Flagship Branch',
            'slug' => 'slg-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->branchA2 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Tagaytay Satellite Branch',
            'slug' => 'tgt-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Cebu Main Branch',
            'slug' => 'ceb-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        // 3. Users & Memberships
        $this->orgAdminA = User::create([
            'first_name' => 'Admin',
            'last_name' => 'Dominguez',
            'email' => 'admin@dominguez.local',
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->orgAdminA->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $this->receptionistA = User::create([
            'first_name' => 'Maria',
            'last_name' => 'Clara',
            'email' => 'maria@dominguez.local',
            'role' => 'staff',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->receptionistA->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->receptionistA->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $this->dentistA1 = User::create([
            'first_name' => 'Victoria',
            'last_name' => 'Dominguez',
            'email' => 'victoria@dominguez.local',
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA1->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->dentistA1->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $profileA1 = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA1->id,
            'license_number' => 'PRC-0012345',
            'specialization' => 'Cosmetic Dentistry',
            'can_prescribe' => true,
            'can_supervise' => true,
            'queue_status' => 'available',
        ]);
        $profileA1->verify($this->orgAdminA);

        $this->dentistA2 = User::create([
            'first_name' => 'Eduardo',
            'last_name' => 'Reyes',
            'email' => 'eduardo@dominguez.local',
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA2->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->dentistA2->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $profileA2 = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA2->id,
            'license_number' => 'PRC-0067890',
            'specialization' => 'Orthodontics',
            'can_prescribe' => true,
            'can_supervise' => true,
            'queue_status' => 'available',
        ]);
        $profileA2->verify($this->orgAdminA);

        $this->dentistB = User::create([
            'first_name' => 'Roberto',
            'last_name' => 'Santos',
            'email' => 'roberto@cebu.local',
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->dentistB->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'user_id' => $this->dentistB->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $profileB = DentistProfile::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->dentistB->id,
            'license_number' => 'PRC-0099999',
            'specialization' => 'Endodontics',
            'can_prescribe' => true,
            'can_supervise' => true,
            'queue_status' => 'available',
        ]);

        // Schedules
        $this->createDoctorSchedule($this->tenantA, $this->branchA1, $this->dentistA1);
        $this->createDoctorSchedule($this->tenantA, $this->branchA1, $this->dentistA2);

        // Patients
        $this->patientA1 = $this->createPatientRecord($this->tenantA, $this->branchA1, [
            'first_name' => 'Jose',
            'last_name' => 'Rizal',
            'phone' => '09171234567',
        ]);

        $this->patientB1 = $this->createPatientRecord($this->tenantB, $this->branchB, [
            'first_name' => 'Andres',
            'last_name' => 'Bonifacio',
            'phone' => '09187654321',
        ]);

        TenantContext::set(new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->receptionistA->id, 'staff'));
        BranchContext::set(new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->receptionistA->id, 'staff'));
    }

    protected function tearDown(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        MockSubscriptionProvider::clearOverrides();
        parent::tearDown();
    }

    private function createDoctorSchedule(Tenant $tenant, Branch $branch, User $dentist): void
    {
        DentistSchedule::create([
            'tenant_id' => $tenant->id,
            'dentist_user_id' => $dentist->id,
            'branch_id' => $branch->id,
            'mon_working' => true,
            'mon_start' => '09:00:00',
            'mon_end' => '17:00:00',
            'tue_working' => true,
            'tue_start' => '09:00:00',
            'tue_end' => '17:00:00',
            'wed_working' => true,
            'wed_start' => '09:00:00',
            'wed_end' => '17:00:00',
            'thu_working' => true,
            'thu_start' => '09:00:00',
            'thu_end' => '17:00:00',
            'fri_working' => true,
            'fri_start' => '09:00:00',
            'fri_end' => '17:00:00',
            'sat_working' => true,
            'sat_start' => '09:00:00',
            'sat_end' => '17:00:00',
            'sun_working' => false,
            'lunch_start' => '12:00:00',
            'lunch_end' => '13:00:00',
            'slot_duration_minutes' => 60,
        ]);
    }

    private function createPatientRecord(Tenant $tenant, Branch $branch, array $attrs = []): Patient
    {
        $rand = rand(1000000, 9999999);
        $phoneEnc = $this->cryptoService->encryptPhone($attrs['phone'] ?? "0917{$rand}");
        $emailEnc = $this->cryptoService->encryptEmail("patient.{$rand}@example.local");

        return Patient::create([
            'tenant_id' => $tenant->id,
            'chart_number' => 'CHR-'.rand(10000, 99999),
            'first_name' => $attrs['first_name'] ?? 'Juan',
            'last_name' => $attrs['last_name'] ?? 'Luna',
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'status' => 'active',
        ]);
    }

    private function createQueueTicket(Tenant $tenant, Branch $branch, Patient $patient, User $dentist, array $attrs = []): QueueTicket
    {
        $timezone = $branch->getTimezone() ?: 'Asia/Manila';

        return QueueTicket::create(array_merge([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'patient_id' => $patient->id,
            'dentist_user_id' => $dentist->id,
            'checked_in_by_user_id' => $this->receptionistA->id,
            'queue_date' => CarbonImmutable::now($timezone)->toDateString(),
            'queue_number' => 1,
            'queue_code' => 'W-001',
            'status' => 'waiting',
            'queue_type' => 'walk_in',
            'is_walk_in' => true,
            'check_in_time' => now(),
        ], $attrs));
    }

    public function test_authenticated_public_queue_display_renders_zero_phi_props(): void
    {
        // 1. Serving ticket
        $this->createQueueTicket($this->tenantA, $this->branchA1, $this->patientA1, $this->dentistA1, [
            'queue_number' => 1,
            'queue_code' => 'W-001',
            'status' => 'current',
            'started_at' => now(),
            'notes' => 'Confidential patient clinical complaint',
        ]);

        // 2. Waiting ticket
        $this->createQueueTicket($this->tenantA, $this->branchA1, $this->patientA1, $this->dentistA2, [
            'queue_number' => 2,
            'queue_code' => 'W-002',
            'status' => 'waiting',
        ]);

        $response = $this->actingAs($this->receptionistA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->get('/app/queue/public-display');

        $response->assertStatus(200);
        $response->assertInertia(fn ($page) => $page
            ->component('Queue/PublicDisplay')
            ->where('clinicName', 'Dominguez Dental Aesthetics')
            ->where('branchName', 'Silang Flagship Branch')
            ->has('servingTickets', 1)
            ->where('servingTickets.0.queue_code', 'W-001')
            ->where('servingTickets.0.dentist_name', 'Dr. Victoria Dominguez')
            ->has('waitingTickets', 1)
            ->where('waitingTickets.0.queue_code', 'W-002')
            ->where('waitingTickets.0.dentist_name', 'Dr. Eduardo Reyes')
        );

        // Strict ZERO-PHI Assertion: no patient names or sensitive clinical notes exposed
        $content = $response->getContent();
        $this->assertStringNotContainsString('Jose', $content);
        $this->assertStringNotContainsString('Rizal', $content);
        $this->assertStringNotContainsString('Confidential patient clinical complaint', $content);
        $this->assertStringNotContainsString($this->patientA1->chart_number, $content);
    }

    public function test_public_kiosk_url_renders_for_tenant_and_branch_slugs(): void
    {
        $this->createQueueTicket($this->tenantA, $this->branchA1, $this->patientA1, $this->dentistA1, [
            'queue_number' => 1,
            'queue_code' => 'W-001',
            'status' => 'current',
            'started_at' => now(),
        ]);

        // Unauthenticated visitor (Wall TV display)
        $response = $this->get("/display/{$this->tenantA->slug}/{$this->branchA1->slug}");
        $response->assertStatus(200);
        $response->assertInertia(fn ($page) => $page
            ->component('Queue/PublicDisplay')
            ->where('clinicName', 'Dominguez Dental Aesthetics')
            ->where('servingTickets.0.queue_code', 'W-001')
        );

        // Cross-tenant branch mismatch returns 404
        $crossRes = $this->get("/display/{$this->tenantA->slug}/{$this->branchB->slug}");
        $crossRes->assertStatus(404);
    }

    public function test_multi_tenant_isolation_queue_state_api_does_not_leak(): void
    {
        // Tenant A ticket
        $this->createQueueTicket($this->tenantA, $this->branchA1, $this->patientA1, $this->dentistA1, [
            'queue_number' => 1,
            'queue_code' => 'T-A01',
            'status' => 'current',
        ]);

        // Switch to Tenant B context to satisfy BelongsToTenant scope
        TenantContext::set(new TenantContext($this->tenantB->id, $this->tenantB->slug, $this->tenantB->name, 'active', $this->dentistB->id, 'doctor'));
        BranchContext::set(new BranchContext($this->branchB->id, $this->tenantB->id, $this->branchB->name, 'active', $this->dentistB->id, 'doctor'));

        // Tenant B ticket
        $this->createQueueTicket($this->tenantB, $this->branchB, $this->patientB1, $this->dentistB, [
            'queue_number' => 1,
            'queue_code' => 'T-B99',
            'status' => 'current',
            'checked_in_by_user_id' => $this->dentistB->id,
        ]);

        TenantContext::clear();
        BranchContext::clear();

        // Query Tenant A state
        $resA = $this->getJson("/display/{$this->tenantA->slug}/{$this->branchA1->slug}/state");
        $resA->assertStatus(200);
        $resA->assertJsonFragment(['queue_code' => 'T-A01']);
        $resA->assertJsonMissing(['queue_code' => 'T-B99']);

        // Query Tenant B state
        $resB = $this->getJson("/display/{$this->tenantB->slug}/{$this->branchB->slug}/state");
        $resB->assertStatus(200);
        $resB->assertJsonFragment(['queue_code' => 'T-B99']);
        $resB->assertJsonMissing(['queue_code' => 'T-A01']);
    }

    public function test_doctor_can_directly_check_in_scheduled_patient_from_dcc(): void
    {
        $today = CarbonImmutable::now('Asia/Manila')->toDateString();
        $appointment = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $today,
            'scheduled_start_at' => "{$today} 10:00:00",
            'scheduled_end_at' => "{$today} 11:00:00",
            'status' => 'confirmed',
            'revision' => 1,
            'notes' => 'Root canal therapy',
            'booked_by_user_id' => $this->dentistA1->id,
        ]);

        TenantContext::set(new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->dentistA1->id, 'doctor'));
        BranchContext::set(new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->dentistA1->id, 'doctor'));

        // Doctor performs check-in via queue ticket store endpoint
        $response = $this->actingAs($this->dentistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA1->id,
                'appointment_id' => $appointment->id,
                'dentist_user_id' => $this->dentistA1->id,
                'queue_type' => 'fixed_one_hour',
            ]);

        $response->assertStatus(201);
        $response->assertJson([
            'success' => true,
            'already_queued' => false,
        ]);
        $ticketCode = $response->json('queue_code');
        $this->assertNotEmpty($ticketCode);

        // Appointment transitioned to checked_in
        $this->assertDatabaseHas('appointments', [
            'id' => $appointment->id,
            'status' => 'checked_in',
        ]);

        // Queue ticket exists in database
        $this->assertDatabaseHas('queue_tickets', [
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'appointment_id' => $appointment->id,
            'dentist_user_id' => $this->dentistA1->id,
            'status' => 'waiting',
        ]);
    }

    public function test_doctor_can_directly_admit_walkin_to_own_chair_from_dcc(): void
    {
        TenantContext::set(new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->dentistA1->id, 'doctor'));
        BranchContext::set(new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->dentistA1->id, 'doctor'));

        // Doctor admits walk-in assigned to self from DCC
        $response = $this->actingAs($this->dentistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA1->id,
                'is_walk_in' => true,
                'queue_type' => 'walk_in',
            ]);

        $response->assertStatus(201);
        $response->assertJson([
            'success' => true,
            'already_queued' => false,
        ]);
        $ticketCode = $response->json('queue_code');
        $this->assertNotEmpty($ticketCode);

        $this->assertDatabaseHas('queue_tickets', [
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'is_walk_in' => 1,
            'status' => 'waiting',
        ]);
    }

    public function test_doctor_booking_lock_rejects_booking_for_another_dentist(): void
    {
        TenantContext::set(new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->dentistA1->id, 'doctor'));
        BranchContext::set(new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->dentistA1->id, 'doctor'));

        $futureDate = CarbonImmutable::now()->addDays(2);
        while ($futureDate->isSunday()) {
            $futureDate = $futureDate->addDay();
        }
        $dayStr = $futureDate->toDateString();

        // Dr. Victoria Dominguez attempts to book an appointment assigned to Dr. Eduardo Reyes -> 403
        $response = $this->actingAs($this->dentistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA2->id, // Another doctor
                'appointment_day' => $dayStr,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slot' => '10:00:00',
                'notes' => 'Attempting unauthorized assignment',
            ]);

        $response->assertStatus(403);
        $response->assertJson([
            'error' => 'DOCTOR_BOOKING_ROLE_LOCKED',
        ]);

        // Booking assigned to self succeeds -> 201
        $selfResponse = $this->actingAs($this->dentistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA1->id, // Self
                'appointment_day' => $dayStr,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slot' => '10:00:00',
                'notes' => 'Personal consultation booking',
            ]);

        $selfResponse->assertStatus(201);
    }

    public function test_walk_in_intake_primary_doctor_toggle_and_unassigned_pool(): void
    {
        TenantContext::set(new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->receptionistA->id, 'staff'));
        BranchContext::set(new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->receptionistA->id, 'staff'));

        // 1. Walk-in assigned to Primary Doctor (toggle ON)
        $assignedRes = $this->actingAs($this->receptionistA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA1->id,
                'is_walk_in' => true,
                'queue_type' => 'walk_in',
            ]);

        $assignedRes->assertStatus(201);
        $this->assertDatabaseHas('queue_tickets', [
            'id' => $assignedRes->json('ticket_id'),
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'is_walk_in' => true,
            'status' => 'waiting',
        ]);

        // 2. Walk-in for second patient to General Pool (toggle OFF -> dentist_user_id = null)
        $patient2 = $this->createPatientRecord($this->tenantA, $this->branchA1, [
            'first_name' => 'Apolinario',
            'last_name' => 'Mabini',
        ]);

        $unassignedRes = $this->actingAs($this->receptionistA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/queue/tickets', [
                'patient_id' => $patient2->id,
                'dentist_user_id' => null,
                'is_walk_in' => true,
                'queue_type' => 'walk_in',
            ]);

        $unassignedRes->assertStatus(201);
        $this->assertDatabaseHas('queue_tickets', [
            'id' => $unassignedRes->json('ticket_id'),
            'patient_id' => $patient2->id,
            'dentist_user_id' => null,
            'is_walk_in' => true,
        ]);
    }

    public function test_receptionist_and_admin_can_book_for_any_eligible_dentist(): void
    {
        TenantContext::set(new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->receptionistA->id, 'staff'));
        BranchContext::set(new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->receptionistA->id, 'staff'));

        $futureDate = CarbonImmutable::now()->addDays(3);
        while ($futureDate->isSunday()) {
            $futureDate = $futureDate->addDay();
        }
        $dayStr = $futureDate->toDateString();

        $patient2 = $this->createPatientRecord($this->tenantA, $this->branchA1, [
            'first_name' => 'Melchora',
            'last_name' => 'Aquino',
        ]);

        // Receptionist can book for Dr. Victoria
        $res1 = $this->actingAs($this->receptionistA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA1->id,
                'appointment_day' => $dayStr,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slot' => '10:00:00',
                'notes' => 'Reception booked for Dr. Victoria',
            ]);
        $res1->assertStatus(201);

        // Receptionist can also book for Dr. Eduardo for another patient
        $res2 = $this->actingAs($this->receptionistA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $patient2->id,
                'dentist_user_id' => $this->dentistA2->id,
                'appointment_day' => $dayStr,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slot' => '11:00:00',
                'notes' => 'Reception booked for Dr. Eduardo',
            ]);
        $res2->assertStatus(201);
    }
}
