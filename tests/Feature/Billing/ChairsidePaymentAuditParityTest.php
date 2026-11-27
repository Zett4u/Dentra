<?php

namespace Tests\Feature\Billing;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Billing\Actions\CreateInvoiceFromVisitAction;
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
use Exception;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class ChairsidePaymentAuditParityTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private Branch $branch;

    private User $doctor;

    private User $admin;

    private PatientCryptoService $cryptoService;

    protected function setUp(): void
    {
        parent::setUp();
        MockSubscriptionProvider::clearOverrides();
        $this->cryptoService = app(PatientCryptoService::class);

        $this->tenant = Tenant::create([
            'name' => 'QA Audit Clinic',
            'slug' => 'qa-audit-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Main Branch',
            'slug' => 'main-'.uniqid(),
            'status' => 'active',
        ]);

        $this->doctor = User::create([
            'first_name' => 'Jose',
            'last_name' => 'Rizal',
            'email' => 'doc.rizal.'.uniqid().'@example.test',
            'password' => bcrypt('secret'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $this->admin = User::create([
            'first_name' => 'Andres',
            'last_name' => 'Santos',
            'email' => 'admin.santos.'.uniqid().'@example.test',
            'password' => bcrypt('secret'),
            'role' => 'admin',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctor->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->admin->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->doctor->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $profile = DentistProfile::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctor->id,
            'license_number' => 'PRC-AUDIT-001',
            'specialization' => 'General Dentistry',
            'status' => 'active',
            'queue_status' => 'available',
        ]);
        $profile->verify($this->admin);

        $this->setTenantContext($this->tenant, $this->branch, $this->doctor);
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
            role: (string) $user->role
        ));
    }

    private function createVisitWithProcedures(float $fee1 = 1500.0, float $fee2 = 1000.0, float $paid1 = 0.0): PatientVisit
    {
        $phoneEnc = $this->cryptoService->encryptPhone('+639170000000');
        $emailEnc = $this->cryptoService->encryptEmail('patient.'.uniqid().'@example.test');

        $patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'first_name' => 'Synthetic',
            'last_name' => 'Acceptance',
            'dob' => '1992-05-15',
            'gender' => 'female',
            'chart_number' => '2026-CH-'.uniqid(),
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
            'status' => 'active',
            'primary_doctor_id' => $this->doctor->id,
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenant->id,
            'patient_id' => $patient->id,
            'branch_id' => $this->branch->id,
            'status' => 'active',
            'assigned_at' => now(),
        ]);

        $visit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $patient->id,
            'treating_doctor_id' => $this->doctor->id,
            'doctor_id' => $this->doctor->id,
            'status' => 'open',
            'visit_type' => 'walk_in',
            'started_at' => now(),
        ]);

        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $patient->id,
            'visit_id' => $visit->id,
            'doctor_id' => $this->doctor->id,
            'ledger_date' => Carbon::today()->toDateString(),
            'tooth_number' => '14',
            'finding' => 'Composite Restoration',
            'fee' => $fee1,
            'discount_amount' => 0.00,
            'paid_amount' => $paid1,
            'sort_order' => 0,
            'signed_by_user_id' => $this->doctor->id,
        ]);

        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $patient->id,
            'visit_id' => $visit->id,
            'doctor_id' => $this->doctor->id,
            'ledger_date' => Carbon::today()->toDateString(),
            'tooth_number' => '16',
            'finding' => 'Pit & Fissure Sealant',
            'fee' => $fee2,
            'discount_amount' => 0.00,
            'paid_amount' => 0.00,
            'sort_order' => 1,
            'signed_by_user_id' => $this->doctor->id,
        ]);

        return $visit;
    }

    /**
     * Test 1: New invoice with initial chairside payment emits both
     * billing.invoice.created AND billing.payment.recorded audit events.
     */
    public function test_new_invoice_with_initial_chairside_payment_emits_both_audit_events(): void
    {
        // ₱1500 + ₱1000 = ₱2500 total, ₱1500 paid in chair
        $visit = $this->createVisitWithProcedures(1500.0, 1000.0, 1500.0);

        /** @var CreateInvoiceFromVisitAction $action */
        $action = app(CreateInvoiceFromVisitAction::class);
        $invoice = $action->execute($visit, $this->doctor, [
            'payment_method' => 'cash',
        ]);

        $this->assertInstanceOf(Invoice::class, $invoice);
        $this->assertEquals(2500.00, (float) $invoice->total_amount);
        $this->assertEquals(1500.00, (float) $invoice->amount_paid);
        $this->assertEquals(1000.00, (float) $invoice->balance_due);
        $this->assertEquals('partial', $invoice->payment_status);

        // 1. Verify invoice created audit event
        $this->assertDatabaseHas('security_audit_events', [
            'tenant_id' => $this->tenant->id,
            'actor_id' => $this->doctor->id,
            'action' => 'billing.invoice.created',
            'resource_type' => 'invoice',
            'resource_id' => $invoice->id,
        ]);

        // 2. Verify payment recorded audit event
        $payment = PaymentTransaction::where('invoice_id', $invoice->id)->firstOrFail();
        $this->assertEquals(1500.00, (float) $payment->amount);
        $this->assertEquals('cash', $payment->payment_method);

        $this->assertDatabaseHas('security_audit_events', [
            'tenant_id' => $this->tenant->id,
            'actor_id' => $this->doctor->id,
            'action' => 'billing.payment.recorded',
            'resource_type' => 'invoice',
            'resource_id' => $invoice->id,
        ]);

        // Verify JSON payload parity with RecordPaymentTransactionAction
        $auditEvent = DB::table('security_audit_events')
            ->where('tenant_id', $this->tenant->id)
            ->where('action', 'billing.payment.recorded')
            ->where('resource_id', $invoice->id)
            ->first();

        $this->assertNotNull($auditEvent);
        $context = json_decode($auditEvent->context, true);
        $this->assertEquals($this->branch->id, $context['branch_id']);
        $this->assertEquals($visit->patient_id, $context['patient_id']);
        $this->assertEquals($payment->id, $context['payment_id']);
        $this->assertEquals($payment->payment_number, $context['payment_number']);
        $this->assertEquals(1500.00, (float) $context['amount']);
        $this->assertEquals('cash', $context['payment_method']);
        $this->assertEquals('unpaid', $context['previous_payment_status']);
        $this->assertEquals('partial', $context['new_payment_status']);
        $this->assertEquals(1000.00, (float) $context['balance_due']);
    }

    /**
     * Test 2: Existing invoice with incremental chairside payment emits
     * billing.payment.recorded with correct incremental amount and new balance.
     */
    public function test_existing_invoice_with_incremental_chairside_payment_emits_audit_event(): void
    {
        // Initial state: ₱2500 total, ₱1000 paid initially
        $visit = $this->createVisitWithProcedures(1500.0, 1000.0, 1000.0);

        /** @var CreateInvoiceFromVisitAction $action */
        $action = app(CreateInvoiceFromVisitAction::class);
        $invoice = $action->execute($visit, $this->doctor, [
            'payment_method' => 'cash',
        ]);

        $this->assertEquals(1, DB::table('security_audit_events')
            ->where('action', 'billing.payment.recorded')
            ->where('resource_id', $invoice->id)
            ->count());

        // Now incremental payment of ₱500 is applied
        $invoiceUpdated = $action->execute($visit, $this->doctor, [
            'payment_amount' => 500.00,
            'payment_method' => 'gcash',
        ]);

        $this->assertEquals(1500.00, (float) $invoiceUpdated->amount_paid);
        $this->assertEquals(1000.00, (float) $invoiceUpdated->balance_due);

        // Verify SECOND payment audit event was recorded
        $this->assertEquals(2, DB::table('security_audit_events')
            ->where('action', 'billing.payment.recorded')
            ->where('resource_id', $invoice->id)
            ->count());

        $latestAuditEvent = DB::table('security_audit_events')
            ->where('tenant_id', $this->tenant->id)
            ->where('action', 'billing.payment.recorded')
            ->where('resource_id', $invoice->id)
            ->orderByDesc('id')
            ->first();

        $this->assertNotNull($latestAuditEvent);
        $context = json_decode($latestAuditEvent->context, true);
        $this->assertEquals(500.00, (float) $context['amount']);
        $this->assertEquals('gcash', $context['payment_method']);
        $this->assertEquals('partial', $context['previous_payment_status']);
        $this->assertEquals('partial', $context['new_payment_status']);
        $this->assertEquals(1000.00, (float) $context['balance_due']);
    }

    /**
     * Test 3: Zero-payment visit completion emits billing.invoice.created
     * but does NOT emit billing.payment.recorded.
     */
    public function test_zero_payment_visit_completion_does_not_emit_payment_audit(): void
    {
        // ₱2500 total, ₱0 paid
        $visit = $this->createVisitWithProcedures(1500.0, 1000.0, 0.0);

        /** @var CreateInvoiceFromVisitAction $action */
        $action = app(CreateInvoiceFromVisitAction::class);
        $invoice = $action->execute($visit, $this->doctor);

        $this->assertInstanceOf(Invoice::class, $invoice);
        $this->assertEquals('unpaid', $invoice->payment_status);
        $this->assertEquals(0.00, (float) $invoice->amount_paid);

        // billing.invoice.created MUST exist
        $this->assertDatabaseHas('security_audit_events', [
            'tenant_id' => $this->tenant->id,
            'action' => 'billing.invoice.created',
            'resource_id' => $invoice->id,
        ]);

        // billing.payment.recorded MUST NOT exist
        $this->assertDatabaseMissing('security_audit_events', [
            'tenant_id' => $this->tenant->id,
            'action' => 'billing.payment.recorded',
            'resource_id' => $invoice->id,
        ]);
    }

    /**
     * Test 4: Audit event rollback if the database transaction fails.
     */
    public function test_audit_event_rolls_back_if_database_transaction_fails(): void
    {
        $visit = $this->createVisitWithProcedures(1500.0, 1000.0, 1500.0);

        // Pre-count audit events
        $preCount = DB::table('security_audit_events')->count();

        // Attempt execution with an invalid visit that causes a database foreign key or query failure inside transaction
        try {
            DB::transaction(function () use ($visit) {
                /** @var CreateInvoiceFromVisitAction $action */
                $action = app(CreateInvoiceFromVisitAction::class);
                $action->execute($visit, $this->doctor, [
                    'payment_method' => 'cash',
                ]);

                // Deliberately trigger transaction abort
                throw new Exception('Simulated mid-transaction failure');
            });
        } catch (Exception $e) {
            $this->assertEquals('Simulated mid-transaction failure', $e->getMessage());
        }

        // Post-count must be identical: zero phantom invoices, payments, or audit events persisted
        $this->assertEquals($preCount, DB::table('security_audit_events')->count());
        $this->assertDatabaseMissing('invoices', ['visit_id' => $visit->id]);
        $this->assertDatabaseMissing('payment_transactions', ['tenant_id' => $this->tenant->id]);
    }
}
