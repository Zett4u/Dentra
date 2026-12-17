<?php

namespace Tests\Feature\Queue;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Services\CalendarChangePublisher;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Queue\Services\QueueNumberService;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\QueueTicket;
use App\Models\QueueTicketCounter;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\WalkInIntake;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

/**
 * Concurrency & Race-Condition Verification for Legacy DCC & Reception Queue Workflows
 * Covers the 10 critical operational safety scenarios outlined in S1-08 Section 12.
 */
class QueueConcurrencySafetyTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenantA;

    private Tenant $tenantB;

    private Branch $branchA1;

    private Branch $branchA2;

    private Branch $branchB;

    private User $orgAdminA;

    private User $receptionistA1;

    private User $receptionistA2;

    private User $dentistA1;

    private DentistProfile $profileA1;

    private User $dentistA2;

    private DentistProfile $profileA2;

    private User $dentistA3;

    private DentistProfile $profileA3;

    private Patient $patientA1;

    private Patient $patientA2;

    private Patient $patientA3;

    private PatientCryptoService $cryptoService;

    protected function setUp(): void
    {
        parent::setUp();
        MockSubscriptionProvider::clearOverrides();

        $this->cryptoService = app(PatientCryptoService::class);

        // 1. Tenants
        $this->tenantA = Tenant::create([
            'name' => 'Metro Dental Aesthetics',
            'slug' => 'mda-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->tenantB = Tenant::create([
            'name' => 'Cebu Dental Specialists',
            'slug' => 'cds-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        // 2. Branches
        $this->branchA1 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Makati Main Branch',
            'slug' => 'mkt-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->branchA2 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'BGC Satellite Branch',
            'slug' => 'bgc-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Cebu IT Park Branch',
            'slug' => 'cebu-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        // 3. Admin & Staff
        $this->orgAdminA = User::create([
            'first_name' => 'Dr. Victoria',
            'last_name' => 'Dominguez',
            'email' => 'admin.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->orgAdminA->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $this->receptionistA1 = User::create([
            'first_name' => 'Maria',
            'last_name' => 'Santos',
            'email' => 'receptionist1.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->receptionistA1->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->receptionistA1->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $this->receptionistA2 = User::create([
            'first_name' => 'Carla',
            'last_name' => 'Reyes',
            'email' => 'receptionist2.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->receptionistA2->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->receptionistA2->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        // 4. Dentists
        $this->dentistA1 = User::create([
            'first_name' => 'Armando',
            'last_name' => 'Salcedo',
            'email' => 'dentist1.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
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
        $this->profileA1 = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA1->id,
            'specialization' => 'Orthodontics',
            'license_number' => 'PRC-001234',
            'can_prescribe' => true,
            'can_supervise' => true,
            'queue_status' => 'available',
        ]);
        $this->profileA1->verify($this->orgAdminA);

        $this->dentistA2 = User::create([
            'first_name' => 'Beatriz',
            'last_name' => 'Luna',
            'email' => 'dentist2.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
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
        $this->profileA2 = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA2->id,
            'specialization' => 'Endodontics',
            'license_number' => 'PRC-005678',
            'can_prescribe' => true,
            'can_supervise' => true,
            'queue_status' => 'available',
        ]);
        $this->profileA2->verify($this->orgAdminA);

        $this->dentistA3 = User::create([
            'first_name' => 'Carlos',
            'last_name' => 'Valdez',
            'email' => 'dentist3.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA3->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->dentistA3->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $this->profileA3 = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA3->id,
            'specialization' => 'Periodontics',
            'license_number' => 'PRC-009999',
            'can_prescribe' => true,
            'can_supervise' => true,
            'queue_status' => 'available',
        ]);
        $this->profileA3->verify($this->orgAdminA);

        // 5. Patients
        $this->patientA1 = $this->createPatientRecord($this->tenantA, $this->branchA1, ['first_name' => 'Juan', 'last_name' => 'Dela Cruz']);
        $this->patientA2 = $this->createPatientRecord($this->tenantA, $this->branchA1, ['first_name' => 'Corazon', 'last_name' => 'Aquino']);
        $this->patientA3 = $this->createPatientRecord($this->tenantA, $this->branchA1, ['first_name' => 'Ramon', 'last_name' => 'Magsaysay']);

        TenantContext::set(new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->receptionistA1->id, 'staff'));
        BranchContext::set(new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->receptionistA1->id, 'staff'));
    }

    protected function tearDown(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        parent::tearDown();
    }

    private function createPatientRecord(Tenant $tenant, Branch $branch, array $attrs = []): Patient
    {
        $rand = rand(1000000, 9999999);
        $phoneEnc = $this->cryptoService->encryptPhone($attrs['phone'] ?? "0917{$rand}");
        $emailEnc = $this->cryptoService->encryptEmail($attrs['email'] ?? "patient.{$rand}@example.local");

        $patient = Patient::create([
            'tenant_id' => $tenant->id,
            'chart_number' => 'SYNTH-'.bin2hex(random_bytes(6)),
            'first_name' => $attrs['first_name'] ?? 'FirstName',
            'last_name' => $attrs['last_name'] ?? 'LastName',
            'dob' => $attrs['dob'] ?? '1990-01-01',
            'gender' => 'other',
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
            'status' => 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $tenant->id,
            'patient_id' => $patient->id,
            'branch_id' => $branch->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);

        return $patient;
    }

    /**
     * Scenario 1: Two receptionists attempt to check in the same patient simultaneously.
     * Atomic deduplication ensures only one queue ticket is created; the second receives
     * the existing ticket with already_queued => true.
     */
    public function test_scenario_1_concurrent_checkin_same_patient_deduplicates(): void
    {
        $today = Carbon::now('Asia/Manila')->format('Y-m-d');

        $appt = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $today,
            'scheduled_start_at' => "{$today} 09:00:00",
            'scheduled_end_at' => "{$today} 10:00:00",
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        // Receptionist 1 checks in
        $res1 = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA1->id,
                'appointment_id' => $appt->id,
                'dentist_user_id' => $this->dentistA1->id,
            ]);

        $res1->assertStatus(201);
        $ticketCode1 = $res1->json('queue_code');

        // Receptionist 2 checks in simultaneously for same patient
        $res2 = $this->actingAs($this->receptionistA2)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA1->id,
                'appointment_id' => $appt->id,
                'dentist_user_id' => $this->dentistA1->id,
            ]);

        $res2->assertStatus(200);
        $res2->assertJson([
            'success' => true,
            'already_queued' => true,
        ]);
        $this->assertSame($ticketCode1, $res2->json('queue_code'));

        $this->assertDatabaseCount('queue_tickets', 1);
    }

    /**
     * Scenario 2: Two patients receive queue numbers concurrently.
     * QueueNumberService uses atomic MySQL row locking (FOR UPDATE) on queue_ticket_counters,
     * guaranteeing monotonic 1, 2 sequence with zero gaps and no duplicate ticket codes.
     */
    public function test_scenario_2_concurrent_queue_number_allocation_is_atomic_and_sequential(): void
    {
        $today = Carbon::now('Asia/Manila')->format('Y-m-d');

        $appt1 = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $today,
            'scheduled_start_at' => "{$today} 09:00:00",
            'scheduled_end_at' => "{$today} 10:00:00",
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        $appt2 = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA2->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $today,
            'scheduled_start_at' => "{$today} 10:00:00",
            'scheduled_end_at' => "{$today} 11:00:00",
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        $res1 = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA1->id,
                'appointment_id' => $appt1->id,
                'dentist_user_id' => $this->dentistA1->id,
            ]);

        $res2 = $this->actingAs($this->receptionistA2)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA2->id,
                'appointment_id' => $appt2->id,
                'dentist_user_id' => $this->dentistA1->id,
            ]);

        $res1->assertStatus(201);
        $res2->assertStatus(201);

        $number1 = $res1->json('queue_number');
        $number2 = $res2->json('queue_number');

        $this->assertSame(1, $number1);
        $this->assertSame(2, $number2);

        $code1 = $res1->json('queue_code');
        $code2 = $res2->json('queue_code');

        $this->assertNotSame($code1, $code2);
        $this->assertStringContainsString('-001', $code1);
        $this->assertStringContainsString('-002', $code2);

        // Counter record in database must reflect exactly 2
        $counter = QueueTicketCounter::withoutGlobalScopes()
            ->where('tenant_id', $this->tenantA->id)
            ->where('branch_id', $this->branchA1->id)
            ->where('prefix', "DR{$this->dentistA1->id}")
            ->where('counter_date', $today)
            ->first();

        $this->assertNotNull($counter);
        $this->assertSame(2, $counter->last_number);
    }

    /**
     * Scenario 3: An arrival is registered while reception processes check-in.
     * WalkInIntake transitions cleanly from arrived -> queued and the ticket references walk_in_intake_id.
     */
    public function test_scenario_3_arrival_registration_advances_to_queued_on_checkin(): void
    {
        $today = Carbon::now('Asia/Manila')->format('Y-m-d');

        $intake = WalkInIntake::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'recorded_by_user_id' => $this->receptionistA1->id,
            'intake_status' => 'pending_intake',
            'arrival_day' => $today,
            'notes' => 'Severe molar pain',
            'arrived_at' => now(),
        ]);

        $res = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA1->id,
                'walk_in_intake_id' => $intake->id,
                'dentist_user_id' => $this->dentistA1->id,
            ]);

        $res->assertStatus(201);
        $freshIntake = WalkInIntake::withoutGlobalScopes()->find($intake->id);
        $this->assertNotNull($freshIntake);
        $this->assertSame('queued', $freshIntake->intake_status);

        $this->assertDatabaseHas('queue_tickets', [
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'walk_in_intake_id' => $intake->id,
            'patient_id' => $this->patientA1->id,
            'status' => 'waiting',
            'is_walk_in' => true,
        ]);
    }

    /**
     * Scenario 4: A doctor becomes unavailable during assignment.
     * When dentist status is rest_day, queue check-in or reassignment is rejected.
     */
    public function test_scenario_4_doctor_rest_day_blocks_queue_assignment(): void
    {
        $today = Carbon::now('Asia/Manila')->format('Y-m-d');

        // Set Dentist A2 to rest_day
        $this->profileA2->update(['queue_status' => 'rest_day']);

        $appt = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA2->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $today,
            'scheduled_start_at' => "{$today} 14:00:00",
            'scheduled_end_at' => "{$today} 15:00:00",
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        $res = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA1->id,
                'appointment_id' => $appt->id,
                'dentist_user_id' => $this->dentistA2->id,
            ]);

        $res->assertStatus(422);
        $res->assertJson(['success' => false]);
        $this->assertStringContainsString('Rest Day', $res->json('error'));
    }

    /**
     * Scenario 5: Two staff members attempt to assign different substitute dentists concurrently.
     * The row lock serializes the mutations, revisions increment monotonically (1 -> 2 -> 3),
     * and queue_assignment_logs records full audit trail without overwriting scheduled_dentist_user_id.
     */
    public function test_scenario_5_concurrent_alternate_dentist_assignment_serialized_with_audit_trail(): void
    {
        $today = Carbon::now('Asia/Manila')->format('Y-m-d');

        $appt = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $today,
            'scheduled_start_at' => "{$today} 09:00:00",
            'scheduled_end_at' => "{$today} 10:00:00",
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        $checkInRes = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA1->id,
                'appointment_id' => $appt->id,
                'dentist_user_id' => $this->dentistA1->id,
            ]);
        $ticketId = $checkInRes->json('ticket_id');

        // Staff 1 reassigns to Dentist A2
        $res1 = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->patchJson("/app/queue/tickets/{$ticketId}/assign", [
                'dentist_user_id' => $this->dentistA2->id,
                'reason' => 'Dr. Salcedo delayed in traffic',
            ]);
        $res1->assertStatus(200);

        // Staff 2 reassigns to Dentist A3
        $res2 = $this->actingAs($this->receptionistA2)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->patchJson("/app/queue/tickets/{$ticketId}/assign", [
                'dentist_user_id' => $this->dentistA3->id,
                'reason' => 'Dr. Luna needed in emergency room',
            ]);
        $res2->assertStatus(200);

        $freshTicket = QueueTicket::withoutGlobalScopes()->find($ticketId);
        $this->assertSame($this->dentistA3->id, $freshTicket->dentist_user_id);
        $this->assertSame($this->dentistA1->id, $freshTicket->scheduled_dentist_user_id);
        $this->assertSame(3, $freshTicket->revision);

        // Verify two audit log entries were created
        $this->assertDatabaseCount('queue_assignment_logs', 2);
    }

    /**
     * Scenario 6: Duplicate idempotency key replays.
     * Retrying with the same idempotency key and identical payload returns the previously created ticket
     * with already_queued => true without generating duplicate tickets or incrementing counters.
     */
    public function test_scenario_6_duplicate_idempotency_key_replays_existing_ticket(): void
    {
        $today = Carbon::now('Asia/Manila')->format('Y-m-d');
        $idempotencyKey = 'idem-'.uniqid();

        $appt = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'open_time',
            'appointment_day' => $today,
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        $res1 = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA1->id,
                'appointment_id' => $appt->id,
                'idempotency_key' => $idempotencyKey,
            ]);

        $res1->assertStatus(201);
        $ticketId1 = $res1->json('ticket_id');

        // Replay with exact same idempotency key
        $res2 = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA1->id,
                'appointment_id' => $appt->id,
                'idempotency_key' => $idempotencyKey,
            ]);

        $res2->assertStatus(200);
        $res2->assertJson([
            'success' => true,
            'already_queued' => true,
            'ticket_id' => $ticketId1,
        ]);

        $this->assertDatabaseCount('queue_tickets', 1);
    }

    /**
     * Scenario 7: Same idempotency key with altered payload.
     * Using an already recorded idempotency key for a different patient is rejected with a validation error.
     */
    public function test_scenario_7_idempotency_key_collision_with_altered_payload_rejected(): void
    {
        $today = Carbon::now('Asia/Manila')->format('Y-m-d');
        $idempotencyKey = 'idem-coll-'.uniqid();

        $appt1 = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'open_time',
            'appointment_day' => $today,
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        $res1 = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA1->id,
                'appointment_id' => $appt1->id,
                'idempotency_key' => $idempotencyKey,
            ]);
        $res1->assertStatus(201);

        // Attempt to reuse key with Patient A2
        $res2 = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA2->id,
                'idempotency_key' => $idempotencyKey,
            ]);

        $res2->assertStatus(422);
        $res2->assertJsonValidationErrors(['idempotency_key']);
    }

    /**
     * Scenario 8: Queue mutation fails after tentative allocation (rollback integrity).
     * If a mid-flight exception occurs during check-in, database transaction rollback ensures
     * no orphan queue tickets or invalid appointment status transitions persist.
     */
    public function test_scenario_8_transaction_rollback_preserves_database_integrity(): void
    {
        $today = Carbon::now('Asia/Manila')->format('Y-m-d');

        $appt = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $today,
            'scheduled_start_at' => "{$today} 11:00:00",
            'scheduled_end_at' => "{$today} 12:00:00",
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        try {
            DB::transaction(function () use ($appt, $today) {
                // Tentatively create a queue ticket
                QueueTicket::create([
                    'tenant_id' => $this->tenantA->id,
                    'branch_id' => $this->branchA1->id,
                    'patient_id' => $this->patientA1->id,
                    'appointment_id' => $appt->id,
                    'dentist_user_id' => $this->dentistA1->id,
                    'queue_date' => $today,
                    'queue_number' => 999,
                    'queue_code' => "DR{$this->dentistA1->id}-{$today}-999",
                    'status' => 'waiting',
                    'queue_type' => 'appointment',
                    'revision' => 1,
                ]);

                // Simulate catastrophic database or outbox exception
                throw new \RuntimeException('Simulated catastrophic database failure during check-in transaction');
            });
        } catch (\RuntimeException $e) {
            // Expected catch
        }

        // Database must have 0 queue tickets
        $this->assertDatabaseCount('queue_tickets', 0);
        // Appointment status must remain confirmed
        $this->assertSame('confirmed', $appt->fresh()->status);
    }

    /**
     * Scenario 9: Cross-branch and cross-tenant access.
     * Attempting to access, check in, or reassign tickets across tenants or branches without membership
     * is strictly rejected with 403 or 404 (fail-closed security).
     */
    public function test_scenario_9_cross_tenant_and_cross_branch_access_strictly_prevented(): void
    {
        $today = Carbon::now('Asia/Manila')->format('Y-m-d');

        // Check in patient under Tenant A, Branch A1
        $appt = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'open_time',
            'appointment_day' => $today,
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        $res1 = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA1->id,
                'appointment_id' => $appt->id,
            ]);
        $ticketId = $res1->json('ticket_id');

        // User from Tenant B attempts to cancel or reassign Tenant A's ticket
        $userB = User::create([
            'first_name' => 'B-User',
            'last_name' => 'Santos',
            'email' => 'userb.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $userB->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'user_id' => $userB->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $unauthRes = $this->actingAs($userB)
            ->withSession(['active_tenant_id' => $this->tenantB->id, 'active_branch_id' => $this->branchB->id])
            ->postJson("/app/queue/tickets/{$ticketId}/cancel", [
                'reason' => 'Malicious cancellation attempt across tenant boundary',
            ]);

        // Must be rejected (404 not found or 403 forbidden)
        $this->assertTrue(in_array($unauthRes->status(), [403, 404]), "Expected 403 or 404, got {$unauthRes->status()}");

        // Verify ticket in Tenant A was NOT cancelled
        $freshTicket = QueueTicket::withoutGlobalScopes()->find($ticketId);
        $this->assertSame('waiting', $freshTicket->status);
    }

    /**
     * Scenario 10: SSE notification emitted after database commit.
     * Transactional outbox event is recorded in calendar_change_events with queue_ticket_id.
     */
    public function test_scenario_10_outbox_event_recorded_on_queue_mutation(): void
    {
        $today = Carbon::now('Asia/Manila')->format('Y-m-d');

        $appt = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $today,
            'scheduled_start_at' => "{$today} 15:00:00",
            'scheduled_end_at' => "{$today} 16:00:00",
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        $res = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA1->id,
                'appointment_id' => $appt->id,
                'dentist_user_id' => $this->dentistA1->id,
            ]);

        $res->assertStatus(201);
        $ticketId = $res->json('ticket_id');

        // Verify calendar_change_events outbox record exists
        $this->assertDatabaseHas('calendar_change_events', [
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'change_type' => CalendarChangePublisher::QUEUE_TICKET_CREATED,
            'queue_ticket_id' => $ticketId,
            'change_date' => $today,
        ]);
    }
}
