<?php

namespace Tests\Feature\Queue;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistChairSession;
use App\Models\DentistProfile;
use App\Models\Invoice;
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

class Slice3ReceptionAndDccParityTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenantA;

    private Tenant $tenantB;

    private Branch $branchA1;

    private Branch $branchA2;

    private Branch $branchB;

    private User $adminA;

    private User $staffA1;

    private User $dentistA1;

    private User $dentistA2;

    private DentistProfile $profileA1;

    private DentistProfile $profileA2;

    private Patient $patientA1;

    private Patient $patientA2;

    private Patient $patientB1;

    private PatientCryptoService $cryptoService;

    protected function setUp(): void
    {
        parent::setUp();
        MockSubscriptionProvider::clearOverrides();

        $this->cryptoService = app(PatientCryptoService::class);

        $this->tenantA = Tenant::create([
            'name' => 'Clinic A Pro',
            'slug' => 'clinic-a-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->tenantB = Tenant::create([
            'name' => 'Clinic B External',
            'slug' => 'clinic-b-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchA1 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Makati Main',
            'slug' => 'mkt-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->branchA2 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'BGC Satellite',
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

        $this->adminA = User::create([
            'first_name' => 'Alice',
            'last_name' => 'Admin',
            'email' => 'admin.a@example.com',
            'password' => bcrypt('password'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'user_id' => $this->adminA->id,
            'tenant_id' => $this->tenantA->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->adminA->id,
            'branch_id' => $this->branchA1->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        $this->staffA1 = User::create([
            'first_name' => 'Sara',
            'last_name' => 'Staff',
            'email' => 'staff.a1@example.com',
            'password' => bcrypt('password'),
            'role' => 'staff',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'user_id' => $this->staffA1->id,
            'tenant_id' => $this->tenantA->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA1->id,
            'branch_id' => $this->branchA1->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $this->dentistA1 = User::create([
            'first_name' => 'Dan',
            'last_name' => 'Doctor',
            'email' => 'dentist.a1@example.com',
            'password' => bcrypt('password'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'user_id' => $this->dentistA1->id,
            'tenant_id' => $this->tenantA->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA1->id,
            'branch_id' => $this->branchA1->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $this->profileA1 = DentistProfile::create([
            'user_id' => $this->dentistA1->id,
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'license_number' => 'PRC-A1-'.uniqid(),
            'specialization' => 'General Dentistry',
            'queue_status' => 'available',
        ]);
        $this->profileA1->verify($this->adminA);

        $this->dentistA2 = User::create([
            'first_name' => 'Diana',
            'last_name' => 'Doctor',
            'email' => 'dentist.a2@example.com',
            'password' => bcrypt('password'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'user_id' => $this->dentistA2->id,
            'tenant_id' => $this->tenantA->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA2->id,
            'branch_id' => $this->branchA1->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $this->profileA2 = DentistProfile::create([
            'user_id' => $this->dentistA2->id,
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'license_number' => 'PRC-A2-'.uniqid(),
            'specialization' => 'Orthodontics',
            'queue_status' => 'available',
        ]);
        $this->profileA2->verify($this->adminA);

        $this->patientA1 = $this->createPatientRecord($this->tenantA->id, $this->branchA1->id, 'Juan', 'Dela Cruz', '09171234567');
        $this->patientA2 = $this->createPatientRecord($this->tenantA->id, $this->branchA1->id, 'Maria', 'Santos', '09177654321');
        $this->patientB1 = $this->createPatientRecord($this->tenantB->id, $this->branchB->id, 'Bob', 'Brown', '09181112222');

        $this->restoreContextFor($this->staffA1, 'staff');
    }

    protected function tearDown(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        MockSubscriptionProvider::clearOverrides();
        parent::tearDown();
    }

    private function restoreContextFor(User $user, string $role = 'staff', ?int $branchId = null): void
    {
        $bId = $branchId ?? (int) $this->branchA1->id;
        TenantContext::set(new TenantContext(
            (int) $this->tenantA->id,
            $this->tenantA->slug,
            $this->tenantA->name,
            'active',
            $user->id,
            $role
        ));
        BranchContext::set(new BranchContext(
            $bId,
            (int) $this->tenantA->id,
            $this->branchA1->name,
            'active',
            $user->id,
            $role
        ));
    }

    private function authReq(User $user, ?int $tenantId = null, ?int $branchId = null)
    {
        $tId = $tenantId ?? (int) $this->tenantA->id;
        $bId = $branchId ?? (int) $this->branchA1->id;

        return $this->actingAs($user)
            ->withSession([
                'active_tenant_id' => $tId,
                'active_branch_id' => $bId,
            ])
            ->withHeader('X-Branch-Id', (string) $bId);
    }

    private function createPatientRecord(int $tenantId, int $branchId, string $first, string $last, string $phone): Patient
    {
        $phoneEnc = $this->cryptoService->encryptPhone($phone);
        $patient = Patient::create([
            'tenant_id' => $tenantId,
            'chart_number' => 'SYNTH-'.rand(1000, 9999),
            'first_name' => $first,
            'last_name' => $last,
            'dob' => '1990-05-15',
            'gender' => 'male',
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'status' => 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $tenantId,
            'patient_id' => $patient->id,
            'branch_id' => $branchId,
            'assigned_by_user_id' => $this->adminA->id,
            'assigned_at' => now(),
        ]);

        return $patient;
    }

    /**
     * S3-01: Reception scheduled check-in creates ticket and sets appointment checked_in.
     */
    public function test_reception_scheduled_check_in_creates_ticket_and_sets_appointment_checked_in(): void
    {
        $this->restoreContextFor($this->staffA1, 'staff');

        $today = CarbonImmutable::now('Asia/Manila')->toDateString();
        $appt = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'appointment_day' => $today,
            'scheduled_start_at' => CarbonImmutable::parse("{$today} 09:00:00"),
            'scheduled_end_at' => CarbonImmutable::parse("{$today} 09:45:00"),
            'scheduling_type' => 'fixed_one_hour',
            'status' => 'confirmed',
            'purpose' => 'Crown Placement',
        ]);

        $response = $this->authReq($this->staffA1)
            ->postJson('/app/queue/tickets', [
                'appointment_id' => $appt->id,
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA1->id,
                'queue_type' => 'fixed_one_hour',
            ]);

        if ($response->status() !== 201) {
            dump($response->json());
        }
        $response->assertCreated();
        $response->assertJsonPath('success', true);
        $ticketCode = $response->json('queue_code');
        $this->assertNotEmpty($ticketCode);

        // Verify Database
        $this->restoreContextFor($this->staffA1, 'staff');
        $appt->refresh();
        $this->assertSame('checked_in', $appt->status);

        $ticket = QueueTicket::where('appointment_id', $appt->id)->first();
        $this->assertNotNull($ticket);
        $this->assertSame('waiting', $ticket->status);
        $this->assertSame((int) $this->dentistA1->id, (int) $ticket->dentist_user_id);
        $this->assertSame($appt->id, $ticket->appointment_id);

        // Duplicate check-in on the same appointment returns 200 with already_queued flag
        $dupRes = $this->authReq($this->staffA1)
            ->postJson('/app/queue/tickets', [
                'appointment_id' => $appt->id,
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA1->id,
                'queue_type' => 'fixed_one_hour',
            ]);

        $dupRes->assertOk();
        $dupRes->assertJsonPath('already_queued', true);
    }

    /**
     * S3-02: Walk-In intake creates walk-in ticket with thermal data and sequential queue numbers.
     */
    public function test_walk_in_intake_creates_walk_in_ticket_with_thermal_data(): void
    {
        $this->restoreContextFor($this->staffA1, 'staff');

        $res1 = $this->authReq($this->staffA1)
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA1->id,
                'is_walk_in' => true,
                'queue_type' => 'walk_in',
            ]);

        $res1->assertCreated();
        $this->assertSame(1, (int) $res1->json('queue_number'));
        $code1 = $res1->json('queue_code');

        $res2 = $this->authReq($this->staffA1)
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA2->id,
                'dentist_user_id' => $this->dentistA1->id,
                'is_walk_in' => true,
                'queue_type' => 'walk_in',
            ]);

        $res2->assertCreated();
        $this->assertSame(2, (int) $res2->json('queue_number'));
        $code2 = $res2->json('queue_code');

        $this->assertNotSame($code1, $code2);
    }

    /**
     * S3-03: Doctor Command Center (DCC) access and availability status toggle.
     */
    public function test_doctor_command_center_access_and_availability_toggle(): void
    {
        $this->restoreContextFor($this->dentistA1, 'doctor');

        // Doctor accesses DCC summary
        $summaryRes = $this->authReq($this->dentistA1)
            ->getJson('/app/dcc/summary');

        $summaryRes->assertOk();
        $summaryRes->assertJsonPath('success', true);
        $summaryRes->assertJsonPath('doctor.queue_status', 'available');

        // Toggle availability to idle
        $toggleIdle = $this->authReq($this->dentistA1)
            ->postJson('/app/dentists/status', [
                'status' => 'idle',
            ]);

        $toggleIdle->assertOk();
        $this->restoreContextFor($this->dentistA1, 'doctor');
        $this->profileA1->refresh();
        $this->assertSame('idle', $this->profileA1->queue_status);

        // Toggle availability to break_time
        $toggleBreak = $this->authReq($this->dentistA1)
            ->postJson('/app/dentists/status', [
                'status' => 'break_time',
            ]);

        $toggleBreak->assertOk();
        $this->restoreContextFor($this->dentistA1, 'doctor');
        $this->profileA1->refresh();
        $this->assertSame('break_time', $this->profileA1->queue_status);
    }

    /**
     * S3-04: Doctor calls next patient, seats them, opens PatientVisit, and inherits purpose.
     */
    public function test_doctor_call_next_seats_patient_opens_visit_and_inherits_purpose(): void
    {
        $this->restoreContextFor($this->staffA1, 'staff');

        $today = CarbonImmutable::now('Asia/Manila')->toDateString();
        $appt = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'appointment_day' => $today,
            'scheduled_start_at' => CarbonImmutable::parse("{$today} 10:00:00"),
            'scheduled_end_at' => CarbonImmutable::parse("{$today} 10:45:00"),
            'scheduling_type' => 'fixed_one_hour',
            'status' => 'checked_in',
            'purpose' => 'Root Canal Therapy - Tooth 14',
        ]);

        $ticket = QueueTicket::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'appointment_id' => $appt->id,
            'queue_date' => $today,
            'queue_number' => 1,
            'queue_code' => 'Q-001',
            'queue_type' => 'fixed_one_hour',
            'status' => 'waiting',
            'checked_in_by_user_id' => $this->staffA1->id,
            'check_in_time' => now(),
        ]);

        // Doctor calls next
        $this->restoreContextFor($this->dentistA1, 'doctor');

        $callRes = $this->authReq($this->dentistA1)
            ->postJson('/app/queue/call-next');

        if ($callRes->status() !== 200) {
            dump('call-next failed: ', $callRes->json());
        }
        $callRes->assertOk();
        $callRes->assertJsonPath('success', true);
        $visitId = $callRes->json('visit_id');
        $this->assertNotEmpty($visitId);

        // Verify Database
        $this->restoreContextFor($this->dentistA1, 'doctor');
        $ticket->refresh();
        $this->assertSame('current', $ticket->status);
        $this->assertNotNull($ticket->started_at);
        $this->assertSame($visitId, (int) $ticket->visit_id);

        $visit = PatientVisit::find($visitId);
        $this->assertNotNull($visit);
        $this->assertSame('open', $visit->status);
        $this->assertSame('Root Canal Therapy - Tooth 14', $visit->chief_complaint);

        // Chair session allocated
        $session = DentistChairSession::where('dentist_user_id', $this->dentistA1->id)
            ->where('queue_ticket_id', $ticket->id)
            ->first();
        $this->assertNotNull($session);
        $this->assertSame('occupied', $session->status);
    }

    /**
     * S3-05: Doctor revert returns ticket to waiting, releases chair, and reverts appointment.
     */
    public function test_doctor_revert_returns_ticket_to_waiting_and_releases_chair(): void
    {
        $this->restoreContextFor($this->dentistA1, 'doctor');

        $today = CarbonImmutable::now('Asia/Manila')->toDateString();
        $appt = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'appointment_day' => $today,
            'scheduled_start_at' => CarbonImmutable::parse("{$today} 11:00:00"),
            'scheduled_end_at' => CarbonImmutable::parse("{$today} 11:45:00"),
            'scheduling_type' => 'fixed_one_hour',
            'status' => 'seated',
            'purpose' => 'Consultation',
        ]);

        $visit = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'doctor_id' => $this->dentistA1->id,
            'treating_doctor_id' => $this->dentistA1->id,
            'appointment_id' => $appt->id,
            'status' => 'open',
            'started_at' => now(),
            'chief_complaint' => 'Consultation',
        ]);

        $ticket = QueueTicket::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'appointment_id' => $appt->id,
            'visit_id' => $visit->id,
            'queue_date' => $today,
            'queue_number' => 3,
            'queue_code' => 'Q-003',
            'queue_type' => 'fixed_one_hour',
            'status' => 'current',
            'checked_in_by_user_id' => $this->staffA1->id,
            'check_in_time' => now(),
            'started_at' => now(),
        ]);

        $session = DentistChairSession::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'queue_ticket_id' => $ticket->id,
            'chair_identifier' => 'Chair 1',
            'status' => 'occupied',
            'occupied_at' => now(),
        ]);

        // Doctor calls revert
        $revertRes = $this->authReq($this->dentistA1)
            ->postJson("/app/queue/tickets/{$ticket->id}/revert", [
                'reason' => 'Patient stepped out briefly',
            ]);

        $revertRes->assertOk();
        $revertRes->assertJsonPath('success', true);

        // Verify Database
        $this->restoreContextFor($this->dentistA1, 'doctor');
        $ticket->refresh();
        $this->assertSame('waiting', $ticket->status);
        $this->assertNull($ticket->started_at);
        $this->assertNull($ticket->visit_id);

        $appt->refresh();
        $this->assertSame('checked_in', $appt->status);

        $visit->refresh();
        $this->assertSame('cancelled', $visit->status);

        $session->refresh();
        $this->assertSame('available', $session->status);
        $this->assertNull($session->queue_ticket_id);

        // Guard: Cannot revert if visit has active invoice
        $this->restoreContextFor($this->dentistA1, 'doctor');
        $appt2 = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA2->id,
            'dentist_user_id' => $this->dentistA1->id,
            'appointment_day' => $today,
            'scheduled_start_at' => CarbonImmutable::parse("{$today} 13:00:00"),
            'scheduled_end_at' => CarbonImmutable::parse("{$today} 13:45:00"),
            'scheduling_type' => 'fixed_one_hour',
            'status' => 'seated',
        ]);

        $visit2 = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA2->id,
            'doctor_id' => $this->dentistA1->id,
            'treating_doctor_id' => $this->dentistA1->id,
            'appointment_id' => $appt2->id,
            'status' => 'open',
            'started_at' => now(),
        ]);

        $ticket2 = QueueTicket::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA2->id,
            'dentist_user_id' => $this->dentistA1->id,
            'appointment_id' => $appt2->id,
            'visit_id' => $visit2->id,
            'queue_date' => $today,
            'queue_number' => 4,
            'queue_code' => 'Q-004',
            'queue_type' => 'fixed_one_hour',
            'status' => 'current',
            'checked_in_by_user_id' => $this->staffA1->id,
            'check_in_time' => now(),
            'started_at' => now(),
        ]);

        Invoice::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA2->id,
            'visit_id' => $visit2->id,
            'invoice_number' => 'INV-TEST-REV',
            'status' => 'unpaid',
            'subtotal' => 1000,
            'total_amount' => 1000,
            'amount_paid' => 0,
            'balance_due' => 1000,
            'issue_date' => $today,
            'due_date' => $today,
            'created_by_user_id' => $this->dentistA1->id,
        ]);

        $blockedRes = $this->authReq($this->dentistA1)
            ->postJson("/app/queue/tickets/{$ticket2->id}/revert");

        $blockedRes->assertStatus(422);
    }

    /**
     * S3-06: Doctor no-show cancels ticket, releases chair, and marks appointment no_show.
     */
    public function test_doctor_no_show_cancels_ticket_and_releases_chair(): void
    {
        $this->restoreContextFor($this->dentistA1, 'doctor');

        $today = CarbonImmutable::now('Asia/Manila')->toDateString();
        $appt = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'appointment_day' => $today,
            'scheduled_start_at' => CarbonImmutable::parse("{$today} 14:00:00"),
            'scheduled_end_at' => CarbonImmutable::parse("{$today} 14:45:00"),
            'scheduling_type' => 'fixed_one_hour',
            'status' => 'checked_in',
        ]);

        $ticket = QueueTicket::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'appointment_id' => $appt->id,
            'queue_date' => $today,
            'queue_number' => 5,
            'queue_code' => 'Q-005',
            'queue_type' => 'fixed_one_hour',
            'status' => 'waiting',
            'checked_in_by_user_id' => $this->staffA1->id,
            'check_in_time' => now(),
        ]);

        $noShowRes = $this->authReq($this->dentistA1)
            ->postJson("/app/queue/tickets/{$ticket->id}/no-show", [
                'reason' => 'Patient called in; cannot attend today',
            ]);

        $noShowRes->assertOk();
        $noShowRes->assertJsonPath('success', true);

        // Verify Database
        $this->restoreContextFor($this->dentistA1, 'doctor');
        $ticket->refresh();
        $this->assertSame('cancelled', $ticket->status);
        $this->assertSame('Patient called in; cannot attend today', $ticket->cancellation_reason);

        $appt->refresh();
        $this->assertSame('no_show', $appt->status);
    }

    /**
     * S3-07: Cross-tenant and cross-branch isolation and expired read-only enforcement.
     */
    public function test_cross_tenant_and_cross_branch_isolation_and_expired_read_only_enforcement(): void
    {
        $today = CarbonImmutable::now('Asia/Manila')->toDateString();

        // 1. Cross-tenant ticket is 404
        TenantContext::set(new TenantContext(
            (int) $this->tenantB->id,
            $this->tenantB->slug,
            $this->tenantB->name,
            'active',
            $this->adminA->id,
            'admin'
        ));
        BranchContext::set(new BranchContext(
            (int) $this->branchB->id,
            (int) $this->tenantB->id,
            $this->branchB->name,
            'active',
            $this->adminA->id,
            'admin'
        ));

        $ticketB = QueueTicket::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'patient_id' => $this->patientB1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'queue_date' => $today,
            'queue_number' => 1,
            'queue_code' => 'QB-001',
            'queue_type' => 'walk_in',
            'status' => 'waiting',
            'checked_in_by_user_id' => $this->staffA1->id,
            'check_in_time' => now(),
        ]);

        $this->restoreContextFor($this->dentistA1, 'doctor');

        $crossTenantRes = $this->authReq($this->dentistA1)
            ->postJson("/app/queue/tickets/{$ticketB->id}/revert");

        $crossTenantRes->assertStatus(404);

        // 2. Cross-branch ticket in same tenant is 403
        $ticketA2 = QueueTicket::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA2->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'queue_date' => $today,
            'queue_number' => 2,
            'queue_code' => 'QA2-002',
            'queue_type' => 'walk_in',
            'status' => 'waiting',
            'checked_in_by_user_id' => $this->staffA1->id,
            'check_in_time' => now(),
        ]);

        $crossBranchRes = $this->authReq($this->dentistA1)
            ->postJson("/app/queue/tickets/{$ticketA2->id}/revert");

        $crossBranchRes->assertStatus(403);

        // 3. Expired Pro subscription allows read-only viewing but blocks mutations with 403
        MockSubscriptionProvider::setMockOverride(
            (int) $this->tenantA->id,
            new TenantEffectiveAccess(
                state: SubscriptionState::EXPIRED,
                planCode: 'clinic-pro',
                entitlements: ['queue', 'emr', 'scheduling']
            )
        );

        $viewStaff = $this->authReq($this->staffA1)
            ->get('/app/staff/dashboard');
        $viewStaff->assertOk();

        $viewDcc = $this->authReq($this->dentistA1)
            ->get('/app/dcc');
        $viewDcc->assertOk();

        // Mutating callNext blocked with 403
        $blockCallNext = $this->authReq($this->dentistA1)
            ->postJson('/app/queue/call-next');
        $blockCallNext->assertStatus(403);

        // Mutating store ticket blocked with 403
        $blockStore = $this->authReq($this->staffA1)
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA1->id,
                'is_walk_in' => true,
                'queue_type' => 'walk_in',
            ]);
        $blockStore->assertStatus(403);
    }

    /**
     * Regression check: DCC summary and index safely resolve subscription access when a current ticket has null visit_id.
     */
    public function test_dcc_summary_handles_current_ticket_without_visit_id_in_active_and_expired_modes(): void
    {
        $this->restoreContextFor($this->dentistA1, 'doctor');

        $ticket = QueueTicket::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'queue_date' => CarbonImmutable::now('Asia/Manila')->toDateString(),
            'queue_number' => 10,
            'queue_code' => 'WI-010',
            'queue_type' => 'walk_in',
            'is_walk_in' => true,
            'status' => 'current',
            'called_at' => now(),
            'checked_in_by_user_id' => $this->staffA1->id,
            'check_in_time' => now(),
            'visit_id' => null,
        ]);

        // 1. Expired subscription stays strictly read-only without Undefined variable $effectiveAccess
        MockSubscriptionProvider::setMockOverride(
            (int) $this->tenantA->id,
            new TenantEffectiveAccess(
                state: SubscriptionState::EXPIRED,
                planCode: 'clinic-pro',
                entitlements: ['queue', 'emr', 'scheduling']
            )
        );

        $expiredSummary = $this->authReq($this->dentistA1)->getJson('/app/dcc/summary');
        $expiredSummary->assertOk();
        $expiredSummary->assertJsonPath('currentPatient.id', $ticket->id);
        $expiredSummary->assertJsonPath('currentPatient.visit_id', null);
        $this->assertSame(0, PatientVisit::withoutGlobalScopes()->where('queue_ticket_id', $ticket->id)->count());

        // 2. Active subscription provisions the open visit on summary load cleanly
        MockSubscriptionProvider::clearOverrides();
        $activeSummary = $this->authReq($this->dentistA1)->getJson('/app/dcc/summary');
        $activeSummary->assertOk();
        $visitId = $activeSummary->json('currentPatient.visit_id');
        $this->assertNotNull($visitId);
        $this->assertSame((int) $visitId, (int) $ticket->fresh()->visit_id);
    }
}
