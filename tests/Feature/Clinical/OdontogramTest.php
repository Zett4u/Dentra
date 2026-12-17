<?php

namespace Tests\Feature\Clinical;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientToothRecord;
use App\Models\PatientVisit;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class OdontogramTest extends TestCase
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
            'name' => 'Smile Craft Dental',
            'slug' => 'smile-craft-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchA = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Main Branch',
            'slug' => 'main-branch-' . uniqid(),
            'code' => 'MAIN',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->dentistA = User::create([
            'first_name' => 'Elena',
            'last_name' => 'Rostova',
            'email' => 'elena.' . uniqid() . '@smilecraft.test',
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

        $profileA = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA->id,
            'license_number' => 'PRC-098765',
            'specialization' => 'General Dentistry & Orthodontics',
            'status' => 'active',
            'queue_status' => 'available',
        ]);

        $adminA = User::create([
            'first_name' => 'Clinic',
            'last_name' => 'Owner A',
            'email' => 'owner.a.' . uniqid() . '@smilecraft.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $adminA->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        $profileA->verify($adminA);

        $phoneEnc = $this->cryptoService->encryptPhone('+639171112233');
        $emailEnc = $this->cryptoService->encryptEmail('patient.a@example.com');

        $this->patientA = Patient::create([
            'tenant_id' => $this->tenantA->id,
            'first_name' => 'Maria',
            'last_name' => 'Santos',
            'dob' => '1992-05-14',
            'gender' => 'female',
            'chart_number' => 'SC-2026-0001',
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
            'status' => 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'is_primary' => true,
            'assigned_at' => now(),
        ]);

        $this->visitA = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->dentistA->id,
            'treating_doctor_id' => $this->dentistA->id,
            'scheduled_doctor_id' => $this->dentistA->id,
            'visit_type' => 'consultation',
            'status' => 'open',
            'chief_complaint' => 'Tooth ache on upper right molar',
            'started_at' => Carbon::now()->subMinutes(30),
        ]);

        // 2. Setup Tenant B
        $this->tenantB = Tenant::create([
            'name' => 'Apex Dental Care',
            'slug' => 'apex-dental-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Makati Hub',
            'slug' => 'makati-hub-' . uniqid(),
            'code' => 'MKT',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->dentistB = User::create([
            'first_name' => 'Marcus',
            'last_name' => 'Vance',
            'email' => 'marcus.' . uniqid() . '@apexdental.test',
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
    }

    private function setTenantContext(Tenant $tenant, Branch $branch, User $user): void
    {
        TenantContext::set(new TenantContext(
            $tenant->id,
            $tenant->slug,
            $tenant->name,
            'active',
            $user->id,
            $user->role
        ));

        BranchContext::set(new BranchContext(
            $branch->id,
            $tenant->id,
            $branch->name,
            'active',
            $user->id,
            $user->role
        ));
    }

    protected function tearDown(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        parent::tearDown();
    }

    public function test_can_fetch_odontogram_data_for_encounter(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);

        $response = $this->actingAs($this->dentistA)
            ->withHeaders([
                'X-Tenant-ID' => (string) $this->tenantA->id,
                'X-Branch-ID' => (string) $this->branchA->id,
            ])
            ->getJson("/app/clinical/encounters/{$this->visitA->id}/odontogram");

        $response->assertStatus(200);
        $response->assertJsonPath('success', true);
        
        $data = $response->json('odontogram');
        $this->assertIsArray($data['teeth']);
        // Verify all 52 FDI teeth exist (32 permanent + 20 primary)
        $this->assertCount(52, $data['teeth']);
        $this->assertArrayHasKey('11', $data['teeth']);
        $this->assertArrayHasKey('18', $data['teeth']);
        $this->assertArrayHasKey('21', $data['teeth']);
        $this->assertArrayHasKey('28', $data['teeth']);
        $this->assertArrayHasKey('31', $data['teeth']);
        $this->assertArrayHasKey('38', $data['teeth']);
        $this->assertArrayHasKey('41', $data['teeth']);
        $this->assertArrayHasKey('48', $data['teeth']);

        // Default state is sound
        $this->assertSame('sound', $data['teeth']['11']['status']);
    }

    public function test_doctor_can_record_tooth_condition(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);

        $response = $this->actingAs($this->dentistA)
            ->withHeaders([
                'X-Tenant-ID' => (string) $this->tenantA->id,
                'X-Branch-ID' => (string) $this->branchA->id,
            ])
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/odontogram/conditions", [
                'tooth_numbers' => [16, 26],
                'condition' => 'caries',
                'surfaces' => ['M', 'O'],
                'severity' => 'moderate',
                'notes' => 'Occlusal and mesial decay observed',
            ]);

        $response->assertStatus(200);
        $response->assertJsonPath('success', true);
        $response->assertJsonPath('odontogram.teeth.16.status', 'caries');
        $response->assertJsonPath('odontogram.teeth.26.status', 'caries');

        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);

        // Verify database records
        $this->assertDatabaseHas('patient_tooth_records', [
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $this->patientA->id,
            'visit_id' => $this->visitA->id,
            'tooth_number' => 16,
            'condition' => 'caries',
            'surface' => 'M,O',
            'severity' => 'moderate',
            'is_active' => true,
        ]);
    }

    public function test_can_clear_tooth_condition_back_to_healthy(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);

        // First record a condition
        $this->actingAs($this->dentistA)
            ->withHeaders([
                'X-Tenant-ID' => (string) $this->tenantA->id,
                'X-Branch-ID' => (string) $this->branchA->id,
            ])
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/odontogram/conditions", [
                'tooth_numbers' => [11],
                'condition' => 'caries',
                'surfaces' => 'whole',
            ]);

        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);

        // Then clear it
        $response = $this->actingAs($this->dentistA)
            ->withHeaders([
                'X-Tenant-ID' => (string) $this->tenantA->id,
                'X-Branch-ID' => (string) $this->branchA->id,
            ])
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/odontogram/clear", [
                'tooth_numbers' => [11],
            ]);

        $response->assertStatus(200);
        $response->assertJsonPath('odontogram.teeth.11.status', 'sound');
    }

    public function test_odontogram_infers_status_from_legacy_treatment_ledger_rows(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);

        // Seed treatment ledger row with RCT finding
        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->dentistA->id,
            'visit_id' => $this->visitA->id,
            'ledger_date' => Carbon::now()->subMonths(2),
            'tooth_number' => '46',
            'finding' => 'Root canal treatment completed with gutta-percha obturation',
            'fee' => 6000.00,
            'discount_amount' => 0.00,
            'paid_amount' => 6000.00,
        ]);

        $response = $this->actingAs($this->dentistA)
            ->withHeaders([
                'X-Tenant-ID' => (string) $this->tenantA->id,
                'X-Branch-ID' => (string) $this->branchA->id,
            ])
            ->getJson("/app/clinical/encounters/{$this->visitA->id}/odontogram");

        $response->assertStatus(200);
        $response->assertJsonPath('odontogram.teeth.46.status', 'rct');
        $teeth = $response->json('odontogram.teeth');
        $this->assertContains('Root canal treatment completed with gutta-percha obturation', $teeth['46']['findings']);
    }

    public function test_explicit_record_supersedes_inferred_ledger_status(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);

        // 1. Ledger has tooth 36 as restored
        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->dentistA->id,
            'visit_id' => $this->visitA->id,
            'ledger_date' => Carbon::now()->subMonths(6),
            'tooth_number' => '36',
            'finding' => 'Composite restoration (fill) placed',
            'fee' => 1500.00,
            'discount_amount' => 0.00,
            'paid_amount' => 1500.00,
        ]);

        // 2. Doctor records new explicit condition: crown
        $this->actingAs($this->dentistA)
            ->withHeaders([
                'X-Tenant-ID' => (string) $this->tenantA->id,
                'X-Branch-ID' => (string) $this->branchA->id,
            ])
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/odontogram/conditions", [
                'tooth_numbers' => [36],
                'condition' => 'crown',
                'surfaces' => 'whole',
                'notes' => 'Zirconia full crown seated',
            ]);

        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);

        $response = $this->actingAs($this->dentistA)
            ->withHeaders([
                'X-Tenant-ID' => (string) $this->tenantA->id,
                'X-Branch-ID' => (string) $this->branchA->id,
            ])
            ->getJson("/app/clinical/encounters/{$this->visitA->id}/odontogram");

        $response->assertStatus(200);
        // Explicit crown overrides historical restored
        $response->assertJsonPath('odontogram.teeth.36.status', 'crown');
    }

    public function test_tenant_b_cannot_view_or_modify_tenant_a_odontogram(): void
    {
        $this->setTenantContext($this->tenantB, $this->branchB, $this->dentistB);

        // GET attempt
        $getResponse = $this->actingAs($this->dentistB)
            ->withHeaders([
                'X-Tenant-ID' => (string) $this->tenantB->id,
                'X-Branch-ID' => (string) $this->branchB->id,
            ])
            ->getJson("/app/clinical/encounters/{$this->visitA->id}/odontogram");

        $this->assertTrue(in_array($getResponse->getStatusCode(), [403, 404], true));

        // POST attempt
        $postResponse = $this->actingAs($this->dentistB)
            ->withHeaders([
                'X-Tenant-ID' => (string) $this->tenantB->id,
                'X-Branch-ID' => (string) $this->branchB->id,
            ])
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/odontogram/conditions", [
                'tooth_numbers' => [11],
                'condition' => 'caries',
            ]);

        $this->assertTrue(in_array($postResponse->getStatusCode(), [403, 404], true));
    }

    public function test_p2_long_surface_names_deduplicate_and_map_to_canonical_surface_conditions(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);

        $response = $this->actingAs($this->dentistA)
            ->withHeaders([
                'X-Tenant-ID' => (string) $this->tenantA->id,
                'X-Branch-ID' => (string) $this->branchA->id,
            ])
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/odontogram/conditions", [
                'tooth_numbers' => [16],
                'condition' => 'caries',
                'surfaces' => ['mesial', 'occlusal', 'buccal', 'mesial'],
            ]);

        $response->assertOk();
        $response->assertJsonPath('odontogram.teeth.16.surface_conditions.M', 'caries');
        $response->assertJsonPath('odontogram.teeth.16.surface_conditions.O', 'caries');
        $response->assertJsonPath('odontogram.teeth.16.surface_conditions.B', 'caries');
        $response->assertJsonPath('odontogram.teeth.16.surface_conditions.D', 'sound');

        $record = PatientToothRecord::withoutGlobalScopes()->where('patient_id', $this->patientA->id)->where('tooth_number', 16)->first();
        $this->assertSame('M,O,B', $record?->surface);

        // Completed visit & archived patient are rejected inside SaveToothConditionAction
        $this->visitA->update(['status' => 'completed', 'completed_at' => now()]);
        $this->actingAs($this->dentistA)
            ->withHeaders([
                'X-Tenant-ID' => (string) $this->tenantA->id,
                'X-Branch-ID' => (string) $this->branchA->id,
            ])
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/odontogram/conditions", [
                'tooth_numbers' => [16],
                'condition' => 'restored',
            ])
            ->assertStatus(422);
    }
}
