<?php

namespace Tests\Feature\Billing;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Billing\Actions\EnrollPatientPackageAction;
use App\Domains\Clinical\Actions\CompleteClinicalEncounterAction;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicPackage;
use App\Models\DentistProfile;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientPackage;
use App\Models\PatientVisit;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class Phase71UnifiedPaymentAndReceiptTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;
    private Branch $branch;
    private User $doctor;
    private Patient $patient;
    private ClinicPackage $packageA;
    private ClinicPackage $packageB;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenant = Tenant::create([
            'name' => 'Phase 7.1 Dental Clinic',
            'slug' => 'p71-clinic-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'operations_mode' => 'solo_practice',
            'xoftware_org_id' => 'org-' . uniqid(),
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'status' => SubscriptionState::ACTIVE,
            'plan_code' => 'pro',
            'subscription_version' => 1,
            'effective_from' => now()->subDay(),
            'expires_at' => now()->addDays(30),
            'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations'],
            'last_synced_at' => now(),
        ]);

        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Main Branch',
            'slug' => 'main-' . uniqid(),
            'timezone' => 'Asia/Manila',
            'status' => 'active',
            'operations_mode' => 'inherited',
        ]);

        $this->doctor = User::create([
            'first_name' => 'Dr',
            'last_name' => 'Phase71',
            'email' => 'dr.p71.' . uniqid() . '@dentra.local',
            'password' => 'Password123!',
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $docMembership = TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctor->id,
            'role' => 'org_owner',
            'staff_category' => 'clinic_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $docBranchMembership = BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->doctor->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        $verifier = User::create([
            'first_name' => 'Clinic',
            'last_name' => 'Verifier71',
            'email' => 'verifier.p71.' . uniqid() . '@dentra.local',
            'password' => 'Password123!',
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $verifier->id,
            'role' => 'admin',
            'staff_category' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $profile = DentistProfile::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctor->id,
            'license_number' => 'PRC-71001',
            'specialization' => 'Orthodontics',
            'primary_branch_id' => $this->branch->id,
            'can_prescribe' => true,
            'can_supervise' => true,
            'can_collect_payments' => true,
            'queue_status' => 'available',
        ]);
        $profile->verify($verifier);

        $this->patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'PT-71-' . uniqid(),
            'first_name' => 'Maria',
            'last_name' => 'Santos',
            'email' => 'maria.p71@dentra.local',
            'phone' => '09170007171',
            'sex' => 'female',
            'birth_date' => '1995-03-12',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenant->id,
            'patient_id' => $this->patient->id,
            'branch_id' => $this->branch->id,
            'is_primary' => true,
            'assigned_at' => now(),
        ]);

        $this->packageA = ClinicPackage::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'package_name' => 'Braces Installment Plan',
            'contract_amount' => 30000.00,
            'discount_percent' => 0,
            'total_payable' => 30000.00,
            'payment_type' => 'Installment',
            'status' => 'ACTIVE',
            'created_by_user_id' => $this->doctor->id,
        ]);

        $this->packageB = ClinicPackage::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'package_name' => 'Whitening Maintenance Package',
            'contract_amount' => 5000.00,
            'discount_percent' => 0,
            'total_payable' => 5000.00,
            'payment_type' => 'Installment',
            'status' => 'ACTIVE',
            'created_by_user_id' => $this->doctor->id,
        ]);

        TenantContext::set(TenantContext::fromMembership($this->tenant, $this->doctor, $docMembership));
        BranchContext::set(BranchContext::fromMembership($this->branch, $this->doctor, $docBranchMembership, true));
    }

    private function createOpenVisitWithLedger(float $fee = 1500.00, string $procedure = 'Tooth Extraction'): PatientVisit
    {
        $visit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'treating_doctor_id' => $this->doctor->id,
            'doctor_id' => $this->doctor->id,
            'visit_type' => 'walk_in',
            'started_at' => now(),
            'status' => 'open',
        ]);

        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'visit_id' => $visit->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'ledger_date' => now()->toDateString(),
            'tooth_number' => '16',
            'finding' => $procedure,
            'fee' => $fee,
            'discount_amount' => 0.00,
            'paid_amount' => 0.00,
            'sort_order' => 1,
        ]);

        return $visit;
    }

    private function enrollPackage(ClinicPackage $pkg): PatientPackage
    {
        return app(EnrollPatientPackageAction::class)->execute(
            $this->patient->id,
            $pkg->id,
            $this->doctor->id
        );
    }

    public function test_dcc_checkout_none_none_issues_no_receipt(): void
    {
        $visit = $this->createOpenVisitWithLedger(1200.00);

        $res = app(CompleteClinicalEncounterAction::class)->execute($visit, $this->doctor, [
            'follow_up_decision' => 'none',
        ]);

        $this->assertTrue($res['success']);
        $this->assertFalse($res['show_receipt']);
        $this->assertNull($res['receipt']);
        $this->assertSame('UNPAID', $res['payment_status']);
    }

    public function test_dcc_checkout_partial_and_full_service_only_receipts(): void
    {
        $visitPartial = $this->createOpenVisitWithLedger(1500.00, 'Composite Filling');
        $resPartial = app(CompleteClinicalEncounterAction::class)->execute($visitPartial, $this->doctor, [
            'follow_up_decision' => 'none',
            'payment_amount' => 500.00,
            'payment_method' => 'cash',
        ]);

        $this->assertTrue($resPartial['show_receipt']);
        $this->assertSame('PARTIALLY PAID', $resPartial['payment_status']);
        $this->assertEquals(500.00, $resPartial['receipt']['total_collected']);
        $this->assertEquals(1000.00, $resPartial['receipt']['remaining_service_balance']);
        $this->assertCount(1, $resPartial['receipt']['service_allocations']);
        $this->assertCount(0, $resPartial['receipt']['package_allocations']);

        $visitFull = $this->createOpenVisitWithLedger(1000.00, 'Oral Prophylaxis');
        $resFull = app(CompleteClinicalEncounterAction::class)->execute($visitFull, $this->doctor, [
            'follow_up_decision' => 'none',
            'payment_amount' => 1000.00,
            'payment_method' => 'gcash',
        ]);

        $this->assertTrue($resFull['show_receipt']);
        $this->assertSame('PAID IN FULL', $resFull['payment_status']);
        $this->assertEquals(1000.00, $resFull['receipt']['total_collected']);
        $this->assertEquals(0.00, $resFull['receipt']['remaining_service_balance']);
    }

    public function test_dcc_checkout_package_only_and_combined_service_plus_package(): void
    {
        $pkg = $this->enrollPackage($this->packageA);

        // Package-only during encounter completion (PT-06 fix)
        $visitPkgOnly = $this->createOpenVisitWithLedger(0.00, 'Ortho Adjustment (Included)');
        $resPkgOnly = app(CompleteClinicalEncounterAction::class)->execute($visitPkgOnly, $this->doctor, [
            'follow_up_decision' => 'none',
            'package_payment_amount' => 1000.00,
            'patient_package_id' => $pkg->id,
            'payment_method' => 'cash',
        ]);

        $this->assertTrue($resPkgOnly['show_receipt']);
        $this->assertEquals(1000.00, $resPkgOnly['receipt']['total_collected']);
        $this->assertCount(1, $resPkgOnly['receipt']['package_allocations']);
        $this->assertEquals(29000.00, $resPkgOnly['receipt']['remaining_package_balance']);

        // Combined: ₱500 partial service + ₱1,000 package installment
        $visitCombined = $this->createOpenVisitWithLedger(1200.00, 'Periapical X-Ray');
        $resCombined = app(CompleteClinicalEncounterAction::class)->execute($visitCombined, $this->doctor, [
            'follow_up_decision' => 'none',
            'payment_amount' => 500.00,
            'package_payment_amount' => 1000.00,
            'patient_package_id' => $pkg->id,
            'payment_method' => 'cash',
        ]);

        $this->assertTrue($resCombined['show_receipt']);
        $this->assertEquals(1500.00, $resCombined['receipt']['total_collected']);
        $this->assertEquals(700.00, $resCombined['receipt']['remaining_service_balance']);
        $this->assertEquals(28000.00, $resCombined['receipt']['remaining_package_balance']);
        $this->assertCount(1, $resCombined['receipt']['service_allocations']);
        $this->assertCount(1, $resCombined['receipt']['package_allocations']);
    }

    public function test_standalone_package_payment_returns_receipt_with_zero_clinical_charges(): void
    {
        $pkg = $this->enrollPackage($this->packageB);

        $response = $this->actingAs($this->doctor)->postJson("/app/patients/packages/{$pkg->id}/payments", [
            'amount' => 1500.00,
            'remarks' => 'January',
            'payment_method' => 'gcash',
        ]);

        $response->assertCreated()
            ->assertJsonPath('show_receipt', true)
            ->assertJsonPath('receipt.total_collected', 1500)
            ->assertJsonPath('receipt.remaining_service_balance', 0)
            ->assertJsonPath('receipt.remaining_package_balance', 3500)
            ->assertJsonCount(0, 'receipt.service_allocations')
            ->assertJsonCount(1, 'receipt.package_allocations');
    }

    public function test_single_invoice_payment_returns_receipt_payload(): void
    {
        $visit = $this->createOpenVisitWithLedger(2000.00, 'Root Canal Prep');
        app(CompleteClinicalEncounterAction::class)->execute($visit, $this->doctor, [
            'follow_up_decision' => 'none',
        ]);

        $invoice = Invoice::where('visit_id', $visit->id)->firstOrFail();

        $response = $this->actingAs($this->doctor)->postJson("/app/billing/invoices/{$invoice->id}/payments", [
            'amount' => 800.00,
            'payment_method' => 'cash',
        ]);

        $response->assertOk()
            ->assertJsonPath('show_receipt', true)
            ->assertJsonPath('receipt.total_collected', 800)
            ->assertJsonPath('receipt.remaining_service_balance', 1200)
            ->assertJsonCount(1, 'receipt.service_allocations')
            ->assertJsonCount(0, 'receipt.package_allocations');
    }

    public function test_combined_patient_checkout_supports_multi_service_and_multi_package_in_one_receipt(): void
    {
        $visit1 = $this->createOpenVisitWithLedger(1500.00, 'Extraction #16');
        app(CompleteClinicalEncounterAction::class)->execute($visit1, $this->doctor, ['follow_up_decision' => 'none']);
        $inv1 = Invoice::where('visit_id', $visit1->id)->firstOrFail();

        $visit2 = $this->createOpenVisitWithLedger(2500.00, 'Crown Prep #21');
        app(CompleteClinicalEncounterAction::class)->execute($visit2, $this->doctor, ['follow_up_decision' => 'none']);
        $inv2 = Invoice::where('visit_id', $visit2->id)->firstOrFail();

        $pkg1 = $this->enrollPackage($this->packageA);
        $pkg2 = PatientPackage::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'package_id' => $this->packageB->id,
            'contract_amount' => 5000.00,
            'discount_percent' => 0.00,
            'discount_amount' => 0.00,
            'total_payable' => 5000.00,
            'amount_paid' => 0.00,
            'remaining_balance' => 5000.00,
            'status' => 'ACTIVE',
            'enrolled_by_user_id' => $this->doctor->id,
            'enrolled_at' => now(),
        ]);

        $response = $this->actingAs($this->doctor)->postJson("/app/patients/{$this->patient->id}/checkout", [
            'service_allocations' => [
                ['invoice_id' => $inv1->id, 'amount' => 500.00],
                ['invoice_id' => $inv2->id, 'amount' => 2500.00],
            ],
            'package_allocations' => [
                ['patient_package_id' => $pkg1->id, 'amount' => 1000.00, 'remarks' => 'Month 1'],
                ['patient_package_id' => $pkg2->id, 'amount' => 5000.00, 'remarks' => 'Full settlement'],
            ],
            'payment_method' => 'bank_transfer',
            'reference_number' => 'BPI-710099',
        ]);

        $response->assertCreated()
            ->assertJsonPath('success', true)
            ->assertJsonPath('show_receipt', true)
            ->assertJsonPath('receipt.total_collected', 9000)
            ->assertJsonPath('receipt.remaining_service_balance', 1000)
            ->assertJsonPath('receipt.remaining_package_balance', 29000)
            ->assertJsonCount(2, 'receipt.service_allocations')
            ->assertJsonCount(2, 'receipt.package_allocations');

        $this->assertSame('COMPLETED', $pkg2->fresh()->status);
        $this->assertSame('ACTIVE', $pkg1->fresh()->status);
        $this->assertSame('partial', $inv1->fresh()->payment_status);
        $this->assertSame('paid', $inv2->fresh()->payment_status);
    }

    public function test_combined_checkout_rejects_empty_allocations(): void
    {
        $response = $this->actingAs($this->doctor)->postJson("/app/patients/{$this->patient->id}/checkout", [
            'service_allocations' => [],
            'package_allocations' => [],
            'payment_method' => 'cash',
        ]);

        $response->assertStatus(422);
    }

    public function test_post_completion_payments_do_not_reopen_completed_encounter_and_receipt_reprint_is_read_only(): void
    {
        $visit = $this->createOpenVisitWithLedger(1800.00, 'Prophylaxis + Fluoride');
        app(CompleteClinicalEncounterAction::class)->execute($visit, $this->doctor, [
            'follow_up_decision' => 'none',
        ]);

        $this->assertSame('completed', $visit->fresh()->status);
        $invoice = Invoice::withoutGlobalScopes()->where('visit_id', $visit->id)->firstOrFail();

        // Collect partial payment after encounter completion
        $payRes = $this->actingAs($this->doctor)->postJson("/app/billing/invoices/{$invoice->id}/payments", [
            'amount' => 600.00,
            'payment_method' => 'cash',
        ]);
        $payRes->assertOk()->assertJsonPath('show_receipt', true);
        $this->assertSame('completed', $visit->fresh()->status);

        $txCountBefore = \App\Models\PaymentTransaction::withoutGlobalScopes()
            ->where('invoice_id', $invoice->id)
            ->count();

        // Reprinting / viewing invoice receipt must not create another payment transaction
        $reprintRes = $this->actingAs($this->doctor)->get("/app/billing/invoices/{$invoice->id}");
        $reprintRes->assertOk();

        $txCountAfter = \App\Models\PaymentTransaction::withoutGlobalScopes()
            ->where('invoice_id', $invoice->id)
            ->count();
        $this->assertSame($txCountBefore, $txCountAfter);
        $this->assertEquals(600.00, (float) $invoice->fresh()->amount_paid);
        $this->assertEquals(1200.00, (float) $invoice->fresh()->balance_due);
    }
}
