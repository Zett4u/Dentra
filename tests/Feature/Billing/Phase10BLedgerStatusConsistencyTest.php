<?php

namespace Tests\Feature\Billing;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Admin\Services\ClinicAdminWorkspaceService;
use App\Domains\Billing\Actions\RecordPaymentTransactionAction;
use App\Domains\Migration\Services\LegacyMigrationService;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\Patient;
use App\Models\PaymentTransaction;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use DomainException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\File;
use Tests\TestCase;

class Phase10BLedgerStatusConsistencyTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private Branch $branch;

    private User $owner;

    private Tenant $otherTenant;

    private Branch $otherBranch;

    private User $otherOwner;

    private Patient $patient;

    private string $tempDir;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tempDir = storage_path('framework/testing/phase10b_' . uniqid('', true));
        File::ensureDirectoryExists($this->tempDir . '/backup');

        $this->tenant = Tenant::create([
            'name' => 'Dominguez Phase 10B Clinic',
            'slug' => 'dominguez-p10b-' . uniqid(),
            'xoftware_org_id' => 'org-p10b-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'default_clinical_chart' => 'split',
        ]);
        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'clinic-pro',
            'status' => 'active',
            'effective_from' => now()->subDay(),
            'expires_at' => now()->addYear(),
            'entitlements' => ['patients' => true, 'appointments' => true, 'emr' => true, 'clinic_billing' => true, 'queue' => true],
        ]);
        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Main Branch',
            'slug' => 'main-' . uniqid(),
            'status' => 'active',
        ]);
        $this->owner = User::create([
            'first_name' => 'Owner',
            'last_name' => 'Dominguez',
            'email' => 'owner.p10b.' . uniqid() . '@dentra.local',
            'password' => bcrypt('password'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->owner->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->owner->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        $this->patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'primary_branch_id' => $this->branch->id,
            'chart_number' => 'LEG-10B-001',
            'first_name' => 'Test',
            'last_name' => 'Patient',
            'status' => 'active',
        ]);

        // Second isolated tenant
        $this->otherTenant = Tenant::create([
            'name' => 'Other Clinic P10B',
            'slug' => 'other-p10b-' . uniqid(),
            'xoftware_org_id' => 'org-other-p10b-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);
        TenantSubscription::create([
            'tenant_id' => $this->otherTenant->id,
            'plan_code' => 'clinic-pro',
            'status' => 'active',
            'effective_from' => now()->subDay(),
            'expires_at' => now()->addYear(),
            'entitlements' => ['patients' => true, 'clinic_billing' => true],
        ]);
        $this->otherBranch = Branch::create([
            'tenant_id' => $this->otherTenant->id,
            'name' => 'Other Branch',
            'slug' => 'other-' . uniqid(),
            'status' => 'active',
        ]);
        $this->otherOwner = User::create([
            'first_name' => 'Other',
            'last_name' => 'Owner',
            'email' => 'other.p10b.' . uniqid() . '@dentra.local',
            'password' => bcrypt('password'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->otherTenant->id,
            'user_id' => $this->otherOwner->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->otherTenant->id,
            'branch_id' => $this->otherBranch->id,
            'user_id' => $this->otherOwner->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);
    }

    protected function tearDown(): void
    {
        if (isset($this->tempDir) && is_dir($this->tempDir)) {
            File::deleteDirectory($this->tempDir);
        }

        parent::tearDown();
    }

    public function test_billing_index_patient_ledger_csv_export_dashboard_and_duplicate_guard_are_consistent_across_all_canonical_cases(): void
    {
        // Case 1: Invoice #56 pattern (stale DB 'unpaid', verified ₱400 tx, ₱0 balance)
        $inv56 = Invoice::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'invoice_number' => 'INV-20261001-5571',
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->owner->id,
            'invoice_status' => 'finalized',
            'payment_status' => 'unpaid',
            'subtotal' => 400.00,
            'discount_amount' => 0.00,
            'tax_amount' => 0.00,
            'total_amount' => 400.00,
            'amount_paid' => 400.00,
            'balance_due' => 0.00,
            'created_by_user_id' => $this->owner->id,
            'finalized_at' => '2026-10-01 17:45:05',
        ]);
        PaymentTransaction::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'invoice_id' => $inv56->id,
            'payment_number' => 'PAY-LEG-000031',
            'action' => 'payment',
            'amount' => 400.00,
            'payment_method' => 'cash',
            'reference_number' => 'LEGACY-TX-31',
            'previous_payment_status' => 'unpaid',
            'new_payment_status' => '',
            'recorded_by_user_id' => $this->owner->id,
            'reason' => 'Desk Universal Checkout',
            'recorded_at' => '2026-10-01 17:45:05',
        ]);

        // Case 2: Invoice #4 pattern (stale DB 'unpaid', verified ₱2,000 tx, ₱800 due)
        $inv4 = Invoice::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'invoice_number' => 'INV-20260827-5694',
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->owner->id,
            'invoice_status' => 'finalized',
            'payment_status' => 'unpaid',
            'subtotal' => 2800.00,
            'discount_amount' => 0.00,
            'tax_amount' => 0.00,
            'total_amount' => 2800.00,
            'amount_paid' => 2000.00,
            'balance_due' => 800.00,
            'created_by_user_id' => $this->owner->id,
            'finalized_at' => '2026-08-27 12:33:34',
        ]);
        PaymentTransaction::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'invoice_id' => $inv4->id,
            'payment_number' => 'PAY-LEG-000004',
            'action' => 'payment',
            'amount' => 2000.00,
            'payment_method' => 'cash',
            'reference_number' => 'LEGACY-TX-4',
            'previous_payment_status' => 'unpaid',
            'new_payment_status' => '',
            'recorded_by_user_id' => $this->owner->id,
            'reason' => 'Doctor Chair Visit Checkout',
            'recorded_at' => '2026-08-27 12:33:34',
        ]);

        // Case 3: Truly unpaid invoice (₱800 due, 0 tx)
        $invUnpaid = Invoice::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'invoice_number' => 'INV-20260827-2286',
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->owner->id,
            'invoice_status' => 'finalized',
            'payment_status' => 'unpaid',
            'subtotal' => 800.00,
            'discount_amount' => 0.00,
            'tax_amount' => 0.00,
            'total_amount' => 800.00,
            'amount_paid' => 0.00,
            'balance_due' => 800.00,
            'created_by_user_id' => $this->owner->id,
            'finalized_at' => '2026-08-27 14:00:00',
        ]);

        // Case 4: Header-only paid package invoice (0 tx, amount_paid == total_amount)
        $invPkg = Invoice::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'invoice_number' => 'INV-PKG-00001',
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->owner->id,
            'invoice_status' => 'finalized',
            'payment_status' => 'paid',
            'subtotal' => 15000.00,
            'discount_amount' => 0.00,
            'tax_amount' => 0.00,
            'total_amount' => 15000.00,
            'amount_paid' => 15000.00,
            'balance_due' => 0.00,
            'created_by_user_id' => $this->owner->id,
            'finalized_at' => '2026-08-28 09:00:00',
        ]);
        InvoiceItem::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'invoice_id' => $invPkg->id,
            'source_type' => 'package',
            'service_name_snapshot' => 'Legacy Package Installment',
            'unit_price_snapshot' => 15000.00,
            'quantity' => 1,
            'discount_amount' => 0.00,
            'line_total' => 15000.00,
        ]);

        // Case 5: Zero-value finalized invoice (total=0.00, paid=0.00, balance=0.00)
        $invZero = Invoice::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'invoice_number' => 'INV-20260829-5943',
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->owner->id,
            'invoice_status' => 'finalized',
            'payment_status' => 'paid',
            'subtotal' => 0.00,
            'discount_amount' => 0.00,
            'tax_amount' => 0.00,
            'total_amount' => 0.00,
            'amount_paid' => 0.00,
            'balance_due' => 0.00,
            'created_by_user_id' => $this->owner->id,
            'finalized_at' => '2026-08-29 10:00:00',
        ]);

        // Isolated invoice on Tenant B
        $otherPatient = Patient::create([
            'tenant_id' => $this->otherTenant->id,
            'primary_branch_id' => $this->otherBranch->id,
            'chart_number' => 'OTH-001',
            'first_name' => 'Foreign',
            'last_name' => 'Patient',
            'status' => 'active',
        ]);
        $otherInv = Invoice::withoutGlobalScopes()->create([
            'tenant_id' => $this->otherTenant->id,
            'branch_id' => $this->otherBranch->id,
            'invoice_number' => 'INV-OTH-999',
            'patient_id' => $otherPatient->id,
            'doctor_id' => $this->otherOwner->id,
            'invoice_status' => 'finalized',
            'payment_status' => 'unpaid',
            'subtotal' => 500.00,
            'discount_amount' => 0.00,
            'tax_amount' => 0.00,
            'total_amount' => 500.00,
            'amount_paid' => 500.00,
            'balance_due' => 0.00,
            'created_by_user_id' => $this->otherOwner->id,
        ]);

        // 1. Billing Index (?status=unpaid vs ?status=paid & KPI summary)
        $session = ['active_tenant_id' => $this->tenant->id, 'active_branch_id' => $this->branch->id];
        $resUnpaid = $this->actingAs($this->owner)->withSession($session)
            ->getJson('/app/billing?status=unpaid');
        $resUnpaid->assertOk();
        $unpaidProps = $resUnpaid->json();
        $unpaidIds = collect($unpaidProps['invoices'])->pluck('id')->all();
        $this->assertNotContains($inv56->id, $unpaidIds);
        $this->assertNotContains($invZero->id, $unpaidIds);
        $this->assertNotContains($invPkg->id, $unpaidIds);
        $this->assertContains($inv4->id, $unpaidIds);
        $this->assertContains($invUnpaid->id, $unpaidIds);
        $this->assertSame(2, $unpaidProps['summary']['unpaid_count']);
        $this->assertSame(3, $unpaidProps['summary']['paid_count']);

        $resPaid = $this->actingAs($this->owner)->withSession($session)
            ->getJson('/app/billing?status=paid');
        $resPaid->assertOk();
        $paidInvoices = collect($resPaid->json('invoices'))->keyBy('id');
        $this->assertTrue($paidInvoices->has($inv56->id));
        $this->assertSame('paid', $paidInvoices[$inv56->id]['payment_status']);
        $this->assertSame('paid', $paidInvoices[$invPkg->id]['payment_status']);
        $this->assertSame(15000, $paidInvoices[$invPkg->id]['amount_paid']);
        $this->assertSame('paid', $paidInvoices[$invZero->id]['payment_status']);
        $this->assertFalse($paidInvoices->has($inv4->id));

        // 2. Patient Workspace & Billing Ledger JSON check (#56 paid w/ PAY-LEG-000031, #4 partial w/ PAY-LEG-000004, #zero paid)
        $patRes = $this->actingAs($this->owner)->withSession($session)
            ->getJson("/app/patients/{$this->patient->id}");
        $patRes->assertOk();
        $patBilling = collect($patRes->json('patient.billing'))->keyBy('id');
        $this->assertSame('paid', $patBilling[$inv56->id]['payment_status']);
        $this->assertSame('PAY-LEG-000031', $patBilling[$inv56->id]['payments'][0]['payment_number']);
        $this->assertSame(400, $patBilling[$inv56->id]['payments'][0]['amount']);
        $this->assertSame(0, $patBilling[$inv56->id]['balance_due']);

        $this->assertSame('partial', $patBilling[$inv4->id]['payment_status']);
        $this->assertSame('PAY-LEG-000004', $patBilling[$inv4->id]['payments'][0]['payment_number']);
        $this->assertSame(2000, $patBilling[$inv4->id]['payments'][0]['amount']);
        $this->assertSame(800, $patBilling[$inv4->id]['balance_due']);

        $this->assertSame('paid', $patBilling[$invZero->id]['payment_status']);
        $this->assertSame('paid', $patBilling[$invPkg->id]['payment_status']);
        $this->assertSame('unpaid', $patBilling[$invUnpaid->id]['payment_status']);

        // 3. Dashboard / Reports KPI parity with Billing summary (2 open invoices = ₱1,600.00)
        $membership = TenantMembership::where('tenant_id', $this->tenant->id)->where('user_id', $this->owner->id)->firstOrFail();
        TenantContext::set(TenantContext::fromMembership($this->tenant, $this->owner, $membership));
        BranchContext::set(new BranchContext(
            $this->branch->id,
            $this->tenant->id,
            $this->branch->name,
            (string) $this->branch->status,
            $this->owner->id,
            'branch_admin',
            true,
            $this->branch
        ));
        $ws = app(ClinicAdminWorkspaceService::class);
        $ctx = $ws->resolveContext($this->owner, $this->tenant->id, $this->branch->id, request());
        $overview = $ws->buildDashboardOverview($this->tenant->id, $ctx);
        $reports = $ws->getReportsData($this->tenant->id, $ctx);
        TenantContext::clear();
        BranchContext::clear();
        $this->assertSame(2, $overview['collections']['open_invoices_count']);
        $this->assertSame(1600.0, (float) $overview['collections']['outstanding_balance']);
        $this->assertSame(2, $reports['overview']['collections']['open_invoices_count']);
        $this->assertSame(1600.0, (float) $reports['overview']['collections']['outstanding_balance']);
        $this->actingAs($this->owner)->withSession($session)->get('/app/foundation')->assertOk();
        $this->actingAs($this->owner)->withSession($session)->get('/app/admin/reports')->assertOk();

        // 4. CSV export uses canonical statuses
        $csvRes = $this->actingAs($this->owner)->withSession($session)->get('/app/billing?export=csv');
        $csvRes->assertOk();
        $csv = $csvRes->streamedContent();
        $this->assertStringContainsString('INV-20261001-5571', $csv);
        $this->assertMatchesRegularExpression('/INV-20261001-5571[^\n]*,PAID,CLINICAL/', $csv);
        $this->assertMatchesRegularExpression('/INV-20260827-5694[^\n]*,PARTIAL,CLINICAL/', $csv);
        $this->assertMatchesRegularExpression('/INV-20260829-5943[^\n]*,PAID,CLINICAL/', $csv);

        // 5. Duplicate payment prevention on #56 & #zero despite stale/zero state, plus partial remaining collection cap on #4
        $this->actingAs($this->owner)->withSession($session)
            ->postJson("/app/billing/invoices/{$inv56->id}/payments", [
                'amount' => 400.00,
                'payment_method' => 'cash',
                'idempotency_key' => 'p10b-dup-56',
            ])->assertStatus(422);

        $this->actingAs($this->owner)->withSession($session)
            ->postJson("/app/billing/invoices/{$invZero->id}/payments", [
                'amount' => 10.00,
                'payment_method' => 'cash',
                'idempotency_key' => 'p10b-dup-zero',
            ])->assertStatus(422);

        $this->actingAs($this->owner)->withSession($session)
            ->postJson("/app/billing/invoices/{$inv4->id}/payments", [
                'amount' => 900.00,
                'payment_method' => 'cash',
                'idempotency_key' => 'p10b-over-4',
            ])->assertStatus(422);
    }

    public function test_tenant_isolation_and_reversible_reconcile_command_work_without_touching_header_only_or_other_tenants(): void
    {
        $inv56 = Invoice::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'invoice_number' => 'INV-20261001-5571',
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->owner->id,
            'invoice_status' => 'finalized',
            'payment_status' => 'unpaid',
            'subtotal' => 400.00,
            'discount_amount' => 0.00,
            'tax_amount' => 0.00,
            'total_amount' => 400.00,
            'amount_paid' => 400.00,
            'balance_due' => 0.00,
            'created_by_user_id' => $this->owner->id,
        ]);
        PaymentTransaction::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'invoice_id' => $inv56->id,
            'payment_number' => 'PAY-LEG-000031',
            'action' => 'payment',
            'amount' => 400.00,
            'payment_method' => 'cash',
            'reference_number' => 'LEGACY-TX-31',
            'previous_payment_status' => 'unpaid',
            'new_payment_status' => '',
            'recorded_by_user_id' => $this->owner->id,
            'recorded_at' => now(),
        ]);

        // Cross-tenant GET forbidden / 404
        $this->actingAs($this->otherOwner)
            ->withSession(['active_tenant_id' => $this->otherTenant->id, 'active_branch_id' => $this->otherBranch->id])
            ->get("/app/billing/invoices/{$inv56->id}")
            ->assertStatus(404);

        // Default invocation without --apply is fail-closed dry-run and touches nothing
        $dryExit = Artisan::call('dentra:reconcile-invoice-statuses', [
            '--tenant' => $this->tenant->id,
            '--invoice-ids' => (string) $inv56->id,
            '--json' => true,
        ]);
        $this->assertSame(0, $dryExit);
        $dryJson = json_decode(Artisan::output(), true, 512, JSON_THROW_ON_ERROR);
        $this->assertTrue($dryJson['dry_run']);
        $this->assertSame(1, $dryJson['invoice_changes_count']);
        $this->assertSame('unpaid', $inv56->fresh()->payment_status);

        // Live scoped run requires --apply, updates DB & writes audit trail, then rollback restores original
        $runExit = Artisan::call('dentra:reconcile-invoice-statuses', [
            '--tenant' => $this->tenant->id,
            '--invoice-ids' => (string) $inv56->id,
            '--apply' => true,
            '--json' => true,
        ]);
        $this->assertSame(0, $runExit);
        $runJson = json_decode(Artisan::output(), true, 512, JSON_THROW_ON_ERROR);
        $this->assertSame('paid', $inv56->fresh()->payment_status);
        $this->assertSame('paid', PaymentTransaction::withoutGlobalScopes()->where('invoice_id', $inv56->id)->value('new_payment_status'));

        $rbExit = Artisan::call('dentra:reconcile-invoice-statuses', [
            '--tenant' => $this->tenant->id,
            '--rollback' => true,
            '--audit-id' => $runJson['audit_event_id'],
        ]);
        $this->assertSame(0, $rbExit);
        $this->assertSame('unpaid', $inv56->fresh()->payment_status);
        $this->assertSame('', PaymentTransaction::withoutGlobalScopes()->where('invoice_id', $inv56->id)->value('new_payment_status'));
    }

    public function test_legacy_migration_derives_canonical_paid_and_partial_status_for_blank_or_stale_legacy_invoices(): void
    {
        $sqlPath = $this->tempDir . '/legacy_blank_statuses.sql';
        file_put_contents($sqlPath, <<<'SQL'
INSERT INTO `users` (`id`, `full_name`, `email`, `role`, `is_walk_in`, `account_enabled`, `birthday`, `gender`, `phone`) VALUES
(101, 'Blank Status Patient', 'blank.p10b@example.com', 'patient', 0, 1, '1991-01-01', 'female', '09171230001');

INSERT INTO `invoices` (`invoice_id`, `invoice_number`, `patient_id`, `doctor_id`, `invoice_status`, `payment_status`, `subtotal`, `total`, `created_by_user_id`, `finalized_at`) VALUES
(56, 'INV-20261001-5571', 101, 1, 'ready', '', 400.00, 400.00, 1, '2026-10-01 17:45:05'),
(4, 'INV-20260827-5694', 101, 1, 'ready', 'unpaid', 2800.00, 2800.00, 1, '2026-08-27 12:33:34'),
(7, 'INV-20260827-2286', 101, 1, 'ready', 'unpaid', 800.00, 800.00, 1, '2026-08-27 14:00:00');

INSERT INTO `payment_transactions` (`transaction_id`, `invoice_id`, `action`, `amount`, `previous_payment_status`, `new_payment_status`, `recorded_by_user_id`, `reason`, `recorded_at`) VALUES
(31, 56, 'payment', 400.00, 'unpaid', '', 1, 'Desk Universal Checkout', '2026-10-01 17:45:05'),
(4, 4, 'payment', 2000.00, 'unpaid', '', 1, 'Doctor Chair Visit Checkout', '2026-08-27 12:33:34');
SQL);

        $proofPath = $this->tempDir . '/backup/p10b_proof.json';
        file_put_contents($proofPath, json_encode([
            'backup_id' => 'BKP-P10B',
            'source_environment' => 'testing',
            'database_name' => (string) config('database.connections.mysql.database'),
            'created_at' => now()->subMinute()->toIso8601String(),
            'db_dump_sha256' => hash('sha256', 'db'),
            'attachments_included' => false,
            'attachments_file_count' => 0,
            'attachments_omission_reason' => 'Test fixture',
            'source_sql_sha256' => hash_file('sha256', $sqlPath),
            'isolated_restore_verified' => true,
            'restoration_target' => 'tmp',
            'restoration_verified_at' => now()->toIso8601String(),
            'restoration_summary' => 'ok',
        ]));

        $exit = Artisan::call('dentra:migrate-legacy', [
            '--source' => $sqlPath,
            '--tenant' => $this->tenant->id,
            '--branch' => $this->branch->id,
            '--batch' => 'P10B-TEST-01',
            '--backup-proof' => $proofPath,
            '--json' => true,
        ]);
        $out = Artisan::output();
        $this->assertSame(0, $exit, $out);
        $report = json_decode($out, true, 512, JSON_THROW_ON_ERROR);

        $this->assertTrue($report['reconciled']);

        $migrated56 = Invoice::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->where('invoice_number', 'INV-20261001-5571')->firstOrFail();
        $migrated4 = Invoice::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->where('invoice_number', 'INV-20260827-5694')->firstOrFail();
        $migrated7 = Invoice::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->where('invoice_number', 'INV-20260827-2286')->firstOrFail();

        $this->assertSame('paid', $migrated56->payment_status);
        $this->assertSame(0.00, (float) $migrated56->balance_due);
        $this->assertSame('paid', PaymentTransaction::withoutGlobalScopes()->where('invoice_id', $migrated56->id)->value('new_payment_status'));

        $this->assertSame('partial', $migrated4->payment_status);
        $this->assertSame(800.00, (float) $migrated4->balance_due);
        $this->assertSame('partial', PaymentTransaction::withoutGlobalScopes()->where('invoice_id', $migrated4->id)->value('new_payment_status'));

        $this->assertSame('unpaid', $migrated7->payment_status);
        $this->assertSame(800.00, (float) $migrated7->balance_due);
    }
}
