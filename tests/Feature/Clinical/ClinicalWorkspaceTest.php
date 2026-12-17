<?php

namespace Tests\Feature\Clinical;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalNote;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientVisit;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class ClinicalWorkspaceTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenantA;

    private Tenant $tenantB;

    private Branch $branchA;

    private Branch $branchB;

    private User $dentistA;

    private User $dentistB;

    private Patient $patientA;

    private PatientVisit $visitA;

    private PatientCryptoService $cryptoService;

    protected function setUp(): void
    {
        parent::setUp();

        MockSubscriptionProvider::clearOverrides();
        $this->cryptoService = app(PatientCryptoService::class);

        // 1. Setup Tenant A
        $this->tenantA = Tenant::create([
            'name' => 'SmileCare Clinic A',
            'slug' => 'smilecare-a-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchA = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Main Branch A',
            'slug' => 'main-branch-a-'.uniqid(),
            'status' => 'active',
            'is_main' => true,
        ]);

        $this->dentistA = User::create([
            'first_name' => 'Robert',
            'last_name' => 'Santos',
            'email' => 'robert.santos.'.uniqid().'@smilecare.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'user_id' => $this->dentistA->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $adminA = User::create([
            'first_name' => 'Admin',
            'last_name' => 'ClinicA',
            'email' => 'admin.a.'.uniqid().'@smilecare.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $adminA->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $dentistProfile = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA->id,
            'license_number' => 'DENT-10001',
            'specialization' => 'General Dentistry',
            'can_prescribe' => true,
            'queue_status' => 'available',
        ]);
        $dentistProfile->verify($adminA);

        // Patient in Tenant A
        $phoneEnc = $this->cryptoService->encryptPhone('+639171234567');
        $emailEnc = $this->cryptoService->encryptEmail('maria.clara@example.test');

        $this->patientA = Patient::create([
            'tenant_id' => $this->tenantA->id,
            'first_name' => 'Maria',
            'last_name' => 'Clara',
            'dob' => '1995-05-15',
            'gender' => 'female',
            'chart_number' => 'CH-1001',
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
            'emergency_contact_name' => 'Crisostomo Ibarra',
            'status' => 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $this->patientA->id,
            'branch_id' => $this->branchA->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);

        // Visit in Tenant A
        $this->visitA = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->dentistA->id,
            'treating_doctor_id' => $this->dentistA->id,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => now(),
            'chief_complaint' => 'Severe toothache lower left molar',
        ]);

        // 2. Setup Tenant B (Attacker / Isolated Tenant)
        $this->tenantB = Tenant::create([
            'name' => 'Dental Care B',
            'slug' => 'dental-care-b-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Branch B',
            'slug' => 'branch-b-'.uniqid(),
            'status' => 'active',
            'is_main' => true,
        ]);

        $this->dentistB = User::create([
            'first_name' => 'External',
            'last_name' => 'Doctor',
            'email' => 'external.b.'.uniqid().'@dentalb.test',
            'password' => bcrypt('Secret123!'),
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

        // Initialize tenant and branch context
        TenantContext::set(new TenantContext(
            $this->tenantA->id,
            $this->tenantA->slug,
            $this->tenantA->name,
            'active',
            $this->dentistA->id,
            'doctor'
        ));

        BranchContext::set(new BranchContext(
            $this->branchA->id,
            $this->tenantA->id,
            $this->branchA->name,
            'active',
            $this->dentistA->id,
            'doctor'
        ));
    }

    protected function tearDown(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        parent::tearDown();
    }

    public function test_doctor_can_load_active_encounter_workspace_and_initializes_clinical_note(): void
    {
        $response = $this->actingAs($this->dentistA)
            ->getJson("/app/clinical/encounters/{$this->visitA->id}");

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('encounter.visit.id', $this->visitA->id)
            ->assertJsonPath('encounter.patient.name', 'Maria Clara')
            ->assertJsonPath('encounter.treating_doctor.id', $this->dentistA->id)
            ->assertJsonPath('encounter.clinical_note.is_locked', false)
            ->assertJsonPath('encounter.clinical_note.version', 1);

        $this->assertDatabaseHas('clinical_notes', [
            'tenant_id' => $this->tenantA->id,
            'visit_id' => $this->visitA->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->dentistA->id,
            'subjective' => 'Severe toothache lower left molar',
            'is_locked' => false,
            'version' => 1,
        ]);
    }

    public function test_doctor_from_another_tenant_is_forbidden_from_loading_encounter(): void
    {
        TenantContext::set(new TenantContext(
            $this->tenantB->id,
            $this->tenantB->slug,
            $this->tenantB->name,
            'active',
            $this->dentistB->id,
            'doctor'
        ));

        BranchContext::set(new BranchContext(
            $this->branchB->id,
            $this->tenantB->id,
            $this->branchB->name,
            'active',
            $this->dentistB->id,
            'doctor'
        ));

        $response = $this->actingAs($this->dentistB)
            ->getJson("/app/clinical/encounters/{$this->visitA->id}");

        $response->assertNotFound();
    }

    public function test_doctor_can_auto_save_soap_notes_and_version_increments(): void
    {
        // First load to ensure note is initialized
        $this->actingAs($this->dentistA)
            ->getJson("/app/clinical/encounters/{$this->visitA->id}");

        $payload = [
            'subjective' => 'Sharp pain on cold intake for 3 days',
            'objective' => 'Deep mesial caries #36, sensitive to percussion',
            'assessment' => 'Irreversible pulpitis #36',
            'plan' => 'Initiate root canal therapy, prescribe Mefenamic Acid 500mg',
            'version' => 1,
        ];

        $response = $this->actingAs($this->dentistA)
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/notes", $payload);

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('version', 2);

        $this->assertDatabaseHas('clinical_notes', [
            'tenant_id' => $this->tenantA->id,
            'visit_id' => $this->visitA->id,
            'subjective' => 'Sharp pain on cold intake for 3 days',
            'objective' => 'Deep mesial caries #36, sensitive to percussion',
            'assessment' => 'Irreversible pulpitis #36',
            'plan' => 'Initiate root canal therapy, prescribe Mefenamic Acid 500mg',
            'version' => 2,
        ]);
    }

    public function test_concurrency_conflict_detected_when_version_mismatched(): void
    {
        // First load and save
        $this->actingAs($this->dentistA)
            ->getJson("/app/clinical/encounters/{$this->visitA->id}");

        $this->actingAs($this->dentistA)
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/notes", [
                'subjective' => 'Update 1',
                'version' => 1,
            ]);

        // Attempt second save with outdated version 1
        $conflictResponse = $this->actingAs($this->dentistA)
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/notes", [
                'subjective' => 'Update 2 conflicting',
                'version' => 1,
            ]);

        $conflictResponse->assertStatus(409);
    }

    public function test_cannot_edit_locked_clinical_note_directly(): void
    {
        $this->actingAs($this->dentistA)
            ->getJson("/app/clinical/encounters/{$this->visitA->id}");

        $note = ClinicalNote::withoutGlobalScopes()->where('visit_id', $this->visitA->id)->firstOrFail();
        $note->update(['is_locked' => true, 'locked_at' => now()]);

        $response = $this->actingAs($this->dentistA)
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/notes", [
                'subjective' => 'Trying to modify locked note',
                'version' => $note->version,
            ]);

        $response->assertStatus(422)
            ->assertJsonPath('success', false);
    }

    public function test_can_append_and_sign_amendment_to_locked_clinical_note(): void
    {
        $this->actingAs($this->dentistA)
            ->getJson("/app/clinical/encounters/{$this->visitA->id}");

        $note = ClinicalNote::withoutGlobalScopes()->where('visit_id', $this->visitA->id)->firstOrFail();
        $note->update(['is_locked' => true, 'locked_at' => now()]);

        $response = $this->actingAs($this->dentistA)
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/amendments", [
                'amendment_text' => 'Patient called to report mild post-op swelling. Advised warm saline rinse.',
                'reason' => 'Post-treatment teleconsultation update',
            ]);

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('amendment.amendment_text', 'Patient called to report mild post-op swelling. Advised warm saline rinse.')
            ->assertJsonPath('amendment.reason', 'Post-treatment teleconsultation update')
            ->assertJsonPath('amendment.doctor_name', 'Robert Santos');

        $this->assertDatabaseHas('clinical_note_amendments', [
            'tenant_id' => $this->tenantA->id,
            'clinical_note_id' => $note->id,
            'doctor_id' => $this->dentistA->id,
            'reason' => 'Post-treatment teleconsultation update',
        ]);
    }

    public function test_amendment_requires_valid_text_and_reason(): void
    {
        $this->actingAs($this->dentistA)
            ->getJson("/app/clinical/encounters/{$this->visitA->id}");

        $response = $this->actingAs($this->dentistA)
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/amendments", [
                'amendment_text' => '',
                'reason' => '',
            ]);

        $response->assertStatus(422)
            ->assertJsonValidationErrors(['amendment_text', 'reason']);
    }

    public function test_p2_completed_encounter_amendment_initializes_note_and_ledger_status_downgrade_requires_reason(): void
    {
        // Complete visit directly without prior ClinicalNote row
        $this->visitA->update(['status' => 'completed', 'completed_at' => now()]);

        $amendRes = $this->actingAs($this->dentistA)
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/amendments", [
                'amendment_text' => 'Post-completion radiographic review note.',
                'reason' => 'Late imaging addendum',
            ]);
        $amendRes->assertOk()
            ->assertJsonPath('success', true);

        $this->assertDatabaseHas('clinical_notes', [
            'tenant_id' => $this->tenantA->id,
            'visit_id' => $this->visitA->id,
            'is_locked' => true,
        ]);

        // Ledger completed row status downgrade without explicit edit_reason is blocked with 422
        $openVisit = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->dentistA->id,
            'treating_doctor_id' => $this->dentistA->id,
            'status' => 'open',
            'started_at' => now(),
        ]);

        $row = \App\Models\VisitTreatmentLedger::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'visit_id' => $openVisit->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->dentistA->id,
            'ledger_date' => now()->toDateString(),
            'tooth_number' => '16',
            'finding' => 'Composite Fill',
            'fee' => 1500.00,
            'discount_amount' => 0.00,
            'paid_amount' => 0.00,
            'status' => 'completed',
            'is_deleted' => false,
        ]);

        $this->actingAs($this->dentistA)
            ->postJson("/app/clinical/encounters/{$openVisit->id}/ledger", [
                'rows' => [[
                    'id' => $row->id,
                    'ledger_date' => now()->toDateString(),
                    'tooth_number' => '16',
                    'finding' => 'Composite Fill',
                    'fee' => 1500.00,
                    'discount_amount' => 0.00,
                    'paid_amount' => 0.00,
                    'status' => 'in_progress',
                ]],
            ])
            ->assertStatus(422);
    }
}
