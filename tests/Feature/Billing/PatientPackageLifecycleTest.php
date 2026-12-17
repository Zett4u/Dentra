<?php

namespace Tests\Feature\Billing;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Billing\Actions\EnrollPatientPackageAction;
use App\Domains\Billing\Actions\RecordPackagePaymentAction;
use App\Domains\Billing\Services\PatientFinancialSummaryService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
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
use App\Models\VisitTreatmentLedger;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class PatientPackageLifecycleTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenantA;
    private Tenant $tenantB;
    private Branch $branchA1;
    private Branch $branchA2;
    private Branch $branchB1;
    private User $ownerA;
    private User $staffA1;
    private User $staffA2;
    private User $doctorA1;
    private User $ownerB;
    private Patient $patientA1;
    private ClinicPackage $clinicPkgA;

    protected function setUp(): void
    {
        parent::setUp();
        MockSubscriptionProvider::clearOverrides();

        $this->tenantA = Tenant::create([
            'name' => 'Clinic Alpha',
            'slug' => 'alpha-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);
        $this->branchA1 = Branch::create(['tenant_id' => $this->tenantA->id, 'name' => 'Makati', 'slug' => 'mkt-' . uniqid(), 'status' => 'active']);
        $this->branchA2 = Branch::create(['tenant_id' => $this->tenantA->id, 'name' => 'BGC', 'slug' => 'bgc-' . uniqid(), 'status' => 'active']);

        $this->ownerA = User::create(['first_name' => 'Vic', 'last_name' => 'Owner', 'email' => 'owner.' . uniqid() . '@test.com', 'password' => bcrypt('pw'), 'role' => 'admin', 'status' => 'active']);
        $this->staffA1 = User::create(['first_name' => 'Ana', 'last_name' => 'Staff', 'email' => 'staff1.' . uniqid() . '@test.com', 'password' => bcrypt('pw'), 'role' => 'staff', 'status' => 'active']);
        $this->staffA2 = User::create(['first_name' => 'Ben', 'last_name' => 'BgcStaff', 'email' => 'staff2.' . uniqid() . '@test.com', 'password' => bcrypt('pw'), 'role' => 'staff', 'status' => 'active']);
        $this->doctorA1 = User::create(['first_name' => 'Dan', 'last_name' => 'Doc', 'email' => 'doc.' . uniqid() . '@test.com', 'password' => bcrypt('pw'), 'role' => 'doctor', 'status' => 'active']);

        TenantMembership::create(['tenant_id' => $this->tenantA->id, 'user_id' => $this->ownerA->id, 'role' => 'org_owner', 'status' => 'active']);
        TenantMembership::create(['tenant_id' => $this->tenantA->id, 'user_id' => $this->staffA1->id, 'role' => 'staff', 'status' => 'active']);
        TenantMembership::create(['tenant_id' => $this->tenantA->id, 'user_id' => $this->staffA2->id, 'role' => 'staff', 'status' => 'active']);
        TenantMembership::create(['tenant_id' => $this->tenantA->id, 'user_id' => $this->doctorA1->id, 'role' => 'doctor', 'status' => 'active']);

        BranchMembership::create(['tenant_id' => $this->tenantA->id, 'branch_id' => $this->branchA1->id, 'user_id' => $this->ownerA->id, 'role' => 'branch_admin', 'status' => 'active']);
        BranchMembership::create(['tenant_id' => $this->tenantA->id, 'branch_id' => $this->branchA1->id, 'user_id' => $this->staffA1->id, 'role' => 'staff', 'status' => 'active']);
        BranchMembership::create(['tenant_id' => $this->tenantA->id, 'branch_id' => $this->branchA2->id, 'user_id' => $this->staffA2->id, 'role' => 'staff', 'status' => 'active']);
        BranchMembership::create(['tenant_id' => $this->tenantA->id, 'branch_id' => $this->branchA1->id, 'user_id' => $this->doctorA1->id, 'role' => 'doctor', 'status' => 'active']);

        $this->tenantB = Tenant::create(['name' => 'Clinic Beta', 'slug' => 'beta-' . uniqid(), 'status' => 'active', 'timezone' => 'Asia/Manila', 'currency' => 'PHP']);
        $this->branchB1 = Branch::create(['tenant_id' => $this->tenantB->id, 'name' => 'Cebu', 'slug' => 'ceb-' . uniqid(), 'status' => 'active']);
        $this->ownerB = User::create(['first_name' => 'Max', 'last_name' => 'Beta', 'email' => 'betaboss.' . uniqid() . '@test.com', 'password' => bcrypt('pw'), 'role' => 'admin', 'status' => 'active']);
        TenantMembership::create(['tenant_id' => $this->tenantB->id, 'user_id' => $this->ownerB->id, 'role' => 'org_owner', 'status' => 'active']);
        BranchMembership::create(['tenant_id' => $this->tenantB->id, 'branch_id' => $this->branchB1->id, 'user_id' => $this->ownerB->id, 'role' => 'branch_admin', 'status' => 'active']);

        $crypto = app(PatientCryptoService::class);
        $phoneEnc = $crypto->encryptPhone('+639171112233');
        $emailEnc = $crypto->encryptEmail('pkgpat@test.com');

        $this->patientA1 = Patient::create([
            'tenant_id' => $this->tenantA->id,
            'primary_branch_id' => $this->branchA1->id,
            'chart_number' => 'PKG-100',
            'first_name' => 'Maria',
            'last_name' => 'Clara',
            'dob' => '1992-03-14',
            'gender' => 'female',
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $this->patientA1->id,
            'branch_id' => $this->branchA1->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);

        $this->clinicPkgA = ClinicPackage::create([
            'tenant_id' => $this->tenantA->id,
            'package_name' => 'Testing package 1',
            'payment_type' => 'Installment',
            'discount_percent' => 0,
            'contract_amount' => 20000.00,
            'status' => 'ACTIVE',
            'created_by' => $this->ownerA->id,
        ]);
    }

    private function setContexts(Tenant $tenant, Branch $branch, User $user): void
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

    private function enrollAndPay(float $paymentAmount = 9000.00): PatientPackage
    {
        $this->setContexts($this->tenantA, $this->branchA1, $this->ownerA);

        $enrolled = app(EnrollPatientPackageAction::class)->execute($this->patientA1->id, $this->clinicPkgA->id, $this->ownerA->id, 'Initial ortho contract');
        if ($paymentAmount > 0) {
            app(RecordPackagePaymentAction::class)->execute($enrolled->id, $paymentAmount, $this->staffA1->id, 'January Downpayment', 'cash');
        }

        return $enrolled->fresh(['payments', 'package']);
    }

    private function actAs(User $user, Tenant $tenant, Branch $branch): void
    {
        $this->setContexts($tenant, $branch, $user);
        $this->actingAs($user)
            ->withSession([
                'active_tenant_id' => $tenant->id,
                'active_branch_id' => $branch->id,
            ]);
    }

    public function test_authorized_cancel_preserves_payments_invoices_and_ledger_without_automatic_refund(): void
    {
        $pkg = $this->enrollAndPay(9000.00);
        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'doctor_id' => $this->doctorA1->id,
            'ledger_date' => '2026-12-01',
            'finding' => 'Malocclusion',
            'remarks' => 'Bracket Bonding',
            'status' => 'completed',
            'fee' => 2500.00,
            'discount_amount' => 0.00,
            'paid_amount' => 2500.00,
        ]);

        $this->actAs($this->staffA1, $this->tenantA, $this->branchA1);

        $res = $this->postJson("/app/patients/packages/{$pkg->id}/cancel", [
            'reason' => 'Patient relocated out of city',
        ]);

        $res->assertOk()
            ->assertJsonPath('patient_package.status', 'CANCELLED')
            ->assertJsonPath('patient_package.cancellation_reason', 'Patient relocated out of city');

        $this->setContexts($this->tenantA, $this->branchA1, $this->staffA1);
        $fresh = PatientPackage::findOrFail($pkg->id);
        $this->assertSame('CANCELLED', $fresh->status);
        $this->assertSame($this->staffA1->id, (int) $fresh->cancelled_by_user_id);
        $this->assertNotNull($fresh->cancelled_at);
        $this->assertEquals(9000.00, (float) $fresh->amount_paid);
        $this->assertEquals(11000.00, (float) $fresh->remaining_balance);

        // Payments, Invoices, PaymentTransactions, and completed procedures remain intact without fake refund
        $this->assertSame(1, PackagePayment::where('patient_package_id', $pkg->id)->where('status', 'completed')->count());
        $this->assertSame(1, Invoice::where('patient_id', $this->patientA1->id)->where('payment_status', 'paid')->count());
        $this->assertSame(0, PaymentTransaction::where('tenant_id', $this->tenantA->id)->where('action', 'refund')->count());
        $this->assertSame(1, VisitTreatmentLedger::where('patient_id', $this->patientA1->id)->where('status', 'completed')->count());

        // Subscription due stops collecting on cancelled package
        $summary = app(PatientFinancialSummaryService::class)->forPatient($this->tenantA->id, $this->patientA1->id);
        $this->assertEquals(0.0, $summary['package_remaining_balance']);

        // Future payments rejected
        $payAttempt = $this->postJson("/app/patients/packages/{$pkg->id}/payments", [
            'amount' => 1000,
            'remarks' => 'February',
        ]);
        $payAttempt->assertStatus(422);
    }

    public function test_authorized_void_preserves_financial_audit_history_and_requires_void_capability(): void
    {
        $pkg = $this->enrollAndPay(5000.00);

        // Reception staff without billing.void_invoice receives 403
        $this->actAs($this->staffA1, $this->tenantA, $this->branchA1);
        $this->postJson("/app/patients/packages/{$pkg->id}/void", [
            'reason' => 'Duplicate test enrollment',
        ])->assertStatus(403);

        // Owner/Admin voids cleanly
        $this->actAs($this->ownerA, $this->tenantA, $this->branchA1);
        $res = $this->postJson("/app/patients/packages/{$pkg->id}/void", [
            'reason' => 'Test enrollment entered by mistake',
        ]);

        $res->assertOk()
            ->assertJsonPath('patient_package.status', 'VOIDED')
            ->assertJsonPath('patient_package.void_reason', 'Test enrollment entered by mistake');

        $this->setContexts($this->tenantA, $this->branchA1, $this->ownerA);
        $fresh = PatientPackage::findOrFail($pkg->id);
        $this->assertSame('VOIDED', $fresh->status);
        $this->assertSame($this->ownerA->id, (int) $fresh->voided_by_user_id);
        $this->assertNotNull($fresh->voided_at);
        // Paid amount & invoice preserved (no silent erasure or automatic refund)
        $this->assertEquals(5000.00, (float) $fresh->amount_paid);
        $this->assertSame(1, PackagePayment::where('patient_package_id', $pkg->id)->count());
        $this->assertSame(0, PaymentTransaction::where('tenant_id', $this->tenantA->id)->where('action', 'refund')->count());

        $summary = app(PatientFinancialSummaryService::class)->forPatient($this->tenantA->id, $this->patientA1->id);
        $this->assertEquals(0.0, $summary['package_remaining_balance']);

        // Future payment blocked on VOIDED package
        $this->postJson("/app/patients/packages/{$pkg->id}/payments", [
            'amount' => 500,
            'remarks' => 'Feb',
        ])->assertStatus(422);
    }

    public function test_missing_reason_and_duplicate_or_conflicting_transitions_are_rejected(): void
    {
        $pkg = $this->enrollAndPay(1000.00);
        $this->actAs($this->ownerA, $this->tenantA, $this->branchA1);

        // Missing or too-short reason
        $this->postJson("/app/patients/packages/{$pkg->id}/cancel", ['reason' => ''])->assertStatus(422);
        $this->postJson("/app/patients/packages/{$pkg->id}/void", ['reason' => 'no'])->assertStatus(422);

        // Cancel once
        $this->postJson("/app/patients/packages/{$pkg->id}/cancel", ['reason' => 'Valid termination reason'])->assertOk();

        // Duplicate cancel rejected (concurrency / double-submit guard)
        $this->postJson("/app/patients/packages/{$pkg->id}/cancel", ['reason' => 'Duplicate cancel'])->assertStatus(422);

        // Voiding an already cancelled package rejected
        $this->postJson("/app/patients/packages/{$pkg->id}/void", ['reason' => 'Attempt void after cancel'])->assertStatus(422);
    }

    public function test_cross_branch_cross_tenant_and_membership_history_feed_enforced(): void
    {
        $pkg = $this->enrollAndPay(9000.00);

        // Cross-branch staff (branchA2) blocked with 403
        $this->actAs($this->staffA2, $this->tenantA, $this->branchA2);
        $this->postJson("/app/patients/packages/{$pkg->id}/cancel", ['reason' => 'Unauthorized branch attempt'])
            ->assertStatus(403);

        // Cross-tenant owner gets 404 (prevents existence leak)
        $this->actAs($this->ownerB, $this->tenantB, $this->branchB1);
        $this->postJson("/app/patients/packages/{$pkg->id}/void", ['reason' => 'Cross tenant attempt'])
            ->assertStatus(404);

        // Membership history returns enrolled, payment, and void events
        $this->actAs($this->ownerA, $this->tenantA, $this->branchA1);
        $this->postJson("/app/patients/packages/{$pkg->id}/void", ['reason' => 'Audit history check'])->assertOk();

        $histRes = $this->getJson("/app/patients/{$this->patientA1->id}/packages");
        $histRes->assertOk()
            ->assertJsonPath('permissions.can_void', true);

        $eventTypes = collect($histRes->json('membership_history'))->pluck('event_type')->all();
        $this->assertContains('enrolled', $eventTypes);
        $this->assertContains('payment', $eventTypes);
        $this->assertContains('voided', $eventTypes);
    }

    public function test_readonly_subscription_blocks_package_cancel_and_void(): void
    {
        $pkg = $this->enrollAndPay(2000.00);

        MockSubscriptionProvider::setMockOverride(
            $this->tenantA->id,
            new TenantEffectiveAccess(
                SubscriptionState::EXPIRED,
                'clinic-pro',
                ['billing' => true, 'clinic_billing' => true]
            )
        );

        $this->actAs($this->ownerA, $this->tenantA, $this->branchA1);
        $this->postJson("/app/patients/packages/{$pkg->id}/cancel", ['reason' => 'Expired mode test'])
            ->assertStatus(403);
        $this->postJson("/app/patients/packages/{$pkg->id}/void", ['reason' => 'Expired mode test'])
            ->assertStatus(403);
    }

    public function test_package_replacement_populates_structured_cancellation_audit_columns(): void
    {
        $oldPkg = $this->enrollAndPay(3000.00);
        $newClinicPkg = ClinicPackage::create([
            'tenant_id' => $this->tenantA->id,
            'package_name' => 'Self-Ligating Upgrade',
            'payment_type' => 'Installment',
            'discount_percent' => 0,
            'contract_amount' => 35000.00,
            'status' => 'ACTIVE',
            'created_by' => $this->ownerA->id,
        ]);

        $this->actAs($this->staffA1, $this->tenantA, $this->branchA1);
        $this->postJson("/app/patients/{$this->patientA1->id}/packages/enroll", [
            'package_id' => $newClinicPkg->id,
            'replace_active' => true,
            'replacement_reason' => 'Patient upgraded braces contract',
        ])->assertStatus(201);

        $this->setContexts($this->tenantA, $this->branchA1, $this->staffA1);
        $superseded = PatientPackage::findOrFail($oldPkg->id);
        $this->assertSame('CANCELLED', $superseded->status);
        $this->assertNotNull($superseded->cancelled_at);
        $this->assertSame($this->staffA1->id, (int) $superseded->cancelled_by_user_id);
        $this->assertStringContainsString('Patient upgraded braces contract', (string) $superseded->cancellation_reason);
    }
}
