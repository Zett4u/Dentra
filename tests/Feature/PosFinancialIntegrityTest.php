<?php

namespace Tests\Feature;

use App\Context\TenantContext;
use App\Domains\Billing\Actions\RecordPaymentTransactionAction;
use App\Models\Branch;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use DomainException;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Tests\TestCase;

class PosFinancialIntegrityTest extends TestCase
{
    private Tenant $tenant;
    private Branch $branch;
    private User $cashier;
    private User $cashier2;
    private Patient $patient;
    private RecordPaymentTransactionAction $action;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenant = Tenant::create(['name' => 'Metro Dental POS Test', 'slug' => 'metro-pos', 'status' => 'active']);
        $this->branch = Branch::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Main POS Branch',
            'slug' => 'pos-branch-1',
            'status' => 'active',
        ]);

        $this->cashier = User::create(['first_name' => 'Cashier', 'last_name' => 'One', 'role' => 'staff', 'status' => 'active']);
        $membership = TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->cashier->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $this->cashier2 = User::create(['first_name' => 'Cashier', 'last_name' => 'Two', 'role' => 'staff', 'status' => 'active']);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->cashier2->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $this->patient = Patient::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'CHT-POS-777',
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
            'status' => 'active',
        ]);

        $ctx = TenantContext::fromMembership($this->tenant, $this->cashier, $membership);
        TenantContext::set($ctx);

        $this->action = app(RecordPaymentTransactionAction::class);
    }

    private function createInvoice(float $total = 2500.00, string $status = 'pending'): Invoice
    {
        return Invoice::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'invoice_number' => 'INV-POS-' . uniqid(),
            'invoice_status' => 'finalized',
            'payment_status' => $status,
            'subtotal' => $total,
            'discount_amount' => 0.00,
            'tax_amount' => 0.00,
            'total_amount' => $total,
            'amount_paid' => 0.00,
            'balance_due' => $total,
            'created_by_user_id' => $this->cashier->id,
        ]);
    }

    public function test_transaction_reference_uniqueness_enforced_across_tenant(): void
    {
        $invoiceA = $this->createInvoice(1000.00);
        $invoiceB = $this->createInvoice(1500.00);

        // 1. First transaction with REF-GCASH-999 succeeds on Invoice A
        $resA = $this->action->execute($invoiceA, $this->cashier, [
            'amount' => 1000.00,
            'payment_method' => 'gcash',
            'reference_number' => 'REF-GCASH-999',
        ]);
        $this->assertTrue($resA['success']);
        $this->assertEquals('paid', $resA['invoice']->payment_status);

        // 2. Reusing same reference number on a different invoice is rejected (anti-duplicate financial integrity)
        $this->expectException(DomainException::class);
        $this->expectExceptionMessage("Duplicate transaction: Reference number 'REF-GCASH-999' has already been processed.");

        $this->action->execute($invoiceB, $this->cashier2, [
            'amount' => 500.00,
            'payment_method' => 'gcash',
            'reference_number' => 'REF-GCASH-999',
        ]);
    }

    public function test_database_backed_idempotency_key_prevents_duplicate_submission(): void
    {
        $invoice = $this->createInvoice(3000.00);
        $idempotencyKey = 'IDEMP-' . uniqid();

        // 1. Initial submission succeeds
        $res = $this->action->execute($invoice, $this->cashier, [
            'amount' => 1000.00,
            'payment_method' => 'card',
            'idempotency_key' => $idempotencyKey,
            'notes' => "[idempotency:{$idempotencyKey}]",
        ]);
        $this->assertTrue($res['success']);
        $this->assertEquals(1000.00, $res['invoice']->amount_paid);

        // 2. Replayed submission with same idempotency key is rejected
        $this->expectException(DomainException::class);
        $this->expectExceptionMessage("Duplicate payment submission rejected for idempotency key '{$idempotencyKey}'.");

        $this->action->execute($invoice, $this->cashier2, [
            'amount' => 1000.00,
            'payment_method' => 'card',
            'idempotency_key' => $idempotencyKey,
        ]);
    }

    public function test_payment_amount_cannot_exceed_outstanding_balance(): void
    {
        $invoice = $this->createInvoice(1500.00);

        // Attempt to pay ₱1500.01 on ₱1500.00 balance
        $this->expectException(DomainException::class);
        $this->expectExceptionMessage('Payment amount (₱1,500.01) exceeds outstanding balance (₱1,500.00).');

        $this->action->execute($invoice, $this->cashier, [
            'amount' => 1500.01,
            'payment_method' => 'cash',
        ]);
    }

    public function test_concurrent_payment_prevents_double_settlement_on_already_paid_invoice(): void
    {
        $invoice = $this->createInvoice(2000.00);

        // Cashier 1 fully settles invoice with ₱2000
        $res = $this->action->execute($invoice, $this->cashier, [
            'amount' => 2000.00,
            'payment_method' => 'cash',
            'reference_number' => 'REF-FULL-01',
        ]);
        $this->assertEquals('paid', $res['invoice']->payment_status);
        $this->assertEquals(0.00, $res['invoice']->balance_due);

        // Cashier 2 attempts another payment on the fully settled invoice
        $this->expectException(DomainException::class);
        $this->expectExceptionMessage('This invoice is already fully paid.');

        $this->action->execute($invoice, $this->cashier2, [
            'amount' => 500.00,
            'payment_method' => 'cash',
            'reference_number' => 'REF-FULL-02',
        ]);
    }

    public function test_cannot_post_payments_to_voided_invoice(): void
    {
        $invoice = $this->createInvoice(1000.00);
        $invoice->update(['invoice_status' => 'void']);

        $this->expectException(DomainException::class);
        $this->expectExceptionMessage('Cannot post payments to a voided invoice.');

        $this->action->execute($invoice, $this->cashier, [
            'amount' => 500.00,
            'payment_method' => 'cash',
        ]);
    }

    public function test_cross_tenant_payment_recording_strictly_denied(): void
    {
        $currentCtx = TenantContext::current();
        TenantContext::clear();

        $otherTenant = Tenant::create(['name' => 'Other Clinic', 'slug' => 'other-clinic', 'status' => 'active']);
        $otherInvoice = Invoice::withoutGlobalScopes()->create([
            'tenant_id' => $otherTenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'invoice_number' => 'INV-CROSS-' . uniqid(),
            'invoice_status' => 'finalized',
            'payment_status' => 'pending',
            'subtotal' => 1000.00,
            'discount_amount' => 0.00,
            'tax_amount' => 0.00,
            'total_amount' => 1000.00,
            'amount_paid' => 0.00,
            'balance_due' => 1000.00,
            'created_by_user_id' => $this->cashier->id,
        ]);

        TenantContext::set($currentCtx);

        $this->expectException(AccessDeniedHttpException::class);
        $this->expectExceptionMessage('Cross-tenant payment recording is strictly denied.');

        $this->action->execute($otherInvoice, $this->cashier, [
            'amount' => 1000.00,
            'payment_method' => 'cash',
        ]);
    }
}
