<?php

namespace Tests\Feature\Billing;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Billing\Actions\CreateInvoiceFromVisitAction;
use App\Domains\Billing\Actions\RecordPaymentTransactionAction;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class FormalInvoicingAndPaymentTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenantA;
    private Tenant $tenantB;
    private Branch $branchA;
    private Branch $branchB;
    private User $dentistA;
    private User $staffA;
    private User $dentistB;
    private User $staffB;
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

        $profileA = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA->id,
            'license_number' => 'PRC-INV-1001',
            'specialization' => 'General Dentistry',
            'status' => 'active',
            'queue_status' => 'available',
        ]);

        $adminA = User::create([
            'first_name' => 'Owner',
            'last_name' => 'Dominguez',
            'email' => 'owner.a.' . uniqid() . '@example.com',
            'password' => bcrypt('password'),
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

        $this->staffB = User::create([
            'first_name' => 'Bianca',
            'last_name' => 'Billing',
            'email' => 'bianca.billing.' . uniqid() . '@example.com',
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
    }

    private function createVisitWithLedger(): PatientVisit
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);

        $phoneEnc = $this->cryptoService->encryptPhone('+639171234567');
        $emailEnc = $this->cryptoService->encryptEmail('juan.luna@example.com');

        $patient = Patient::create([
            'tenant_id' => $this->tenantA->id,
            'first_name' => 'Juan',
            'last_name' => 'Luna',
            'dob' => '1990-01-01',
            'gender' => 'male',
            'chart_number' => 'CH-2026-0001',
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
            'status' => 'active',
            'primary_doctor_id' => $this->dentistA->id,
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $patient->id,
            'branch_id' => $this->branchA->id,
            'status' => 'active',
            'assigned_at' => now(),
        ]);

        $visit = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $patient->id,
            'treating_doctor_id' => $this->dentistA->id,
            'doctor_id' => $this->dentistA->id,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => now(),
        ]);

        // Add 2 ledger rows: Extraction (₱1500) and Prophylaxis (₱1000 with ₱200 discount)
        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $patient->id,
            'visit_id' => $visit->id,
            'doctor_id' => $this->dentistA->id,
            'ledger_date' => Carbon::today()->toDateString(),
            'tooth_number' => '18',
            'finding' => 'Tooth extraction performed successfully.',
            'fee' => 1500.00,
            'discount_amount' => 0.00,
            'paid_amount' => 0.00,
            'sort_order' => 1,
            'signed_by_user_id' => $this->dentistA->id,
        ]);

        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $patient->id,
            'visit_id' => $visit->id,
            'doctor_id' => $this->dentistA->id,
            'ledger_date' => Carbon::today()->toDateString(),
            'tooth_number' => null,
            'finding' => 'Oral prophylaxis performed.',
            'fee' => 1000.00,
            'discount_amount' => 200.00,
            'paid_amount' => 0.00,
            'sort_order' => 2,
            'signed_by_user_id' => $this->dentistA->id,
        ]);

        return $visit;
    }

    public function test_can_generate_formal_invoice_from_visit_treatment_ledger(): void
    {
        $visit = $this->createVisitWithLedger();

        $response = $this->actingAs($this->staffA)
            ->postJson("/app/billing/invoices/generate-from-visit/{$visit->id}");

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('invoice.subtotal', 2500)
            ->assertJsonPath('invoice.discount_amount', 200)
            ->assertJsonPath('invoice.total_amount', 2300)
            ->assertJsonPath('invoice.balance_due', 2300)
            ->assertJsonPath('invoice.payment_status', 'unpaid')
            ->assertJsonCount(2, 'invoice.items');

        $invoiceNum = $response->json('invoice.invoice_number');
        $this->assertStringStartsWith('INV-' . Carbon::today('Asia/Manila')->format('Ymd'), $invoiceNum);

        $this->assertDatabaseHas('invoices', [
            'tenant_id' => $this->tenantA->id,
            'visit_id' => $visit->id,
            'invoice_number' => $invoiceNum,
            'total_amount' => 2300.00,
            'payment_status' => 'unpaid',
        ]);
    }

    public function test_recording_full_cash_payment_settles_invoice_and_updates_status_to_paid(): void
    {
        $visit = $this->createVisitWithLedger();

        /** @var CreateInvoiceFromVisitAction $createAction */
        $createAction = app(CreateInvoiceFromVisitAction::class);
        $invoice = $createAction->execute($visit, $this->staffA);

        $response = $this->actingAs($this->staffA)
            ->postJson("/app/billing/invoices/{$invoice->id}/payments", [
                'amount' => 2300.00,
                'payment_method' => 'cash',
                'reason' => 'Full Cash Settlement at Reception Desk',
            ]);

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('invoice.payment_status', 'paid')
            ->assertJsonPath('invoice.amount_paid', 2300)
            ->assertJsonPath('invoice.balance_due', 0)
            ->assertJsonPath('payment.payment_method', 'cash')
            ->assertJsonPath('payment.amount', 2300);

        $payNum = $response->json('payment.payment_number');
        $this->assertStringStartsWith('PAY-' . Carbon::today('Asia/Manila')->format('Ymd'), $payNum);

        $this->assertDatabaseHas('invoices', [
            'id' => $invoice->id,
            'payment_status' => 'paid',
            'amount_paid' => 2300.00,
            'balance_due' => 0.00,
        ]);

        $this->assertDatabaseHas('payment_transactions', [
            'invoice_id' => $invoice->id,
            'payment_number' => $payNum,
            'amount' => 2300.00,
            'payment_method' => 'cash',
            'new_payment_status' => 'paid',
        ]);
    }

    public function test_multi_tender_partial_payments_track_running_balance_and_status(): void
    {
        $visit = $this->createVisitWithLedger();

        /** @var CreateInvoiceFromVisitAction $createAction */
        $createAction = app(CreateInvoiceFromVisitAction::class);
        $invoice = $createAction->execute($visit, $this->staffA);

        // 1. Tender 1: ₱1000 via GCash
        $res1 = $this->actingAs($this->staffA)
            ->postJson("/app/billing/invoices/{$invoice->id}/payments", [
                'amount' => 1000.00,
                'payment_method' => 'gcash',
                'reference_number' => 'GCASH-9876543210',
                'reason' => 'Downpayment GCash',
            ]);

        $res1->assertOk()
            ->assertJsonPath('invoice.payment_status', 'partial')
            ->assertJsonPath('invoice.amount_paid', 1000)
            ->assertJsonPath('invoice.balance_due', 1300);

        // 2. Tender 2: Remaining ₱1300 via Card
        $res2 = $this->actingAs($this->staffA)
            ->postJson("/app/billing/invoices/{$invoice->id}/payments", [
                'amount' => 1300.00,
                'payment_method' => 'card',
                'reference_number' => 'VISA-4242-AUTH-8899',
                'reason' => 'Remaining Balance Card',
            ]);

        $res2->assertOk()
            ->assertJsonPath('invoice.payment_status', 'paid')
            ->assertJsonPath('invoice.amount_paid', 2300)
            ->assertJsonPath('invoice.balance_due', 0);

        // Verify 2 payment records in database
        $this->setTenantContext($this->tenantA, $this->branchA, $this->staffA);
        $this->assertCount(2, PaymentTransaction::where('invoice_id', $invoice->id)->get());
    }

    public function test_overpayment_exceeding_outstanding_balance_is_strictly_rejected(): void
    {
        $visit = $this->createVisitWithLedger();

        /** @var CreateInvoiceFromVisitAction $createAction */
        $createAction = app(CreateInvoiceFromVisitAction::class);
        $invoice = $createAction->execute($visit, $this->staffA);

        $response = $this->actingAs($this->staffA)
            ->postJson("/app/billing/invoices/{$invoice->id}/payments", [
                'amount' => 3000.00, // Total is 2300
                'payment_method' => 'cash',
            ]);

        $response->assertStatus(422)
            ->assertJsonPath('success', false);
    }

    public function test_strict_multi_tenant_isolation_tenant_b_cannot_access_or_pay_tenant_a_invoice(): void
    {
        $visit = $this->createVisitWithLedger();

        /** @var CreateInvoiceFromVisitAction $createAction */
        $createAction = app(CreateInvoiceFromVisitAction::class);
        $invoice = $createAction->execute($visit, $this->staffA);

        // Switch context to Tenant B doctor: denied billing.process_payment (403) and isolated on view (404)
        $this->setTenantContext($this->tenantB, $this->branchB, $this->dentistB);

        $this->actingAs($this->dentistB)
            ->getJson("/app/billing/invoices/{$invoice->id}")
            ->assertNotFound();

        $this->actingAs($this->dentistB)
            ->postJson("/app/billing/invoices/{$invoice->id}/payments", [
                'amount' => 500.00,
                'payment_method' => 'cash',
            ])
            ->assertStatus(403);

        // Switch context to Tenant B staff (has billing.view & billing.process_payment): cross-tenant fails closed with 404
        $this->setTenantContext($this->tenantB, $this->branchB, $this->staffB);

        $viewRes = $this->actingAs($this->staffB)->getJson("/app/billing/invoices/{$invoice->id}");
        $viewRes->assertNotFound();

        $payRes = $this->actingAs($this->staffB)->postJson("/app/billing/invoices/{$invoice->id}/payments", [
            'amount' => 500.00,
            'payment_method' => 'cash',
        ]);
        $payRes->assertNotFound();
    }

    public function test_visit_completion_automatically_generates_formal_invoice(): void
    {
        $visit = $this->createVisitWithLedger();

        $response = $this->actingAs($this->dentistA)->postJson("/app/clinical/encounters/{$visit->id}/complete", [
            'clinical_summary' => 'Extraction and prophylaxis completed successfully.',
            'follow_up_decision' => 'none',
        ]);

        $response->assertOk()
            ->assertJsonPath('success', true);

        // Verify invoice was automatically compiled in database
        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);
        $invoice = Invoice::where('tenant_id', $this->tenantA->id)
            ->where('visit_id', $visit->id)
            ->first();

        $this->assertNotNull($invoice);
        $this->assertStringStartsWith('INV-' . Carbon::today('Asia/Manila')->format('Ymd'), $invoice->invoice_number);
        $this->assertEquals(2300.00, (float) $invoice->total_amount);
    }

    public function test_p3_pos_settlement_and_void_reconcile_visit_ledger_and_reject_cent_overpay(): void
    {
        $visit = $this->createVisitWithLedger();

        /** @var CreateInvoiceFromVisitAction $createAction */
        $createAction = app(CreateInvoiceFromVisitAction::class);
        $invoice = $createAction->execute($visit, $this->staffA);

        $this->actingAs($this->staffA)
            ->postJson("/app/billing/invoices/{$invoice->id}/payments", [
                'amount' => 2300.01,
                'payment_method' => 'cash',
            ])
            ->assertStatus(422);

        $this->actingAs($this->staffA)
            ->postJson("/app/billing/invoices/{$invoice->id}/payments", [
                'amount' => 1000.00,
                'payment_method' => 'gcash',
                'idempotency_key' => 'p3-pos-idem-1',
            ])
            ->assertOk();

        // Retry with X-Idempotency-Key header is rejected
        $this->actingAs($this->staffA)
            ->withHeader('X-Idempotency-Key', 'p3-pos-idem-1')
            ->postJson("/app/billing/invoices/{$invoice->id}/payments", [
                'amount' => 1000.00,
                'payment_method' => 'gcash',
            ])
            ->assertStatus(422);

        $freshVisit = PatientVisit::withoutGlobalScopes()->findOrFail($visit->id);
        $this->assertEquals(1000.00, (float) $freshVisit->total_paid);
        $this->assertEquals(1300.00, (float) $freshVisit->balance_due);
    }
}
