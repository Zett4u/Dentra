<?php

namespace Tests\Feature\Billing;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicPackage;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\PackagePayment;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientPackage;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\SecurityAuditLog;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class Slice5PackagesAndBillingParityTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenantA;
    private Tenant $tenantB;
    private Tenant $tenantC;
    private Branch $branchA;
    private Branch $branchB;
    private Branch $branchC;
    private User $adminA;
    private User $staffA;
    private User $doctorA;
    private User $adminB;
    private User $adminC;
    private Patient $patientA;
    private PatientCryptoService $cryptoService;

    protected function setUp(): void
    {
        parent::setUp();

        MockSubscriptionProvider::clearOverrides();
        $this->cryptoService = app(PatientCryptoService::class);

        // 1. Setup Tenant A (Active Pro Clinic)
        $this->tenantA = Tenant::create([
            'name' => 'SmileCare Dental Makati A',
            'slug' => 'smilecare-makati-a-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchA = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Makati Central Branch',
            'slug' => 'makati-central-' . uniqid(),
            'status' => 'active',
            'is_main' => true,
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenantA->id,
            'plan_code' => 'clinic-pro',
            'status' => 'active',
            'effective_from' => now()->subDays(10),
            'expires_at' => now()->addDays(20),
            'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations']
        ]);

        $this->adminA = User::create([
            'first_name' => 'Admin',
            'last_name' => 'Makati',
            'email' => 'admin.makati.' . uniqid() . '@smilecare.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);

        $this->staffA = User::create([
            'first_name' => 'Receptionist',
            'last_name' => 'Staff',
            'email' => 'staff.makati.' . uniqid() . '@smilecare.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);

        $this->doctorA = User::create([
            'first_name' => 'Dr. Maria',
            'last_name' => 'Santos',
            'email' => 'dr.santos.' . uniqid() . '@smilecare.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->adminA->id,
            'role' => 'admin',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->doctorA->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'user_id' => $this->adminA->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'user_id' => $this->staffA->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'user_id' => $this->doctorA->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        // Patient for Tenant A
        $this->patientA = Patient::create([
            'tenant_id' => $this->tenantA->id,
            'primary_branch_id' => $this->branchA->id,
            'chart_number' => 'PT-2026-000501',
            'first_name' => 'Antonio',
            'last_name' => 'Luna',
            'dob' => '1988-10-29',
            'gender' => 'male',
            'status' => 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'assigned_at' => now(),
        ]);

        // 2. Setup Tenant B (Expired Clinic B - Read-Only)
        $this->tenantB = Tenant::create([
            'name' => 'Expired Clinic B',
            'slug' => 'expired-clinic-b-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Branch B',
            'slug' => 'branch-b-' . uniqid(),
            'status' => 'active',
            'is_main' => true,
        ]);

        $this->adminB = User::create([
            'first_name' => 'Admin',
            'last_name' => 'ClinicB',
            'email' => 'admin.b.' . uniqid() . '@clinicb.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->adminB->id,
            'role' => 'admin',
            'status' => 'active',
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'user_id' => $this->adminB->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        // Mock subscription resolver so Tenant B is expired / read-only
        MockSubscriptionProvider::setMockOverride(
            $this->tenantB->id,
            new TenantEffectiveAccess(
                SubscriptionState::EXPIRED,
                'clinic-pro',
                ['billing' => true, 'clinic_billing' => true, 'clinical_records.read' => true]
            )
        );

        // 3. Setup Tenant C (Starter Clinic C - Gated Pro billing features)
        $this->tenantC = Tenant::create([
            'name' => 'Starter Clinic C',
            'slug' => 'starter-clinic-c-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchC = Branch::create([
            'tenant_id' => $this->tenantC->id,
            'name' => 'Branch C',
            'slug' => 'branch-c-' . uniqid(),
            'status' => 'active',
            'is_main' => true,
        ]);

        $this->adminC = User::create([
            'first_name' => 'Admin',
            'last_name' => 'ClinicC',
            'email' => 'admin.c.' . uniqid() . '@starter.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantC->id,
            'user_id' => $this->adminC->id,
            'role' => 'admin',
            'status' => 'active',
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantC->id,
            'branch_id' => $this->branchC->id,
            'user_id' => $this->adminC->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        // Mock subscription resolver for Starter Clinic C
        MockSubscriptionProvider::setMockOverride(
            $this->tenantC->id,
            new TenantEffectiveAccess(
                SubscriptionState::ACTIVE,
                'clinic-starter',
                ['patient_management' => true, 'appointments' => true]
            )
        );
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

    private function setTenantAContext(?User $user = null): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $user ?? $this->adminA);
    }

    private function setTenantBContext(?User $user = null): void
    {
        $this->setTenantContext($this->tenantB, $this->branchB, $user ?? $this->adminB);
    }

    private function setTenantCContext(?User $user = null): void
    {
        $this->setTenantContext($this->tenantC, $this->branchC, $user ?? $this->adminC);
    }

    /**
     * Test 1: Admin can create, edit, and archive clinic packages with creator and unique case-insensitive name.
     */
    public function test_admin_can_create_edit_and_archive_clinic_package_with_creator_and_unique_name(): void
    {
        $this->setTenantAContext();

        // 1. Create Package
        $response = $this->actingAs($this->adminA)->postJson('/app/billing/packages', [
            'package_name' => 'Orthodontic Fixed Appliance Program',
            'payment_type' => 'Installment',
            'discount_percent' => 10,
            'contract_amount' => 50000.00,
        ]);

        $response->assertStatus(201);
        $packageId = $response->json('package.id');

        $this->assertDatabaseHas('clinic_packages', [
            'id' => $packageId,
            'tenant_id' => $this->tenantA->id,
            'package_name' => 'Orthodontic Fixed Appliance Program',
            'payment_type' => 'Installment',
            'contract_amount' => 50000.00,
            'discount_percent' => 10.00,
            'status' => 'ACTIVE',
            'created_by' => $this->adminA->id,
        ]);

        // 2. Reject duplicate name case-insensitively
        $dupResponse = $this->actingAs($this->adminA)->postJson('/app/billing/packages', [
            'package_name' => '  orthodontic fixed appliance program  ',
            'payment_type' => 'Full Payment',
            'contract_amount' => 45000.00,
        ]);
        $dupResponse->assertStatus(422);
        $dupResponse->assertJsonValidationErrors(['package_name']);

        // 3. Edit Package before enrollment (permitted)
        $editResponse = $this->actingAs($this->adminA)->putJson("/app/billing/packages/{$packageId}", [
            'package_name' => 'Orthodontic Fixed Appliance Program - Premium',
            'payment_type' => 'Installment',
            'discount_percent' => 15,
            'contract_amount' => 55000.00,
        ]);
        $editResponse->assertStatus(200);

        $this->assertDatabaseHas('clinic_packages', [
            'id' => $packageId,
            'package_name' => 'Orthodontic Fixed Appliance Program - Premium',
            'contract_amount' => 55000.00,
            'discount_percent' => 15.00,
        ]);

        // 4. Archive Package
        $archiveResponse = $this->actingAs($this->adminA)->postJson("/app/billing/packages/{$packageId}/archive");
        $archiveResponse->assertStatus(200);

        $this->assertDatabaseHas('clinic_packages', [
            'id' => $packageId,
            'status' => 'ARCHIVED',
        ]);
    }

    /**
     * Test 2: Package contractual edit-lock invariant (applied_cannot_edit) locks contract terms once enrolled.
     */
    public function test_package_applied_cannot_edit_invariant_locks_contract_terms_when_enrolled(): void
    {
        $this->setTenantAContext();

        $package = ClinicPackage::create([
            'tenant_id' => $this->tenantA->id,
            'package_name' => 'Invisalign Clear Aligners Gold',
            'payment_type' => 'Installment',
            'discount_percent' => 5.00,
            'contract_amount' => 80000.00,
            'status' => 'ACTIVE',
            'created_by' => $this->adminA->id,
        ]);

        // Enroll patient A into this package
        $enrollResponse = $this->actingAs($this->staffA)->postJson("/app/patients/{$this->patientA->id}/packages/enroll", [
            'package_id' => $package->id,
            'notes' => '12-month installment plan',
        ]);
        $enrollResponse->assertStatus(201);

        // Attempt to modify contractual terms (contract_amount, discount_percent, or payment_type)
        $modResponse = $this->actingAs($this->adminA)->putJson("/app/billing/packages/{$package->id}", [
            'package_name' => 'Invisalign Clear Aligners Gold',
            'payment_type' => 'Full Payment', // changed!
            'discount_percent' => 10.00,      // changed!
            'contract_amount' => 90000.00,    // changed!
        ]);

        $modResponse->assertStatus(422);
        $modResponse->assertJsonValidationErrors(['package_id']);
        $this->assertStringContainsString(
            'already been applied to one or more patients',
            $modResponse->json('errors.package_id.0')
        );

        // Renaming package without touching contract terms is permitted
        $renameResponse = $this->actingAs($this->adminA)->putJson("/app/billing/packages/{$package->id}", [
            'package_name' => 'Invisalign Clear Aligners Gold - Renamed Label',
            'payment_type' => 'Installment',
            'discount_percent' => 5.00,
            'contract_amount' => 80000.00,
        ]);
        $renameResponse->assertStatus(200);

        $this->assertDatabaseHas('clinic_packages', [
            'id' => $package->id,
            'package_name' => 'Invisalign Clear Aligners Gold - Renamed Label',
        ]);
    }

    /**
     * Test 3: Patient package enrollment snapshots contract amount and discount independently.
     */
    public function test_patient_package_enrollment_snapshots_contract_price_independently(): void
    {
        $this->setTenantAContext();

        $package = ClinicPackage::create([
            'tenant_id' => $this->tenantA->id,
            'package_name' => 'Orthodontic Ceramic Braces',
            'payment_type' => 'Installment',
            'discount_percent' => 10.00,
            'contract_amount' => 60000.00,
            'status' => 'ACTIVE',
            'created_by' => $this->adminA->id,
        ]);

        // Enroll Patient A
        $response = $this->actingAs($this->staffA)->postJson("/app/patients/{$this->patientA->id}/packages/enroll", [
            'package_id' => $package->id,
            'notes' => 'Contract signed 2026-11-09',
        ]);

        $response->assertStatus(201);
        $patientPackageId = $response->json('patient_package.id');

        $this->assertDatabaseHas('patient_packages', [
            'id' => $patientPackageId,
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $this->patientA->id,
            'package_id' => $package->id,
            'contract_amount' => 60000.00,
            'discount_percent' => 10.00,
            'discount_amount' => 6000.00,
            'total_payable' => 54000.00,
            'amount_paid' => 0.00,
            'remaining_balance' => 54000.00,
            'status' => 'ACTIVE',
            'enrolled_by_user_id' => $this->staffA->id,
        ]);

        // Even if catalog package is modified later, patient's contract stays at ₱54,000
        $patientPackage = PatientPackage::withoutGlobalScopes()->find($patientPackageId);
        $this->assertEquals(54000.00, (float) $patientPackage->total_payable);
        $this->assertEquals(54000.00, (float) $patientPackage->remaining_balance);
    }

    /**
     * Test 4: Package installment payments update balances, generate sequential formal invoices & audit transactions.
     */
    public function test_package_installment_payments_update_balances_and_generate_invoices(): void
    {
        $this->setTenantAContext();

        $package = ClinicPackage::create([
            'tenant_id' => $this->tenantA->id,
            'package_name' => 'Comprehensive Ortho Care',
            'payment_type' => 'Installment',
            'discount_percent' => 0.00,
            'contract_amount' => 45000.00,
            'status' => 'ACTIVE',
            'created_by' => $this->adminA->id,
        ]);

        $patientPackage = PatientPackage::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'package_id' => $package->id,
            'contract_amount' => 45000.00,
            'discount_percent' => 0.00,
            'discount_amount' => 0.00,
            'total_payable' => 45000.00,
            'amount_paid' => 0.00,
            'remaining_balance' => 45000.00,
            'status' => 'ACTIVE',
            'enrolled_by_user_id' => $this->staffA->id,
            'enrolled_at' => now(),
        ]);

        // 1. Post 1st Installment: ₱15,000 (Downpayment)
        $payResponse1 = $this->actingAs($this->staffA)->postJson("/app/patients/packages/{$patientPackage->id}/payments", [
            'amount' => 15000.00,
            'remarks' => 'Downpayment',
            'payment_method' => 'cash',
        ]);

        $payResponse1->assertStatus(201);
        $payment1Id = $payResponse1->json('payment.id');
        $invoice1Id = $payResponse1->json('payment.invoice_id');

        // Check package running balance
        $patientPackage->refresh();
        $this->assertEquals(15000.00, (float) $patientPackage->amount_paid);
        $this->assertEquals(30000.00, (float) $patientPackage->remaining_balance);
        $this->assertEquals('ACTIVE', $patientPackage->status);

        // Check formal invoice generated
        $this->assertDatabaseHas('invoices', [
            'id' => $invoice1Id,
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $this->patientA->id,
            'invoice_status' => 'finalized',
            'payment_status' => 'paid',
            'total_amount' => 15000.00,
            'amount_paid' => 15000.00,
            'balance_due' => 0.00,
        ]);

        // Check invoice item has source_type = 'package'
        $this->assertDatabaseHas('invoice_items', [
            'tenant_id' => $this->tenantA->id,
            'invoice_id' => $invoice1Id,
            'source_type' => 'package',
            'source_id' => $patientPackage->id,
            'line_total' => 15000.00,
        ]);

        // Check payment transaction
        $this->assertDatabaseHas('payment_transactions', [
            'tenant_id' => $this->tenantA->id,
            'invoice_id' => $invoice1Id,
            'action' => 'payment',
            'amount' => 15000.00,
            'payment_method' => 'cash',
        ]);

        // 2. Reject payment exceeding remaining balance (e.g. ₱35,000 when balance is ₱30,000)
        $overpayResponse = $this->actingAs($this->staffA)->postJson("/app/patients/packages/{$patientPackage->id}/payments", [
            'amount' => 35000.00,
            'remarks' => 'Overpayment Attempt',
            'payment_method' => 'cash',
        ]);
        $overpayResponse->assertStatus(422);
        $overpayResponse->assertJsonValidationErrors(['amount']);

        // 3. Post 2nd Installment for full remaining balance: ₱30,000
        $payResponse2 = $this->actingAs($this->staffA)->postJson("/app/patients/packages/{$patientPackage->id}/payments", [
            'amount' => 30000.00,
            'remarks' => 'Final Settlement',
            'payment_method' => 'gcash',
        ]);
        $payResponse2->assertStatus(201);

        // Check package marked COMPLETED
        $patientPackage->refresh();
        $this->assertEquals(45000.00, (float) $patientPackage->amount_paid);
        $this->assertEquals(0.00, (float) $patientPackage->remaining_balance);
        $this->assertEquals('COMPLETED', $patientPackage->status);
        $this->assertNotNull($patientPackage->completed_at);
    }

    /**
     * Test 5: Expired subscription (Clinic B) read-only mode blocks package creation, enrollment, payments, and voiding.
     */
    public function test_expired_subscription_blocks_package_mutations_and_payments_with_read_only_mode(): void
    {
        $this->setTenantBContext();

        // 1. Package creation blocked with 403 READ_ONLY_MODE
        $createResponse = $this->actingAs($this->adminB)->postJson('/app/billing/packages', [
            'package_name' => 'Expired Clinic Package Attempt',
            'payment_type' => 'Installment',
            'contract_amount' => 20000.00,
        ]);
        $createResponse->assertStatus(403);
        $this->assertStringContainsStringIgnoringCase('read-only mode', $createResponse->json('message'));

        // Pre-create package and patient directly in DB for Tenant B
        $packageB = ClinicPackage::create([
            'tenant_id' => $this->tenantB->id,
            'package_name' => 'Historical Package B',
            'payment_type' => 'Installment',
            'discount_percent' => 0.00,
            'contract_amount' => 20000.00,
            'status' => 'ACTIVE',
            'created_by' => $this->adminB->id,
        ]);

        $patientB = Patient::create([
            'tenant_id' => $this->tenantB->id,
            'primary_branch_id' => $this->branchB->id,
            'chart_number' => 'PT-B-001',
            'first_name' => 'Bernardo',
            'last_name' => 'Carpio',
            'dob' => '1985-05-15',
            'gender' => 'male',
            'status' => 'active',
        ]);

        // 2. Package enrollment blocked with 403 READ_ONLY_MODE
        $enrollResponse = $this->actingAs($this->adminB)->postJson("/app/patients/{$patientB->id}/packages/enroll", [
            'package_id' => $packageB->id,
        ]);
        $enrollResponse->assertStatus(403);
        $this->assertStringContainsStringIgnoringCase('read-only mode', $enrollResponse->json('message'));

        // Pre-create patient package directly
        $patientPackageB = PatientPackage::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'patient_id' => $patientB->id,
            'package_id' => $packageB->id,
            'contract_amount' => 20000.00,
            'discount_percent' => 0.00,
            'discount_amount' => 0.00,
            'total_payable' => 20000.00,
            'amount_paid' => 5000.00,
            'remaining_balance' => 15000.00,
            'status' => 'ACTIVE',
            'enrolled_by_user_id' => $this->adminB->id,
            'enrolled_at' => now()->subMonth(),
        ]);

        // 3. Installment payment blocked with 403 READ_ONLY_MODE
        $payResponse = $this->actingAs($this->adminB)->postJson("/app/patients/packages/{$patientPackageB->id}/payments", [
            'amount' => 5000.00,
            'remarks' => 'Blocked Payment Attempt',
        ]);
        $payResponse->assertStatus(403);
        $this->assertStringContainsStringIgnoringCase('read-only mode', $payResponse->json('message'));

        // Pre-create invoice for Tenant B
        $invoiceB = Invoice::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'invoice_number' => 'INV-B-001',
            'patient_id' => $patientB->id,
            'invoice_status' => 'finalized',
            'payment_status' => 'paid',
            'subtotal' => 5000.00,
            'discount_amount' => 0.00,
            'tax_amount' => 0.00,
            'total_amount' => 5000.00,
            'amount_paid' => 5000.00,
            'balance_due' => 0.00,
            'created_by_user_id' => $this->adminB->id,
        ]);

        // 4. Voiding invoice blocked with 403 READ_ONLY_MODE
        $voidResponse = $this->actingAs($this->adminB)->postJson("/app/billing/invoices/{$invoiceB->id}/void", [
            'reason' => 'Void Attempt in Read-Only Mode',
        ]);
        $voidResponse->assertStatus(403);
        $this->assertStringContainsStringIgnoringCase('read-only mode', $voidResponse->json('message'));

        // Verify zero unauthorized mutations occurred
        $this->setTenantBContext();
        $this->assertEquals(0, PatientPackage::where('tenant_id', $this->tenantB->id)->where('package_id', $packageB->id)->count() - 1);
        $this->assertEquals(15000.00, (float) $patientPackageB->fresh()->remaining_balance);
        $this->assertEquals('finalized', $invoiceB->fresh()->invoice_status);
    }

    /**
     * Test 6: Starter plan (Clinic C) upgrade gating blocks billing hub and clinic packages.
     */
    public function test_starter_plan_blocks_billing_hub_and_packages_catalog(): void
    {
        $this->setTenantCContext();

        // 1. Billing Hub access blocked with 403 PLAN_UPGRADE_REQUIRED
        $billingResponse = $this->actingAs($this->adminC)->getJson('/app/billing');
        $billingResponse->assertStatus(403);
        $this->assertStringContainsString('PLAN_UPGRADE_REQUIRED', $billingResponse->json('message'));

        // 2. Packages Catalog access blocked with 403 PLAN_UPGRADE_REQUIRED
        $pkgResponse = $this->actingAs($this->adminC)->getJson('/app/billing/packages');
        $pkgResponse->assertStatus(403);
        $this->assertStringContainsString('PLAN_UPGRADE_REQUIRED', $pkgResponse->json('message'));

        // Pre-create patient for Tenant C
        $patientC = Patient::create([
            'tenant_id' => $this->tenantC->id,
            'primary_branch_id' => $this->branchC->id,
            'chart_number' => 'PT-C-001',
            'first_name' => 'Crisostomo',
            'last_name' => 'Ibarra',
            'dob' => '1992-08-20',
            'gender' => 'male',
            'status' => 'active',
        ]);

        // 3. Patient packages endpoint blocked with 403 PLAN_UPGRADE_REQUIRED
        $ptPkgResponse = $this->actingAs($this->adminC)->getJson("/app/patients/{$patientC->id}/packages");
        $ptPkgResponse->assertStatus(403);
        $this->assertStringContainsString('PLAN_UPGRADE_REQUIRED', $ptPkgResponse->json('message'));
    }

    /**
     * Test 7: Billing source filter segments Clinical vs Package invoices and CSV export contains authoritative records.
     */
    public function test_billing_source_filter_reconciliation_between_clinical_and_package_invoices(): void
    {
        $this->setTenantAContext();

        // 1. Create a Clinical Visit encounter and invoice
        $visit = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->doctorA->id,
            'treating_doctor_id' => $this->doctorA->id,
            'visit_date' => now()->toDateString(),
            'status' => 'completed',
            'visit_type' => 'consultation',
            'started_at' => now()->subHour(),
            'completed_at' => now(),
        ]);

        $clinicalInvoice = Invoice::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'invoice_number' => 'INV-CLN-001',
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->doctorA->id,
            'visit_id' => $visit->id,
            'invoice_status' => 'finalized',
            'payment_status' => 'unpaid',
            'subtotal' => 3500.00,
            'discount_amount' => 0.00,
            'tax_amount' => 0.00,
            'total_amount' => 3500.00,
            'amount_paid' => 0.00,
            'balance_due' => 3500.00,
            'created_by_user_id' => $this->doctorA->id,
        ]);

        InvoiceItem::create([
            'tenant_id' => $this->tenantA->id,
            'invoice_id' => $clinicalInvoice->id,
            'source_type' => 'service',
            'service_name_snapshot' => 'Composite Resin Restoration',
            'tooth_number_snapshot' => '16',
            'unit_price_snapshot' => 3500.00,
            'quantity' => 1,
            'discount_amount' => 0.00,
            'line_total' => 3500.00,
        ]);

        // 2. Create a Package Installment invoice
        $package = ClinicPackage::create([
            'tenant_id' => $this->tenantA->id,
            'package_name' => 'Clear Aligner Program',
            'payment_type' => 'Installment',
            'discount_percent' => 0.00,
            'contract_amount' => 50000.00,
            'status' => 'ACTIVE',
            'created_by' => $this->adminA->id,
        ]);

        $patientPackage = PatientPackage::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'package_id' => $package->id,
            'contract_amount' => 50000.00,
            'discount_percent' => 0.00,
            'discount_amount' => 0.00,
            'total_payable' => 50000.00,
            'amount_paid' => 10000.00,
            'remaining_balance' => 40000.00,
            'status' => 'ACTIVE',
            'enrolled_by_user_id' => $this->staffA->id,
            'enrolled_at' => now(),
        ]);

        $packageInvoice = Invoice::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'invoice_number' => 'INV-PKG-001',
            'patient_id' => $this->patientA->id,
            'visit_id' => null,
            'invoice_status' => 'finalized',
            'payment_status' => 'paid',
            'subtotal' => 10000.00,
            'discount_amount' => 0.00,
            'tax_amount' => 0.00,
            'total_amount' => 10000.00,
            'amount_paid' => 10000.00,
            'balance_due' => 0.00,
            'created_by_user_id' => $this->staffA->id,
        ]);

        InvoiceItem::create([
            'tenant_id' => $this->tenantA->id,
            'invoice_id' => $packageInvoice->id,
            'source_type' => 'package',
            'source_id' => $patientPackage->id,
            'service_name_snapshot' => 'Clear Aligner Installment 1',
            'unit_price_snapshot' => 10000.00,
            'quantity' => 1,
            'discount_amount' => 0.00,
            'line_total' => 10000.00,
        ]);

        // Query All: both invoices returned + GAP-04 enrolledPackages and packageSummary included
        $allRes = $this->actingAs($this->adminA)->getJson('/app/billing?source=all');
        $allRes->assertStatus(200);
        $allInvoices = collect($allRes->json('invoices'));
        $this->assertCount(2, $allInvoices);
        $this->assertEquals(1, $allRes->json('packageSummary.showing_count'));
        $this->assertEquals(40000.00, (float) $allRes->json('packageSummary.active_balance'));
        $this->assertEquals('Clear Aligner Program', $allRes->json('enrolledPackages.0.package_name'));

        // SEC-FIN-01: Standard doctor without billing.write cannot create clinic packages
        $this->setTenantAContext($this->doctorA);
        $this->actingAs($this->doctorA)->postJson('/app/billing/packages', [
            'package_name' => 'Unauthorized Doctor Package',
            'payment_type' => 'Installment',
            'contract_amount' => 25000.00,
        ])->assertStatus(403);
        $this->setTenantAContext($this->adminA);

        // Query Clinical Only
        $clnRes = $this->actingAs($this->adminA)->getJson('/app/billing?source=clinical');
        $clnRes->assertStatus(200);
        $clnInvoices = collect($clnRes->json('invoices'));
        $this->assertCount(1, $clnInvoices);
        $this->assertEquals('INV-CLN-001', $clnInvoices->first()['invoice_number']);
        $this->assertEquals('clinical', $clnInvoices->first()['source']);

        // Query Package Only
        $pkgRes = $this->actingAs($this->adminA)->getJson('/app/billing?source=package');
        $pkgRes->assertStatus(200);
        $pkgInvoices = collect($pkgRes->json('invoices'));
        $this->assertCount(1, $pkgInvoices);
        $this->assertEquals('INV-PKG-001', $pkgInvoices->first()['invoice_number']);
        $this->assertEquals('package', $pkgInvoices->first()['source']);

        // CSV Export Stream
        $csvRes = $this->actingAs($this->adminA)->get('/app/billing?export=csv');
        $csvRes->assertStatus(200);
        $csvRes->assertHeader('Content-Type', 'text/csv; charset=UTF-8');
        $csvContent = $csvRes->streamedContent();
        $this->assertStringContainsString('Invoice Number', $csvContent);
        $this->assertStringContainsString('Chart #', $csvContent);
        $this->assertStringContainsString('Source', $csvContent);
        $this->assertStringContainsString('INV-CLN-001', $csvContent);
        $this->assertStringContainsString('INV-PKG-001', $csvContent);
        $this->assertStringContainsString('CLINICAL', $csvContent);
        $this->assertStringContainsString('PACKAGE', $csvContent);
    }

    /**
     * Test 8: Admin-only invoice voiding reconciles linked package payments and patient package balances with audit log.
     */
    public function test_admin_only_invoice_void_reconciles_package_payment_and_balances_with_audit_trail(): void
    {
        $this->setTenantAContext();

        $package = ClinicPackage::create([
            'tenant_id' => $this->tenantA->id,
            'package_name' => 'Orthodontic Amortization Scheme',
            'payment_type' => 'Installment',
            'discount_percent' => 0.00,
            'contract_amount' => 30000.00,
            'status' => 'ACTIVE',
            'created_by' => $this->adminA->id,
        ]);

        $patientPackage = PatientPackage::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'package_id' => $package->id,
            'contract_amount' => 30000.00,
            'discount_percent' => 0.00,
            'discount_amount' => 0.00,
            'total_payable' => 30000.00,
            'amount_paid' => 0.00,
            'remaining_balance' => 30000.00,
            'status' => 'ACTIVE',
            'enrolled_by_user_id' => $this->staffA->id,
            'enrolled_at' => now(),
        ]);

        // Staff records payment of ₱10,000
        $payRes = $this->actingAs($this->staffA)->postJson("/app/patients/packages/{$patientPackage->id}/payments", [
            'amount' => 10000.00,
            'remarks' => '1st Installment',
            'payment_method' => 'cash',
        ]);
        $payRes->assertStatus(201);
        $invoiceId = $payRes->json('payment.invoice_id');
        $packagePaymentId = $payRes->json('payment.id');

        $patientPackage->refresh();
        $this->assertEquals(10000.00, (float) $patientPackage->amount_paid);
        $this->assertEquals(20000.00, (float) $patientPackage->remaining_balance);

        // 1. Unauthorized user without billing.void_invoice fails with 403
        $unauthRes = $this->actingAs(User::create([
            'first_name' => 'Guest',
            'last_name' => 'Patient',
            'email' => 'guest.' . uniqid() . '@smilecare.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'patient',
            'status' => 'active',
        ]))->postJson("/app/billing/invoices/{$invoiceId}/void", [
            'reason' => 'Accidental double entry by front desk',
        ]);
        $unauthRes->assertStatus(403);

        // 2. Admin voids invoice with explicit justification
        $adminVoidRes = $this->actingAs($this->adminA)->postJson("/app/billing/invoices/{$invoiceId}/void", [
            'reason' => 'Client payment reversed: Check deposit bounced',
            'action_type' => 'refund',
        ]);
        $adminVoidRes->assertStatus(200);

        // Check Invoice status is void
        $this->assertDatabaseHas('invoices', [
            'id' => $invoiceId,
            'invoice_status' => 'void',
            'payment_status' => 'void',
            'balance_due' => 0.00,
        ]);

        // Check PaymentTransaction audit entry
        $this->assertDatabaseHas('payment_transactions', [
            'invoice_id' => $invoiceId,
            'action' => 'refund',
            'amount' => 10000.00,
            'new_payment_status' => 'void',
            'recorded_by_user_id' => $this->adminA->id,
            'reason' => 'Client payment reversed: Check deposit bounced',
        ]);

        // Check linked PackagePayment is voided
        $this->assertDatabaseHas('package_payments', [
            'id' => $packagePaymentId,
            'status' => 'voided',
            'voided_by_user_id' => $this->adminA->id,
            'void_reason' => 'Client payment reversed: Check deposit bounced',
        ]);

        // Check PatientPackage remaining balance restored from ₱20,000 back to ₱30,000!
        $patientPackage->refresh();
        $this->assertEquals(0.00, (float) $patientPackage->amount_paid);
        $this->assertEquals(30000.00, (float) $patientPackage->remaining_balance);
        $this->assertEquals('ACTIVE', $patientPackage->status);

        // Check SecurityAuditEvent recorded
        $this->assertDatabaseHas('security_audit_events', [
            'tenant_id' => $this->tenantA->id,
            'actor_id' => $this->adminA->id,
            'action' => 'billing.invoice.refund',
            'resource_type' => 'invoice',
            'resource_id' => $invoiceId,
        ]);

        // 3. Attempting to void already voided invoice returns 422
        $reVoidRes = $this->actingAs($this->adminA)->postJson("/app/billing/invoices/{$invoiceId}/void", [
            'reason' => 'Duplicate void attempt',
        ]);
        $reVoidRes->assertStatus(422);
    }

    public function test_p3_package_payment_enforces_idempotency_key_and_archived_patient_cannot_enroll(): void
    {
        $pkg = ClinicPackage::create([
            'tenant_id' => $this->tenantA->id,
            'package_name' => 'Braces Ortho P3',
            'contract_amount' => 15000.00,
            'status' => 'ACTIVE',
        ]);

        $patientPkg = PatientPackage::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'package_id' => $pkg->id,
            'contract_amount' => 15000.00,
            'total_payable' => 15000.00,
            'discount_amount' => 0.00,
            'remaining_balance' => 15000.00,
            'amount_paid' => 0.00,
            'status' => 'ACTIVE',
            'enrolled_at' => now(),
            'enrolled_by_user_id' => $this->staffA->id,
        ]);

        $this->actingAs($this->staffA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA->id)
            ->postJson("/app/patients/packages/{$patientPkg->id}/payments", [
                'amount' => 3000.00,
                'remarks' => 'First installment',
                'payment_method' => 'cash',
                'idempotency_key' => 'p3-pkg-idem-1',
            ])
            ->assertStatus(201);

        // Retrying with different amount under same idempotency key is rejected (even with whitespace padding)
        $this->actingAs($this->staffA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA->id)
            ->postJson("/app/patients/packages/{$patientPkg->id}/payments", [
                'amount' => 2000.00,
                'remarks' => 'Duplicate retry',
                'payment_method' => 'cash',
                'idempotency_key' => ' p3-pkg-idem-1 ',
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['idempotency_key']);

        // Voiding a visit-linked package-only invoice must NOT reset clinical VisitTreatmentLedger paid_amount
        $visit = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->doctorA->id,
            'treating_doctor_id' => $this->doctorA->id,
            'status' => 'completed',
            'total_billed' => 1200.00,
            'total_paid' => 1200.00,
            'balance_due' => 0.00,
            'started_at' => now(),
            'completed_at' => now(),
        ]);
        $ledgerRow = \App\Models\VisitTreatmentLedger::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'visit_id' => $visit->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->doctorA->id,
            'ledger_date' => now()->toDateString(),
            'finding' => 'Cleaning',
            'fee' => 1200.00,
            'discount_amount' => 0.00,
            'paid_amount' => 1200.00,
            'status' => 'completed',
            'is_deleted' => false,
        ]);
        $visitLinkedPkgRes = $this->actingAs($this->staffA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA->id)
            ->postJson("/app/patients/packages/{$patientPkg->id}/payments", [
                'amount' => 1500.00,
                'remarks' => 'Installment during visit',
                'payment_method' => 'cash',
                'visit_id' => $visit->id,
                'idempotency_key' => 'p3-pkg-idem-visit-1',
            ])
            ->assertStatus(201);
        $pkgInvId = $visitLinkedPkgRes->json('payment.invoice_id');
        $this->actingAs($this->adminA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA->id)
            ->postJson("/app/billing/invoices/{$pkgInvId}/void", ['reason' => 'Package refund only'])
            ->assertOk();
        $this->assertEquals(1200.00, (float) $ledgerRow->fresh()->paid_amount);
        $this->assertEquals(1200.00, (float) $visit->fresh()->total_paid);

        // Archived patient cannot enroll in a package
        $this->patientA->update(['status' => 'archived']);
        $this->actingAs($this->staffA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA->id)
            ->postJson("/app/patients/{$this->patientA->id}/packages/enroll", [
                'package_id' => $pkg->id,
            ])
            ->assertStatus(422);
    }

    public function test_billing_hub_exposes_package_balance_and_gates_subscription_details_to_owner_and_admin(): void
    {
        $pkg = ClinicPackage::create([
            'tenant_id' => $this->tenantA->id,
            'package_name' => 'Braces Standard',
            'contract_amount' => 60000.00,
            'discount_percent' => 0,
            'payment_type' => 'Installment',
            'status' => 'active',
        ]);

        PatientPackage::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'package_id' => $pkg->id,
            'enrolled_by_user_id' => $this->adminA->id,
            'contract_amount' => 60000.00,
            'discount_percent' => 0,
            'discount_amount' => 0,
            'total_payable' => 60000.00,
            'amount_paid' => 15000.00,
            'remaining_balance' => 45000.00,
            'status' => 'ACTIVE',
            'enrolled_at' => now(),
        ]);

        $adminRes = $this->actingAs($this->adminA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA->id)
            ->getJson('/app/billing')
            ->assertOk()
            ->assertJsonPath('packageSummary.showing_count', 1)
            ->assertJsonPath('subscriptionDetails.plan_code', 'clinic-pro')
            ->assertJsonPath('subscriptionDetails.status', 'active');

        $this->assertEquals(45000.00, (float) $adminRes->json('packageSummary.active_balance'));
        $this->assertNotNull($adminRes->json('subscriptionDetails.effective_from'));
        $this->assertNotNull($adminRes->json('subscriptionDetails.expires_at'));

        // Reception staff receives patient billing & package summary but NEVER organization subscription metadata
        $staffRes = $this->actingAs($this->staffA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA->id)
            ->getJson('/app/billing')
            ->assertOk()
            ->assertJsonPath('packageSummary.showing_count', 1)
            ->assertJsonPath('subscriptionDetails', null);

        $this->assertEquals(45000.00, (float) $staffRes->json('packageSummary.active_balance'));
    }
}

