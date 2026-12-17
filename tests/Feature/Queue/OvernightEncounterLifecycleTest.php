<?php

namespace Tests\Feature\Queue;

use App\Domains\Patient\Services\PatientCryptoService;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalNote;
use App\Models\DentistChairSession;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use Carbon\Carbon;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Hash;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class OvernightEncounterLifecycleTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenantA;

    private Tenant $tenantB;

    private Branch $branchA1;

    private Branch $branchA2;

    private Branch $branchB1;

    private User $orgAdminA;

    private User $orgAdminB;

    private User $staffA1;

    private User $doctorA1;

    private User $doctorA2;

    private User $doctorB1;

    private Patient $patientA1;

    private Patient $patientA2;

    private Patient $patientA1B2;

    private Patient $patientB1;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenantA = Tenant::create([
            'name' => 'Alpha Dental Clinic',
            'slug' => 'alpha-overnight-qa',
            'status' => 'active',
            'plan_tier' => 'pro',
            'subscription_status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);
        $this->tenantB = Tenant::create([
            'name' => 'Beta Dental Clinic',
            'slug' => 'beta-overnight-qa',
            'status' => 'active',
            'plan_tier' => 'pro',
            'subscription_status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->branchA1 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Alpha Main',
            'slug' => 'alpha-main-ov',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);
        $this->branchA2 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Alpha Cebu',
            'slug' => 'alpha-cebu-ov',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);
        $this->branchB1 = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Beta New York',
            'slug' => 'beta-ny-ov',
            'status' => 'active',
            'timezone' => 'America/New_York',
        ]);

        $this->orgAdminA = $this->makeUser($this->tenantA, $this->branchA1, 'Admin', 'Alpha', 'admin.ov@alpha.local', 'org_owner');
        $this->orgAdminB = $this->makeUser($this->tenantB, $this->branchB1, 'Admin', 'Beta', 'admin.ov@beta.local', 'org_owner');

        $this->staffA1 = $this->makeUser($this->tenantA, $this->branchA1, 'Reception', 'One', 'staff.ov@alpha.local', 'staff');
        $this->doctorA1 = $this->makeDoctor($this->tenantA, $this->branchA1, 'Clara', 'Vega', 'clara.ov@alpha.local', 'PRC-OV-1', $this->orgAdminA);
        $this->doctorA2 = $this->makeDoctor($this->tenantA, $this->branchA1, 'Marco', 'Reyes', 'marco.ov@alpha.local', 'PRC-OV-2', $this->orgAdminA);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA2->id,
            'user_id' => $this->doctorA2->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $this->doctorB1 = $this->makeDoctor($this->tenantB, $this->branchB1, 'Helena', 'Cross', 'helena.ov@beta.local', 'PRC-OV-3', $this->orgAdminB);

        $this->patientA1 = $this->makePatient($this->tenantA, $this->branchA1, 'OV-0001', 'Elena', 'Santos');
        $this->patientA2 = $this->makePatient($this->tenantA, $this->branchA1, 'OV-0002', 'Diego', 'Ramos');
        $this->patientA1B2 = $this->makePatient($this->tenantA, $this->branchA2, 'OV-0003', 'Nadia', 'Bautista');
        $this->patientB1 = $this->makePatient($this->tenantB, $this->branchB1, 'OV-9001', 'Oliver', 'Grant');
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        CarbonImmutable::setTestNow();
        parent::tearDown();
    }

    private function makeUser(Tenant $tenant, Branch $branch, string $first, string $last, string $email, string $role): User
    {
        $user = User::create([
            'first_name' => $first,
            'last_name' => $last,
            'email' => $email,
            'password' => Hash::make('Password123!'),
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
            'role' => $role,
            'status' => 'active',
        ]);
        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $user->id,
            'role' => $role === 'org_owner' ? 'branch_admin' : $role,
            'status' => 'active',
        ]);

        return $user;
    }

    private function makeDoctor(Tenant $tenant, Branch $branch, string $first, string $last, string $email, string $prc, User $verifier): User
    {
        $doc = $this->makeUser($tenant, $branch, $first, $last, $email, 'doctor');
        $profile = DentistProfile::create([
            'tenant_id' => $tenant->id,
            'user_id' => $doc->id,
            'specialization' => 'General Dentistry',
            'license_number' => $prc,
            'queue_status' => 'available',
        ]);
        $profile->verify($verifier);

        return $doc;
    }

    private function makePatient(Tenant $tenant, Branch $branch, string $chart, string $first, string $last): Patient
    {
        $crypto = app(PatientCryptoService::class);
        $phone = $crypto->encryptPhone('09175551234');
        $patient = Patient::create([
            'tenant_id' => $tenant->id,
            'chart_number' => $chart,
            'first_name' => $first,
            'last_name' => $last,
            'dob' => '1992-04-12',
            'gender' => 'female',
            'phone_ciphertext' => $phone['ciphertext'],
            'phone_lookup_hmac' => $phone['hmac'],
            'status' => 'active',
        ]);
        PatientBranchAssignment::withoutGlobalScopes()->create([
            'tenant_id' => $tenant->id,
            'patient_id' => $patient->id,
            'branch_id' => $branch->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);

        return $patient;
    }

    private function asUser(User $user, Tenant $tenant, Branch $branch)
    {
        return $this->actingAs($user)
            ->withSession([
                'active_tenant_id' => $tenant->id,
                'active_branch_id' => $branch->id,
            ])
            ->withHeader('X-Branch-Id', (string) $branch->id);
    }

    public function test_scenario_1_2_3_normal_same_day_overnight_recovery_and_next_day_checkin(): void
    {
        $day1Morning = CarbonImmutable::parse('2026-12-03 10:00:00', 'Asia/Manila');
        Carbon::setTestNow($day1Morning);
        CarbonImmutable::setTestNow($day1Morning);

        // Scenario 1: Same-day scheduled appointment -> Check-in -> Call -> NOW SERVING -> Chair Occupied -> Patient Record In Chair
        $apptDay1 = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->doctorA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => '2026-12-03',
            'scheduled_start_at' => $day1Morning->utc(),
            'scheduled_end_at' => $day1Morning->addHour()->utc(),
            'status' => 'confirmed',
            'purpose' => 'Oral Prophylaxis',
            'revision' => 1,
        ]);

        $checkInRes = $this->asUser($this->staffA1, $this->tenantA, $this->branchA1)
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA1->id,
                'appointment_id' => $apptDay1->id,
            ]);
        $checkInRes->assertStatus(201);
        $ticketDay1Id = (int) $checkInRes->json('ticket.id');

        $callRes = $this->asUser($this->doctorA1, $this->tenantA, $this->branchA1)
            ->postJson("/app/queue/tickets/{$ticketDay1Id}/call");
        $callRes->assertOk()->assertJsonPath('ticket.status', 'current');
        $visitDay1Id = (int) $callRes->json('visit_id');

        // Confirm DCC shows NOW SERVING and chair occupied
        $this->asUser($this->doctorA1, $this->tenantA, $this->branchA1)
            ->get('/app/dcc')
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->where('currentPatient.id', $ticketDay1Id)
                ->where('currentPatient.visit_id', $visitDay1Id)
            );

        $chair = DentistChairSession::withoutGlobalScopes()
            ->where('tenant_id', $this->tenantA->id)
            ->where('branch_id', $this->branchA1->id)
            ->where('dentist_user_id', $this->doctorA1->id)
            ->firstOrFail();
        $this->assertSame('occupied', $chair->status);

        // Confirm Patient Record shows In Chair and workspace redirects to Day 1 open encounter
        $this->asUser($this->doctorA1, $this->tenantA, $this->branchA1)
            ->getJson("/app/patients/{$this->patientA1->id}")
            ->assertOk()
            ->assertJsonPath('patient.has_open_visit', true)
            ->assertJsonPath('patient.chair_state', 'in_chair')
            ->assertJsonPath('patient.active_visit_id', $visitDay1Id);

        $this->asUser($this->doctorA1, $this->tenantA, $this->branchA1)
            ->get("/app/clinical/patients/{$this->patientA1->id}/workspace")
            ->assertRedirect(route('app.clinical.encounters.show', ['visit' => $visitDay1Id]));

        // Scenario 2: Encounter left incomplete overnight -> advance to Day 2 -> Reconcile
        $day2Morning = CarbonImmutable::parse('2026-12-04 08:30:00', 'Asia/Manila');
        Carbon::setTestNow($day2Morning);
        CarbonImmutable::setTestNow($day2Morning);

        $exitCode = Artisan::call('clinic:reconcile-queue');
        $this->assertSame(0, $exitCode);

        $this->assertSame('available', $chair->fresh()->status);
        $this->assertNull($chair->fresh()->visit_id);
        $this->assertSame('cancelled', QueueTicket::withoutGlobalScopes()->findOrFail($ticketDay1Id)->status);
        $this->assertSame('interrupted', PatientVisit::withoutGlobalScopes()->findOrFail($visitDay1Id)->status);
        $this->assertNull(PatientVisit::withoutGlobalScopes()->findOrFail($visitDay1Id)->completed_at);
        $this->assertSame('needs_reschedule', $apptDay1->fresh()->status);

        // DCC Day 2 has no stale NOW SERVING
        $this->asUser($this->doctorA1, $this->tenantA, $this->branchA1)
            ->get('/app/dcc')
            ->assertOk()
            ->assertInertia(fn ($page) => $page->where('currentPatient', null));

        // Patient Record no longer says In Chair
        $this->asUser($this->doctorA1, $this->tenantA, $this->branchA1)
            ->getJson("/app/patients/{$this->patientA1->id}")
            ->assertOk()
            ->assertJsonPath('patient.has_open_visit', false)
            ->assertJsonPath('patient.active_visit_id', null)
            ->assertJsonPath('patient.chair_state', 'not_in_chair')
            ->assertJsonPath('patient.encounters.0.id', $visitDay1Id)
            ->assertJsonPath('patient.encounters.0.status', 'interrupted');

        // Historical incomplete encounter remains viewable at /app/clinical/encounters/{id}
        $this->asUser($this->doctorA1, $this->tenantA, $this->branchA1)
            ->getJson("/app/clinical/encounters/{$visitDay1Id}")
            ->assertOk()
            ->assertJsonPath('encounter.visit.status', 'interrupted');

        // Scenario 3: New appointment on Day 2 for same patient -> check in -> call -> NOW SERVING -> new workspace
        $apptDay2 = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->doctorA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => '2026-12-04',
            'scheduled_start_at' => $day2Morning->addHour()->utc(),
            'scheduled_end_at' => $day2Morning->addHours(2)->utc(),
            'status' => 'confirmed',
            'purpose' => 'Follow-up Extraction',
            'revision' => 1,
        ]);

        $day2CheckIn = $this->asUser($this->staffA1, $this->tenantA, $this->branchA1)
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA1->id,
                'appointment_id' => $apptDay2->id,
            ])->assertStatus(201);
        $ticketDay2Id = (int) $day2CheckIn->json('ticket.id');

        $day2Call = $this->asUser($this->doctorA1, $this->tenantA, $this->branchA1)
            ->postJson("/app/queue/tickets/{$ticketDay2Id}/call")
            ->assertOk()
            ->assertJsonPath('ticket.status', 'current');
        $visitDay2Id = (int) $day2Call->json('visit_id');
        $this->assertNotSame($visitDay1Id, $visitDay2Id);

        $this->asUser($this->doctorA1, $this->tenantA, $this->branchA1)
            ->get("/app/clinical/patients/{$this->patientA1->id}/workspace")
            ->assertRedirect(route('app.clinical.encounters.show', ['visit' => $visitDay2Id]));
    }

    public function test_scenario_4_and_5_preserves_clinical_documentation_and_is_idempotent(): void
    {
        $yesterday = CarbonImmutable::parse('2026-12-03 11:00:00', 'Asia/Manila');
        Carbon::setTestNow($yesterday);
        CarbonImmutable::setTestNow($yesterday);

        $visit = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'doctor_id' => $this->doctorA1->id,
            'treating_doctor_id' => $this->doctorA1->id,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => $yesterday->utc(),
            'chief_complaint' => 'Toothache upper right',
        ]);

        $note = ClinicalNote::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'visit_id' => $visit->id,
            'patient_id' => $this->patientA1->id,
            'doctor_id' => $this->doctorA1->id,
            'subjective' => 'Patient reports lingering sensitivity on #16',
            'objective' => 'Deep caries noted on occlusal surface',
            'assessment' => 'Reversible pulpitis',
            'plan' => 'Composite restoration scheduled',
            'is_locked' => false,
            'version' => 2,
        ]);

        $ledger = VisitTreatmentLedger::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'visit_id' => $visit->id,
            'patient_id' => $this->patientA1->id,
            'doctor_id' => $this->doctorA1->id,
            'ledger_date' => '2026-12-03',
            'tooth_number' => '16',
            'finding' => 'Temporary Dressing',
            'fee' => '850.00',
            'discount_amount' => '0.00',
            'paid_amount' => '0.00',
            'status' => 'in_progress',
        ]);

        QueueTicket::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->doctorA1->id,
            'queue_date' => '2026-12-03',
            'queue_number' => 1,
            'queue_code' => 'A-001',
            'status' => 'current',
            'queue_type' => 'walk_in',
            'is_walk_in' => true,
            'checked_in_by_user_id' => $this->staffA1->id,
            'check_in_time' => $yesterday->utc(),
            'started_at' => $yesterday->utc(),
            'visit_id' => $visit->id,
            'revision' => 1,
        ]);

        // Advance to next clinic day and run reconciliation twice (Scenario 5 idempotency)
        $today = CarbonImmutable::parse('2026-12-04 09:00:00', 'Asia/Manila');
        Carbon::setTestNow($today);
        CarbonImmutable::setTestNow($today);

        Artisan::call('clinic:reconcile-queue');
        $auditCountAfterFirstRun = SecurityAuditEvent::where('tenant_id', $this->tenantA->id)
            ->where('action', 'encounter.overnight_interrupted')
            ->count();
        $this->assertSame(1, $auditCountAfterFirstRun);

        Artisan::call('clinic:reconcile-queue');
        $auditCountAfterSecondRun = SecurityAuditEvent::where('tenant_id', $this->tenantA->id)
            ->where('action', 'encounter.overnight_interrupted')
            ->count();
        $this->assertSame(1, $auditCountAfterSecondRun);

        // Scenario 4: All SOAP notes and ledger entries preserved intact, visit NOT marked completed
        $freshVisit = PatientVisit::withoutGlobalScopes()->findOrFail($visit->id);
        $this->assertSame('interrupted', $freshVisit->status);
        $this->assertNull($freshVisit->completed_at);
        $this->assertSame('Patient reports lingering sensitivity on #16', $note->fresh()->subjective);
        $this->assertFalse((bool) $note->fresh()->is_locked);
        $this->assertSame('850.00', (string) $ledger->fresh()->fee);
    }

    public function test_scenario_6_7_and_8_isolation_completed_preservation_and_active_same_day_protection(): void
    {
        $yesterday = CarbonImmutable::parse('2026-12-03 10:00:00', 'Asia/Manila');
        $today = CarbonImmutable::parse('2026-12-04 10:00:00', 'Asia/Manila');
        Carbon::setTestNow($yesterday);
        CarbonImmutable::setTestNow($yesterday);

        // Scenario 6 targets: stale open visit in Branch A1 vs isolated Branch A2 & Tenant B
        $visitA1 = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'doctor_id' => $this->doctorA1->id,
            'treating_doctor_id' => $this->doctorA1->id,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => $yesterday->utc(),
        ]);
        $visitA2 = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA2->id,
            'patient_id' => $this->patientA1B2->id,
            'doctor_id' => $this->doctorA2->id,
            'treating_doctor_id' => $this->doctorA2->id,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => $yesterday->utc(),
        ]);
        $visitB1 = PatientVisit::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB1->id,
            'patient_id' => $this->patientB1->id,
            'doctor_id' => $this->doctorB1->id,
            'treating_doctor_id' => $this->doctorB1->id,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => $yesterday->utc(),
        ]);

        // Scenario 7: Completed prior-day encounter must stay untouched
        $completedVisit = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'doctor_id' => $this->doctorA1->id,
            'treating_doctor_id' => $this->doctorA1->id,
            'status' => 'completed',
            'visit_type' => 'consultation',
            'started_at' => $yesterday->utc(),
            'completed_at' => $yesterday->addHour()->utc(),
            'clinical_summary' => 'Finalized scaling & polishing',
        ]);

        Carbon::setTestNow($today);
        CarbonImmutable::setTestNow($today);

        // Scenario 8: Legitimate active consultation TODAY in Branch A1 must NOT be terminated
        $activeTodayVisit = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA2->id,
            'doctor_id' => $this->doctorA2->id,
            'treating_doctor_id' => $this->doctorA2->id,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => $today->subMinutes(20)->utc(),
        ]);
        $activeTodayTicket = QueueTicket::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA2->id,
            'dentist_user_id' => $this->doctorA2->id,
            'queue_date' => '2026-12-04',
            'queue_number' => 1,
            'queue_code' => 'C-001',
            'status' => 'current',
            'queue_type' => 'walk_in',
            'is_walk_in' => true,
            'checked_in_by_user_id' => $this->staffA1->id,
            'check_in_time' => $today->subMinutes(25)->utc(),
            'started_at' => $today->subMinutes(20)->utc(),
            'visit_id' => $activeTodayVisit->id,
            'revision' => 1,
        ]);
        $activeChair = DentistChairSession::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'dentist_user_id' => $this->doctorA2->id,
            'chair_number' => 1,
            'status' => 'occupied',
            'queue_ticket_id' => $activeTodayTicket->id,
            'patient_id' => $this->patientA2->id,
            'visit_id' => $activeTodayVisit->id,
            'occupied_at' => $today->subMinutes(20)->utc(),
        ]);

        // Scoped run on Tenant A, Branch 1 only
        Artisan::call('clinic:reconcile-queue', [
            '--tenant' => $this->tenantA->id,
            '--branch' => $this->branchA1->id,
        ]);

        $this->assertSame('interrupted', PatientVisit::withoutGlobalScopes()->findOrFail($visitA1->id)->status);
        $this->assertSame('open', PatientVisit::withoutGlobalScopes()->findOrFail($visitA2->id)->status);
        $this->assertSame('open', PatientVisit::withoutGlobalScopes()->findOrFail($visitB1->id)->status);
        $this->assertSame('completed', PatientVisit::withoutGlobalScopes()->findOrFail($completedVisit->id)->status);
        $this->assertSame('Finalized scaling & polishing', PatientVisit::withoutGlobalScopes()->findOrFail($completedVisit->id)->clinical_summary);
        $this->assertSame('open', PatientVisit::withoutGlobalScopes()->findOrFail($activeTodayVisit->id)->status);
        $this->assertSame('current', $activeTodayTicket->fresh()->status);
        $this->assertSame('occupied', $activeChair->fresh()->status);
    }
}
