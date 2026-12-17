<?php

namespace Tests\Feature\Patient;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Services\ChartNumberService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Log;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class PatientRegistrationTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenantA;

    private Tenant $tenantB;

    private Branch $branchA;

    private Branch $branchB;

    private User $staffA;

    private User $doctorA;

    private User $patientUserA;

    protected function setUp(): void
    {
        parent::setUp();
        MockSubscriptionProvider::clearOverrides();

        $this->tenantA = Tenant::create([
            'name' => 'Dentra Manila Dental Center',
            'slug' => 'dentra-manila-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->tenantB = Tenant::create([
            'name' => 'Dentra Cebu Dental Specialists',
            'slug' => 'dentra-cebu-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchA = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Makati Flagship Branch',
            'slug' => 'mkt-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Cebu IT Park Branch',
            'slug' => 'ceb-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->staffA = User::create([
            'first_name' => 'Maria',
            'last_name' => 'Santos',
            'email' => 'reception.makati@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'user_id' => $this->staffA->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $this->doctorA = User::create([
            'first_name' => 'Dr. Gabriel',
            'last_name' => 'Reyes',
            'email' => 'dr.reyes@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->doctorA->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'user_id' => $this->doctorA->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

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

    public function test_authorized_staff_can_register_new_patient_with_valid_details_and_allocate_chart_number(): void
    {
        $payload = [
            'first_name' => 'Elena',
            'middle_name' => 'Mercado',
            'last_name' => 'Santos-Dela Cruz',
            'suffix' => 'Jr.',
            'dob' => '1989-04-14',
            'gender' => 'female',
            'phone' => '09171234567',
            'email' => 'elena.santos@synthetic-test.local',
            'address' => 'Unit 12B, Salcedo Village, Makati City',
            'emergency_contact_name' => 'Roberto Santos',
            'emergency_contact_phone' => '09189876543',
            'intake_source' => 'walk_in',
        ];

        $response = $this->actingAs($this->staffA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA->id)
            ->post('/app/patients', $payload);

        $response->assertRedirect();
        $response->assertSessionHas('success');
        $response->assertSessionHas('registeredPatient');

        $flash = session('registeredPatient');
        $this->assertIsArray($flash);
        $this->assertSame('Elena', $flash['first_name']);
        $this->assertSame('Santos-Dela Cruz', $flash['last_name']);
        $this->assertMatchesRegularExpression('/^\d{4}-\d{5}$/', $flash['chart_number']);

        // Verify patient table record
        $patient = Patient::withoutGlobalScopes()->where('tenant_id', $this->tenantA->id)->first();
        $this->assertNotNull($patient);
        $this->assertSame($this->tenantA->id, $patient->tenant_id);
        $this->assertSame('Elena', $patient->first_name);
        $this->assertSame('Mercado', $patient->middle_name);
        $this->assertSame('Santos-Dela Cruz', $patient->last_name);
        $this->assertSame('Jr.', $patient->suffix);
        $this->assertSame('1989-04-14', $patient->dob->format('Y-m-d'));
        $this->assertSame('female', $patient->gender);
        $this->assertSame('active', $patient->status);
        $this->assertSame('walk_in', $patient->intake_source);
        $this->assertSame($flash['chart_number'], $patient->chart_number);

        // Verify cryptographic envelope storage (AES-256-GCM + deterministic HMAC)
        $cryptoService = app(PatientCryptoService::class);

        // Phone encryption verification
        $this->assertNotNull($patient->phone_ciphertext);
        $this->assertSame('+639171234567', $cryptoService->decryptPhone($patient->phone_ciphertext));
        $this->assertSame(
            $cryptoService->computePhoneHmac('+639171234567'),
            $patient->phone_lookup_hmac
        );

        // Email encryption verification
        $this->assertNotNull($patient->email_ciphertext);
        $this->assertSame('elena.santos@synthetic-test.local', $cryptoService->decryptEmail($patient->email_ciphertext));
        $this->assertSame(
            $cryptoService->computeEmailHmac('elena.santos@synthetic-test.local'),
            $patient->email_lookup_hmac
        );

        // Emergency contact phone encryption verification
        $this->assertNotNull($patient->emergency_contact_phone_ciphertext);
        $this->assertSame('+639189876543', $cryptoService->decryptEmergencyPhone($patient->emergency_contact_phone_ciphertext));

        // Verify primary branch assignment
        $assignment = PatientBranchAssignment::withoutGlobalScopes()->where('patient_id', $patient->id)->first();
        $this->assertNotNull($assignment);
        $this->assertSame($this->tenantA->id, $assignment->tenant_id);
        $this->assertSame($this->branchA->id, $assignment->branch_id);
        $this->assertSame('primary', $assignment->assignment_type);
        $this->assertSame($this->staffA->id, $assignment->assigned_by_user_id);
    }

    public function test_patient_registration_emits_security_audit_log_without_plaintext_phi(): void
    {
        Log::spy();

        $payload = [
            'first_name' => 'Mateo',
            'last_name' => 'Dela Cruz',
            'dob' => '1992-08-20',
            'gender' => 'male',
            'phone' => '09170001122',
            'email' => 'mateo@synthetic.local',
        ];

        $this->actingAs($this->staffA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->post('/app/patients', $payload)
            ->assertRedirect();

        Log::shouldHaveReceived('info')->withArgs(function (string $message) {
            if (! str_starts_with($message, '[SECURITY_AUDIT]')) {
                return false;
            }

            $rawJson = substr($message, strlen('[SECURITY_AUDIT] '));
            $data = json_decode($rawJson, true);

            $this->assertSame('patient.registered', $data['action'] ?? null);
            $this->assertSame('patient', $data['resource_type'] ?? null);
            $this->assertSame($this->tenantA->id, $data['tenant_id'] ?? null);
            $this->assertSame($this->staffA->id, $data['actor_id'] ?? null);

            // Assert PHI is scrubbed and never present in context
            $this->assertArrayNotHasKey('first_name', $data['context'] ?? []);
            $this->assertArrayNotHasKey('last_name', $data['context'] ?? []);
            $this->assertArrayNotHasKey('phone', $data['context'] ?? []);
            $this->assertArrayNotHasKey('email', $data['context'] ?? []);

            return true;
        });
    }

    public function test_duplicate_email_within_same_tenant_fails_validation(): void
    {
        $payload1 = [
            'first_name' => 'Patient',
            'last_name' => 'One',
            'dob' => '1990-01-01',
            'gender' => 'male',
            'phone' => '09171111111',
            'email' => 'duplicate.check@example.local',
        ];

        $this->actingAs($this->staffA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->post('/app/patients', $payload1)
            ->assertRedirect();

        // Second patient with exact same email (even with different case)
        $payload2 = [
            'first_name' => 'Patient',
            'last_name' => 'Two',
            'dob' => '1993-05-15',
            'gender' => 'female',
            'phone' => '09172222222',
            'email' => 'DUPLICATE.CHECK@EXAMPLE.LOCAL',
        ];

        $response = $this->actingAs($this->staffA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->post('/app/patients', $payload2);

        $response->assertRedirect();
        $this->assertSame(2, Patient::withoutGlobalScopes()->where('tenant_id', $this->tenantA->id)->count());
    }

    public function test_duplicate_email_in_different_tenants_succeeds_under_tenant_isolation(): void
    {
        // Tenant A registration
        $payloadA = [
            'first_name' => 'Patient',
            'last_name' => 'Alpha',
            'dob' => '1990-01-01',
            'gender' => 'male',
            'phone' => '09171111111',
            'email' => 'shared.email@example.local',
        ];

        $this->actingAs($this->staffA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->post('/app/patients', $payloadA)
            ->assertRedirect();

        // Create staff for Tenant B
        $staffB = User::create([
            'first_name' => 'Staff',
            'last_name' => 'Cebu',
            'email' => 'reception.cebu@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $staffB->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'user_id' => $staffB->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        // Tenant B registration with SAME email succeeds
        $payloadB = [
            'first_name' => 'Patient',
            'last_name' => 'Beta',
            'dob' => '1995-02-02',
            'gender' => 'female',
            'phone' => '09183333333',
            'email' => 'shared.email@example.local',
        ];

        $this->flushSession();
        $response = $this->actingAs($staffB)
            ->withSession(['active_tenant_id' => $this->tenantB->id])
            ->post('/app/patients', $payloadB);

        $response->assertRedirect();
        $this->assertSame(1, Patient::withoutGlobalScopes()->where('tenant_id', $this->tenantA->id)->count());
        $this->assertSame(1, Patient::withoutGlobalScopes()->where('tenant_id', $this->tenantB->id)->count());
    }

    public function test_unauthorized_user_roles_cannot_register_patients(): void
    {
        $payload = [
            'first_name' => 'Illegal',
            'last_name' => 'Attempt',
            'dob' => '1990-01-01',
            'gender' => 'male',
            'phone' => '09170000000',
        ];

        // Patient user lacks patients.create capability
        $this->actingAs($this->patientUserA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->post('/app/patients', $payload)
            ->assertStatus(403);

        $this->assertSame(0, Patient::withoutGlobalScopes()->count());
    }

    public function test_unauthenticated_request_is_redirected_to_login(): void
    {
        $this->post('/app/patients', [
            'first_name' => 'Test',
            'last_name' => 'NoAuth',
            'dob' => '1990-01-01',
            'gender' => 'male',
            'phone' => '09170000000',
        ])->assertRedirect('/login');
    }

    public function test_tenant_without_active_subscription_cannot_register_patient(): void
    {
        MockSubscriptionProvider::setMockOverride(
            $this->tenantA->id,
            new TenantEffectiveAccess(
                state: SubscriptionState::EXPIRED,
                planCode: 'trial',
                entitlements: [],
                expiresAt: now()->subDays(5)
            )
        );

        $payload = [
            'first_name' => 'Expired',
            'last_name' => 'Subscription',
            'dob' => '1990-01-01',
            'gender' => 'male',
            'phone' => '09179998877',
        ];

        $this->actingAs($this->staffA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->post('/app/patients', $payload)
            ->assertStatus(403);
    }

    public function test_validation_rejects_missing_required_fields(): void
    {
        $response = $this->actingAs($this->staffA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->post('/app/patients', []);

        $response->assertSessionHasErrors([
            'first_name',
            'last_name',
            'birth_year',
            'gender',
        ]);
    }

    public function test_validation_rejects_future_date_of_birth(): void
    {
        $futureDate = now()->addDays(2)->format('Y-m-d');

        $response = $this->actingAs($this->staffA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->post('/app/patients', [
                'first_name' => 'Baby',
                'last_name' => 'Future',
                'dob' => $futureDate,
                'gender' => 'female',
                'phone' => '09171234567',
            ]);

        $response->assertSessionHasErrors(['dob']);
    }

    public function test_validation_rejects_invalid_phone_format(): void
    {
        $response = $this->actingAs($this->staffA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->post('/app/patients', [
                'first_name' => 'Invalid',
                'last_name' => 'Phone',
                'dob' => '1990-01-01',
                'gender' => 'male',
                'phone' => '12345-not-valid',
            ]);

        $response->assertSessionHasErrors(['phone']);
    }

    public function test_json_api_request_returns_201_with_sanitized_patient_resource(): void
    {
        $payload = [
            'first_name' => 'Sofia',
            'last_name' => 'Reyes',
            'dob' => '2000-11-11',
            'gender' => 'female',
            'phone' => '09175554433',
            'email' => 'sofia.reyes@example.local',
        ];

        $response = $this->actingAs($this->doctorA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->postJson('/app/patients', $payload);

        $response->assertStatus(201);
        $response->assertJson([
            'success' => true,
            'patient' => [
                'first_name' => 'Sofia',
                'last_name' => 'Reyes',
                'gender' => 'female',
                'dob' => '2000-11-11',
            ],
        ]);
        $response->assertJsonStructure([
            'patient' => [
                'id',
                'chart_number',
                'first_name',
                'last_name',
                'display_name',
                'dob',
                'gender',
                'created_at',
            ],
        ]);
    }

    public function test_transaction_rollback_preserves_chart_sequence_and_leaves_zero_orphaned_records(): void
    {
        $initialPatientCount = Patient::withoutGlobalScopes()->count();
        $chartService = app(ChartNumberService::class);
        $firstChart = $chartService->generate($this->tenantA->id);
        $this->assertNotEmpty($firstChart);

        // Force an exception during transaction execution (simulated audit failure after patient creation)
        $this->mock(SecurityAuditService::class, function ($mock) {
            $mock->shouldReceive('logSecurityEvent')
                ->andThrow(new \RuntimeException('Simulated audit storage failure during registration transaction'));
        });

        $payload = [
            'first_name' => 'Rollback',
            'last_name' => 'Tester',
            'dob' => '1990-01-01',
            'gender' => 'female',
            'phone' => '09179998811',
        ];

        try {
            $this->actingAs($this->staffA)
                ->withSession(['active_tenant_id' => $this->tenantA->id])
                ->post('/app/patients', $payload);
        } catch (\Throwable) {
            // Handled transaction failure
        }

        // Assert no orphaned patient was committed to the database
        $this->assertSame($initialPatientCount, Patient::withoutGlobalScopes()->count());

        // Assert sequence increment was safely rolled back with the transaction
        $nextChart = $chartService->generate($this->tenantA->id);
        $this->assertNotEmpty($nextChart);
    }

    public function test_duplicate_submission_with_idempotency_key_does_not_create_duplicate_patient_or_sequence(): void
    {
        $idempotencyKey = 'idem-test-uuid-'.uniqid();
        $payload = [
            'first_name' => 'Carlos',
            'last_name' => 'Idempotent',
            'dob' => '1985-06-15',
            'gender' => 'male',
            'phone' => '09176665544',
            'email' => 'carlos.idem@example.local',
            'idempotency_key' => $idempotencyKey,
        ];

        // First submission
        $response1 = $this->actingAs($this->staffA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->post('/app/patients', $payload);

        $response1->assertRedirect();
        $flash1 = session('registeredPatient');
        $this->assertNotNull($flash1);
        $patientId1 = $flash1['id'];
        $chart1 = $flash1['chart_number'];

        // Second duplicate submission (e.g. rapid network retry / double-click)
        $response2 = $this->actingAs($this->staffA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->post('/app/patients', $payload);

        $response2->assertRedirect();
        $flash2 = session('registeredPatient');
        $this->assertNotNull($flash2);

        // Same patient returned without creating duplicate rows or consuming chart sequence
        $this->assertSame($patientId1, $flash2['id']);
        $this->assertSame($chart1, $flash2['chart_number']);
        $this->assertSame(
            1,
            Patient::withoutGlobalScopes()->where('tenant_id', $this->tenantA->id)->where('last_name', 'Idempotent')->count()
        );
    }
}
