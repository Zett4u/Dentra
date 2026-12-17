<?php

namespace Tests\Feature\Appointment;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Services\AppointmentTokenService;
use App\Domains\Clinical\Actions\InitializeClinicalEncounterAction;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Appointment;
use App\Models\AppointmentToken;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\Invoice;
use App\Models\NotificationDelivery;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientVisit;
use App\Models\ProcedureTemplate;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Queue;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class Slice2CalendarParityTest extends TestCase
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

    private User $unverifiedDentistA;

    private DentistProfile $dentistProfileA1;

    private DentistProfile $dentistProfileA2;

    private Patient $patientA1;

    private Patient $patientA2SameBranch;

    private Patient $patientA3OtherBranch;

    private Patient $patientANoEmail;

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
            'name' => 'BGC Branch',
            'slug' => 'bgc-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Cebu Branch',
            'slug' => 'ceb-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->adminA = User::create([
            'first_name' => 'Owner',
            'last_name' => 'Zobel',
            'email' => 'owner.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->adminA->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $this->staffA1 = User::create([
            'first_name' => 'Patricia',
            'last_name' => 'Reyes',
            'email' => 'staff.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA1->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->staffA1->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $this->dentistA1 = $this->createDentist($this->tenantA, $this->branchA1, 'Armando', 'Salcedo', 'Orthodontics', true);
        $this->dentistProfileA1 = DentistProfile::where('tenant_id', $this->tenantA->id)->where('user_id', $this->dentistA1->id)->firstOrFail();

        $this->dentistA2 = $this->createDentist($this->tenantA, $this->branchA1, 'Elena', 'Villanueva', 'Endodontics', true);
        $this->dentistProfileA2 = DentistProfile::where('tenant_id', $this->tenantA->id)->where('user_id', $this->dentistA2->id)->firstOrFail();

        $this->unverifiedDentistA = $this->createDentist($this->tenantA, $this->branchA1, 'Marco', 'Pending', 'General Dentistry', false);

        $this->patientA1 = $this->createPatientRecord($this->tenantA, $this->branchA1, [
            'chart_number' => 'PAT-1001',
            'first_name' => 'Mateo',
            'last_name' => 'Santos',
            'email' => 'mateo.santos@example.local',
        ]);

        $this->patientA2SameBranch = $this->createPatientRecord($this->tenantA, $this->branchA1, [
            'chart_number' => 'PAT-1002',
            'first_name' => 'Clara',
            'last_name' => 'Dela Cruz',
            'email' => 'clara.delacruz@example.local',
        ]);

        $this->patientA3OtherBranch = $this->createPatientRecord($this->tenantA, $this->branchA2, [
            'chart_number' => 'PAT-BGC-9',
            'first_name' => 'Liza',
            'last_name' => 'Soberano',
            'email' => 'liza.bgc@example.local',
        ]);

        $this->patientANoEmail = $this->createPatientRecord($this->tenantA, $this->branchA1, [
            'chart_number' => 'PAT-NOEM',
            'first_name' => 'NoEmail',
            'last_name' => 'Rizal',
            'email' => null,
        ]);

        $this->patientB1 = $this->createPatientRecord($this->tenantB, $this->branchB, [
            'chart_number' => 'CEB-9001',
            'first_name' => 'Bong',
            'last_name' => 'Marcos',
            'email' => 'bong.ceb@example.local',
        ]);

        TenantContext::set(new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->staffA1->id, 'staff'));
        BranchContext::set(new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->staffA1->id, 'staff'));
    }

    protected function tearDown(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        MockSubscriptionProvider::clearOverrides();
        parent::tearDown();
    }

    private function restoreContextFor(User $user, string $role = 'staff'): void
    {
        TenantContext::set(new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $user->id, $role));
        BranchContext::set(new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $user->id, $role));
    }

    private function createDentist(Tenant $tenant, Branch $branch, string $first, string $last, string $spec, bool $verified): User
    {
        $user = User::create([
            'first_name' => $first,
            'last_name' => $last,
            'email' => strtolower($first).'.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $user->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $profile = DentistProfile::create([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
            'license_number' => 'PRC-'.rand(100000, 999999),
            'specialization' => $spec,
            'can_prescribe' => true,
            'can_supervise' => true,
            'queue_status' => 'available',
        ]);

        if ($verified) {
            $profile->verify($this->adminA);
        }

        DentistSchedule::create([
            'tenant_id' => $tenant->id,
            'dentist_user_id' => $user->id,
            'branch_id' => $branch->id,
            'mon_working' => true, 'mon_start' => '09:00:00', 'mon_end' => '17:00:00',
            'tue_working' => true, 'tue_start' => '09:00:00', 'tue_end' => '17:00:00',
            'wed_working' => true, 'wed_start' => '09:00:00', 'wed_end' => '17:00:00',
            'thu_working' => true, 'thu_start' => '09:00:00', 'thu_end' => '17:00:00',
            'fri_working' => true, 'fri_start' => '09:00:00', 'fri_end' => '17:00:00',
            'sat_working' => true, 'sat_start' => '09:00:00', 'sat_end' => '17:00:00',
            'sun_working' => false,
            'lunch_start' => '12:00:00', 'lunch_end' => '13:00:00',
        ]);

        return $user;
    }

    private function createPatientRecord(Tenant $tenant, Branch $branch, array $attrs = []): Patient
    {
        $rand = rand(1000000, 9999999);
        $phoneEnc = $this->cryptoService->encryptPhone($attrs['phone'] ?? "0917{$rand}");
        $hasEmailKey = array_key_exists('email', $attrs);
        $rawEmail = $hasEmailKey ? $attrs['email'] : "patient.{$rand}@example.local";
        $emailEnc = $rawEmail ? $this->cryptoService->encryptEmail($rawEmail) : null;

        $patient = Patient::create([
            'tenant_id' => $tenant->id,
            'chart_number' => $attrs['chart_number'] ?? 'SYNTH-'.rand(1000, 9999),
            'first_name' => $attrs['first_name'] ?? 'Test',
            'last_name' => $attrs['last_name'] ?? 'Patient',
            'dob' => '1992-05-15',
            'gender' => 'other',
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'email_ciphertext' => $emailEnc['ciphertext'] ?? null,
            'email_lookup_hmac' => $emailEnc['hmac'] ?? null,
            'status' => $attrs['status'] ?? 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $tenant->id,
            'patient_id' => $patient->id,
            'branch_id' => $branch->id,
            'assigned_by_user_id' => $this->adminA->id,
            'assigned_at' => now(),
        ]);

        return $patient;
    }

    private function getFutureWorkingDay(int $daysAhead = 3): string
    {
        $date = CarbonImmutable::now()->addDays($daysAhead);
        while ($date->isSunday()) {
            $date = $date->addDay();
        }

        return $date->toDateString();
    }

    public function test_purpose_persists_across_create_open_time_reschedule_encounter_and_confirmation(): void
    {
        Queue::fake();
        $day = $this->getFutureWorkingDay();

        // 1. Create fixed appointment with purpose and requires_confirmation
        $createFixed = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA1->id,
                'appointment_day' => $day,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slot' => '09:00:00',
                'purpose' => 'Root Canal Therapy',
                'notes' => 'Tooth #36 sensitivity',
                'requires_confirmation' => true,
            ]);

        $createFixed->assertStatus(201);
        $createFixed->assertJsonPath('appointment.purpose', 'Root Canal Therapy');
        $fixedId = (int) $createFixed->json('appointment.id');

        $this->assertDatabaseHas('appointments', [
            'id' => $fixedId,
            'purpose' => 'Root Canal Therapy',
            'status' => 'pending_confirmation',
        ]);

        // 2. Public confirmation landing page displays purpose (without exposing notes as primary purpose)
        $this->restoreContextFor($this->staffA1, 'staff');
        $tokenRow = AppointmentToken::where('appointment_id', $fixedId)->latest('id')->first();
        // Issue a fresh readable raw token via AppointmentTokenService since stored hash is one-way
        $tokenService = app(AppointmentTokenService::class);
        $issued = $tokenService->createConfirmationToken(Appointment::findOrFail($fixedId), $this->staffA1->id);

        $confirmPage = $this->get('/confirm-appointment?token='.urlencode($issued['raw_token']));
        $confirmPage->assertOk();
        $confirmPage->assertInertia(fn ($page) => $page
            ->component('Appointments/PatientConfirmation')
            ->where('appointment.purpose', 'Root Canal Therapy')
        );

        // 3. Reschedule updates purpose cleanly
        $newDay = $this->getFutureWorkingDay(5);
        $resched = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->patchJson("/app/appointments/{$fixedId}/reschedule", [
                'appointment_day' => $newDay,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slot' => '10:00:00',
                'purpose' => 'Endodontic Follow-Up',
                'expected_revision' => 1,
            ]);

        $resched->assertOk();
        $resched->assertJsonPath('appointment.purpose', 'Endodontic Follow-Up');

        // 4. Open-time appointment creation persists purpose too
        $createOpen = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientA2SameBranch->id,
                'dentist_user_id' => $this->dentistA2->id,
                'appointment_day' => $day,
                'scheduling_type' => 'open_time',
                'purpose' => 'Dental Prophylaxis',
            ]);

        $createOpen->assertStatus(201);
        $createOpen->assertJsonPath('appointment.purpose', 'Dental Prophylaxis');
        $createOpen->assertJsonPath('appointment.time_label', 'Open');

        // 5. Starting clinical encounter seeds clinical note subjective from purpose
        $startVisit = $this->actingAs($this->dentistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/appointments/{$fixedId}/start-visit");

        $startVisit->assertOk();
        $visitId = (int) $startVisit->json('visit_id');
        $this->assertGreaterThan(0, $visitId);

        $this->restoreContextFor($this->dentistA1, 'doctor');
        $encounterPayload = app(InitializeClinicalEncounterAction::class)->execute($visitId, $this->dentistA1);
        $this->assertEquals('Endodontic Follow-Up', $encounterPayload['clinical_note']['subjective']);
        $this->assertEquals('Endodontic Follow-Up', $encounterPayload['appointment']['purpose']);
    }

    public function test_calendar_patients_search_and_procedure_suggestions_are_tenant_and_branch_scoped(): void
    {
        ProcedureTemplate::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'doctor_id' => $this->dentistA1->id,
            'trigger_keyword' => 'zirconia',
            'finding_text' => 'Zirconia Crown Prep',
            'default_fee' => 18000,
            'sort_order' => 1,
            'is_active' => true,
        ]);

        // Calendar index includes procedure suggestions & dentist metadata
        $indexRes = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->get('/app/calendar');

        $indexRes->assertOk();
        $indexRes->assertInertia(fn ($page) => $page
            ->component('Appointments/Calendar')
            ->where('procedureSuggestions', fn ($items) => in_array('Zirconia Crown Prep', collect($items)->all(), true))
        );

        // Async search finds same-branch match by last name / chart number
        $searchRes = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/calendar/patients?q=PAT-1002');

        $searchRes->assertOk();
        $searchRes->assertJsonCount(1, 'patients');
        $searchRes->assertJsonPath('patients.0.id', $this->patientA2SameBranch->id);

        // Async search excludes other-branch & other-tenant patients
        $otherBranchRes = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/calendar/patients?q=PAT-BGC-9');

        $otherBranchRes->assertOk()->assertJsonCount(0, 'patients');

        $crossTenantRes = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/calendar/patients?q=CEB-9001');

        $crossTenantRes->assertOk()->assertJsonCount(0, 'patients');
    }

    public function test_calendar_day_count_returns_accurate_totals_and_same_day_warning_signal(): void
    {
        $day = $this->getFutureWorkingDay();

        $appt1 = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 09:00:00",
            'scheduled_end_at' => "{$day} 10:00:00",
            'status' => 'confirmed',
            'purpose' => 'Consultation',
            'revision' => 1,
        ]);

        Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA2SameBranch->id,
            'dentist_user_id' => $this->dentistA2->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 10:00:00",
            'scheduled_end_at' => "{$day} 11:00:00",
            'status' => 'confirmed',
            'purpose' => 'Prophylaxis',
            'revision' => 1,
        ]);

        $res = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson("/app/calendar/day-count?date={$day}&dentist_user_id={$this->dentistA1->id}&patient_id={$this->patientA1->id}");

        $res->assertOk();
        $res->assertJson([
            'success' => true,
            'total_day_count' => 2,
            'dentist_day_count' => 1,
            'patient_same_day_count' => 1,
            'has_patient_same_day' => true,
        ]);

        // Excluding the appointment itself removes same-day duplicate warning during Reschedule
        $excludedRes = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson("/app/calendar/day-count?date={$day}&dentist_user_id={$this->dentistA1->id}&patient_id={$this->patientA1->id}&exclude_appointment_id={$appt1->id}");

        $excludedRes->assertOk();
        $excludedRes->assertJson([
            'total_day_count' => 1,
            'dentist_day_count' => 0,
            'patient_same_day_count' => 0,
            'has_patient_same_day' => false,
        ]);
    }

    public function test_billing_summary_respects_pro_active_expired_readonly_starter_plan_and_tenant_isolation(): void
    {
        $day = $this->getFutureWorkingDay();

        $apptA = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 09:00:00",
            'scheduled_end_at' => "{$day} 10:00:00",
            'status' => 'completed',
            'purpose' => 'Dental Crown',
            'revision' => 1,
        ]);

        $visit = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'doctor_id' => $this->dentistA1->id,
            'treating_doctor_id' => $this->dentistA1->id,
            'appointment_id' => $apptA->id,
            'status' => 'completed',
            'visit_type' => 'consultation',
            'started_at' => now()->subHour(),
            'completed_at' => now(),
        ]);

        Invoice::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'invoice_number' => 'INV-S2-1001',
            'patient_id' => $this->patientA1->id,
            'doctor_id' => $this->dentistA1->id,
            'visit_id' => $visit->id,
            'appointment_id' => $apptA->id,
            'invoice_status' => 'finalized',
            'payment_status' => 'partial',
            'subtotal' => 4500,
            'discount_amount' => 0,
            'tax_amount' => 0,
            'total_amount' => 4500,
            'amount_paid' => 1500,
            'balance_due' => 3000,
            'created_by_user_id' => $this->staffA1->id,
            'finalized_at' => now(),
        ]);

        // Voided invoice on the same visit must be excluded from treatment totals & patient running balance
        Invoice::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'invoice_number' => 'INV-S2-VOID',
            'patient_id' => $this->patientA1->id,
            'doctor_id' => $this->dentistA1->id,
            'visit_id' => $visit->id,
            'appointment_id' => $apptA->id,
            'invoice_status' => 'void',
            'payment_status' => 'unpaid',
            'subtotal' => 9999,
            'discount_amount' => 0,
            'tax_amount' => 0,
            'total_amount' => 9999,
            'amount_paid' => 0,
            'balance_due' => 9999,
            'created_by_user_id' => $this->staffA1->id,
            'voided_at' => now(),
        ]);

        $priorVisit = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'doctor_id' => $this->dentistA1->id,
            'treating_doctor_id' => $this->dentistA1->id,
            'status' => 'completed',
            'visit_type' => 'consultation',
            'started_at' => now()->subDays(5),
            'completed_at' => now()->subDays(5)->addMinutes(30),
        ]);

        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'doctor_id' => $this->dentistA1->id,
            'visit_id' => $priorVisit->id,
            'ledger_date' => $day,
            'finding' => 'Previous Balance Item',
            'fee' => 1000,
            'discount_amount' => 0,
            'paid_amount' => 0,
            'status' => 'completed',
        ]);

        // 1. Active Pro returns billing summary with 200
        $activeRes = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson("/app/appointments/{$apptA->id}/billing-summary");

        $activeRes->assertOk();
        $activeRes->assertJson([
            'success' => true,
            'can_view_billing' => true,
            'visit_id' => $visit->id,
            'summary' => [
                'treatment_total' => 4500.0,
                'paid_amount' => 1500.0,
                'balance_due' => 3000.0,
            ],
            'patient_running_balance' => 4000.0,
        ]);
        $activeRes->assertJsonPath('invoices.0.invoice_number', 'INV-S2-1001');

        // 2. Expired Pro preserves historical billing read continuity
        MockSubscriptionProvider::setMockOverride(
            (int) $this->tenantA->id,
            new TenantEffectiveAccess(
                state: SubscriptionState::EXPIRED,
                planCode: 'clinic-pro',
                entitlements: ['emr', 'clinic_billing', 'billing', 'queue', 'reminders']
            )
        );

        $expiredRes = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson("/app/appointments/{$apptA->id}/billing-summary");

        $expiredRes->assertOk()->assertJson(['can_view_billing' => true]);

        // 3. Starter plan returns clean HTTP 200 with can_view_billing: false (no 403 error noise)
        MockSubscriptionProvider::setMockOverride(
            (int) $this->tenantA->id,
            new TenantEffectiveAccess(
                state: SubscriptionState::ACTIVE,
                planCode: 'clinic-starter',
                entitlements: ['scheduling', 'patients']
            )
        );

        $starterRes = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson("/app/appointments/{$apptA->id}/billing-summary");

        $starterRes->assertOk()->assertJson([
            'success' => true,
            'can_view_billing' => false,
            'restriction_reason' => 'PLAN_UPGRADE_REQUIRED',
        ]);

        // 4. Cross-tenant appointment returns 404
        MockSubscriptionProvider::clearOverrides();
        $apptB = Appointment::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'patient_id' => $this->patientB1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 11:00:00",
            'scheduled_end_at' => "{$day} 12:00:00",
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        $crossRes = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson("/app/appointments/{$apptB->id}/billing-summary");

        $crossRes->assertStatus(404);
    }

    public function test_send_reminder_handles_confirmation_standard_reminder_cooldown_missing_email_and_readonly(): void
    {
        Queue::fake();
        $day = $this->getFutureWorkingDay();

        $pendingAppt = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 09:00:00",
            'scheduled_end_at' => "{$day} 10:00:00",
            'status' => 'pending_confirmation',
            'purpose' => 'Initial Exam',
            'revision' => 1,
        ]);

        $pendingRes = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/appointments/{$pendingAppt->id}/remind");

        $pendingRes->assertOk()->assertJsonPath('success', true);
        $this->assertDatabaseHas('appointment_tokens', [
            'appointment_id' => $pendingAppt->id,
            'token_type' => AppointmentTokenService::TOKEN_TYPE_CONFIRM,
        ]);
        $this->assertDatabaseHas('notification_deliveries', [
            'tenant_id' => $this->tenantA->id,
            'resource_type' => 'appointment',
            'resource_id' => $pendingAppt->id,
            'event_type' => 'appointment.confirmation_requested',
        ]);

        // Cooldown enforced within 60 seconds
        $cooldownRes = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/appointments/{$pendingAppt->id}/remind");

        $cooldownRes->assertStatus(429)->assertJson(['error' => 'REMINDER_COOLDOWN_ACTIVE']);

        // Confirmed appointment logs appointment.reminder
        $confirmedAppt = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA2SameBranch->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 10:00:00",
            'scheduled_end_at' => "{$day} 11:00:00",
            'status' => 'confirmed',
            'purpose' => 'Filling',
            'revision' => 1,
        ]);

        $confirmedRes = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/appointments/{$confirmedAppt->id}/remind");

        $confirmedRes->assertOk();
        $this->assertDatabaseHas('notification_deliveries', [
            'tenant_id' => $this->tenantA->id,
            'resource_id' => $confirmedAppt->id,
            'event_type' => 'appointment.reminder',
        ]);

        // Missing patient email records failed_terminal and returns 422
        $noEmailAppt = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientANoEmail->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 11:00:00",
            'scheduled_end_at' => "{$day} 12:00:00",
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        $noEmailRes = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/appointments/{$noEmailAppt->id}/remind");

        $noEmailRes->assertStatus(422)->assertJson(['error' => 'MISSING_PATIENT_EMAIL']);
        $this->assertDatabaseHas('notification_deliveries', [
            'resource_id' => $noEmailAppt->id,
            'status' => 'failed_terminal',
        ]);

        // Expired Pro subscription rejects reminders with 403
        MockSubscriptionProvider::setMockOverride(
            (int) $this->tenantA->id,
            new TenantEffectiveAccess(
                state: SubscriptionState::EXPIRED,
                planCode: 'clinic-pro',
                entitlements: ['emr', 'clinic_billing', 'reminders']
            )
        );

        $expiredRemind = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/appointments/{$confirmedAppt->id}/remind");

        $expiredRemind->assertStatus(403)->assertJson(['error' => 'SUBSCRIPTION_EXPIRED_READ_ONLY']);
    }

    public function test_start_visit_transitions_appointment_creates_visit_once_and_enforces_doctor_guards(): void
    {
        $day = $this->getFutureWorkingDay();

        $appt = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 09:00:00",
            'scheduled_end_at' => "{$day} 10:00:00",
            'status' => 'confirmed',
            'purpose' => 'Tooth Extraction',
            'revision' => 1,
        ]);

        // Staff cannot start clinical visit
        $staffRes = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/appointments/{$appt->id}/start-visit");
        $staffRes->assertStatus(403);

        // Wrong doctor cannot start assigned doctor's visit
        $wrongDoctorRes = $this->actingAs($this->dentistA2)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/appointments/{$appt->id}/start-visit");
        $wrongDoctorRes->assertStatus(403)->assertJson(['error' => 'DENTIST_ASSIGNMENT_MISMATCH']);

        // Unverified dentist cannot start visit even if assigned
        $unverifiedAppt = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA2SameBranch->id,
            'dentist_user_id' => $this->unverifiedDentistA->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 13:00:00",
            'scheduled_end_at' => "{$day} 14:00:00",
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        $unverifiedRes = $this->actingAs($this->unverifiedDentistA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/appointments/{$unverifiedAppt->id}/start-visit");
        $unverifiedRes->assertStatus(403);

        // Rest day dentist rejected cleanly with 422
        $this->restoreContextFor($this->dentistA1, 'doctor');
        $this->dentistProfileA1->update(['queue_status' => 'rest_day']);
        $restDayRes = $this->actingAs($this->dentistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/appointments/{$appt->id}/start-visit");
        $restDayRes->assertStatus(422)->assertJson(['error' => 'VISIT_START_REJECTED']);

        // Restore available and start visit cleanly
        $this->restoreContextFor($this->dentistA1, 'doctor');
        $this->dentistProfileA1->update(['queue_status' => 'available']);

        $startRes = $this->actingAs($this->dentistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/appointments/{$appt->id}/start-visit");

        $startRes->assertOk();
        $visitId = (int) $startRes->json('visit_id');
        $startRes->assertJsonPath('redirect_url', "/app/clinical/encounters/{$visitId}");
        $startRes->assertJsonPath('appointment.status', 'seated');

        $this->assertDatabaseHas('appointments', [
            'id' => $appt->id,
            'status' => 'seated',
        ]);
        $this->assertDatabaseHas('patient_visits', [
            'id' => $visitId,
            'appointment_id' => $appt->id,
            'treating_doctor_id' => $this->dentistA1->id,
            'status' => 'open',
        ]);
        $this->assertDatabaseHas('appointment_status_histories', [
            'appointment_id' => $appt->id,
            'to_status' => 'seated',
            'reason_code' => 'VISIT_STARTED',
        ]);

        // Re-invoking reuses the open PatientVisit without duplicating
        $secondRes = $this->actingAs($this->dentistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/appointments/{$appt->id}/start-visit");

        $secondRes->assertOk()->assertJsonPath('visit_id', $visitId);
        $this->restoreContextFor($this->dentistA1, 'doctor');
        $this->assertSame(1, PatientVisit::where('appointment_id', $appt->id)->count());

        // Expired Pro subscription rejects start-visit
        MockSubscriptionProvider::setMockOverride(
            (int) $this->tenantA->id,
            new TenantEffectiveAccess(
                state: SubscriptionState::EXPIRED,
                planCode: 'clinic-pro',
                entitlements: ['emr', 'queue']
            )
        );

        $expiredStart = $this->actingAs($this->dentistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/appointments/{$appt->id}/start-visit");
        $expiredStart->assertStatus(403)->assertJson(['error' => 'SUBSCRIPTION_EXPIRED_READ_ONLY']);
    }

    public function test_mark_elapsed_appointments_no_show_command_transitions_past_unarrived_appointments_with_history(): void
    {
        $yesterday = CarbonImmutable::now('Asia/Manila')->subDay()->toDateString();
        $tomorrow = $this->getFutureWorkingDay(2);

        $elapsedPending = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $yesterday,
            'scheduled_start_at' => "{$yesterday} 09:00:00",
            'scheduled_end_at' => "{$yesterday} 10:00:00",
            'status' => 'pending_confirmation',
            'purpose' => 'Elapsed Pending',
            'revision' => 1,
        ]);

        $elapsedConfirmedWithVisit = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA2SameBranch->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $yesterday,
            'scheduled_start_at' => "{$yesterday} 11:00:00",
            'scheduled_end_at' => "{$yesterday} 12:00:00",
            'status' => 'confirmed',
            'purpose' => 'Had Visit',
            'revision' => 1,
        ]);

        PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA2SameBranch->id,
            'doctor_id' => $this->dentistA1->id,
            'treating_doctor_id' => $this->dentistA1->id,
            'appointment_id' => $elapsedConfirmedWithVisit->id,
            'status' => 'completed',
            'visit_type' => 'consultation',
            'started_at' => now()->subDay(),
            'completed_at' => now()->subDay()->addHour(),
        ]);

        $futureConfirmed = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $tomorrow,
            'scheduled_start_at' => "{$tomorrow} 09:00:00",
            'scheduled_end_at' => "{$tomorrow} 10:00:00",
            'status' => 'confirmed',
            'purpose' => 'Future Confirmed',
            'revision' => 1,
        ]);

        $this->artisan('appointments:mark-elapsed-no-show', [
            '--tenant' => $this->tenantA->id,
        ])->assertExitCode(0);

        $this->assertEquals('no_show', $elapsedPending->fresh()->status);
        $this->assertDatabaseHas('appointment_status_histories', [
            'appointment_id' => $elapsedPending->id,
            'from_status' => 'pending_confirmation',
            'to_status' => 'no_show',
            'reason_code' => 'ELAPSED_DAY_AUTO_NO_SHOW',
        ]);

        // Past appointment with completed visit and future appointment remain untouched
        $this->assertEquals('confirmed', $elapsedConfirmedWithVisit->fresh()->status);
        $this->assertEquals('confirmed', $futureConfirmed->fresh()->status);
    }
}
