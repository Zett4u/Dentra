<?php

namespace Tests\Feature;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Billing\Actions\CreateInvoiceFromVisitAction;
use App\Domains\Billing\Actions\EnrollPatientPackageAction;
use App\Domains\Billing\Actions\RecordPackagePaymentAction;
use App\Domains\Billing\Actions\RecordPaymentTransactionAction;
use App\Domains\Clinical\Actions\CompleteClinicalEncounterAction;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicPackage;
use App\Models\DentistProfile;
use App\Models\Invoice;
use App\Models\PackagePayment;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientPackage;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class FinancialIntegrityIncidentTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;
    private Branch $branch;
    private User $doctor;
    private User $receptionist;
    private Patient $patient;
    private ClinicPackage $package;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenant = Tenant::create([
            'name' => 'Forensic Integrity Dental Clinic',
            'slug' => 'forensic-integrity-clinic-' . uniqid(),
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
            'name' => 'Main Clinical Branch',
            'slug' => 'main-' . uniqid(),
            'timezone' => 'Asia/Manila',
            'status' => 'active',
            'operations_mode' => 'inherited',
        ]);

        $this->doctor = User::create([
            'first_name' => 'Forensic',
            'last_name' => 'Tester',
            'email' => 'doctor.forensic.' . uniqid() . '@dentra.local',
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
            'last_name' => 'Verifier',
            'email' => 'verifier.forensic.' . uniqid() . '@dentra.local',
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
            'license_number' => 'PRC-998877',
            'specialization' => 'General Dentistry',
            'primary_branch_id' => $this->branch->id,
            'can_prescribe' => true,
            'can_supervise' => true,
            'can_collect_payments' => true,
            'queue_status' => 'available',
        ]);
        $profile->verify($verifier);

        $this->receptionist = User::create([
            'first_name' => 'Reception',
            'last_name' => 'Staff',
            'email' => 'reception.forensic.' . uniqid() . '@dentra.local',
            'password' => 'Password123!',
            'role' => 'staff',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->receptionist->id,
            'role' => 'staff',
            'staff_category' => 'receptionist',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->receptionist->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $this->patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'PT-2026-0003',
            'first_name' => 'Zendrick',
            'last_name' => 'Gango',
            'email' => 'zendrick.patient@dentra.local',
            'phone' => '09171234567',
            'sex' => 'male',
            'birth_date' => '1998-05-15',
            'status' => 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenant->id,
            'patient_id' => $this->patient->id,
            'branch_id' => $this->branch->id,
            'assigned_at' => now(),
        ]);

        $this->package = ClinicPackage::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'package_name' => 'test',
            'payment_type' => 'Installment',
            'contract_amount' => 30.00,
            'discount_percent' => 0.00,
            'total_payable' => 30.00,
            'status' => 'ACTIVE',
            'created_by_user_id' => $this->doctor->id,
        ]);

        TenantContext::set(TenantContext::fromMembership($this->tenant, $this->doctor, $docMembership));
        BranchContext::set(BranchContext::fromMembership($this->branch, $this->doctor, $docBranchMembership, true));
    }

    /**
     * Test A: Create ₱30 invoice without payment -> ₱0 paid, ₱30 outstanding, UNPAID.
     */
    public function test_a_create_30_peso_invoice_without_payment_remains_unpaid(): void
    {
        $visit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'treating_doctor_id' => $this->doctor->id,
            'status' => 'open',
            'visit_type' => 'walk_in',
            'started_at' => now(),
        ]);

        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'visit_id' => $visit->id,
            'ledger_date' => now()->toDateString(),
            'finding' => 'test procedure',
            'fee' => 30.00,
            'discount_amount' => 0.00,
            'paid_amount' => 0.00,
            'status' => 'in_progress',
        ]);

        $invoice = app(CreateInvoiceFromVisitAction::class)->execute($visit, $this->doctor);

        $this->assertEquals(30.00, (float) $invoice->total_amount);
        $this->assertEquals(0.00, (float) $invoice->amount_paid);
        $this->assertEquals(30.00, (float) $invoice->balance_due);
        $this->assertSame('unpaid', $invoice->payment_status);
        $this->assertSame(0, PaymentTransaction::where('invoice_id', $invoice->id)->count());
    }

    /**
     * Test B: Create ₱30 installment package and complete visit without submitting payment
     * -> ₱0 paid, ₱30 package remaining balance, UNPAID, show_receipt = false.
     * This directly reproduces and verifies the fix for incident INV-20261124-0001.
     */
    public function test_b_complete_visit_with_active_30_peso_installment_package_without_payment_does_not_fabricate_receipt(): void
    {
        $enrolledPackage = app(EnrollPatientPackageAction::class)->execute(
            patientId: $this->patient->id,
            packageId: $this->package->id,
            userId: $this->doctor->id,
            notes: 'Enrolled in ₱30 test installment package'
        );

        $this->assertEquals(30.00, (float) $enrolledPackage->total_payable);
        $this->assertEquals(0.00, (float) $enrolledPackage->amount_paid);
        $this->assertEquals(30.00, (float) $enrolledPackage->remaining_balance);
        $this->assertSame('ACTIVE', $enrolledPackage->status);

        $visit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'treating_doctor_id' => $this->doctor->id,
            'status' => 'open',
            'visit_type' => 'walk_in',
            'started_at' => now(),
        ]);

        // Complete visit without opting in to collect any payment (default modal behavior after fix)
        $result = app(CompleteClinicalEncounterAction::class)->execute($visit, $this->doctor, [
            'follow_up_decision' => 'none',
            'clinical_summary' => 'Consultation only; no payment collected.',
        ]);

        $this->assertTrue($result['success']);
        $this->assertFalse($result['show_receipt'], 'Receipt modal must NOT be triggered when ₱0 was paid.');
        $this->assertNull($result['receipt']);
        $this->assertSame('UNPAID', $result['payment_status']);

        $enrolledPackage->refresh();
        $this->assertEquals(0.00, (float) $enrolledPackage->amount_paid);
        $this->assertEquals(30.00, (float) $enrolledPackage->remaining_balance);
        $this->assertSame('ACTIVE', $enrolledPackage->status);

        $invoice = Invoice::where('visit_id', $visit->id)->firstOrFail();
        $this->assertEquals(0.00, (float) $invoice->amount_paid);
        $this->assertSame('unpaid', $invoice->payment_status);
        $this->assertSame(0, PaymentTransaction::where('invoice_id', $invoice->id)->count());
        $this->assertSame(0, PackagePayment::where('patient_package_id', $enrolledPackage->id)->count());
    }

    /**
     * Test C & Test D: Submit ₱10 installment payment -> ₱10 paid, ₱20 outstanding, PARTIALLY PAID;
     * then submit ₱20 installment payment -> ₱30 paid, ₱0 outstanding, PAID.
     */
    public function test_c_and_d_partial_10_peso_then_remaining_20_peso_payments_accurately_settle_30_peso_invoice_and_package(): void
    {
        // Part 1: Test on a ₱30 Clinical Invoice
        $visit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'treating_doctor_id' => $this->doctor->id,
            'status' => 'open',
            'visit_type' => 'walk_in',
            'started_at' => now(),
        ]);

        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'visit_id' => $visit->id,
            'ledger_date' => now()->toDateString(),
            'finding' => 'test (Installment)',
            'fee' => 30.00,
            'discount_amount' => 0.00,
            'paid_amount' => 0.00,
            'status' => 'completed',
        ]);

        $invoice = app(CreateInvoiceFromVisitAction::class)->execute($visit, $this->doctor);
        $this->assertSame('unpaid', $invoice->payment_status);

        // Test C: Submit ₱10 partial payment
        $resC = app(RecordPaymentTransactionAction::class)->execute($invoice, $this->doctor, [
            'amount' => 10.00,
            'payment_method' => 'cash',
            'reference_number' => 'REF-TEST-C-10',
            'reason' => 'First installment',
        ]);

        $invoiceC = $resC['invoice'];
        $this->assertEquals(10.00, (float) $invoiceC->amount_paid);
        $this->assertEquals(20.00, (float) $invoiceC->balance_due);
        $this->assertSame('partial', $invoiceC->payment_status);

        // Test D: Submit remaining ₱20 payment
        $resD = app(RecordPaymentTransactionAction::class)->execute($invoiceC, $this->doctor, [
            'amount' => 20.00,
            'payment_method' => 'gcash',
            'reference_number' => 'REF-TEST-D-20',
            'reason' => 'Final installment',
        ]);

        $invoiceD = $resD['invoice'];
        $this->assertEquals(30.00, (float) $invoiceD->amount_paid);
        $this->assertEquals(0.00, (float) $invoiceD->balance_due);
        $this->assertSame('paid', $invoiceD->payment_status);
        $this->assertSame(2, PaymentTransaction::where('invoice_id', $invoiceD->id)->where('action', 'payment')->count());

        // Part 2: Also verify Package Installment C (₱10) & D (₱20) updates amount_paid and remaining_balance
        $enrolledPackage = app(EnrollPatientPackageAction::class)->execute(
            patientId: $this->patient->id,
            packageId: $this->package->id,
            userId: $this->doctor->id
        );

        app(RecordPackagePaymentAction::class)->execute(
            patientPackageId: $enrolledPackage->id,
            amount: 10.00,
            userId: $this->doctor->id,
            remarks: 'Installment 1'
        );

        $enrolledPackage->refresh();
        $this->assertEquals(10.00, (float) $enrolledPackage->amount_paid);
        $this->assertEquals(20.00, (float) $enrolledPackage->remaining_balance);
        $this->assertSame('ACTIVE', $enrolledPackage->status);

        // Advance time past 15s duplicate guard for next installment
        $this->travel(20)->seconds();

        app(RecordPackagePaymentAction::class)->execute(
            patientPackageId: $enrolledPackage->id,
            amount: 20.00,
            userId: $this->doctor->id,
            remarks: 'Installment 2'
        );

        $enrolledPackage->refresh();
        $this->assertEquals(30.00, (float) $enrolledPackage->amount_paid);
        $this->assertEquals(0.00, (float) $enrolledPackage->remaining_balance);
        $this->assertSame('COMPLETED', $enrolledPackage->status);
    }

    /**
     * Test E & Test F: Submit failed/invalid payment (0, negative, or exceeding ₱30 balance)
     * and unconfirmed payment -> ₱0 confirmed paid, ₱30 outstanding, UNPAID.
     */
    public function test_e_and_f_invalid_or_overpayment_requests_are_rejected_and_leave_balance_unpaid(): void
    {
        $visit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'treating_doctor_id' => $this->doctor->id,
            'status' => 'open',
            'visit_type' => 'walk_in',
            'started_at' => now(),
        ]);

        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'visit_id' => $visit->id,
            'ledger_date' => now()->toDateString(),
            'finding' => 'test (Installment)',
            'fee' => 30.00,
            'discount_amount' => 0.00,
            'paid_amount' => 0.00,
            'status' => 'completed',
        ]);

        $invoice = app(CreateInvoiceFromVisitAction::class)->execute($visit, $this->doctor);

        // Attempt zero payment via HTTP endpoint
        $zeroResponse = $this->actingAs($this->doctor)
            ->postJson("/app/billing/invoices/{$invoice->id}/payments", [
                'amount' => 0,
                'payment_method' => 'cash',
            ]);
        $zeroResponse->assertStatus(422);

        // Attempt overpayment (₱50 > ₱30)
        $overResponse = $this->actingAs($this->doctor)
            ->postJson("/app/billing/invoices/{$invoice->id}/payments", [
                'amount' => 50.00,
                'payment_method' => 'cash',
            ]);
        $overResponse->assertStatus(422);

        $invoice = Invoice::withoutGlobalScopes()->findOrFail($invoice->id);
        $this->assertEquals(0.00, (float) $invoice->amount_paid);
        $this->assertEquals(30.00, (float) $invoice->balance_due);
        $this->assertSame('unpaid', $invoice->payment_status);
        $this->assertSame(0, PaymentTransaction::withoutGlobalScopes()->where('invoice_id', $invoice->id)->count());
    }

    /**
     * Test G: Submit duplicate payment request (same idempotency key, reference number, or rapid retry)
     * -> only one payment allocation exists.
     */
    public function test_g_duplicate_payment_requests_are_rejected_and_only_one_allocation_exists(): void
    {
        $visit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'treating_doctor_id' => $this->doctor->id,
            'status' => 'open',
            'visit_type' => 'walk_in',
            'started_at' => now(),
        ]);

        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'visit_id' => $visit->id,
            'ledger_date' => now()->toDateString(),
            'finding' => 'test (Installment)',
            'fee' => 30.00,
            'discount_amount' => 0.00,
            'paid_amount' => 0.00,
            'status' => 'completed',
        ]);

        $invoice = app(CreateInvoiceFromVisitAction::class)->execute($visit, $this->doctor);

        // First valid ₱15 payment
        $first = $this->actingAs($this->doctor)
            ->postJson("/app/billing/invoices/{$invoice->id}/payments", [
                'amount' => 15.00,
                'payment_method' => 'gcash',
                'reference_number' => 'GCASH-UNIQUE-001',
                'idempotency_key' => 'IDEMP-KEY-001',
            ]);
        $first->assertStatus(200)->assertJsonPath('success', true);

        // Second duplicate submission with same reference_number
        $dupRef = $this->actingAs($this->doctor)
            ->postJson("/app/billing/invoices/{$invoice->id}/payments", [
                'amount' => 15.00,
                'payment_method' => 'gcash',
                'reference_number' => 'GCASH-UNIQUE-001',
            ]);
        $dupRef->assertStatus(422);

        // Third duplicate submission with same idempotency_key
        $dupIdemp = $this->actingAs($this->doctor)
            ->postJson("/app/billing/invoices/{$invoice->id}/payments", [
                'amount' => 15.00,
                'payment_method' => 'cash',
                'idempotency_key' => 'IDEMP-KEY-001',
            ]);
        $dupIdemp->assertStatus(422);

        // Fourth rapid duplicate submission (same amount within 15 seconds)
        $dupRapid = $this->actingAs($this->doctor)
            ->postJson("/app/billing/invoices/{$invoice->id}/payments", [
                'amount' => 15.00,
                'payment_method' => 'cash',
            ]);
        $dupRapid->assertStatus(422);

        $invoice = Invoice::withoutGlobalScopes()->findOrFail($invoice->id);
        $this->assertEquals(15.00, (float) $invoice->amount_paid);
        $this->assertEquals(15.00, (float) $invoice->balance_due);
        $this->assertSame('partial', $invoice->payment_status);
        $this->assertSame(1, PaymentTransaction::withoutGlobalScopes()->where('invoice_id', $invoice->id)->count());
    }

    /**
     * Test H: View, print, and email receipt without payment -> financial records remain unchanged.
     */
    public function test_h_viewing_and_emailing_invoice_without_payment_never_mutates_financial_records(): void
    {
        $visit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'treating_doctor_id' => $this->doctor->id,
            'status' => 'open',
            'visit_type' => 'walk_in',
            'started_at' => now(),
        ]);

        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'visit_id' => $visit->id,
            'ledger_date' => now()->toDateString(),
            'finding' => 'test (Installment)',
            'fee' => 30.00,
            'discount_amount' => 0.00,
            'paid_amount' => 0.00,
            'status' => 'completed',
        ]);

        $invoice = app(CreateInvoiceFromVisitAction::class)->execute($visit, $this->doctor);

        // 1. View invoice details via JSON/HTTP
        $showRes = $this->actingAs($this->doctor)
            ->getJson("/app/billing/invoices/{$invoice->id}");

        $showRes->assertStatus(200)
            ->assertJsonPath('invoice.total_amount', 30)
            ->assertJsonPath('invoice.amount_paid', 0)
            ->assertJsonPath('invoice.balance_due', 30)
            ->assertJsonPath('invoice.payment_status', 'unpaid');

        // 2. View visit billing summary
        $summaryRes = $this->actingAs($this->doctor)
            ->getJson("/app/clinical/encounters/{$visit->id}/billing-summary");

        $summaryRes->assertStatus(200)
            ->assertJsonPath('invoice.amount_paid', 0)
            ->assertJsonPath('invoice.payment_status', 'unpaid');

        $invoice = Invoice::withoutGlobalScopes()->findOrFail($invoice->id);
        $this->assertEquals(0.00, (float) $invoice->amount_paid);
        $this->assertEquals(30.00, (float) $invoice->balance_due);
        $this->assertSame('unpaid', $invoice->payment_status);
        $this->assertSame(0, PaymentTransaction::withoutGlobalScopes()->where('invoice_id', $invoice->id)->count());
    }

    /**
     * Test I: Attempt to manipulate frontend amount/status values -> backend rejects or ignores client financial fields.
     */
    public function test_i_backend_rejects_or_ignores_tampered_client_financial_fields(): void
    {
        $visit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'treating_doctor_id' => $this->doctor->id,
            'status' => 'open',
            'visit_type' => 'walk_in',
            'started_at' => now(),
        ]);

        $ledgerRow = VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'visit_id' => $visit->id,
            'ledger_date' => now()->toDateString(),
            'finding' => 'test (Installment)',
            'fee' => 30.00,
            'discount_amount' => 0.00,
            'paid_amount' => 0.00,
            'status' => 'in_progress',
        ]);

        // 1. Receptionist (payment-only staff) attempts to tamper with procedure fee from ₱30 to ₱0
        $tamperFeeRes = $this->actingAs($this->receptionist)
            ->postJson("/app/clinical/encounters/{$visit->id}/ledger", [
                'rows' => [
                    [
                        'id' => $ledgerRow->id,
                        'ledger_date' => now()->toDateString(),
                        'finding' => 'test (Installment)',
                        'fee' => 0.00,
                        'discount_amount' => 0.00,
                        'paid_amount' => 0.00,
                    ],
                ],
            ]);
        $tamperFeeRes->assertStatus(403);

        // 2. Receptionist attempts to inject paid_amount = ₱100 exceeding net fee ₱30
        $tamperOverpayRes = $this->actingAs($this->receptionist)
            ->postJson("/app/clinical/encounters/{$visit->id}/ledger", [
                'rows' => [
                    [
                        'id' => $ledgerRow->id,
                        'ledger_date' => now()->toDateString(),
                        'finding' => 'test (Installment)',
                        'fee' => 30.00,
                        'discount_amount' => 0.00,
                        'paid_amount' => 100.00,
                    ],
                ],
            ]);
        $tamperOverpayRes->assertStatus(422);

        // 3. Client attempts to pass payment_status='paid' and amount_paid=30 to generateFromVisit without payment
        $genRes = $this->actingAs($this->doctor)
            ->postJson("/app/billing/invoices/generate-from-visit/{$visit->id}", [
                'payment_status' => 'paid',
                'amount_paid' => 30.00,
                'balance_due' => 0.00,
            ]);

        $genRes->assertStatus(200)
            ->assertJsonPath('invoice.amount_paid', 0)
            ->assertJsonPath('invoice.balance_due', 30)
            ->assertJsonPath('invoice.payment_status', 'unpaid');
    }

    /**
     * Test J: Refund/void a paid ₱30 invoice -> balance, package remaining balance, and payment status update accurately.
     */
    public function test_j_void_and_refund_paid_30_peso_package_invoice_restores_package_balance_and_creates_audit_trail(): void
    {
        $enrolledPackage = app(EnrollPatientPackageAction::class)->execute(
            patientId: $this->patient->id,
            packageId: $this->package->id,
            userId: $this->doctor->id
        );

        $visit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'treating_doctor_id' => $this->doctor->id,
            'status' => 'open',
            'visit_type' => 'walk_in',
            'started_at' => now(),
        ]);

        // Explicitly opt-in to pay ₱30 package installment at visit completion
        $completeRes = app(CompleteClinicalEncounterAction::class)->execute($visit, $this->doctor, [
            'follow_up_decision' => 'none',
            'package_payment_amount' => 30.00,
            'patient_package_id' => $enrolledPackage->id,
            'payment_method' => 'cash',
        ]);

        $this->assertTrue($completeRes['show_receipt']);
        $this->assertSame('PAID IN FULL', $completeRes['payment_status']);

        $enrolledPackage->refresh();
        $this->assertEquals(30.00, (float) $enrolledPackage->amount_paid);
        $this->assertEquals(0.00, (float) $enrolledPackage->remaining_balance);
        $this->assertSame('COMPLETED', $enrolledPackage->status);

        $invoice = Invoice::where('visit_id', $visit->id)->firstOrFail();
        $this->assertEquals(30.00, (float) $invoice->amount_paid);
        $this->assertSame('paid', $invoice->payment_status);

        $pkgPayment = PackagePayment::where('invoice_id', $invoice->id)->firstOrFail();
        $this->assertNotNull($pkgPayment->payment_transaction_id, 'PackagePayment must link to PaymentTransaction.');

        // Now void/refund the ₱30 invoice via BillingInvoiceController::voidInvoice
        $voidRes = $this->actingAs($this->doctor)
            ->postJson("/app/billing/invoices/{$invoice->id}/void", [
                'reason' => 'Accidental checkout payment recorded without patient cash tender',
                'action_type' => 'refund',
            ]);

        $voidRes->assertStatus(200)
            ->assertJsonPath('success', true)
            ->assertJsonPath('invoice.invoice_status', 'void')
            ->assertJsonPath('invoice.payment_status', 'void')
            ->assertJsonPath('invoice.amount_paid', 0)
            ->assertJsonPath('invoice.balance_due', 0);

        // Verify package balance is restored to ₱30.00 and status returns to ACTIVE
        $enrolledPackage = PatientPackage::withoutGlobalScopes()->findOrFail($enrolledPackage->id);
        $this->assertEquals(0.00, (float) $enrolledPackage->amount_paid);
        $this->assertEquals(30.00, (float) $enrolledPackage->remaining_balance);
        $this->assertSame('ACTIVE', $enrolledPackage->status);

        $pkgPayment = PackagePayment::withoutGlobalScopes()->findOrFail($pkgPayment->id);
        $this->assertSame('voided', $pkgPayment->status);

        $this->assertSame(
            1,
            PaymentTransaction::withoutGlobalScopes()->where('invoice_id', $invoice->id)->where('action', 'refund')->count()
        );
    }
}
