<?php

namespace Tests\Feature\Billing;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicPackage;
use App\Models\Invoice;
use App\Models\PackagePayment;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientPackage;
use App\Models\PaymentTransaction;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class ClinicPackageAndEnrollmentTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenantA;
    private Tenant $tenantB;
    private Branch $branchA;
    private Branch $branchB;
    private User $dentistA;
    private User $adminA;
    private User $staffA;
    private User $adminB;
    private User $dentistB;
    private User $staffB;
    private Patient $patientA;
    private PatientCryptoService $cryptoService;

    protected function setUp(): void
    {
        parent::setUp();

        MockSubscriptionProvider::clearOverrides();
        $this->cryptoService = app(PatientCryptoService::class);

        // 1. Setup Tenant A
        $this->tenantA = Tenant::create([
            'name' => 'Dominguez Dental A',
            'slug' => 'dominguez-a-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchA = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Makati Hub A',
            'slug' => 'makati-a-' . uniqid(),
            'status' => 'active',
        ]);

        $this->dentistA = User::create([
            'first_name' => 'Chebed',
            'last_name' => 'Dominguez',
            'email' => 'chebed.' . uniqid() . '@example.com',
            'password' => bcrypt('password'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $this->staffA = User::create([
            'first_name' => 'Maria',
            'last_name' => 'Clara',
            'email' => 'maria.' . uniqid() . '@example.com',
            'password' => bcrypt('password'),
            'role' => 'staff',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'user_id' => $this->dentistA->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'user_id' => $this->staffA->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        // 2. Setup Tenant B
        $this->tenantB = Tenant::create([
            'name' => 'Metro Dental B',
            'slug' => 'metro-b-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'BGC Hub B',
            'slug' => 'bgc-b-' . uniqid(),
            'status' => 'active',
        ]);

        $this->dentistB = User::create([
            'first_name' => 'Elena',
            'last_name' => 'Rostova',
            'email' => 'elena.' . uniqid() . '@example.com',
            'password' => bcrypt('password'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->dentistB->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'user_id' => $this->dentistB->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $this->staffB = User::create([
            'first_name' => 'Bianca',
            'last_name' => 'Staff',
            'email' => 'bianca.staff.' . uniqid() . '@example.com',
            'password' => bcrypt('password'),
            'role' => 'staff',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->staffB->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'user_id' => $this->staffB->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $this->adminA = User::create([
            'first_name' => 'Victoria',
            'last_name' => 'Dominguez',
            'email' => 'victoria.admin.' . uniqid() . '@example.com',
            'password' => bcrypt('password'),
            'role' => 'admin',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->adminA->id,
            'role' => 'org_owner',
            'status' => 'active',
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'user_id' => $this->adminA->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        $this->adminB = User::create([
            'first_name' => 'Marcus',
            'last_name' => 'Owner',
            'email' => 'marcus.admin.' . uniqid() . '@example.com',
            'password' => bcrypt('password'),
            'role' => 'admin',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->adminB->id,
            'role' => 'org_owner',
            'status' => 'active',
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'user_id' => $this->adminB->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        // 3. Create Patient in Tenant A
        $this->setTenantContext($this->tenantA, $this->branchA, $this->staffA);

        $phoneEnc = $this->cryptoService->encryptPhone('+639171234567');
        $emailEnc = $this->cryptoService->encryptEmail('patient@example.com');

        $this->patientA = Patient::create([
            'tenant_id' => $this->tenantA->id,
            'primary_branch_id' => $this->branchA->id,
            'chart_number' => 'CH-PK-001',
            'first_name' => 'Jose',
            'last_name' => 'Rizal',
            'dob' => '1990-06-19',
            'gender' => 'male',
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $this->patientA->id,
            'branch_id' => $this->branchA->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);
    }

    private function setTenantContext(Tenant $tenant, Branch $branch, User $user): void
    {
        TenantContext::set(new TenantContext(
            tenantId: (int) $tenant->id,
            tenantSlug: (string) $tenant->slug,
            tenantName: (string) $tenant->name,
            status: (string) $tenant->status,
            userId: (int) $user->id,
            role: (string) $user->role,
            timezone: 'Asia/Manila',
            currency: 'PHP',
            tenant: $tenant
        ));

        BranchContext::set(new BranchContext(
            branchId: (int) $branch->id,
            tenantId: (int) $tenant->id,
            branchName: (string) $branch->name,
            status: (string) $branch->status,
            userId: (int) $user->id,
            role: (string) $user->role,
            isOrgAdminBypass: false,
            branch: $branch
        ));

        session([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch->id,
        ]);
    }

    public function test_can_create_clinic_package_with_unique_name(): void
    {
        // Reception (staff) is blocked from administrative package creation (403)
        $this->setTenantContext($this->tenantA, $this->branchA, $this->staffA);
        $this->actingAs($this->staffA)
            ->postJson('/app/billing/packages', [
                'package_name' => 'Unauthorized Staff Package',
                'payment_type' => 'Installment',
                'discount_percent' => 10.00,
                'contract_amount' => 60000.00,
            ])
            ->assertStatus(403);

        // Authorized Clinic Administrator succeeds (201)
        $this->setTenantContext($this->tenantA, $this->branchA, $this->adminA);

        $response = $this->actingAs($this->adminA)
            ->postJson('/app/billing/packages', [
                'package_name' => 'Orthodontic Braces Comprehensive',
                'payment_type' => 'Installment',
                'discount_percent' => 10.00,
                'contract_amount' => 60000.00,
            ]);

        $response->assertStatus(201);
        $response->assertJsonPath('package.package_name', 'Orthodontic Braces Comprehensive');
        $response->assertJsonPath('package.contract_amount', '60000.00');
        $response->assertJsonPath('package.status', 'ACTIVE');

        $this->setTenantContext($this->tenantA, $this->branchA, $this->staffA);
        $this->assertDatabaseHas('clinic_packages', [
            'tenant_id' => $this->tenantA->id,
            'package_name' => 'Orthodontic Braces Comprehensive',
            'contract_amount' => 60000.00,
        ]);
    }

    public function test_duplicate_package_name_in_same_tenant_is_rejected_case_insensitively(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->adminA);

        ClinicPackage::create([
            'tenant_id' => $this->tenantA->id,
            'package_name' => 'Ceramic Veneers 6-Unit',
            'payment_type' => 'Full Payment',
            'discount_percent' => 5.00,
            'contract_amount' => 75000.00,
            'status' => 'ACTIVE',
            'created_by' => $this->adminA->id,
        ]);

        $response = $this->actingAs($this->adminA)
            ->postJson('/app/billing/packages', [
                'package_name' => 'ceramic veneers 6-unit',
                'payment_type' => 'Full Payment',
                'contract_amount' => 75000.00,
            ]);

        $response->assertStatus(422);
        $response->assertJsonValidationErrors(['package_name']);
    }

    public function test_different_tenants_can_use_same_package_name(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->adminA);
        $this->actingAs($this->adminA)
            ->postJson('/app/billing/packages', [
                'package_name' => 'Standard Cleaning Package',
                'payment_type' => 'Full Payment',
                'contract_amount' => 3000.00,
            ])
            ->assertStatus(201);

        // Doctor without billing.write is rejected with 403 (SEC-FIN-01 / S6-P0-01)
        $this->setTenantContext($this->tenantB, $this->branchB, $this->dentistB);
        $this->actingAs($this->dentistB)
            ->postJson('/app/billing/packages', [
                'package_name' => 'Standard Cleaning Package',
                'payment_type' => 'Full Payment',
                'contract_amount' => 3500.00,
            ])
            ->assertStatus(403);

        // Tenant B Clinic Administrator can create same package name in Tenant B
        $this->setTenantContext($this->tenantB, $this->branchB, $this->adminB);
        $this->actingAs($this->adminB)
            ->postJson('/app/billing/packages', [
                'package_name' => 'Standard Cleaning Package',
                'payment_type' => 'Full Payment',
                'contract_amount' => 3500.00,
            ])
            ->assertStatus(201);

        $this->assertDatabaseCount('clinic_packages', 2);
    }

    public function test_can_enroll_patient_into_active_package_with_amortization_calculation(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->staffA);

        $package = ClinicPackage::create([
            'tenant_id' => $this->tenantA->id,
            'package_name' => 'Ortho Metal Braces',
            'payment_type' => 'Installment',
            'discount_percent' => 10.00, // 10% of 50,000 = 5,000 discount
            'contract_amount' => 50000.00,
            'status' => 'ACTIVE',
            'created_by' => $this->staffA->id,
        ]);

        $response = $this->actingAs($this->staffA)
            ->postJson("/app/patients/{$this->patientA->id}/packages/enroll", [
                'package_id' => $package->id,
                'notes' => 'Patient agreed to 12-month installment schedule.',
            ]);

        $response->assertStatus(201);
        $response->assertJsonPath('patient_package.total_payable', '45000.00');
        $response->assertJsonPath('patient_package.remaining_balance', '45000.00');
        $response->assertJsonPath('patient_package.discount_amount', '5000.00');
        $response->assertJsonPath('patient_package.status', 'ACTIVE');

        $this->setTenantContext($this->tenantA, $this->branchA, $this->staffA);
        $this->assertDatabaseHas('patient_packages', [
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $this->patientA->id,
            'package_id' => $package->id,
            'total_payable' => 45000.00,
            'remaining_balance' => 45000.00,
            'status' => 'ACTIVE',
        ]);
    }

    public function test_enrolling_into_new_package_cancels_previous_active_package(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->staffA);

        $pkg1 = ClinicPackage::create([
            'tenant_id' => $this->tenantA->id,
            'package_name' => 'Package A',
            'payment_type' => 'Installment',
            'contract_amount' => 20000.00,
            'status' => 'ACTIVE',
            'created_by' => $this->staffA->id,
        ]);

        $pkg2 = ClinicPackage::create([
            'tenant_id' => $this->tenantA->id,
            'package_name' => 'Package B',
            'payment_type' => 'Installment',
            'contract_amount' => 30000.00,
            'status' => 'ACTIVE',
            'created_by' => $this->staffA->id,
        ]);

        // Enroll in Package 1
        $this->actingAs($this->staffA)
            ->postJson("/app/patients/{$this->patientA->id}/packages/enroll", [
                'package_id' => $pkg1->id,
            ])
            ->assertStatus(201);

        // Attempting to enroll in Package 2 without explicit replacement flag must fail (prevent silent cancellation)
        $this->actingAs($this->staffA)
            ->postJson("/app/patients/{$this->patientA->id}/packages/enroll", [
                'package_id' => $pkg2->id,
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['package_id']);

        // Explicitly authorizing replacement supersedes previous active package with audit trail
        $this->actingAs($this->staffA)
            ->postJson("/app/patients/{$this->patientA->id}/packages/enroll", [
                'package_id' => $pkg2->id,
                'replace_active' => true,
                'replacement_reason' => 'Patient upgraded plan to Package B',
            ])
            ->assertStatus(201);

        $this->setTenantContext($this->tenantA, $this->branchA, $this->staffA);

        $this->assertDatabaseHas('patient_packages', [
            'tenant_id' => $this->tenantA->id,
            'package_id' => $pkg1->id,
            'status' => 'CANCELLED',
        ]);

        $this->assertDatabaseHas('patient_packages', [
            'tenant_id' => $this->tenantA->id,
            'package_id' => $pkg2->id,
            'status' => 'ACTIVE',
        ]);
    }

    public function test_cannot_enroll_in_archived_package(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->staffA);

        $package = ClinicPackage::create([
            'tenant_id' => $this->tenantA->id,
            'package_name' => 'Retired Ortho Package',
            'payment_type' => 'Installment',
            'contract_amount' => 40000.00,
            'status' => 'ARCHIVED',
            'created_by' => $this->staffA->id,
        ]);

        $response = $this->actingAs($this->staffA)
            ->postJson("/app/patients/{$this->patientA->id}/packages/enroll", [
                'package_id' => $package->id,
            ]);

        $response->assertStatus(422);
        $response->assertJsonValidationErrors(['package_id']);
    }

    public function test_manual_page_119_edit_lock_rule_prevents_contract_modification_when_enrolled(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->staffA);

        $package = ClinicPackage::create([
            'tenant_id' => $this->tenantA->id,
            'package_name' => 'Invisalign Gold',
            'payment_type' => 'Installment',
            'discount_percent' => 0.00,
            'contract_amount' => 120000.00,
            'status' => 'ACTIVE',
            'created_by' => $this->staffA->id,
        ]);

        // 1. Before enrollment: modifying contract amount succeeds for Clinic Admin
        $this->setTenantContext($this->tenantA, $this->branchA, $this->adminA);
        $this->actingAs($this->adminA)
            ->putJson("/app/billing/packages/{$package->id}", [
                'package_name' => 'Invisalign Gold Elite',
                'payment_type' => 'Installment',
                'discount_percent' => 5.00,
                'contract_amount' => 125000.00,
            ])
            ->assertStatus(200);

        // 2. Enroll patient
        $this->actingAs($this->staffA)
            ->postJson("/app/patients/{$this->patientA->id}/packages/enroll", [
                'package_id' => $package->id,
            ])
            ->assertStatus(201);

        // 3. After enrollment: Page 119 Edit-Lock Rule triggers!
        // Modifying contract_amount must fail with 422
        $this->setTenantContext($this->tenantA, $this->branchA, $this->adminA);
        $response = $this->actingAs($this->adminA)
            ->putJson("/app/billing/packages/{$package->id}", [
                'package_name' => 'Invisalign Gold Elite',
                'payment_type' => 'Installment',
                'discount_percent' => 5.00,
                'contract_amount' => 130000.00,
            ]);

        $response->assertStatus(422);
        $response->assertJsonValidationErrors(['package_id']);
        $this->assertStringContainsString('already been applied', $response->json('errors.package_id.0'));
    }

    public function test_record_package_payment_updates_balance_and_creates_invoice_and_transaction(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->staffA);

        $package = ClinicPackage::create([
            'tenant_id' => $this->tenantA->id,
            'package_name' => 'Veneers 4-Pack',
            'payment_type' => 'Installment',
            'contract_amount' => 40000.00,
            'status' => 'ACTIVE',
            'created_by' => $this->staffA->id,
        ]);

        $enrollRes = $this->actingAs($this->staffA)
            ->postJson("/app/patients/{$this->patientA->id}/packages/enroll", [
                'package_id' => $package->id,
            ]);

        $patientPackageId = $enrollRes->json('patient_package.id');

        // Record 1st installment (Downpayment of 10,000 via GCash)
        $payRes = $this->actingAs($this->staffA)
            ->postJson("/app/patients/packages/{$patientPackageId}/payments", [
                'amount' => 10000.00,
                'remarks' => 'Downpayment',
                'payment_method' => 'gcash',
            ]);

        $payRes->assertStatus(201);
        $payRes->assertJsonPath('payment.amount_paid', '10000.00');
        $payRes->assertJsonPath('payment.previous_balance', '40000.00');
        $payRes->assertJsonPath('payment.new_balance', '30000.00');
        $payRes->assertJsonPath('patient_package.remaining_balance', '30000.00');
        $payRes->assertJsonPath('patient_package.amount_paid', '10000.00');
        $payRes->assertJsonPath('patient_package.status', 'ACTIVE');

        $this->setTenantContext($this->tenantA, $this->branchA, $this->staffA);

        // Assert Invoice created with INV-YYYYMMDD-XXXX
        $invoice = Invoice::where('tenant_id', $this->tenantA->id)->first();
        $this->assertNotNull($invoice);
        $this->assertMatchesRegularExpression('/^INV-\d{8}-\d{4}$/', $invoice->invoice_number);
        $this->assertEquals(10000.00, (float)$invoice->total_amount);
        $this->assertEquals('finalized', $invoice->invoice_status);
        $this->assertEquals('paid', $invoice->payment_status);

        // Assert PaymentTransaction created with PAY-YYYYMMDD-XXXX
        $transaction = PaymentTransaction::where('tenant_id', $this->tenantA->id)->first();
        $this->assertNotNull($transaction);
        $this->assertMatchesRegularExpression('/^PAY-\d{8}-\d{4}$/', $transaction->payment_number);
        $this->assertEquals('gcash', $transaction->payment_method);
        $this->assertEquals(10000.00, (float)$transaction->amount);
    }

    public function test_package_payment_cannot_exceed_remaining_balance(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->staffA);

        $package = ClinicPackage::create([
            'tenant_id' => $this->tenantA->id,
            'package_name' => 'Whitening Duo',
            'payment_type' => 'Installment',
            'contract_amount' => 15000.00,
            'status' => 'ACTIVE',
            'created_by' => $this->staffA->id,
        ]);

        $enrollRes = $this->actingAs($this->staffA)
            ->postJson("/app/patients/{$this->patientA->id}/packages/enroll", [
                'package_id' => $package->id,
            ]);

        $patientPackageId = $enrollRes->json('patient_package.id');

        // Attempting to pay 20,000 on a 15,000 package must fail
        $response = $this->actingAs($this->staffA)
            ->postJson("/app/patients/packages/{$patientPackageId}/payments", [
                'amount' => 20000.00,
                'remarks' => 'Excess payment',
            ]);

        $response->assertStatus(422);
        $response->assertJsonValidationErrors(['amount']);
    }

    public function test_paying_full_balance_marks_patient_package_as_completed(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->staffA);

        $package = ClinicPackage::create([
            'tenant_id' => $this->tenantA->id,
            'package_name' => 'Express Package',
            'payment_type' => 'Full Payment',
            'contract_amount' => 8000.00,
            'status' => 'ACTIVE',
            'created_by' => $this->staffA->id,
        ]);

        $enrollRes = $this->actingAs($this->staffA)
            ->postJson("/app/patients/{$this->patientA->id}/packages/enroll", [
                'package_id' => $package->id,
            ]);

        $patientPackageId = $enrollRes->json('patient_package.id');

        // Pay full 8,000
        $payRes = $this->actingAs($this->staffA)
            ->postJson("/app/patients/packages/{$patientPackageId}/payments", [
                'amount' => 8000.00,
                'remarks' => 'Full payment',
                'payment_method' => 'cash',
            ]);

        $payRes->assertStatus(201);
        $payRes->assertJsonPath('patient_package.remaining_balance', '0.00');
        $payRes->assertJsonPath('patient_package.status', 'COMPLETED');

        $this->setTenantContext($this->tenantA, $this->branchA, $this->staffA);
        $patientPackage = PatientPackage::find($patientPackageId);
        $this->assertEquals('COMPLETED', $patientPackage->status);
        $this->assertNotNull($patientPackage->completed_at);
    }

    public function test_tenant_isolation_fails_closed_on_packages_and_enrollments(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->staffA);

        $packageA = ClinicPackage::create([
            'tenant_id' => $this->tenantA->id,
            'package_name' => 'Secret Tenant A Package',
            'payment_type' => 'Installment',
            'contract_amount' => 50000.00,
            'status' => 'ACTIVE',
            'created_by' => $this->staffA->id,
        ]);

        // Tenant B doctor without billing.write is blocked with 403 (SEC-FIN-01 / S6-P0-05)
        $this->setTenantContext($this->tenantB, $this->branchB, $this->dentistB);

        $this->actingAs($this->dentistB)
            ->putJson("/app/billing/packages/{$packageA->id}", [
                'package_name' => 'Hacked Package Name',
                'payment_type' => 'Installment',
                'contract_amount' => 1000.00,
            ])
            ->assertStatus(403);

        $this->actingAs($this->dentistB)
            ->postJson("/app/patients/{$this->patientA->id}/packages/enroll", [
                'package_id' => $packageA->id,
            ])
            ->assertStatus(403);

        // Tenant B receptionist is blocked from package management with 403, and Tenant B admin fails closed with 404 across tenant boundaries
        $this->setTenantContext($this->tenantB, $this->branchB, $this->staffB);
        $this->actingAs($this->staffB)
            ->putJson("/app/billing/packages/{$packageA->id}", [
                'package_name' => 'Hacked Package Name',
                'payment_type' => 'Installment',
                'contract_amount' => 1000.00,
            ])
            ->assertStatus(403);

        $this->setTenantContext($this->tenantB, $this->branchB, $this->adminB);
        $this->actingAs($this->adminB)
            ->putJson("/app/billing/packages/{$packageA->id}", [
                'package_name' => 'Hacked Package Name',
                'payment_type' => 'Installment',
                'contract_amount' => 1000.00,
            ])
            ->assertStatus(404);

        $this->setTenantContext($this->tenantB, $this->branchB, $this->staffB);

        $this->actingAs($this->staffB)
            ->postJson("/app/patients/{$this->patientA->id}/packages/enroll", [
                'package_id' => $packageA->id,
            ])
            ->assertStatus(404);
    }
}

