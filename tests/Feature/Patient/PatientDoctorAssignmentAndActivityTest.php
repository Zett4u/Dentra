<?php

namespace Tests\Feature\Patient;

use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Appointment;
use App\Models\AppointmentStatusHistory;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistChairSession;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientDoctorAssignment;
use App\Models\PatientReleaseLog;
use App\Models\PatientVisit;
use App\Models\QueueAssignmentLog;
use App\Models\QueueTicket;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class PatientDoctorAssignmentAndActivityTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenantA;

    private Tenant $tenantB;

    private Branch $branchA1;

    private Branch $branchA2;

    private Branch $branchB1;

    private User $adminA;

    private User $staffA1;

    private User $doctorA1;

    private User $doctorA2;

    private User $unverifiedDoctorA;

    private User $patientUserA;

    protected function setUp(): void
    {
        parent::setUp();
        MockSubscriptionProvider::clearOverrides();

        $this->tenantA = Tenant::create([
            'name' => 'Dominguez Dental Aesthetics',
            'slug' => 'dda-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenantA->id,
            'plan_code' => 'dentra_pro',
            'status' => 'active',
            'effective_from' => now()->subDays(10),
            'expires_at' => now()->addDays(20),
            'subscription_version' => 1,
            'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations']
        ]);

        $this->branchA1 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Makati Flagship Branch',
            'slug' => 'makati-'.uniqid(),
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

        $this->tenantB = Tenant::create([
            'name' => 'Cebu Smile Clinic',
            'slug' => 'cebu-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenantB->id,
            'plan_code' => 'dentra_pro',
            'status' => 'active',
            'effective_from' => now()->subDays(10),
            'expires_at' => now()->addDays(20),
            'subscription_version' => 1,
            'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations']
        ]);

        $this->branchB1 = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Cebu IT Park Branch',
            'slug' => 'ceb-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->adminA = $this->createWorkforceUser('Admin', 'Owner', 'admin@dda.local', 'admin', $this->tenantA, $this->branchA1, 'branch_admin');
        $this->staffA1 = $this->createWorkforceUser('Clara', 'Staff', 'staff@dda.local', 'staff', $this->tenantA, $this->branchA1, 'staff');
        $this->doctorA1 = $this->createWorkforceUser('Maria', 'Santos', 'dr.santos@dda.local', 'doctor', $this->tenantA, $this->branchA1, 'doctor');
        $this->doctorA2 = $this->createWorkforceUser('Marco', 'Reyes', 'dr.reyes@dda.local', 'doctor', $this->tenantA, $this->branchA1, 'doctor');
        $this->unverifiedDoctorA = $this->createWorkforceUser('Pending', 'Dentist', 'dr.pending@dda.local', 'doctor', $this->tenantA, $this->branchA1, 'doctor');

        $prof1 = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->doctorA1->id,
            'license_number' => 'PRC-10001',
            'specialization' => 'Orthodontics',
            'verification_status' => 'unverified',
            'can_prescribe' => true,
            'can_supervise' => true,
            'status' => 'active',
        ]);
        $prof1->verify($this->adminA);

        $prof2 = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->doctorA2->id,
            'license_number' => 'PRC-10002',
            'specialization' => 'Endodontics',
            'verification_status' => 'unverified',
            'can_prescribe' => true,
            'can_supervise' => false,
            'status' => 'active',
        ]);
        $prof2->verify($this->adminA);

        DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->unverifiedDoctorA->id,
            'license_number' => 'PRC-PENDING',
            'specialization' => 'General',
            'verification_status' => 'unverified',
            'status' => 'active',
        ]);

        $this->patientUserA = new User([
            'first_name' => 'Portal',
            'last_name' => 'Patient',
            'role' => 'patient',
            'status' => 'active',
            'password' => 'Secret123!',
        ]);
        $this->patientUserA->setEmailAddress('portal.patient@example.local');
        $this->patientUserA->save();

        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->patientUserA->id,
            'role' => 'patient',
            'status' => 'active',
            'joined_at' => now(),
        ]);
    }

    protected function tearDown(): void
    {
        MockSubscriptionProvider::clearOverrides();
        parent::tearDown();
    }

    private function createWorkforceUser(
        string $first,
        string $last,
        string $email,
        string $tenantRole,
        Tenant $tenant,
        Branch $branch,
        string $branchRole
    ): User {
        $u = new User([
            'first_name' => $first,
            'last_name' => $last,
            'role' => $tenantRole === 'admin' ? 'admin' : $tenantRole,
            'status' => 'active',
            'password' => 'Secret123!',
        ]);
        $u->setEmailAddress($email);
        $u->save();

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $u->id,
            'role' => $tenantRole,
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $u->id,
            'role' => $branchRole,
            'status' => 'active',
        ]);

        return $u;
    }

    private function createPatient(Tenant $tenant, Branch $branch, string $first, string $last, string $chart): Patient
    {
        $crypto = app(PatientCryptoService::class);
        $phone = $crypto->encryptPhone('0917'.rand(1000000, 9999999));
        $email = $crypto->encryptEmail(strtolower($first.'.'.$last.'.'.rand(100, 999)).'@patient.local');

        $patient = Patient::create([
            'tenant_id' => $tenant->id,
            'chart_number' => $chart,
            'first_name' => $first,
            'last_name' => $last,
            'dob' => '1992-05-15',
            'gender' => 'female',
            'phone_ciphertext' => $phone['ciphertext'],
            'phone_lookup_hmac' => $phone['hmac'],
            'email_ciphertext' => $email['ciphertext'],
            'email_lookup_hmac' => $email['hmac'],
            'intake_source' => 'walk_in',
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

    private function actingClinic(User $user, ?Tenant $tenant = null, ?Branch $branch = null): self
    {
        $t = $tenant ?? $this->tenantA;
        $b = $branch ?? $this->branchA1;

        return $this->actingAs($user)
            ->withSession([
                'active_tenant_id' => $t->id,
                'active_branch_id' => $b->id,
            ])
            ->withHeader('X-Branch-Id', (string) $b->id);
    }

    public function test_directory_tabs_tab_counts_and_doctor_filter_work_cleanly(): void
    {
        $p1 = $this->createPatient($this->tenantA, $this->branchA1, 'Ana', 'AssignedDoc1', '2026-1001');
        $p2 = $this->createPatient($this->tenantA, $this->branchA1, 'Ben', 'AssignedDoc2', '2026-1002');
        $p3 = $this->createPatient($this->tenantA, $this->branchA1, 'Cara', 'Unassigned', '2026-1003');

        PatientDoctorAssignment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $p1->id,
            'doctor_id' => $this->doctorA1->id,
            'assigned_by_user_id' => $this->staffA1->id,
            'transfer_type' => 'direct_assignment',
            'is_active' => true,
            'assigned_at' => now(),
        ]);

        PatientDoctorAssignment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $p2->id,
            'doctor_id' => $this->doctorA2->id,
            'assigned_by_user_id' => $this->staffA1->id,
            'transfer_type' => 'direct_assignment',
            'is_active' => true,
            'assigned_at' => now(),
        ]);

        // Unassigned tab
        $resUnassigned = $this->actingClinic($this->staffA1)->get('/app/patients?assignment=unassigned');
        $resUnassigned->assertOk()->assertInertia(fn (Assert $page) => $page
            ->component('Patients/RegistryShell')
            ->where('tabCounts.all', 3)
            ->where('tabCounts.assigned', 2)
            ->where('tabCounts.unassigned', 1)
            ->has('patients.data', 1)
            ->where('patients.data.0.id', $p3->id)
            ->where('permissions.canEditMedicalAlerts', false)
            ->has('eligibleDoctors', 2)
        );

        // Doctor A1 views My Patients tab + verified doctor has canEditMedicalAlerts = true
        $resMyPatients = $this->actingClinic($this->doctorA1)->get('/app/patients?assignment=my_patients');
        $resMyPatients->assertOk()->assertInertia(fn (Assert $page) => $page
            ->where('actorRole', 'doctor')
            ->where('tabCounts.my_patients', 1)
            ->where('permissions.canEditMedicalAlerts', true)
            ->has('patients.data', 1)
            ->where('patients.data.0.id', $p1->id)
            ->where('patients.data.0.assigned_doctor_name', 'Dr. Maria Santos')
        );

        // Filter by doctor_id=doctorA2
        $resDocFilter = $this->actingClinic($this->staffA1)->get('/app/patients?doctor_id='.$this->doctorA2->id);
        $resDocFilter->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('patients.data', 1)
            ->where('patients.data.0.id', $p2->id)
        );
    }

    public function test_patient_workspace_receives_eligible_doctors_for_appointment_and_transfer_modals(): void
    {
        $patient = $this->createPatient($this->tenantA, $this->branchA1, 'Dina', 'Workspace', '2026-1010');

        $this->actingClinic($this->staffA1)->get('/app/patients/'.$patient->id)
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Patients/Workspace')
                ->has('eligibleDoctors', 2)
            );
    }

    public function test_staff_and_doctor_assignment_rules_and_queue_sync(): void
    {
        $patient = $this->createPatient($this->tenantA, $this->branchA1, 'Liza', 'Mendoza', '2026-2001');
        $otherPatient = $this->createPatient($this->tenantA, $this->branchA1, 'Noel', 'Torres', '2026-2002');
        $patientB = $this->createPatient($this->tenantB, $this->branchB1, 'Cebu', 'Patient', '2026-B001');

        $today = now('Asia/Manila')->toDateString();
        $waitingTicket = QueueTicket::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'dentist_user_id' => null,
            'scheduled_dentist_user_id' => null,
            'patient_id' => $patient->id,
            'queue_date' => $today,
            'queue_number' => 1,
            'queue_code' => 'W-01',
            'status' => 'waiting',
            'queue_type' => 'walk_in',
            'is_walk_in' => true,
            'checked_in_by_user_id' => $this->staffA1->id,
            'check_in_time' => now(),
        ]);

        // Unverified doctor cannot be assigned
        $this->actingClinic($this->staffA1)
            ->postJson("/app/patients/{$patient->id}/assign-doctor", [
                'doctor_id' => $this->unverifiedDoctorA->id,
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['doctor_id']);

        // Cross-tenant patient fails 404
        $this->actingClinic($this->staffA1)
            ->postJson("/app/patients/{$patientB->id}/assign-doctor", [
                'doctor_id' => $this->doctorA1->id,
            ])
            ->assertStatus(404);

        // Staff assigns patient to Doctor A1 -> syncs unassigned waiting ticket
        $this->actingClinic($this->staffA1)
            ->postJson("/app/patients/{$patient->id}/assign-doctor", [
                'doctor_id' => $this->doctorA1->id,
                'reason' => 'Initial intake assignment',
            ])
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('assignment.doctor_id', $this->doctorA1->id);

        $waitingTicket->refresh();
        $this->assertSame($this->doctorA1->id, (int) $waitingTicket->dentist_user_id);

        $this->assertDatabaseHas('queue_assignment_logs', [
            'tenant_id' => $this->tenantA->id,
            'queue_ticket_id' => $waitingTicket->id,
            'original_dentist_user_id' => null,
            'new_dentist_user_id' => $this->doctorA1->id,
        ]);

        // Duplicate assignment fails 409
        $this->actingClinic($this->staffA1)
            ->postJson("/app/patients/{$patient->id}/assign-doctor", [
                'doctor_id' => $this->doctorA2->id,
            ])
            ->assertStatus(409);

        // Doctor A2 cannot assign another doctor, only self-assign
        $this->actingClinic($this->doctorA2)
            ->postJson("/app/patients/{$otherPatient->id}/assign-doctor", [
                'doctor_id' => $this->doctorA1->id,
            ])
            ->assertStatus(403);

        $this->actingClinic($this->doctorA2)
            ->postJson("/app/patients/{$otherPatient->id}/assign-doctor", [
                'doctor_id' => $this->doctorA2->id,
            ])
            ->assertOk()
            ->assertJsonPath('assignment.doctor_id', $this->doctorA2->id);

        // Patient account denied
        $this->actingClinic($this->patientUserA)
            ->postJson("/app/patients/{$otherPatient->id}/assign-doctor", [
                'doctor_id' => $this->doctorA1->id,
            ])
            ->assertStatus(403);
    }

    public function test_transfer_syncs_future_appointments_and_waiting_tickets_and_blocks_in_service_or_unowned(): void
    {
        $patient = $this->createPatient($this->tenantA, $this->branchA1, 'Paulo', 'Soriano', '2026-3001');

        PatientDoctorAssignment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $patient->id,
            'doctor_id' => $this->doctorA1->id,
            'assigned_by_user_id' => $this->staffA1->id,
            'transfer_type' => 'direct_assignment',
            'is_active' => true,
            'assigned_at' => now(),
        ]);

        $futureDay = now()->addDays(2)->toDateString();
        $futureAppt = Appointment::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $patient->id,
            'dentist_user_id' => $this->doctorA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $futureDay,
            'scheduled_start_at' => now()->addDays(2)->setTime(10, 0),
            'scheduled_end_at' => now()->addDays(2)->setTime(11, 0),
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $this->staffA1->id,
        ]);

        $waitingTicket = QueueTicket::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'dentist_user_id' => $this->doctorA1->id,
            'scheduled_dentist_user_id' => $this->doctorA1->id,
            'patient_id' => $patient->id,
            'queue_date' => now('Asia/Manila')->toDateString(),
            'queue_number' => 2,
            'queue_code' => 'W-02',
            'status' => 'waiting',
            'queue_type' => 'walk_in',
            'is_walk_in' => true,
            'checked_in_by_user_id' => $this->staffA1->id,
            'check_in_time' => now(),
            'revision' => 1,
        ]);

        // Doctor A2 does not own patient -> 403
        $this->actingClinic($this->doctorA2)
            ->postJson("/app/patients/{$patient->id}/transfer-doctor", [
                'doctor_id' => $this->doctorA2->id,
            ])
            ->assertStatus(403);

        // If occupied chair session exists -> 409 PATIENT_IN_SERVICE
        $chair = DentistChairSession::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'dentist_user_id' => $this->doctorA1->id,
            'chair_number' => 1,
            'status' => 'occupied',
            'patient_id' => $patient->id,
            'occupied_at' => now(),
        ]);

        $this->actingClinic($this->staffA1)
            ->postJson("/app/patients/{$patient->id}/transfer-doctor", [
                'doctor_id' => $this->doctorA2->id,
            ])
            ->assertStatus(409);

        $chair->update(['status' => 'available', 'patient_id' => null, 'released_at' => now()]);

        // Staff transfers patient to Doctor A2 -> previous assignment closed, appointment & queue ticket synced
        $res = $this->actingClinic($this->staffA1)
            ->postJson("/app/patients/{$patient->id}/transfer-doctor", [
                'doctor_id' => $this->doctorA2->id,
                'reason' => 'Endodontic specialist handoff',
            ]);

        $res->assertOk()
            ->assertJsonPath('transfer.doctor_id', $this->doctorA2->id)
            ->assertJsonPath('transfer.synced_appointments', 1)
            ->assertJsonPath('transfer.synced_tickets', 1);

        $futureAppt->refresh();
        $waitingTicket->refresh();
        $this->assertSame($this->doctorA2->id, (int) $futureAppt->dentist_user_id);
        $this->assertSame($this->doctorA2->id, (int) $waitingTicket->dentist_user_id);

        $this->assertSame(
            1,
            PatientDoctorAssignment::withoutGlobalScopes()
                ->where('patient_id', $patient->id)
                ->where('is_active', true)
                ->where('doctor_id', $this->doctorA2->id)
                ->count()
        );
        $this->assertDatabaseHas('appointment_status_histories', [
            'appointment_id' => $futureAppt->id,
            'reason_code' => 'doctor_transfer',
        ]);
        $this->assertDatabaseHas('queue_assignment_logs', [
            'queue_ticket_id' => $waitingTicket->id,
            'original_dentist_user_id' => $this->doctorA1->id,
            'new_dentist_user_id' => $this->doctorA2->id,
        ]);

        // Transferring to same doctor rejected 422
        $this->actingClinic($this->doctorA2)
            ->postJson("/app/patients/{$patient->id}/transfer-doctor", [
                'doctor_id' => $this->doctorA2->id,
            ])
            ->assertStatus(422);
    }

    public function test_release_requires_reason_blocks_active_appointments_or_open_visit_and_writes_release_log(): void
    {
        $patient = $this->createPatient($this->tenantA, $this->branchA1, 'Dina', 'Navarro', '2026-4001');

        PatientDoctorAssignment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $patient->id,
            'doctor_id' => $this->doctorA1->id,
            'assigned_by_user_id' => $this->staffA1->id,
            'transfer_type' => 'direct_assignment',
            'is_active' => true,
            'assigned_at' => now(),
        ]);

        // Missing reason -> 422
        $this->actingClinic($this->doctorA1)
            ->postJson("/app/patients/{$patient->id}/release-doctor", [])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['reason']);

        // Other doctor blocked -> 403
        $this->actingClinic($this->doctorA2)
            ->postJson("/app/patients/{$patient->id}/release-doctor", [
                'reason' => 'Unauthorized attempt',
            ])
            ->assertStatus(403);

        // Active future appointment -> 409 ACTIVE_FUTURE_APPOINTMENTS_EXIST
        $appt = Appointment::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $patient->id,
            'dentist_user_id' => $this->doctorA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => now()->addDays(3)->toDateString(),
            'scheduled_start_at' => now()->addDays(3)->setTime(14, 0),
            'scheduled_end_at' => now()->addDays(3)->setTime(15, 0),
            'status' => 'pending_confirmation',
            'booked_by_user_id' => $this->staffA1->id,
        ]);

        $resBlockAppt = $this->actingClinic($this->doctorA1)
            ->postJson("/app/patients/{$patient->id}/release-doctor", [
                'reason' => 'Patient requested reassignment',
            ]);
        $resBlockAppt->assertStatus(409);
        $this->assertStringContainsString('ACTIVE_FUTURE_APPOINTMENTS_EXIST', (string) $resBlockAppt->json('message'));

        // Cancel appointment, then test open visit block -> 409 PATIENT_IN_SERVICE
        $appt->update(['status' => 'cancelled']);
        $openVisit = PatientVisit::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $patient->id,
            'doctor_id' => $this->doctorA1->id,
            'treating_doctor_id' => $this->doctorA1->id,
            'visit_type' => 'consultation',
            'status' => 'open',
            'started_at' => now(),
        ]);

        $resBlockVisit = $this->actingClinic($this->doctorA1)
            ->postJson("/app/patients/{$patient->id}/release-doctor", [
                'reason' => 'Reassign to pool',
            ]);
        $resBlockVisit->assertStatus(409);
        $this->assertStringContainsString('PATIENT_IN_SERVICE', (string) $resBlockVisit->json('message'));

        // Complete visit -> release now succeeds & logs release
        $openVisit->update(['status' => 'completed', 'completed_at' => now()]);

        $resRelease = $this->actingClinic($this->doctorA1)
            ->postJson("/app/patients/{$patient->id}/release-doctor", [
                'reason' => 'Case completed; patient returning to general pool',
            ]);

        $resRelease->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('release.from_doctor_id', $this->doctorA1->id);

        $this->assertSame(
            0,
            PatientDoctorAssignment::withoutGlobalScopes()
                ->where('patient_id', $patient->id)
                ->where('is_active', true)
                ->count()
        );
        $this->assertDatabaseHas('patient_release_logs', [
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $patient->id,
            'from_doctor_id' => $this->doctorA1->id,
            'released_by_user_id' => $this->doctorA1->id,
            'released_by_role' => 'doctor',
        ]);
        $this->assertGreaterThan(
            0,
            PatientReleaseLog::withoutGlobalScopes()->where('patient_id', $patient->id)->count()
        );
    }

    public function test_encrypted_medical_alerts_update_is_doctor_only_encrypted_in_db_and_rendered_in_clinical_workspace(): void
    {
        $patient = $this->createPatient($this->tenantA, $this->branchA1, 'Lorna', 'Cruz', '2026-5001');

        // Staff & Admin blocked (clinical_records.write is strictly verified doctor non-bypass)
        $this->actingClinic($this->staffA1)
            ->patchJson("/app/patients/{$patient->id}/medical-alerts", [
                'allergies_summary' => 'Penicillin',
                'medical_alerts_summary' => 'Hypertension',
            ])
            ->assertStatus(403);

        $this->actingClinic($this->adminA)
            ->patchJson("/app/patients/{$patient->id}/medical-alerts", [
                'allergies_summary' => 'Penicillin',
            ])
            ->assertStatus(403);

        // Verified Doctor updates alerts -> 200
        $res = $this->actingClinic($this->doctorA1)
            ->patchJson("/app/patients/{$patient->id}/medical-alerts", [
                'allergies_summary' => 'Penicillin (hives), Latex',
                'medical_alerts_summary' => 'Stage 1 Hypertension, Check BP before epinephrine',
            ]);

        $res->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('patient.allergies_summary', 'Penicillin (hives), Latex')
            ->assertJsonPath('patient.medical_alerts_summary', 'Stage 1 Hypertension, Check BP before epinephrine');

        // Raw DB columns must hold ciphertext and NEVER contain plaintext strings
        $rawRow = DB::table('patients')->where('id', $patient->id)->first();
        $this->assertNotEmpty($rawRow->allergies_ciphertext);
        $this->assertNotEmpty($rawRow->medical_alerts_ciphertext);
        $this->assertStringNotContainsString('Penicillin', (string) $rawRow->allergies_ciphertext);
        $this->assertStringNotContainsString('Hypertension', (string) $rawRow->medical_alerts_ciphertext);

        // Audit trail context must NEVER store plaintext SPI
        $audit = SecurityAuditEvent::where('action', 'patient.medical_alerts_updated')
            ->where('resource_id', $patient->id)
            ->first();
        $this->assertNotNull($audit);
        $this->assertStringNotContainsString('Penicillin', json_encode($audit->context));

        // Staff can view decrypted alerts via Patient Profile (clinical_records.read_limited)
        $profileRes = $this->actingClinic($this->staffA1)->getJson("/app/patients/{$patient->id}");
        $profileRes->assertOk()
            ->assertJsonPath('patient.allergies_summary', 'Penicillin (hives), Latex')
            ->assertJsonPath('patient.medical_alerts_summary', 'Stage 1 Hypertension, Check BP before epinephrine');

        // Clinical encounter workspace header receives parsed arrays
        $visit = PatientVisit::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $patient->id,
            'doctor_id' => $this->doctorA1->id,
            'scheduled_doctor_id' => $this->doctorA1->id,
            'treating_doctor_id' => $this->doctorA1->id,
            'visit_type' => 'consultation',
            'status' => 'open',
            'started_at' => now(),
        ]);

        $workspaceRes = $this->actingClinic($this->doctorA1)
            ->getJson("/app/clinical/encounters/{$visit->id}");
        $workspaceRes->assertOk()
            ->assertJsonPath('encounter.patient.allergies', ['Penicillin (hives)', 'Latex'])
            ->assertJsonPath('encounter.patient.medical_alerts', ['Stage 1 Hypertension', 'Check BP before epinephrine']);
    }

    public function test_expired_readonly_clinic_blocks_all_slice1_mutations_and_keeps_directory_profile_and_feeds_readable(): void
    {
        $patient = $this->createPatient($this->tenantA, $this->branchA1, 'Historical', 'Record', '2026-6001');

        MockSubscriptionProvider::setMockOverride($this->tenantA->id, new TenantEffectiveAccess(
            state: SubscriptionState::EXPIRED,
            planCode: 'dentra_pro',
            entitlements: [
                'standard_operations' => false,
                'patient_management' => true,
                'appointments' => false,
                'billing' => false,
                'data_export' => true,
            ],
            expiresAt: now()->subDays(5),
            gracePeriodEndsAt: now()->subDays(1),
        ));

        // Directory & profile remain accessible for historical continuity
        $this->actingClinic($this->staffA1)
            ->get('/app/patients')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('navigation.is_read_only', true)
                ->where('permissions.canCreatePatient', false)
                ->where('permissions.canEditPatient', false)
                ->where('permissions.canEditMedicalAlerts', false)
            );

        $this->actingClinic($this->staffA1)->getJson("/app/patients/{$patient->id}")->assertOk();
        $this->actingClinic($this->staffA1)->getJson("/app/patients/{$patient->id}/activity")->assertOk();
        $this->actingClinic($this->staffA1)->getJson('/app/patients/activity-feed')->assertOk();

        // All write mutations blocked 403
        $this->actingClinic($this->staffA1)
            ->postJson("/app/patients/{$patient->id}/assign-doctor", ['doctor_id' => $this->doctorA1->id])
            ->assertStatus(403);

        $this->actingClinic($this->staffA1)
            ->postJson("/app/patients/{$patient->id}/transfer-doctor", ['doctor_id' => $this->doctorA2->id])
            ->assertStatus(403);

        $this->actingClinic($this->staffA1)
            ->postJson("/app/patients/{$patient->id}/release-doctor", ['reason' => 'Expired check'])
            ->assertStatus(403);

        $this->actingClinic($this->doctorA1)
            ->patchJson("/app/patients/{$patient->id}/medical-alerts", ['allergies_summary' => 'Latex'])
            ->assertStatus(403);
    }

    public function test_patient_timeline_and_master_activity_feed_respect_filters_and_doctor_scoping(): void
    {
        $assignedToDoc1 = $this->createPatient($this->tenantA, $this->branchA1, 'DocOne', 'Patient', '2026-7001');
        $assignedToDoc2 = $this->createPatient($this->tenantA, $this->branchA1, 'DocTwo', 'Patient', '2026-7002');

        PatientDoctorAssignment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $assignedToDoc1->id,
            'doctor_id' => $this->doctorA1->id,
            'assigned_by_user_id' => $this->staffA1->id,
            'transfer_type' => 'direct_assignment',
            'transfer_reason' => 'Assigned to Santos',
            'is_active' => true,
            'assigned_at' => now(),
        ]);

        PatientDoctorAssignment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $assignedToDoc2->id,
            'doctor_id' => $this->doctorA2->id,
            'assigned_by_user_id' => $this->staffA1->id,
            'transfer_type' => 'direct_assignment',
            'transfer_reason' => 'Assigned to Reyes',
            'is_active' => true,
            'assigned_at' => now(),
        ]);

        $visit1 = PatientVisit::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $assignedToDoc1->id,
            'doctor_id' => $this->doctorA1->id,
            'treating_doctor_id' => $this->doctorA1->id,
            'visit_type' => 'consultation',
            'status' => 'completed',
            'started_at' => now()->subHour(),
            'completed_at' => now(),
            'clinical_summary' => 'Oral Prophylaxis completed',
        ]);

        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'visit_id' => $visit1->id,
            'patient_id' => $assignedToDoc1->id,
            'doctor_id' => $this->doctorA1->id,
            'ledger_date' => now()->toDateString(),
            'tooth_number' => '16',
            'finding' => 'Composite Filling (MOD)',
            'fee' => 2500.00,
            'discount_amount' => 0.00,
            'paid_amount' => 2500.00,
            'sort_order' => 1,
            'status' => 'completed',
            'is_deleted' => false,
        ]);

        \App\Models\LedgerEditLog::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'visit_id' => $visit1->id,
            'patient_id' => $assignedToDoc1->id,
            'doctor_id' => $this->doctorA1->id,
            'field_changed' => 'procedure_added',
            'new_value' => json_encode(['finding' => 'Composite Filling (MOD)', 'fee' => 2500]),
            'edit_reason' => 'Initial charting',
            'edited_by_user_id' => $this->doctorA1->id,
        ]);

        // Per-patient activity returns both transfer and service events (including ledger_audit) and supports filters
        $resPatientAll = $this->actingClinic($this->staffA1)->getJson("/app/patients/{$assignedToDoc1->id}/activity");
        $resPatientAll->assertOk()->assertJsonPath('success', true);
        $this->assertGreaterThanOrEqual(4, count($resPatientAll->json('activity')));
        $categories = collect($resPatientAll->json('activity'))->pluck('category')->all();
        $this->assertContains('ledger_audit', $categories);

        $resTransfersOnly = $this->actingClinic($this->staffA1)->getJson("/app/patients/{$assignedToDoc1->id}/activity?filter=transfers");
        $resTransfersOnly->assertOk();
        $this->assertNotEmpty($resTransfersOnly->json('activity'));
        foreach ($resTransfersOnly->json('activity') as $ev) {
            $this->assertSame('transfers', $ev['filter_group']);
        }

        // Master activity feed for Doctor A1 is scoped ONLY to Doctor A1's active patients
        $resDocFeed = $this->actingClinic($this->doctorA1)->getJson('/app/patients/activity-feed');
        $resDocFeed->assertOk()->assertJsonPath('actor_role', 'doctor');
        $docPatientIds = collect($resDocFeed->json('events'))->pluck('patient_id')->unique()->all();
        $this->assertContains($assignedToDoc1->id, $docPatientIds);
        $this->assertNotContains($assignedToDoc2->id, $docPatientIds);

        // Master activity feed for Staff sees branch-wide events across both patients
        $resStaffFeed = $this->actingClinic($this->staffA1)->getJson('/app/patients/activity-feed?filter=transfers');
        $resStaffFeed->assertOk();
        $staffPatientIds = collect($resStaffFeed->json('events'))->pluck('patient_id')->unique()->all();
        $this->assertContains($assignedToDoc1->id, $staffPatientIds);
        $this->assertContains($assignedToDoc2->id, $staffPatientIds);
    }
}
