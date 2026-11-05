<?php

namespace Tests\Feature\QA;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Billing\Actions\RecordPaymentTransactionAction;
use App\Domains\Clinical\Actions\CompleteClinicalEncounterAction;
use App\Domains\Clinical\Actions\InitializeClinicalEncounterAction;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\Branch;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\PatientToothRecord;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\Tenant;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use DomainException;
use Illuminate\Support\Facades\Artisan;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Tests\TestCase;

class ClinicQaLabVerificationTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        Artisan::call('dentra:qa-fixtures', ['--scenario' => 'all']);
    }

    public function test_qa_clinic_01_starter_clinic_fixture_integrity(): void
    {
        $tenant = Tenant::withoutGlobalScopes()->where('slug', 'qa-starter-clinic')->firstOrFail();
        $sub = TenantSubscription::withoutGlobalScopes()->where('tenant_id', $tenant->id)->firstOrFail();
        $this->assertEquals(SubscriptionState::ACTIVE, $sub->status);
        $this->assertEquals('clinic-starter', $sub->plan_code);

        $patients = Patient::withoutGlobalScopes()->where('tenant_id', $tenant->id)->get();
        $this->assertGreaterThanOrEqual(3, $patients->count());

        $doctor = User::findByEmail('doctor.starter@synthetic.xoftware.internal');
        $this->assertNotNull($doctor);
        $this->assertTrue($doctor->isVerifiedDentist($tenant->id));
    }

    public function test_qa_clinic_02_digital_index_card_and_financial_ledger_reconciliation(): void
    {
        $tenant = Tenant::withoutGlobalScopes()->where('slug', 'qa-pro-clinic')->firstOrFail();
        $doctor = User::findByEmail('doctor.pro@synthetic.xoftware.internal');
        $branch = Branch::withoutGlobalScopes()->where('tenant_id', $tenant->id)->firstOrFail();

        TenantContext::set(new TenantContext(
            tenantId: (int) $tenant->id,
            tenantSlug: (string) $tenant->slug,
            tenantName: (string) $tenant->name,
            status: (string) $tenant->status,
            userId: (int) $doctor->id,
            role: 'doctor',
            tenant: $tenant
        ));

        BranchContext::set(new BranchContext(
            branchId: (int) $branch->id,
            tenantId: (int) $tenant->id,
            branchName: (string) $branch->name,
            status: (string) $branch->status,
            userId: (int) $doctor->id,
            role: 'doctor',
            isOrgAdminBypass: true,
            branch: $branch
        ));

        // Load the completed past visit with model financial numbers:
        // Gross ₱2,500, Disc ₱300, Net ₱2,200, Paid ₱1,000, Bal ₱1,200
        $visit = PatientVisit::withoutGlobalScopes()->where('tenant_id', $tenant->id)
            ->where('status', 'completed')
            ->firstOrFail();

        $action = app(InitializeClinicalEncounterAction::class);
        $context = $action->execute($visit->id, $doctor);

        $this->assertEquals(2500.00, $context['ledger']['visit_totals']['fee']);
        $this->assertEquals(300.00, $context['ledger']['visit_totals']['discount']);
        $this->assertEquals(2200.00, $context['ledger']['visit_totals']['net']);
        $this->assertEquals(1000.00, $context['ledger']['visit_totals']['paid']);
        $this->assertEquals(1200.00, $context['ledger']['visit_totals']['balance']);

        // Check authoritative invoice
        $invoice = Invoice::withoutGlobalScopes()->where('visit_id', $visit->id)->firstOrFail();
        $this->assertEquals(2200.00, (float) $invoice->total_amount);
        $this->assertEquals(1000.00, (float) $invoice->amount_paid);
        $this->assertEquals(1200.00, (float) $invoice->balance_due);
        $this->assertEquals('partial', $invoice->payment_status);

        // Record second/final payment of ₱1,200 to settle balance
        $paymentAction = app(RecordPaymentTransactionAction::class);
        $res = $paymentAction->execute($invoice, $doctor, [
            'amount' => 1200.00,
            'payment_method' => 'gcash',
            'reference_number' => 'GCASH-SETTLE-2002',
        ]);

        $this->assertTrue($res['success']);
        $this->assertEquals(2200.00, (float) $res['invoice']->amount_paid);
        $this->assertEquals(0.00, (float) $res['invoice']->balance_due);
        $this->assertEquals('paid', $res['invoice']->payment_status);

        // Assert 2 distinct traceable payment transaction records
        $payments = PaymentTransaction::withoutGlobalScopes()->where('invoice_id', $invoice->id)->get();
        $this->assertCount(2, $payments);

        // Assert Odontogram tooth records for QA-02 (FDI #46 restored, FDI #11 caries)
        $toothRecords = PatientToothRecord::withoutGlobalScopes()
            ->where('tenant_id', $tenant->id)
            ->get()
            ->keyBy('tooth_number');

        $this->assertNotEmpty($toothRecords, 'Odontogram: at least one tooth record must exist for QA-02 pro clinic');

        $this->assertTrue($toothRecords->has(46), 'Odontogram: tooth 46 (FDI #46) must have a record');
        $this->assertEquals('restored', $toothRecords->get(46)->condition, 'Odontogram: tooth 46 condition must be restored');

        $this->assertTrue($toothRecords->has(11), 'Odontogram: tooth 11 (FDI #11) must have a record');
        $this->assertEquals('caries', $toothRecords->get(11)->condition, 'Odontogram: tooth 11 condition must be caries');
        $this->assertEquals('moderate', $toothRecords->get(11)->severity, 'Odontogram: tooth 11 severity must be moderate');
    }

    public function test_qa_clinic_02_doctor_checkout_in_progress_visit(): void
    {
        $tenant = Tenant::withoutGlobalScopes()->where('slug', 'qa-pro-clinic')->firstOrFail();
        $doctor = User::findByEmail('doctor.pro@synthetic.xoftware.internal');
        $branch = Branch::withoutGlobalScopes()->where('tenant_id', $tenant->id)->firstOrFail();

        TenantContext::set(new TenantContext(
            tenantId: (int) $tenant->id,
            tenantSlug: (string) $tenant->slug,
            tenantName: (string) $tenant->name,
            status: (string) $tenant->status,
            userId: (int) $doctor->id,
            role: 'doctor',
            tenant: $tenant
        ));

        BranchContext::set(new BranchContext(
            branchId: (int) $branch->id,
            tenantId: (int) $tenant->id,
            branchName: (string) $branch->name,
            status: (string) $branch->status,
            userId: (int) $doctor->id,
            role: 'doctor',
            isOrgAdminBypass: true,
            branch: $branch
        ));

        // Find active open visit
        $visit = PatientVisit::withoutGlobalScopes()->where('tenant_id', $tenant->id)
            ->where('status', 'open')
            ->firstOrFail();

        // Complete visit with initial partial payment of ₱1,000 at POS checkout
        $completeAction = app(CompleteClinicalEncounterAction::class);
        $result = $completeAction->execute($visit, $doctor, [
            'clinical_summary' => 'Treatment finalized and discharged.',
            'follow_up_decision' => 'none',
            'payment_amount' => 1000.00,
            'payment_method' => 'cash',
            'reference_number' => 'POS-CHECKOUT-1001',
        ]);

        $this->assertTrue($result['success']);
        $this->assertEquals('completed', $result['visit']->status);
        $this->assertEquals(2200.00, (float) $result['visit']->total_billed);
        $this->assertEquals(1000.00, (float) $result['visit']->total_paid);
        $this->assertEquals(1200.00, (float) $result['visit']->balance_due);

        // Complete final payment of ₱1,200
        $invoice = Invoice::withoutGlobalScopes()->where('visit_id', $visit->id)->firstOrFail();
        $paymentAction = app(RecordPaymentTransactionAction::class);
        $payResult = $paymentAction->execute($invoice, $doctor, [
            'amount' => 1200.00,
            'payment_method' => 'card',
            'reference_number' => 'CARD-SETTLE-FINAL',
        ]);

        $this->assertEquals(0.00, (float) $payResult['invoice']->balance_due);
        $this->assertEquals('paid', $payResult['invoice']->payment_status);
    }

    public function test_qa_clinic_03_and_04_expiration_policy_enforcement(): void
    {
        $tenantGrace = Tenant::withoutGlobalScopes()->where('slug', 'qa-expired-grace-clinic')->firstOrFail();
        $subGrace = TenantSubscription::withoutGlobalScopes()->where('tenant_id', $tenantGrace->id)->firstOrFail();
        $this->assertEquals(SubscriptionState::GRACE_PERIOD, $subGrace->status);
        $this->assertTrue($subGrace->status->allowsOperationalWrites());

        $tenantLock = Tenant::withoutGlobalScopes()->where('slug', 'qa-expired-lock-clinic')->firstOrFail();
        $subLock = TenantSubscription::withoutGlobalScopes()->where('tenant_id', $tenantLock->id)->firstOrFail();
        $this->assertEquals(SubscriptionState::EXPIRED, $subLock->status);
        $this->assertFalse($subLock->status->allowsOperationalWrites());
        $this->assertTrue($subLock->status->isReadOnlyMode());
        $this->assertTrue($subLock->status->allowsDataExport());
    }

    public function test_qa_clinic_08_suspension_denies_mutations_preserves_export(): void
    {
        $tenant = Tenant::withoutGlobalScopes()->where('slug', 'qa-suspended-clinic')->firstOrFail();
        $sub = TenantSubscription::withoutGlobalScopes()->where('tenant_id', $tenant->id)->firstOrFail();
        $this->assertEquals(SubscriptionState::SUSPENDED, $sub->status);
        $this->assertFalse($sub->status->allowsOperationalWrites());
        $this->assertTrue($sub->status->isSuspended());
        $this->assertTrue($sub->status->allowsDataExport());
    }

    public function test_qa_clinic_11_multibranch_isolation(): void
    {
        $tenant = Tenant::withoutGlobalScopes()->where('slug', 'qa-multibranch-clinic')->firstOrFail();
        $b1 = Branch::withoutGlobalScopes()->where('tenant_id', $tenant->id)->where('slug', 'mb-makati')->firstOrFail();
        $b2 = Branch::withoutGlobalScopes()->where('tenant_id', $tenant->id)->where('slug', 'mb-ortigas')->firstOrFail();

        $p1 = Patient::withoutGlobalScopes()->where('tenant_id', $tenant->id)->where('chart_number', 'CHART-MB-001')->firstOrFail();
        $p2 = Patient::withoutGlobalScopes()->where('tenant_id', $tenant->id)->where('chart_number', 'CHART-MB-002')->firstOrFail();

        $this->assertNotEquals($b1->id, $b2->id);

        $doc1 = User::findByEmail('doctor.makati@synthetic.xoftware.internal');
        $doc2 = User::findByEmail('doctor.ortigas@synthetic.xoftware.internal');

        $this->assertNotNull($doc1->getActiveBranchMembership($tenant->id, $b1->id));
        $this->assertNull($doc1->getActiveBranchMembership($tenant->id, $b2->id));

        $this->assertNotNull($doc2->getActiveBranchMembership($tenant->id, $b2->id));
        $this->assertNull($doc2->getActiveBranchMembership($tenant->id, $b1->id));
    }

    public function test_qa_clinic_12_cross_org_user_membership(): void
    {
        $crossDoctor = User::findByEmail('dr.rodriguez@synthetic.xoftware.internal');
        $this->assertNotNull($crossDoctor);

        $tenantStarter = Tenant::withoutGlobalScopes()->where('slug', 'qa-starter-clinic')->firstOrFail();
        $tenantPro = Tenant::withoutGlobalScopes()->where('slug', 'qa-pro-clinic')->firstOrFail();

        $mStarter = $crossDoctor->getActiveTenantMembership($tenantStarter->id);
        $mPro = $crossDoctor->getActiveTenantMembership($tenantPro->id);

        $this->assertNotNull($mStarter);
        $this->assertNotNull($mPro);
        $this->assertEquals('doctor', $mStarter->role);
        $this->assertEquals('doctor', $mPro->role);
    }

    public function test_cross_clinic_privacy_isolation(): void
    {
        $tenantStarter = Tenant::withoutGlobalScopes()->where('slug', 'qa-starter-clinic')->firstOrFail();
        $tenantPro = Tenant::withoutGlobalScopes()->where('slug', 'qa-pro-clinic')->firstOrFail();

        $pStarter = Patient::withoutGlobalScopes()->where('tenant_id', $tenantStarter->id)->where('chart_number', 'CHART-ST-PRIVACY')->firstOrFail();
        $pPro = Patient::withoutGlobalScopes()->where('tenant_id', $tenantPro->id)->where('chart_number', 'CHART-PRO-PRIVACY')->firstOrFail();

        $this->assertNotEquals($pStarter->tenant_id, $pPro->tenant_id);
        $this->assertNotEquals($pStarter->id, $pPro->id);
        $this->assertEquals('Eduardo', $pStarter->first_name);
        $this->assertEquals('Eduardo', $pPro->first_name);

        // When scoped to Starter clinic, Pro patient must be invisible
        TenantContext::set(new TenantContext(
            tenantId: (int) $tenantStarter->id,
            tenantSlug: (string) $tenantStarter->slug,
            tenantName: (string) $tenantStarter->name,
            status: (string) $tenantStarter->status,
            userId: 1,
            role: 'doctor',
            tenant: $tenantStarter
        ));

        $found = Patient::where('first_name', 'Eduardo')->get();
        $this->assertCount(1, $found);
        $this->assertEquals($pStarter->id, $found->first()->id);
    }
}
