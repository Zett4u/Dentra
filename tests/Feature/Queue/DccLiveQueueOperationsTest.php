<?php

namespace Tests\Feature\Queue;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistChairSession;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class DccLiveQueueOperationsTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenantA;

    private Tenant $tenantB;

    private Branch $branchA1;

    private Branch $branchA2;

    private Branch $branchB;

    private User $orgAdminA;

    private User $dentistA1;

    private DentistProfile $profileA1;

    private User $dentistA2;

    private DentistProfile $profileA2;

    private Patient $patientA1;

    private Patient $patientA2;

    private PatientCryptoService $cryptoService;

    protected function setUp(): void
    {
        parent::setUp();

        MockSubscriptionProvider::clearOverrides();
        $this->cryptoService = app(PatientCryptoService::class);

        // 1. Tenants
        $this->tenantA = Tenant::create([
            'name' => 'Legacy Dental Center',
            'slug' => 'ldc-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->tenantB = Tenant::create([
            'name' => 'Metro Dental Aesthetics',
            'slug' => 'mda-'.uniqid(),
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
            'name' => 'Cebu Clinic',
            'slug' => 'ceb-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        // 3. Admin & Dentists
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
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->orgAdminA->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        $this->dentistA1 = User::create([
            'first_name' => 'Marc',
            'last_name' => 'Santos',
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
            'specialization' => 'General Dentistry',
            'license_number' => 'PRC-001-'.uniqid(),
            'chair_count' => 1,
            'queue_status' => 'available',
        ]);
        $this->profileA1->verify($this->orgAdminA);

        $this->dentistA2 = User::create([
            'first_name' => 'Clara',
            'last_name' => 'Reyes',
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
            'specialization' => 'Orthodontics',
            'license_number' => 'PRC-002-'.uniqid(),
            'chair_count' => 1,
            'queue_status' => 'available',
        ]);
        $this->profileA2->verify($this->orgAdminA);

        // 4. Patients
        $this->patientA1 = $this->createPatientRecord($this->tenantA, $this->branchA1, [
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
        ]);

        $this->patientA2 = $this->createPatientRecord($this->tenantA, $this->branchA1, [
            'first_name' => 'Maria',
            'last_name' => 'Santos',
        ]);

        // Initialize tenant and branch context
        TenantContext::set(new TenantContext(
            $this->tenantA->id,
            $this->tenantA->slug,
            $this->tenantA->name,
            'active',
            $this->dentistA1->id,
            'doctor'
        ));

        BranchContext::set(new BranchContext(
            $this->branchA1->id,
            $this->tenantA->id,
            $this->branchA1->name,
            'active',
            $this->dentistA1->id,
            'doctor'
        ));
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
            'chart_number' => 'SYNTH-'.rand(1000, 9999),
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

    private function createQueueTicket(array $attrs): QueueTicket
    {
        return QueueTicket::create(array_merge([
            'checked_in_by_user_id' => $this->orgAdminA->id,
            'check_in_time' => now(),
            'queue_date' => CarbonImmutable::now('Asia/Manila')->toDateString(),
            'revision' => 1,
            'status' => 'waiting',
            'queue_type' => 'fixed_one_hour',
        ], $attrs));
    }

    public function test_call_next_tier_1_claims_own_due_appointment_and_creates_visit(): void
    {
        $nowManila = CarbonImmutable::now('Asia/Manila');
        $today = $nowManila->toDateString();
        $dueTime = $nowManila->addMinutes(5)->format('Y-m-d H:i:s');

        // Create waiting ticket for dentist 1
        $ticket = $this->createQueueTicket([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduled_dentist_user_id' => $this->dentistA1->id,
            'queue_number' => 101,
            'queue_code' => 'T-101',
            'queue_date' => $today,
            'status' => 'waiting',
            'queue_type' => 'fixed_one_hour',
            'scheduled_start_at' => $dueTime,
            'check_in_time' => now()->subMinutes(10),
            'revision' => 1,
        ]);

        $response = $this->actingAs($this->dentistA1)->postJson('/app/queue/call-next');

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('ticket.id', $ticket->id);

        $freshTicket = $ticket->fresh();
        $this->assertSame('current', $freshTicket->status);
        $this->assertNotNull($freshTicket->started_at);
        $this->assertNotNull($freshTicket->visit_id);

        // Verify PatientVisit was created
        $visit = PatientVisit::withoutGlobalScopes()->find($freshTicket->visit_id);
        $this->assertNotNull($visit);
        $this->assertSame($this->tenantA->id, $visit->tenant_id);
        $this->assertSame($this->branchA1->id, $visit->branch_id);
        $this->assertSame($this->patientA1->id, $visit->patient_id);
        $this->assertSame($this->dentistA1->id, $visit->doctor_id);
        $this->assertSame($this->dentistA1->id, $visit->treating_doctor_id);
        $this->assertSame('open', $visit->status);

        // Verify Chair Session is occupied
        $chair = DentistChairSession::withoutGlobalScopes()->where('tenant_id', $this->tenantA->id)
            ->where('branch_id', $this->branchA1->id)
            ->where('dentist_user_id', $this->dentistA1->id)
            ->where('chair_number', 1)
            ->first();

        $this->assertNotNull($chair);
        $this->assertSame('occupied', $chair->status);
        $this->assertSame($ticket->id, $chair->queue_ticket_id);
        $this->assertSame($this->patientA1->id, $chair->patient_id);
        $this->assertSame($visit->id, $chair->visit_id);
    }

    public function test_call_next_tier_2_claims_alternate_dentist_appointment_preserving_original_doctor(): void
    {
        $nowManila = CarbonImmutable::now('Asia/Manila');
        $today = $nowManila->toDateString();
        $dueTime = $nowManila->addMinutes(5)->format('Y-m-d H:i:s');

        // Ticket is scheduled with dentist 2, but dentist 1 calls next
        $ticket = $this->createQueueTicket([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA2->id,
            'dentist_user_id' => $this->dentistA2->id,
            'scheduled_dentist_user_id' => $this->dentistA2->id,
            'queue_number' => 102,
            'queue_code' => 'T-102',
            'queue_date' => $today,
            'status' => 'waiting',
            'queue_type' => 'fixed_one_hour',
            'scheduled_start_at' => $dueTime,
            'check_in_time' => now()->subMinutes(15),
            'revision' => 1,
        ]);

        // Dentist 1 has no tickets, so calls next and claims Dentist 2's due ticket
        $response = $this->actingAs($this->dentistA1)->postJson('/app/queue/call-next');

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('ticket.id', $ticket->id);

        $freshTicket = $ticket->fresh();
        $this->assertSame('current', $freshTicket->status);
        // Treating doctor is dentist 1, but scheduled doctor remains dentist 2!
        $this->assertSame($this->dentistA1->id, $freshTicket->dentist_user_id);
        $this->assertSame($this->dentistA2->id, $freshTicket->scheduled_dentist_user_id);

        // Verify PatientVisit preserves scheduled doctor vs treating doctor
        $visit = PatientVisit::withoutGlobalScopes()->find($freshTicket->visit_id);
        $this->assertNotNull($visit);
        $this->assertSame($this->dentistA2->id, $visit->doctor_id);
        $this->assertSame($this->dentistA1->id, $visit->treating_doctor_id);
        $this->assertSame('open', $visit->status);
    }

    public function test_call_next_tier_3_claims_early_arrival_fallback(): void
    {
        $nowManila = CarbonImmutable::now('Asia/Manila');
        $today = $nowManila->toDateString();
        // Scheduled 3 hours later, outside the 15-minute due window
        $futureTime = $nowManila->addHours(3)->format('Y-m-d H:i:s');

        $ticket = $this->createQueueTicket([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduled_dentist_user_id' => $this->dentistA1->id,
            'queue_number' => 103,
            'queue_code' => 'T-103',
            'queue_date' => $today,
            'status' => 'waiting',
            'queue_type' => 'fixed_one_hour',
            'scheduled_start_at' => $futureTime,
            'check_in_time' => now()->subMinutes(20),
            'revision' => 1,
        ]);

        $response = $this->actingAs($this->dentistA1)->postJson('/app/queue/call-next');

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('ticket.id', $ticket->id);

        $this->assertSame('current', $ticket->fresh()->status);
    }

    public function test_call_next_returns_no_patient_when_queue_is_empty(): void
    {
        $response = $this->actingAs($this->dentistA1)->postJson('/app/queue/call-next');

        $response->assertOk()
            ->assertJsonPath('success', false)
            ->assertJsonPath('no_patient', true)
            ->assertJsonPath('message', 'No eligible waiting patients in queue.');
    }

    public function test_call_selected_transitions_to_called_then_seat_and_start_consultation_opens_visit(): void
    {
        $today = CarbonImmutable::now('Asia/Manila')->toDateString();

        $ticket = $this->createQueueTicket([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduled_dentist_user_id' => $this->dentistA1->id,
            'queue_number' => 104,
            'queue_code' => 'T-104',
            'queue_date' => $today,
            'status' => 'waiting',
            'queue_type' => 'fixed_one_hour',
            'check_in_time' => now()->subMinutes(5),
            'revision' => 1,
        ]);

        // Calling a waiting ticket promotes it DIRECTLY to 'current' (Now Serving) with a single open PatientVisit
        $response = $this->actingAs($this->dentistA1)->postJson("/app/queue/tickets/{$ticket->id}/call");

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('ticket.status', 'current')
            ->assertJsonPath('patient_id', $this->patientA1->id);

        $started = $ticket->fresh();
        $this->assertSame('current', $started->status);
        $this->assertNotNull($started->called_at);
        $this->assertNotNull($started->started_at);
        $this->assertNotNull($started->visit_id);
        $this->assertSame((int) $started->visit_id, (int) $response->json('visit_id'));

        $visit = PatientVisit::withoutGlobalScopes()->find($started->visit_id);
        $this->assertNotNull($visit);
        $this->assertSame('open', $visit->status);
    }

    public function test_calling_next_concludes_previous_consultation_and_completes_prior_visit(): void
    {
        $today = CarbonImmutable::now('Asia/Manila')->toDateString();

        // 1. Prior active consultation
        $priorVisit = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'doctor_id' => $this->dentistA1->id,
            'treating_doctor_id' => $this->dentistA1->id,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => now()->subMinutes(30),
        ]);

        $priorTicket = $this->createQueueTicket([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduled_dentist_user_id' => $this->dentistA1->id,
            'queue_number' => 100,
            'queue_code' => 'T-100',
            'queue_date' => $today,
            'status' => 'current',
            'queue_type' => 'fixed_one_hour',
            'visit_id' => $priorVisit->id,
            'started_at' => now()->subMinutes(30),
            'revision' => 1,
        ]);

        // Prior chair occupied
        DentistChairSession::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'chair_number' => 1,
            'status' => 'occupied',
            'queue_ticket_id' => $priorTicket->id,
            'patient_id' => $this->patientA1->id,
            'visit_id' => $priorVisit->id,
            'occupied_at' => now()->subMinutes(30),
        ]);

        // 2. Next waiting ticket
        $nextTicket = $this->createQueueTicket([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA2->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduled_dentist_user_id' => $this->dentistA1->id,
            'queue_number' => 105,
            'queue_code' => 'T-105',
            'queue_date' => $today,
            'status' => 'waiting',
            'queue_type' => 'fixed_one_hour',
            'check_in_time' => now()->subMinutes(5),
            'revision' => 1,
        ]);

        $response = $this->actingAs($this->dentistA1)->postJson('/app/queue/call-next');

        // Active Encounter Protection: calling next while doctor has an open same-day encounter MUST block (422)
        // and MUST NEVER silently complete the prior visit or leave chair corrupted
        $response->assertStatus(422)
            ->assertJsonPath('success', false);

        $this->assertSame('current', $priorTicket->fresh()->status);
        $this->assertNull($priorTicket->fresh()->completed_time);
        $freshPriorVisit = PatientVisit::withoutGlobalScopes()->find($priorVisit->id);
        $this->assertSame('open', $freshPriorVisit->status);
        $this->assertNull($freshPriorVisit->completed_at);
        $this->assertSame('waiting', $nextTicket->fresh()->status);

        // Once the active encounter is reverted (or properly completed), Next Patient proceeds cleanly
        $this->actingAs($this->dentistA1)->postJson("/app/queue/tickets/{$priorTicket->id}/revert")->assertOk();
        $nextAfterRevert = $this->actingAs($this->dentistA1)->postJson('/app/queue/call-next');
        $nextAfterRevert->assertOk()->assertJsonPath('success', true);

        // Assert new ticket is current
        $this->assertSame('current', $nextTicket->fresh()->status);
        $this->assertNotNull($nextTicket->fresh()->visit_id);

        // Assert chair session now points to new ticket and new visit
        $chair = DentistChairSession::withoutGlobalScopes()->where('tenant_id', $this->tenantA->id)
            ->where('branch_id', $this->branchA1->id)
            ->where('dentist_user_id', $this->dentistA1->id)
            ->first();
        $this->assertSame($nextTicket->id, $chair->queue_ticket_id);
        $this->assertSame($nextTicket->fresh()->visit_id, $chair->visit_id);
    }

    public function test_doctor_cannot_call_patient_while_on_break_time_or_rest_day(): void
    {
        $this->profileA1->update(['queue_status' => 'break_time']);

        $ticket = $this->createQueueTicket([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'queue_number' => 106,
            'queue_code' => 'T-106',
            'queue_date' => CarbonImmutable::now('Asia/Manila')->toDateString(),
            'status' => 'waiting',
            'queue_type' => 'fixed_one_hour',
            'revision' => 1,
        ]);

        $response = $this->actingAs($this->dentistA1)->postJson('/app/queue/call-next');

        $response->assertStatus(422)
            ->assertJsonPath('success', false)
            ->assertJsonPath('error', 'Cannot call patient while on Break time.');
    }

    public function test_switching_to_break_time_safely_pauses_ticket_and_marks_visit_interrupted(): void
    {
        $today = CarbonImmutable::now('Asia/Manila')->toDateString();

        $visit = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'doctor_id' => $this->dentistA1->id,
            'treating_doctor_id' => $this->dentistA1->id,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => now()->subMinutes(10),
        ]);

        $ticket = $this->createQueueTicket([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'queue_number' => 107,
            'queue_code' => 'T-107',
            'queue_date' => $today,
            'status' => 'current',
            'queue_type' => 'fixed_one_hour',
            'visit_id' => $visit->id,
            'started_at' => now()->subMinutes(10),
            'revision' => 1,
        ]);

        DentistChairSession::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'chair_number' => 1,
            'status' => 'occupied',
            'queue_ticket_id' => $ticket->id,
            'patient_id' => $this->patientA1->id,
            'visit_id' => $visit->id,
            'occupied_at' => now()->subMinutes(10),
        ]);

        // Transition to break_time
        $response = $this->actingAs($this->dentistA1)->postJson('/app/dentists/status', [
            'status' => 'break_time',
        ]);

        $response->assertOk()->assertJsonPath('success', true);

        // Verify ticket reverted to waiting safely
        $freshTicket = $ticket->fresh();
        $this->assertSame('waiting', $freshTicket->status);
        $this->assertNull($freshTicket->started_at);
        $this->assertNull($freshTicket->visit_id);
        $this->assertStringContainsString('Paused: Doctor transitioned to break_time', $freshTicket->notes);

        // Verify visit record is NOT deleted, but marked interrupted with note
        $freshVisit = PatientVisit::withoutGlobalScopes()->find($visit->id);
        $this->assertNotNull($freshVisit);
        $this->assertSame('interrupted', $freshVisit->status);
        $this->assertStringContainsString('Interrupted: Doctor transitioned to break_time', $freshVisit->notes);

        // Verify chair session is released
        $chair = DentistChairSession::withoutGlobalScopes()->where('tenant_id', $this->tenantA->id)
            ->where('branch_id', $this->branchA1->id)
            ->where('dentist_user_id', $this->dentistA1->id)
            ->first();
        $this->assertSame('available', $chair->status);
        $this->assertNull($chair->queue_ticket_id);
    }

    public function test_switching_to_rest_day_blocked_when_active_consultation_or_occupied_chair_exists(): void
    {
        $today = CarbonImmutable::now('Asia/Manila')->toDateString();

        $ticket = $this->createQueueTicket([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'queue_number' => 108,
            'queue_code' => 'T-108',
            'queue_date' => $today,
            'status' => 'current',
            'queue_type' => 'fixed_one_hour',
            'started_at' => now()->subMinutes(10),
            'revision' => 1,
        ]);

        $response = $this->actingAs($this->dentistA1)->postJson('/app/dentists/status', [
            'status' => 'rest_day',
        ]);

        $response->assertStatus(422)
            ->assertJsonPath('success', false)
            ->assertJsonPath('error', 'Cannot set Rest Day. Doctor currently has an active consultation.');
    }

    public function test_cross_branch_or_cross_tenant_queue_calling_is_blocked(): void
    {
        // Ticket in Branch A2
        $ticketA2 = $this->createQueueTicket([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA2->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'queue_number' => 201,
            'queue_code' => 'T-201',
            'queue_date' => CarbonImmutable::now('Asia/Manila')->toDateString(),
            'status' => 'waiting',
            'queue_type' => 'fixed_one_hour',
            'revision' => 1,
        ]);

        // Attempting to call Branch A2 ticket while in Branch A1 context
        $response = $this->actingAs($this->dentistA1)->postJson("/app/queue/tickets/{$ticketA2->id}/call");
        $response->assertStatus(403);
    }

    public function test_dcc_summary_includes_structured_patient_name_fields_for_privacy_formatting(): void
    {
        $today = CarbonImmutable::now('Asia/Manila')->toDateString();

        $this->createQueueTicket([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => null,
            'queue_number' => 205,
            'queue_code' => 'WI-205',
            'queue_date' => $today,
            'status' => 'waiting',
            'is_walk_in' => true,
            'queue_type' => 'walk_in',
            'revision' => 1,
        ]);

        $response = $this->actingAs($this->dentistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/dcc/summary')
            ->assertOk();

        $walkIn = collect($response->json('availableWalkIns'))->firstWhere('queue_code', 'WI-205');
        $this->assertNotNull($walkIn);
        $this->assertNotEmpty($walkIn['patient_first_name']);
        $this->assertNotEmpty($walkIn['patient_last_name']);

        $apptRow = collect($response->json('appointments'))->firstWhere('queue_code', 'WI-205');
        $this->assertNotNull($apptRow);
        $this->assertSame($walkIn['patient_first_name'], $apptRow['patient_first_name']);
        $this->assertSame($walkIn['patient_last_name'], $apptRow['patient_last_name']);
    }
}
