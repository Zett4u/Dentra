<?php

namespace Tests\Feature\Queue;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Queue\Actions\CallQueuePatientAction;
use App\Domains\Queue\Actions\CheckInQueueTicketAction;
use App\Domains\Queue\Services\DoctorStatusService;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class QueueManagementTest extends TestCase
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
            'email' => 'receptionist.'.uniqid().'@dentra.local',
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

        // 5. Patients
        $this->patientA1 = $this->createPatientRecord($this->tenantA, $this->branchA1, ['first_name' => 'Juan', 'last_name' => 'Dela Cruz']);
        $this->patientA2 = $this->createPatientRecord($this->tenantA, $this->branchA1, ['first_name' => 'Corazon', 'last_name' => 'Aquino']);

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

    public function test_receptionist_can_check_in_scheduled_fixed_time_appointment(): void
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

        $response = $this->actingAs($this->receptionistA1)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA1->id,
            ])
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA1->id,
                'appointment_id' => $appt->id,
                'dentist_user_id' => $this->dentistA1->id,
            ]);

        $response->assertStatus(201);
        $response->assertJson([
            'success' => true,
            'already_queued' => false,
        ]);

        $this->assertDatabaseHas('queue_tickets', [
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduled_dentist_user_id' => $this->dentistA1->id,
            'appointment_id' => $appt->id,
            'status' => 'waiting',
            'queue_number' => 1,
        ]);

        // Appointment status must transition to checked_in
        $this->assertSame('checked_in', $appt->fresh()->status);
    }

    public function test_duplicate_check_in_returns_existing_ticket_without_duplicate(): void
    {
        $today = Carbon::now('Asia/Manila')->format('Y-m-d');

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

        // First check-in
        $res1 = $this->actingAs($this->receptionistA1)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA1->id,
            ])
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA1->id,
                'appointment_id' => $appt->id,
            ]);
        $res1->assertStatus(201);
        $queueCode1 = $res1->json('queue_code');

        // Second check-in for same patient today
        $res2 = $this->actingAs($this->receptionistA1)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA1->id,
            ])
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA1->id,
                'appointment_id' => $appt->id,
            ]);
        $res2->assertStatus(200);
        $res2->assertJson([
            'success' => true,
            'already_queued' => true,
        ]);
        $this->assertSame($queueCode1, $res2->json('queue_code'));

        // Exactly one ticket in database
        $this->assertDatabaseCount('queue_tickets', 1);
        $this->assertSame(1, QueueTicket::withoutGlobalScopes()->where('tenant_id', $this->tenantA->id)->where('patient_id', $this->patientA1->id)->count());
    }

    public function test_alternate_dentist_assignment_preserves_scheduled_dentist(): void
    {
        $today = Carbon::now('Asia/Manila')->format('Y-m-d');

        $appt = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $today,
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        // Check in with original dentist DentistA1
        $ticket = app(CheckInQueueTicketAction::class)->execute([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'appointment_id' => $appt->id,
            'dentist_user_id' => $this->dentistA1->id,
        ], $this->receptionistA1)['ticket'];

        $this->assertSame($this->dentistA1->id, $ticket->dentist_user_id);
        $this->assertSame($this->dentistA1->id, $ticket->scheduled_dentist_user_id);

        // Reassign to alternate dentist DentistA2
        $response = $this->actingAs($this->receptionistA1)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA1->id,
            ])
            ->patchJson("/app/queue/tickets/{$ticket->id}/assign", [
                'dentist_user_id' => $this->dentistA2->id,
                'reason' => 'Doctor 1 running behind; Doctor 2 accommodating patient',
            ]);

        $response->assertStatus(200);
        $response->assertJson([
            'success' => true,
        ]);

        $fresh = $ticket->fresh();
        $this->assertSame($this->dentistA2->id, $fresh->dentist_user_id, 'Active queue assignment should be Dentist A2');
        $this->assertSame($this->dentistA1->id, $fresh->scheduled_dentist_user_id, 'Original scheduled dentist MUST be preserved');
        $this->assertSame(2, $fresh->revision);

        $this->assertDatabaseHas('queue_assignment_logs', [
            'tenant_id' => $this->tenantA->id,
            'queue_ticket_id' => $ticket->id,
            'original_dentist_user_id' => $this->dentistA1->id,
            'new_dentist_user_id' => $this->dentistA2->id,
            'assigned_by_user_id' => $this->receptionistA1->id,
        ]);
    }

    public function test_receptionist_can_cancel_waiting_ticket_only(): void
    {
        $today = Carbon::now('Asia/Manila')->format('Y-m-d');

        $ticket = app(CheckInQueueTicketAction::class)->execute([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
        ], $this->receptionistA1)['ticket'];

        $this->assertSame('waiting', $ticket->status);

        $response = $this->actingAs($this->receptionistA1)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA1->id,
            ])
            ->postJson("/app/queue/tickets/{$ticket->id}/cancel", [
                'reason' => 'Patient had an emergency and left waiting room',
            ]);

        $response->assertStatus(200);
        $this->assertSame('cancelled', $ticket->fresh()->status);
        $this->assertNotNull($ticket->fresh()->cancelled_at);

        // Attempting to cancel an already cancelled ticket MUST fail
        $res2 = $this->actingAs($this->receptionistA1)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA1->id,
            ])
            ->postJson("/app/queue/tickets/{$ticket->id}/cancel", [
                'reason' => 'Cancel again',
            ]);
        $res2->assertStatus(422);
    }

    public function test_doctor_availability_fsm_and_safe_interruption(): void
    {
        $today = Carbon::now('Asia/Manila')->format('Y-m-d');
        $service = app(DoctorStatusService::class);

        // 1. Dentist transitions from available -> break_time
        $res1 = $service->updateStatus(
            $this->tenantA->id,
            $this->branchA1->id,
            $this->dentistA1->id,
            'break_time',
            $this->dentistA1
        );
        $this->assertSame('break_time', $res1['new_status']);
        $this->assertSame('break_time', $this->profileA1->fresh()->queue_status);

        // 2. Break time cannot jump directly to rest_day
        $this->expectException(\DomainException::class);
        $service->updateStatus(
            $this->tenantA->id,
            $this->branchA1->id,
            $this->dentistA1->id,
            'rest_day',
            $this->dentistA1
        );
    }

    public function test_rest_day_blocked_when_doctor_has_active_consultation(): void
    {
        $today = Carbon::now('Asia/Manila')->format('Y-m-d');

        // Create active current consultation
        $ticket = app(CheckInQueueTicketAction::class)->execute([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
        ], $this->receptionistA1)['ticket'];

        app(CallQueuePatientAction::class)->execute($ticket, $this->dentistA1->id, $this->dentistA1);
        $this->assertSame('current', $ticket->fresh()->status);

        // Doctor attempting to set rest_day while consulting MUST fail with DomainException
        $this->expectException(\DomainException::class);
        $this->expectExceptionMessage('Cannot set Rest Day. Doctor currently has an active consultation.');

        app(DoctorStatusService::class)->updateStatus(
            $this->tenantA->id,
            $this->branchA1->id,
            $this->dentistA1->id,
            'rest_day',
            $this->dentistA1
        );
    }

    public function test_doctor_command_center_index_and_summary(): void
    {
        $today = Carbon::now('Asia/Manila')->format('Y-m-d');

        $appt = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $today,
            'scheduled_start_at' => "{$today} 14:00:00",
            'scheduled_end_at' => "{$today} 15:00:00",
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        $ticket = app(CheckInQueueTicketAction::class)->execute([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'appointment_id' => $appt->id,
            'dentist_user_id' => $this->dentistA1->id,
        ], $this->receptionistA1)['ticket'];

        $response = $this->actingAs($this->dentistA1)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA1->id,
            ])
            ->getJson('/app/dcc/summary');

        $response->assertStatus(200);
        $response->assertJson([
            'success' => true,
            'doctor' => [
                'id' => $this->dentistA1->id,
                'queue_status' => 'available',
            ],
            'counters' => [
                'waiting' => 1,
                'inConsultation' => 0,
                'totalAppointments' => 1,
            ],
        ]);
    }

    public function test_staff_dashboard_returns_full_reception_context(): void
    {
        $today = Carbon::now('Asia/Manila')->format('Y-m-d');

        $response = $this->actingAs($this->receptionistA1)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA1->id,
            ])
            ->getJson('/app/staff/dashboard');

        $response->assertStatus(200);
        $response->assertJsonStructure([
            'success',
            'metrics' => ['waiting', 'current', 'confirmed', 'done'],
            'queueTickets',
            'appointments',
            'pendingWalkIns' => ['unassignedTickets', 'pendingIntakes'],
            'dentists',
            'branch',
            'currentDate',
        ]);
    }

    public function test_cross_tenant_isolation_prevents_leak_and_mutation(): void
    {
        $today = Carbon::now('Asia/Manila')->format('Y-m-d');

        // Ticket created in Tenant A
        $ticketA = app(CheckInQueueTicketAction::class)->execute([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
        ], $this->receptionistA1)['ticket'];

        // User from Tenant B attempts to cancel Tenant A's ticket
        $userB = User::create([
            'first_name' => 'Cebu',
            'last_name' => 'Reception',
            'email' => 'cebu.rec.'.uniqid().'@dentra.local',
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

        TenantContext::set(new TenantContext($this->tenantB->id, $this->tenantB->slug, $this->tenantB->name, 'active', $userB->id, 'staff'));
        BranchContext::set(new BranchContext($this->branchB->id, $this->tenantB->id, $this->branchB->name, 'active', $userB->id, 'staff'));

        $response = $this->actingAs($userB)
            ->withSession([
                'active_tenant_id' => $this->tenantB->id,
                'active_branch_id' => $this->branchB->id,
            ])
            ->postJson("/app/queue/tickets/{$ticketA->id}/cancel", [
                'reason' => 'Unauthorized cross-tenant attack',
            ]);

        $response->assertStatus(404);

        TenantContext::set(new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->receptionistA1->id, 'staff'));
        BranchContext::set(new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->receptionistA1->id, 'staff'));
        $this->assertSame('waiting', $ticketA->fresh()->status, 'Tenant A ticket must remain intact');
    }
}
