<?php

namespace Tests\Feature\Patient;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Log;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class PatientDirectoryTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenantA;

    private Tenant $tenantB;

    private Branch $branchA1;

    private Branch $branchA2;

    private Branch $branchB;

    private User $staffA1;

    private User $orgAdminA;

    private User $doctorA1;

    private User $patientUserA;

    private PatientCryptoService $cryptoService;

    protected function setUp(): void
    {
        parent::setUp();
        MockSubscriptionProvider::clearOverrides();

        $this->cryptoService = app(PatientCryptoService::class);

        // Tenant A
        $this->tenantA = Tenant::create([
            'name' => 'Dentra Manila Dental Center',
            'slug' => 'dentra-manila-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        // Tenant B
        $this->tenantB = Tenant::create([
            'name' => 'Dentra Cebu Dental Specialists',
            'slug' => 'dentra-cebu-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        // Branch A1 (Makati)
        $this->branchA1 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Makati Flagship Branch',
            'slug' => 'mkt-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        // Branch A2 (BGC)
        $this->branchA2 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'BGC Bonifacio Branch',
            'slug' => 'bgc-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        // Branch B (Cebu)
        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Cebu IT Park Branch',
            'slug' => 'ceb-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        // Staff A1: Assigned only to Tenant A, Branch A1
        $this->staffA1 = User::create([
            'first_name' => 'Maria',
            'last_name' => 'Santos',
            'email' => 'maria.santos@dentra.local',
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

        // Doctor A1: Assigned only to Tenant A, Branch A1
        $this->doctorA1 = User::create([
            'first_name' => 'Dr. Gabriel',
            'last_name' => 'Reyes',
            'email' => 'gabriel.reyes@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->doctorA1->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->doctorA1->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        // Org Admin A: Tenant A Admin with bypass capability
        $this->orgAdminA = User::create([
            'first_name' => 'Admin',
            'last_name' => 'Owner',
            'email' => 'admin.owner@dentra.local',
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

        // Patient User
        $this->patientUserA = User::create([
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
            'email' => 'juan.delacruz@example.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'patient',
            'status' => 'active',
        ]);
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
        TenantContext::clear();
        BranchContext::clear();
        MockSubscriptionProvider::clearOverrides();
        parent::tearDown();
    }

    /**
     * Helper to create an encrypted patient fixture with proper branch assignment.
     */
    private function createPatientFixture(
        Tenant $tenant,
        Branch $primaryBranch,
        array $attributes = []
    ): Patient {
        $randSuffix = rand(1000000, 9999999);
        $phone = $attributes['phone'] ?? ('0917'.$randSuffix);
        $email = $attributes['email'] ?? "test.patient.{$randSuffix}@example.local";
        $emergencyPhone = $attributes['emergency_contact_phone'] ?? ('0918'.$randSuffix);

        $phoneEnc = $this->cryptoService->encryptPhone($phone);
        $emailEnc = $this->cryptoService->encryptEmail($email);
        $emergencyEnc = $this->cryptoService->encryptEmergencyPhone($emergencyPhone);

        $patient = Patient::create([
            'tenant_id' => $tenant->id,
            'user_id' => $attributes['user_id'] ?? null,
            'chart_number' => $attributes['chart_number'] ?? '2026-'.str_pad((string) rand(1, 99999), 5, '0', STR_PAD_LEFT),
            'first_name' => $attributes['first_name'] ?? 'Elena',
            'middle_name' => $attributes['middle_name'] ?? 'Mercado',
            'last_name' => $attributes['last_name'] ?? 'Santos',
            'suffix' => $attributes['suffix'] ?? null,
            'dob' => $attributes['dob'] ?? '1990-05-15',
            'gender' => $attributes['gender'] ?? 'female',
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
            'address' => $attributes['address'] ?? 'Unit 4A Legaspi Village, Makati',
            'emergency_contact_name' => $attributes['emergency_contact_name'] ?? 'Roberto Santos',
            'emergency_contact_phone_ciphertext' => $emergencyEnc['ciphertext'],
            'intake_source' => $attributes['intake_source'] ?? 'walk_in',
            'status' => $attributes['status'] ?? 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $tenant->id,
            'patient_id' => $patient->id,
            'branch_id' => $primaryBranch->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
            'assigned_by_user_id' => $this->staffA1->id,
        ]);

        return $patient;
    }

    public function test_unauthenticated_requests_to_patient_directory_redirect_to_login(): void
    {
        $response = $this->get('/app/patients');
        $response->assertRedirect('/login');
    }

    public function test_unauthenticated_requests_to_patient_profile_redirect_to_login(): void
    {
        $response = $this->getJson('/app/patients/1');
        $response->assertStatus(401);
    }

    public function test_authorized_staff_can_view_paginated_patient_directory_with_contact_masking(): void
    {
        $patient = $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'chart_number' => '2026-00042',
            'first_name' => 'Elena',
            'last_name' => 'Santos-Dela Cruz',
            'phone' => '09171234567',
            'email' => 'elena.santos@synthetic-test.local',
        ]);

        $response = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->get('/app/patients');

        $response->assertStatus(200);
        $response->assertHeader('Cache-Control', 'must-revalidate, no-cache, no-store, private');

        $response->assertInertia(fn (Assert $page) => $page
            ->component('Patients/RegistryShell')
            ->where('shellMetadata.phase', 'S1-06.2')
            ->where('permissions.canViewPatients', true)
            ->has('patients.data', 1)
            ->where('patients.data.0.chart_number', '2026-00042')
            ->where('patients.data.0.first_name', 'Elena')
            ->where('patients.data.0.last_name', 'Santos-Dela Cruz')
            ->where('patients.data.0.masked_phone', '+63 917 *** **67')
            ->where('patients.data.0.masked_email', 'e***@synthetic-test.local')
            ->where('patients.data.0.branch_name', 'Makati Flagship Branch')
            ->missing('patients.data.0.phone_ciphertext')
            ->missing('patients.data.0.email_ciphertext')
            ->missing('patients.data.0.phone_lookup_hmac')
            ->missing('patients.data.0.email_lookup_hmac')
        );
    }

    public function test_json_api_mode_returns_paginated_json_response(): void
    {
        $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'chart_number' => '2026-00099',
            'first_name' => 'Mateo',
            'last_name' => 'Cruz',
        ]);

        $response = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/patients');

        $response->assertStatus(200);
        $response->assertJsonStructure([
            'current_page',
            'data' => [
                '*' => [
                    'id',
                    'chart_number',
                    'first_name',
                    'last_name',
                    'masked_phone',
                    'masked_email',
                    'branch_name',
                ],
            ],
            'total',
            'per_page',
        ]);
        $this->assertSame('2026-00099', $response->json('data.0.chart_number'));
    }

    public function test_tenant_isolation_tenant_b_patients_never_appear_in_tenant_a_directory(): void
    {
        $patientA = $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'chart_number' => '2026-00001',
            'last_name' => 'TenantAPatient',
        ]);

        $patientB = $this->createPatientFixture($this->tenantB, $this->branchB, [
            'chart_number' => '2026-00002',
            'last_name' => 'TenantBPatient',
        ]);

        $response = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/patients');

        $response->assertStatus(200);
        $chartNumbers = collect($response->json('data'))->pluck('chart_number')->all();

        $this->assertContains('2026-00001', $chartNumbers);
        $this->assertNotContains('2026-00002', $chartNumbers);
    }

    public function test_branch_isolation_staff_at_branch_a1_cannot_see_patients_of_branch_a2(): void
    {
        // Patient 1 in Branch A1
        $patient1 = $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'chart_number' => '2026-00101',
            'last_name' => 'MakatiResident',
        ]);

        // Patient 2 in Branch A2 (BGC)
        $patient2 = $this->createPatientFixture($this->tenantA, $this->branchA2, [
            'chart_number' => '2026-00102',
            'last_name' => 'BGCResident',
        ]);

        // Staff A1 is assigned only to Branch A1
        $response = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/patients');

        $response->assertStatus(200);
        $chartNumbers = collect($response->json('data'))->pluck('chart_number')->all();

        $this->assertContains('2026-00101', $chartNumbers);
        $this->assertNotContains('2026-00102', $chartNumbers);
    }

    public function test_org_admin_with_bypass_can_view_patients_across_all_branches(): void
    {
        $patient1 = $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'chart_number' => '2026-00101',
            'last_name' => 'MakatiResident',
        ]);

        $patient2 = $this->createPatientFixture($this->tenantA, $this->branchA2, [
            'chart_number' => '2026-00102',
            'last_name' => 'BGCResident',
        ]);

        // Org owner has org admin bypass
        $response = $this->actingAs($this->orgAdminA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->getJson('/app/patients');

        $response->assertStatus(200);
        $chartNumbers = collect($response->json('data'))->pluck('chart_number')->all();

        $this->assertContains('2026-00101', $chartNumbers);
        $this->assertContains('2026-00102', $chartNumbers);
    }

    public function test_patient_and_guardian_roles_are_denied_access_to_patient_directory(): void
    {
        $response = $this->actingAs($this->patientUserA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->get('/app/patients');

        $response->assertStatus(403);
    }

    public function test_multi_modal_search_chart_number_exact_and_prefix(): void
    {
        $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'chart_number' => '2026-00001',
            'last_name' => 'Alpha',
        ]);
        $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'chart_number' => '2026-00002',
            'last_name' => 'Bravo',
        ]);
        $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'chart_number' => '2025-00099',
            'last_name' => 'Charlie',
        ]);

        // Search exact chart number
        $resExact = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/patients?search=2026-00001');

        $resExact->assertStatus(200);
        $this->assertCount(1, $resExact->json('data'));
        $this->assertSame('2026-00001', $resExact->json('data.0.chart_number'));

        // Search prefix
        $resPrefix = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/patients?search=2026-');

        $resPrefix->assertStatus(200);
        $this->assertCount(2, $resPrefix->json('data'));
        $charts = collect($resPrefix->json('data'))->pluck('chart_number')->all();
        $this->assertContains('2026-00001', $charts);
        $this->assertContains('2026-00002', $charts);
        $this->assertNotContains('2025-00099', $charts);
    }

    public function test_multi_modal_search_phone_hmac_blind_index(): void
    {
        $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'chart_number' => '2026-00777',
            'phone' => '09171234567',
        ]);

        // Search by normalized 0917...
        $resPhone = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/patients?search=09171234567');

        $resPhone->assertStatus(200);
        $this->assertCount(1, $resPhone->json('data'));
        $this->assertSame('2026-00777', $resPhone->json('data.0.chart_number'));

        // Search by international +63917...
        $resIntl = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/patients?search=+639171234567');

        $resIntl->assertStatus(200);
        $this->assertCount(1, $resIntl->json('data'));
        $this->assertSame('2026-00777', $resIntl->json('data.0.chart_number'));
    }

    public function test_multi_modal_search_email_hmac_blind_index(): void
    {
        $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'chart_number' => '2026-00888',
            'email' => 'gabriel.reyes@synthetic-health.local',
        ]);

        $resEmail = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/patients?search=gabriel.reyes@synthetic-health.local');

        $resEmail->assertStatus(200);
        $this->assertCount(1, $resEmail->json('data'));
        $this->assertSame('2026-00888', $resEmail->json('data.0.chart_number'));
    }

    public function test_multi_modal_search_name_prefix(): void
    {
        $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'chart_number' => '2026-00201',
            'first_name' => 'Lucas',
            'last_name' => 'Villanueva',
        ]);
        $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'chart_number' => '2026-00202',
            'first_name' => 'Rafael',
            'last_name' => 'Villarama',
        ]);
        $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'chart_number' => '2026-00203',
            'first_name' => 'Elena',
            'last_name' => 'Mendoza',
        ]);

        $resName = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/patients?search=Villa');

        $resName->assertStatus(200);
        $this->assertCount(2, $resName->json('data'));
        $charts = collect($resName->json('data'))->pluck('chart_number')->all();
        $this->assertContains('2026-00201', $charts);
        $this->assertContains('2026-00202', $charts);
        $this->assertNotContains('2026-00203', $charts);

        // Alphanumeric surname/suffix search preserves digits cleanly (e.g. Valdez-P58LS)
        $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'chart_number' => '2026-00204',
            'first_name' => 'AaaParity',
            'last_name' => 'Valdez-P58LS',
        ]);

        $resAlnum = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/patients?search=Valdez-P58LS');

        $resAlnum->assertStatus(200);
        $this->assertCount(1, $resAlnum->json('data'));
        $this->assertSame('2026-00204', $resAlnum->json('data.0.chart_number'));
    }

    public function test_malformed_and_special_character_search_queries_fail_safely(): void
    {
        $this->createPatientFixture($this->tenantA, $this->branchA1);

        $maliciousQueries = [
            "%' OR '1'='1",
            "'; DROP TABLE patients; --",
            '<script>alert("xss")</script>',
            '\\x00\\x1f',
            '???***$$$',
        ];

        foreach ($maliciousQueries as $q) {
            $response = $this->actingAs($this->staffA1)
                ->withSession(['active_tenant_id' => $this->tenantA->id])
                ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
                ->getJson('/app/patients?search='.urlencode($q));

            $response->assertStatus(200);
        }
    }

    public function test_bounded_pagination_and_deterministic_ordering(): void
    {
        for ($i = 1; $i <= 8; $i++) {
            $this->createPatientFixture($this->tenantA, $this->branchA1, [
                'chart_number' => "2026-0030{$i}",
                'first_name' => 'Patient'.$i,
                'last_name' => 'Surname'.chr(64 + $i), // SurnameA, SurnameB, ...
            ]);
        }

        // Bounded per-page: 5 per page
        $resPage = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/patients?per_page=5');

        $resPage->assertStatus(200);
        $this->assertCount(5, $resPage->json('data'));
        $this->assertSame(8, $resPage->json('total'));
        $this->assertSame(2, $resPage->json('last_page'));

        // Verify deterministic sorting: SurnameA, SurnameB, SurnameC, SurnameD, SurnameE
        $lastNames = collect($resPage->json('data'))->pluck('last_name')->all();
        $this->assertSame(['SurnameA', 'SurnameB', 'SurnameC', 'SurnameD', 'SurnameE'], $lastNames);
    }

    public function test_authorized_staff_can_view_read_only_patient_profile_with_decrypted_contact_info(): void
    {
        $patient = $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'chart_number' => '2026-00999',
            'first_name' => 'Mateo',
            'middle_name' => 'Santos',
            'last_name' => 'Dela Cruz',
            'phone' => '09171234567',
            'email' => 'mateo.delacruz@synthetic.local',
            'address' => 'Unit 12B Legaspi Village, Makati',
            'emergency_contact_name' => 'Maria Dela Cruz',
            'emergency_contact_phone' => '09189876543',
        ]);

        $response = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/patients/'.$patient->id);

        $response->assertStatus(200);
        $response->assertHeader('Cache-Control', 'must-revalidate, no-cache, no-store, private');

        $profile = $response->json('patient');
        $this->assertSame('2026-00999', $profile['chart_number']);
        $this->assertSame('Mateo', $profile['first_name']);
        $this->assertSame('Dela Cruz', $profile['last_name']);
        $this->assertSame('+639171234567', $profile['phone']);
        $this->assertSame('mateo.delacruz@synthetic.local', $profile['email']);
        $this->assertSame('Unit 12B Legaspi Village, Makati', $profile['address']);
        $this->assertSame('Maria Dela Cruz', $profile['emergency_contact_name']);
        $this->assertSame('+639189876543', $profile['emergency_contact_phone']);
        $this->assertSame('Makati Flagship Branch', $profile['primary_branch']['name']);
        $this->assertCount(1, $profile['branches']);
        $this->assertNull($profile['allergies_summary']);
        $this->assertNull($profile['medical_alerts_summary']);
    }

    public function test_cross_tenant_patient_profile_access_fails_closed_with_404(): void
    {
        // Patient belongs to Tenant B
        $patientB = $this->createPatientFixture($this->tenantB, $this->branchB);

        // Staff A1 from Tenant A attempts to access Tenant B patient
        $response = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/patients/'.$patientB->id);

        $response->assertStatus(404);
    }

    public function test_cross_branch_patient_profile_access_for_unassigned_staff_fails_closed_with_403(): void
    {
        // Patient assigned only to Branch A2 (BGC)
        $patientA2 = $this->createPatientFixture($this->tenantA, $this->branchA2);

        // Staff A1 is assigned only to Branch A1
        $response = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/patients/'.$patientA2->id);

        $response->assertStatus(403);
    }

    public function test_patient_profile_view_emits_sanitized_security_audit_event(): void
    {
        $patient = $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'chart_number' => '2026-00555',
        ]);

        Log::spy();

        $response = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/patients/'.$patient->id);

        $response->assertStatus(200);

        Log::shouldHaveReceived('info')
            ->withArgs(function ($message) {
                return str_contains((string) $message, '[SECURITY_AUDIT]') && str_contains((string) $message, 'patient.viewed');
            });
    }

    public function test_patient_self_access_to_own_profile(): void
    {
        $patient = $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'user_id' => $this->patientUserA->id,
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
        ]);

        $response = $this->actingAs($this->patientUserA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->getJson('/app/patients/'.$patient->id);

        $response->assertStatus(200);
        $this->assertSame('Juan', $response->json('patient.first_name'));
    }
}
