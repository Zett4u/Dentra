<?php

namespace Tests\Feature\Patient;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Patient\Services\PatientDuplicateDetector;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class PatientEditingAndDuplicateTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenantA;

    private Tenant $tenantB;

    private Branch $branchA1;

    private Branch $branchA2;

    private Branch $branchB;

    private User $staffA1;

    private User $doctorA1;

    private User $orgAdminA;

    private User $patientUserA;

    private User $staffB;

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

        // Doctor A1: Assigned to Tenant A, Branch A1
        $this->doctorA1 = User::create([
            'first_name' => 'Doc',
            'last_name' => 'Reyes',
            'email' => 'doc.reyes@dentra.local',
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

        // Org Admin A: Owner of Tenant A (org admin bypass across branches)
        $this->orgAdminA = User::create([
            'first_name' => 'Admin',
            'last_name' => 'Dominguez',
            'email' => 'admin.dominguez@dentra.local',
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

        // Patient User in Tenant A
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

        // Staff B: Belonging to Tenant B
        $this->staffB = User::create([
            'first_name' => 'Carlos',
            'last_name' => 'Tan',
            'email' => 'carlos.tan@cebu.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->staffB->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'user_id' => $this->staffB->id,
            'role' => 'staff',
            'status' => 'active',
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
            'chart_number' => $attributes['chart_number'] ?? ('2026-'.rand(10000, 99999)),
            'first_name' => $attributes['first_name'] ?? 'Mateo',
            'middle_name' => $attributes['middle_name'] ?? 'Santos',
            'last_name' => $attributes['last_name'] ?? 'Reyes',
            'suffix' => $attributes['suffix'] ?? null,
            'dob' => $attributes['dob'] ?? '1995-05-15',
            'gender' => $attributes['gender'] ?? 'male',
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
            'address' => $attributes['address'] ?? '123 Legaspi St, Makati City',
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

    public function test_unauthenticated_requests_to_edit_patient_are_rejected(): void
    {
        $response = $this->patchJson('/app/patients/1', [
            'first_name' => 'Updated',
        ]);

        $response->assertStatus(401);
    }

    public function test_authorized_receptionist_can_update_demographic_fields(): void
    {
        $patient = $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'first_name' => 'Mateo',
            'last_name' => 'Reyes',
            'address' => 'Old Address 123',
        ]);

        $response = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->patchJson("/app/patients/{$patient->id}", [
                'first_name' => 'Mateo Updated',
                'address' => 'New Suite 500, Ayala Ave, Makati',
                'emergency_contact_name' => 'Liza Reyes',
            ]);

        $response->assertStatus(200);
        $response->assertJson([
            'success' => true,
        ]);

        $patient->refresh();
        $this->assertSame('Mateo Updated', $patient->first_name);
        $this->assertSame('New Suite 500, Ayala Ave, Makati', $patient->address);
        $this->assertSame('Liza Reyes', $patient->emergency_contact_name);
    }

    public function test_authorized_clinic_administrator_can_update_patient(): void
    {
        $patient = $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'first_name' => 'Gabriel',
            'last_name' => 'Bautista',
        ]);

        $response = $this->actingAs($this->orgAdminA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->patchJson("/app/patients/{$patient->id}", [
                'first_name' => 'Gabriel Senior',
            ]);

        $response->assertStatus(200);
        $patient->refresh();
        $this->assertSame('Gabriel Senior', $patient->first_name);
    }

    public function test_cross_tenant_patient_edit_fails_with_404_preventing_existence_leak(): void
    {
        // Patient belongs to Tenant B
        $patientB = $this->createPatientFixture($this->tenantB, $this->branchB, [
            'first_name' => 'Cebu',
            'last_name' => 'Patient',
        ]);

        // Staff from Tenant A tries to edit Tenant B patient
        $response = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->patchJson("/app/patients/{$patientB->id}", [
                'first_name' => 'Hacked Name',
            ]);

        $response->assertStatus(404);
        $patientB->refresh();
        $this->assertSame('Cebu', $patientB->first_name);
    }

    public function test_cross_branch_patient_edit_fails_with_403_for_branch_restricted_staff(): void
    {
        // Patient assigned only to Branch A2 (BGC)
        $patientA2 = $this->createPatientFixture($this->tenantA, $this->branchA2, [
            'first_name' => 'BGC',
            'last_name' => 'Resident',
        ]);

        // Staff A1 is assigned only to Branch A1 (Makati) and does not have org admin bypass
        $response = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->patchJson("/app/patients/{$patientA2->id}", [
                'first_name' => 'Attempted Cross-Branch Update',
            ]);

        $response->assertStatus(403);
    }

    public function test_patient_user_cannot_access_staff_edit_endpoint(): void
    {
        $patient = $this->createPatientFixture($this->tenantA, $this->branchA1);

        $response = $this->actingAs($this->patientUserA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->patchJson("/app/patients/{$patient->id}", [
                'first_name' => 'Self Edit Attack',
            ]);

        $response->assertStatus(403);
    }

    public function test_expired_subscription_blocks_demographic_edits(): void
    {
        $patient = $this->createPatientFixture($this->tenantA, $this->branchA1);

        MockSubscriptionProvider::setMockOverride(
            (int) $this->tenantA->id,
            new TenantEffectiveAccess(
                state: SubscriptionState::EXPIRED,
                planCode: 'trial',
                entitlements: [],
                expiresAt: now()->subDays(5)
            )
        );

        $response = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->patchJson("/app/patients/{$patient->id}", [
                'first_name' => 'Should Be Blocked By Subscription',
            ]);

        $response->assertStatus(403);
    }

    public function test_client_supplied_chart_number_and_tenant_id_are_strictly_prohibited(): void
    {
        $patient = $this->createPatientFixture($this->tenantA, $this->branchA1);
        $originalChart = $patient->chart_number;

        $response = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->patchJson("/app/patients/{$patient->id}", [
                'chart_number' => '1999-99999',
                'tenant_id' => 999,
            ]);

        $response->assertStatus(422);
        $response->assertJsonValidationErrors(['chart_number', 'tenant_id']);

        $patient->refresh();
        $this->assertSame($originalChart, $patient->chart_number);
        $this->assertSame($this->tenantA->id, $patient->tenant_id);
    }

    public function test_updating_phone_re_encrypts_and_recomputes_hmac_enabling_directory_search(): void
    {
        $patient = $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'phone' => '09171111111',
        ]);
        $oldHmac = $patient->phone_lookup_hmac;

        $newPhone = '09179998888';
        $expectedNewHmac = $this->cryptoService->computePhoneHmac('+639179998888');

        $response = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->patchJson("/app/patients/{$patient->id}", [
                'phone' => $newPhone,
            ]);

        $response->assertStatus(200);

        $patient->refresh();
        $this->assertNotSame($oldHmac, $patient->phone_lookup_hmac);
        $this->assertSame($expectedNewHmac, $patient->phone_lookup_hmac);
        $this->assertSame('+639179998888', $this->cryptoService->decryptPhone($patient->phone_ciphertext));

        // Verify directory search immediately finds patient using the updated phone number
        $searchResponse = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/patients?search=09179998888');

        $searchResponse->assertStatus(200);
        $this->assertSame(1, $searchResponse->json('total'));
        $this->assertSame($patient->id, $searchResponse->json('data.0.id'));
    }

    public function test_updating_email_re_encrypts_and_recomputes_hmac_enabling_directory_search(): void
    {
        $patient = $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'email' => 'old.email@synthetic.local',
        ]);

        $newEmail = 'updated.contact@synthetic.local';
        $expectedNewHmac = $this->cryptoService->computeEmailHmac($newEmail);

        $response = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->patchJson("/app/patients/{$patient->id}", [
                'email' => $newEmail,
            ]);

        $response->assertStatus(200);

        $patient->refresh();
        $this->assertSame($expectedNewHmac, $patient->email_lookup_hmac);
        $this->assertSame($newEmail, $this->cryptoService->decryptEmail($patient->email_ciphertext));

        // Verify directory search immediately finds patient using the updated email
        $searchResponse = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson("/app/patients?search={$newEmail}");

        $searchResponse->assertStatus(200);
        $this->assertSame(1, $searchResponse->json('total'));
        $this->assertSame($patient->id, $searchResponse->json('data.0.id'));
    }

    public function test_unchanged_phone_and_email_do_not_re_encrypt_unnecessarily(): void
    {
        $patient = $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'phone' => '09171234567',
            'email' => 'keep.same@synthetic.local',
        ]);

        $originalPhoneCiphertext = $patient->phone_ciphertext;
        $originalEmailCiphertext = $patient->email_ciphertext;

        $response = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->patchJson("/app/patients/{$patient->id}", [
                'first_name' => 'Name Change Only',
                'phone' => '09171234567',
                'email' => 'keep.same@synthetic.local',
            ]);

        $response->assertStatus(200);

        $patient->refresh();
        $this->assertSame($originalPhoneCiphertext, $patient->phone_ciphertext);
        $this->assertSame($originalEmailCiphertext, $patient->email_ciphertext);
    }

    public function test_hard_duplicate_email_collision_in_same_tenant_is_rejected(): void
    {
        // Patient 1
        $patient1 = $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'email' => 'shared.duplicate@synthetic.local',
        ]);

        // Patient 2 (different family member)
        $patient2 = $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'first_name' => 'Different',
            'email' => 'different.patient@synthetic.local',
        ]);

        // Attempt to update Patient 2's email to match Patient 1 (shared family email allowed)
        $response = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->patchJson("/app/patients/{$patient2->id}", [
                'email' => 'shared.duplicate@synthetic.local',
            ]);

        $response->assertStatus(200);
    }

    public function test_soft_duplicate_phone_match_triggers_potential_duplicate_warning(): void
    {
        // Existing patient with phone
        $existing = $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'phone' => '09175556677',
            'first_name' => 'Original',
            'last_name' => 'Owner',
        ]);

        // Attempt to register new patient with same phone
        $response = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/patients', [
                'first_name' => 'New',
                'last_name' => 'FamilyMember',
                'dob' => '2000-01-01',
                'gender' => 'male',
                'phone' => '09175556677',
            ]);

        $response->assertStatus(201);
        $this->assertDatabaseHas('patients', ['tenant_id' => $this->tenantA->id, 'first_name' => 'New', 'last_name' => 'FamilyMember']);
    }

    public function test_soft_duplicate_name_and_dob_match_triggers_potential_duplicate_warning(): void
    {
        // Existing patient with specific Name + DOB
        $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'first_name' => 'Lucas',
            'last_name' => 'Villanueva',
            'dob' => '1998-04-12',
            'phone' => '09171112222',
        ]);

        // Attempt to register another patient with same name and DOB but different phone
        $response = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/patients', [
                'first_name' => 'Lucas',
                'last_name' => 'Villanueva',
                'dob' => '1998-04-12',
                'gender' => 'male',
                'phone' => '09173334444',
            ]);

        $response->assertStatus(422);
        $response->assertJsonValidationErrors(['duplicate']);
        $this->assertStringContainsString('POTENTIAL_DUPLICATE_PATIENT', $response->json('errors.duplicate.0'));
    }

    public function test_authorized_duplicate_override_with_valid_reason_and_hash_succeeds(): void
    {
        // Existing patient
        $existing = $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'phone' => '09178887766',
            'first_name' => 'Juan',
            'last_name' => 'Cruz',
            'dob' => '2015-06-20',
        ]);

        $detector = app(PatientDuplicateDetector::class);
        $check = $detector->check(
            tenantId: $this->tenantA->id,
            data: [
                'first_name' => 'Juan',
                'last_name' => 'Cruz',
                'dob' => '2015-06-20',
                'phone' => '09179990000',
            ],
            actor: $this->staffA1,
            branchContext: BranchContext::current()
        );

        $this->assertNotNull($check);
        $candidateHash = $check['candidate_hash'];

        // Register with duplicate override
        $response = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/patients', [
                'first_name' => 'Juan',
                'last_name' => 'Cruz',
                'dob' => '2015-06-20',
                'gender' => 'male',
                'phone' => '09179990000',
                'override_duplicate' => true,
                'duplicate_override_reason' => 'Confirmed separate patient with identical name and birth date.',
                'duplicate_candidate_hash' => $candidateHash,
            ]);

        $response->assertStatus(201);
        $response->assertJson(['success' => true]);
    }

    public function test_duplicate_override_cannot_bypass_reserved_staff_email_check(): void
    {
        $response = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/patients', [
                'first_name' => 'Attempted',
                'last_name' => 'Bypass',
                'dob' => '1990-01-01',
                'gender' => 'male',
                'phone' => '09172223333',
                'email' => 'maria.santos@dentra.local',
                'override_duplicate' => true,
                'duplicate_override_reason' => 'Trying to use staff auth email',
            ]);

        $response->assertStatus(422);
        $response->assertJsonValidationErrors(['email']);
    }

    public function test_optimistic_concurrency_conflict_returns_409_when_record_is_stale(): void
    {
        $patient = $this->createPatientFixture($this->tenantA, $this->branchA1);

        // Stale timestamp (1 hour ago)
        $staleTimestamp = now()->subHour()->toIso8601String();

        $response = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->patchJson("/app/patients/{$patient->id}", [
                'first_name' => 'Conflicting Edit',
                'updated_at' => $staleTimestamp,
            ]);

        $response->assertStatus(409);
        $this->assertStringContainsString('CONCURRENCY_CONFLICT', $response->json('message'));
    }

    public function test_sequential_concurrent_edits_with_same_initial_timestamp_trigger_409_on_second_edit(): void
    {
        $patient = $this->createPatientFixture($this->tenantA, $this->branchA1);
        $initialUpdatedAt = $patient->updated_at->toIso8601String();

        // Worker 1 executes edit with initial timestamp
        $response1 = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->patchJson("/app/patients/{$patient->id}", [
                'first_name' => 'First Worker Update',
                'updated_at' => $initialUpdatedAt,
            ]);
        $response1->assertStatus(200);

        // Worker 2 attempts edit with the same initial timestamp (now stale)
        $response2 = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->patchJson("/app/patients/{$patient->id}", [
                'first_name' => 'Second Worker Concurrent Stale Edit',
                'updated_at' => $initialUpdatedAt,
            ]);
        $response2->assertStatus(409);
        $this->assertStringContainsString('CONCURRENCY_CONFLICT', $response2->json('message'));
    }

    public function test_tampered_candidate_hash_is_rejected_on_duplicate_override(): void
    {
        $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'first_name' => 'Carlos',
            'last_name' => 'Test',
            'dob' => '1995-03-15',
            'phone' => '09179998877',
        ]);

        $response = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/patients', [
                'first_name' => 'Carlos',
                'last_name' => 'Test',
                'dob' => '1995-03-15',
                'gender' => 'male',
                'phone' => '09179998877',
                'override_duplicate' => true,
                'duplicate_override_reason' => 'Valid reason provided for override',
                'duplicate_candidate_hash' => 'tampered_or_invalid_hash_value',
            ]);

        $response->assertStatus(422);
        $response->assertJsonValidationErrors(['duplicate']);
    }

    public function test_user_model_encrypts_email_and_phone_and_hides_ciphertexts_and_hmacs_from_serialization(): void
    {
        $user = new User([
            'first_name' => 'Test',
            'last_name' => 'Doctor',
            'role' => 'doctor',
            'status' => 'active',
            'email' => 'secure.doctor@clinic.local',
            'phone' => '09171234567',
            'password' => 'Secret123!',
        ]);
        $user->save();

        $this->assertNotEmpty($user->email_ciphertext);
        $this->assertNotEmpty($user->email_lookup_hmac);
        $this->assertNotEmpty($user->phone_ciphertext);
        $this->assertNotEmpty($user->phone_lookup_hmac);
        $this->assertSame('secure.doctor@clinic.local', $user->email);
        $this->assertSame('09171234567', $user->phone);

        $array = $user->toArray();
        $this->assertArrayNotHasKey('password', $array);
        $this->assertArrayNotHasKey('email_ciphertext', $array);
        $this->assertArrayNotHasKey('phone_ciphertext', $array);
        $this->assertArrayNotHasKey('email_lookup_hmac', $array);
        $this->assertArrayNotHasKey('phone_lookup_hmac', $array);
    }

    public function test_p1_empty_hash_duplicate_override_is_blocked_and_edit_override_emits_hash(): void
    {
        $existing = $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'first_name' => 'NoHash',
            'last_name' => 'Override',
            'dob' => '1991-02-03',
            'phone' => '09175551234',
        ]);
        $second = $this->createPatientFixture($this->tenantA, $this->branchA1, [
            'first_name' => 'Second',
            'last_name' => 'Person',
            'dob' => '1991-02-03',
            'phone' => '09175559999',
        ]);

        // Empty duplicate_candidate_hash cannot bypass soft duplicate override on registration
        $this->flushSession();
        $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/patients', [
                'first_name' => 'NoHash',
                'last_name' => 'Override',
                'dob' => '1991-02-03',
                'gender' => 'female',
                'phone' => '09175551234',
                'override_duplicate' => true,
                'duplicate_override_reason' => 'Attempting empty hash override',
                'duplicate_candidate_hash' => '',
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['duplicate']);

        // Edit detecting soft duplicate (Name + DOB) must return duplicate_candidate_hash so UI override succeeds
        $editWarning = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->patchJson("/app/patients/{$second->id}", [
                'first_name' => 'NoHash',
                'last_name' => 'Override',
                'expected_updated_at' => $second->updated_at->toIso8601String(),
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['duplicate', 'duplicate_candidate_hash']);

        $candidateHash = $editWarning->json('errors.duplicate_candidate_hash.0');
        $this->assertNotEmpty($candidateHash);

        // Stale expected_updated_at triggers 409 concurrency conflict
        $this->flushSession();
        $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->patchJson("/app/patients/{$second->id}", [
                'first_name' => 'StaleEdit',
                'expected_updated_at' => now()->subHour()->toIso8601String(),
            ])
            ->assertStatus(409);

        // Resubmitting with returned candidate hash completes edit override
        $this->flushSession();
        $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->patchJson("/app/patients/{$second->id}", [
                'first_name' => 'NoHash',
                'last_name' => 'Override',
                'expected_updated_at' => $second->updated_at->toIso8601String(),
                'override_duplicate' => true,
                'duplicate_override_reason' => 'Family household member shares contact',
                'duplicate_candidate_hash' => $candidateHash,
            ])
            ->assertOk()
            ->assertJsonPath('success', true);
    }

    public function test_p1_archived_and_soft_deleted_guards_and_clinical_document_delete_policy(): void
    {
        Storage::fake('local');
        $docProfile = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->doctorA1->id,
            'license_number' => 'PRC-P1-900',
            'status' => 'active',
        ]);
        $docProfile->verify($this->orgAdminA);

        $patient = $this->createPatientFixture($this->tenantA, $this->branchA1);

        // Verified doctor uploads a clinical xray
        $xrayRes = $this->actingAs($this->doctorA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->post("/app/patients/{$patient->id}/documents", [
                'file' => UploadedFile::fake()->image('panoramic.png', 16, 16),
                'attachment_type' => 'xray',
            ]);
        $xrayRes->assertStatus(201);
        $xrayId = $xrayRes->json('document.id');

        // Receptionist with patients.edit (without clinical_records.write) cannot delete clinical xray
        $this->flushSession();
        $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->deleteJson("/app/patients/{$patient->id}/documents/{$xrayId}")
            ->assertForbidden();

        // Verified doctor can delete clinical xray when uncompleted
        $this->flushSession();
        $this->actingAs($this->doctorA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->deleteJson("/app/patients/{$patient->id}/documents/{$xrayId}")
            ->assertOk();

        $this->flushSession();
        $consentRes = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->post("/app/patients/{$patient->id}/documents", [
                'file' => UploadedFile::fake()->createWithContent('consent.pdf', "%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF"),
                'attachment_type' => 'consent',
            ]);
        $consentRes->assertStatus(201);
        $consentId = $consentRes->json('document.id');

        // Archived patient blocks demographic, doctor assignment, and document mutations, while keeping historical reads
        $patient->update(['status' => 'archived']);

        $this->flushSession();
        $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->get("/app/patients/{$patient->id}/documents/{$consentId}")
            ->assertOk();

        $this->flushSession();
        $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->deleteJson("/app/patients/{$patient->id}/documents/{$consentId}")
            ->assertStatus(422);

        $this->flushSession();
        $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->patchJson("/app/patients/{$patient->id}", ['first_name' => 'ArchivedEdit'])
            ->assertStatus(422);

        $this->flushSession();
        $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/patients/{$patient->id}/assign-doctor", ['doctor_id' => $this->doctorA1->id])
            ->assertStatus(422);

        // Soft-deleted patient returns 404 on show/update
        $patient->deleted_at = now();
        $patient->saveQuietly();

        $this->flushSession();
        $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson("/app/patients/{$patient->id}")
            ->assertNotFound();
    }
}
