<?php

namespace Tests\Feature\Migration;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Admin\Services\ClinicAdminWorkspaceService;
use App\Domains\Billing\Services\PatientFinancialSummaryService;
use App\Domains\Clinical\Actions\InitializeClinicalEncounterAction;
use App\Domains\Migration\Services\LegacyMigrationService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Patient\Services\PatientProfileService;
use App\Domains\Workspace\Repositories\DigitalIndexCardRepository;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicPackage;
use App\Models\Invoice;
use App\Models\LegacyIdCrosswalk;
use App\Models\PackagePayment;
use App\Models\Patient;
use App\Models\PatientPackage;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\TreatmentPlanItem;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Tests\TestCase;

class Phase10CDataIntegrityRecoveryTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private Tenant $otherTenant;

    private Branch $branch;

    private User $admin;

    private User $doctor;

    private Patient $patient;

    private string $sqlFixturePath;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenant = Tenant::create([
            'name' => 'Dominguez Dental Aesthetic',
            'slug' => 'dominguez-p10c-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);
        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'clinic-pro',
            'status' => 'active',
            'effective_from' => now()->subDay(),
            'expires_at' => now()->addYear(),
            'entitlements' => ['patients' => true, 'appointments' => true, 'emr' => true, 'clinic_billing' => true, 'queue' => true, 'reports' => true],
        ]);
        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Main Branch',
            'slug' => 'main-' . uniqid(),
            'reply_to_email' => 'clinic@example.test',
            'status' => 'active',
            'operating_hours' => ['timezone' => 'Asia/Manila'],
        ]);

        $this->otherTenant = Tenant::create([
            'name' => 'Untouched Other Clinic',
            'slug' => 'other-p10c-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->admin = User::create([
            'first_name' => 'Zendrick',
            'last_name' => 'Owner',
            'email' => 'owner.p10c.' . uniqid() . '@dentra.local',
            'password' => bcrypt('password'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create(['tenant_id' => $this->tenant->id, 'user_id' => $this->admin->id, 'role' => 'org_owner', 'status' => 'active', 'joined_at' => now()]);
        BranchMembership::create(['tenant_id' => $this->tenant->id, 'branch_id' => $this->branch->id, 'user_id' => $this->admin->id, 'role' => 'branch_admin', 'status' => 'active']);

        $this->doctor = User::create([
            'first_name' => 'Dave',
            'last_name' => 'Dominguez',
            'email' => 'doc.p10c.' . uniqid() . '@dentra.local',
            'password' => bcrypt('password'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create(['tenant_id' => $this->tenant->id, 'user_id' => $this->doctor->id, 'role' => 'doctor', 'status' => 'active', 'joined_at' => now()]);
        BranchMembership::create(['tenant_id' => $this->tenant->id, 'branch_id' => $this->branch->id, 'user_id' => $this->doctor->id, 'role' => 'doctor', 'status' => 'active']);

        $crypto = app(PatientCryptoService::class);
        $em = $crypto->encryptEmail('patient.p10c@example.test');
        $ph = $crypto->encryptPhone('+639171234567');
        $this->patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'primary_branch_id' => $this->branch->id,
            'chart_number' => 'LEG-10C-001',
            'first_name' => 'Sample',
            'last_name' => 'Patient',
            'email' => 'patient.p10c@example.test',
            'email_ciphertext' => $em['ciphertext'],
            'email_lookup_hmac' => $em['hmac'],
            'phone' => '+639171234567',
            'phone_ciphertext' => $ph['ciphertext'],
            'phone_lookup_hmac' => $ph['hmac'],
            'status' => 'active',
        ]);

        $this->sqlFixturePath = sys_get_temp_dir() . '/p10c_fixture_' . uniqid() . '.sql';
        file_put_contents($this->sqlFixturePath, $this->buildLegacySqlFixture());
    }

    protected function tearDown(): void
    {
        @unlink($this->sqlFixturePath);
        TenantContext::clear();
        BranchContext::clear();
        parent::tearDown();
    }

    private function buildLegacySqlFixture(): string
    {
        return <<<'SQL'
CREATE TABLE `users` (
  `id` int NOT NULL,
  `role` varchar(20),
  `email` varchar(191),
  `first_name` varchar(100),
  `last_name` varchar(100),
  `full_name` varchar(191),
  `phone` varchar(50),
  `account_enabled` tinyint,
  `status` varchar(30)
) ENGINE=InnoDB;
INSERT INTO `users` VALUES (4,'doctor','doc@v1.local','Dave','Dominguez','Dr. Dave Dominguez','09170000001',1,'active'),(29,'patient','p29@v1.local','Sample','Patient','Sample Patient','09170000029',1,'active');
CREATE TABLE `patient_visits` (
  `visit_id` int NOT NULL,
  `patient_id` int NOT NULL,
  `doctor_id` int NOT NULL,
  `treating_doctor_id` int DEFAULT NULL,
  `status` varchar(30),
  `started_at` datetime,
  `completed_at` datetime,
  `created_at` datetime
) ENGINE=InnoDB;
INSERT INTO `patient_visits` VALUES (58,29,4,4,'completed','2026-10-01 09:00:00','2026-10-01 09:30:00','2026-10-01 09:00:00');
CREATE TABLE `treatment_cards` (
  `id` int NOT NULL,
  `patient_id` int NOT NULL,
  `card_number` varchar(50),
  `status` varchar(20)
) ENGINE=InnoDB;
INSERT INTO `treatment_cards` VALUES (16,29,'TC-0016','active');
CREATE TABLE `treatment_plan_items` (
  `id` int NOT NULL,
  `patient_id` int NOT NULL,
  `is_selected_for_visit` tinyint,
  `planned_date` date,
  `completed_date` date,
  `finding` text,
  `treatment` text,
  `tooth` varchar(30),
  `fee` decimal(10,2),
  `discount` decimal(10,2),
  `paid` decimal(10,2),
  `balance` decimal(10,2),
  `card_id` int,
  `finding_id` int,
  `procedure_name` varchar(255),
  `tooth_number` varchar(30),
  `standard_fee` decimal(10,2),
  `discount_percent` decimal(5,2),
  `status` varchar(20),
  `notes` text,
  `visit_id_completed` int,
  `updated_by_user_id` int
) ENGINE=InnoDB;
INSERT INTO `treatment_plan_items` VALUES
(90,29,0,'2026-10-01','2026-10-01','','OP','12',1000.00,0.00,1000.00,0.00,16,NULL,'OP','12',1000.00,0.00,'completed','Visit linked',58,4),
(93,29,0,'2026-10-01','2026-10-01','','O Tooth 11','11',800.00,400.00,400.00,400.00,16,NULL,'O Tooth 11','11',800.00,50.00,'','50% promo',NULL,4),
(99,29,0,'2026-10-15',NULL,'','Planned Crown','14',5000.00,0.00,0.00,5000.00,16,NULL,'Planned Crown','14',5000.00,0.00,'scheduled','Future visit',NULL,4),
(100,29,0,'2026-10-20',NULL,'','Cancelled Bleaching','',3000.00,0.00,0.00,0.00,16,NULL,'Cancelled Bleaching','',3000.00,0.00,'cancelled','Patient declined',NULL,4);
CREATE TABLE `treatment_sessions` (
  `id` int NOT NULL,
  `patient_id` int,
  `card_id` int,
  `visit_id` int,
  `doctor_id` int,
  `session_number` int,
  `session_date` date,
  `status` varchar(30)
) ENGINE=InnoDB;
INSERT INTO `treatment_sessions` VALUES
(26,0,16,58,4,1,'2026-10-01','locked_completed'),
(27,0,16,NULL,4,2,'2026-10-01','locked_completed');
CREATE TABLE `treatment_session_items` (
  `id` int NOT NULL,
  `session_id` int NOT NULL,
  `plan_item_id` int,
  `tooth_number` varchar(30),
  `procedure_name` varchar(255),
  `standard_fee` decimal(10,2),
  `discount_percent` decimal(5,2),
  `actual_charged_fee` decimal(10,2)
) ENGINE=InnoDB;
INSERT INTO `treatment_session_items` VALUES
(38,26,90,'12','OP',1000.00,0.00,1000.00),
(39,27,93,'11','O Tooth 11',800.00,50.00,400.00);
SQL;
    }

    public function test_patient_financial_summary_excludes_draft_pkg_payments_planned_ledgers_and_false_credit(): void
    {
        $ownerMem = TenantMembership::where('tenant_id', $this->tenant->id)->where('user_id', $this->admin->id)->firstOrFail();
        $tc = TenantContext::fromMembership($this->tenant, $this->admin, $ownerMem);
        TenantContext::set($tc);

        $pkg = ClinicPackage::create(['tenant_id' => $this->tenant->id, 'package_name' => 'Braces Plan', 'contract_amount' => 20000, 'status' => 'ACTIVE']);
        $pp = PatientPackage::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'package_id' => $pkg->id,
            'contract_amount' => 20000,
            'discount_amount' => 0,
            'total_payable' => 20000,
            'amount_paid' => 0,
            'remaining_balance' => 20000,
            'status' => 'ACTIVE',
            'enrolled_by_user_id' => $this->admin->id,
        ]);
        // Draft package payment (₱5,000) MUST NOT reduce package remaining balance!
        PackagePayment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_package_id' => $pp->id,
            'amount_paid' => 5000,
            'payment_date' => now()->toDateString(),
            'status' => 'draft',
            'previous_balance' => 20000,
            'new_balance' => 20000,
            'recorded_by_user_id' => $this->admin->id,
        ]);

        // Standalone invoice: ₱1,500 paid, plus planned/scheduled ledger rows: ₱9,000 NOT collectible debt
        $inv = Invoice::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'invoice_number' => 'INV-STANDALONE-1',
            'invoice_status' => 'finalized',
            'payment_status' => 'paid',
            'subtotal' => 1500,
            'discount_amount' => 0,
            'total_amount' => 1500,
            'amount_paid' => 1500,
            'balance_due' => 0,
            'created_by_user_id' => $this->admin->id,
        ]);
        PaymentTransaction::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'invoice_id' => $inv->id,
            'patient_id' => $this->patient->id,
            'payment_number' => 'PAY-1',
            'action' => 'payment',
            'amount' => 1500,
            'payment_method' => 'cash',
            'recorded_by_user_id' => $this->admin->id,
            'recorded_at' => now(),
        ]);

        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'visit_id' => null,
            'ledger_date' => now()->toDateString(),
            'finding' => 'Planned Crown',
            'fee' => 9000,
            'discount_amount' => 0,
            'paid_amount' => 0,
            'status' => 'planned',
        ]);

        TreatmentPlanItem::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'procedure_name' => 'Scheduled Crown',
            'fee' => 5000,
            'net_amount' => 5000,
            'status' => 'scheduled',
        ]);

        $summary = app(PatientFinancialSummaryService::class)->forPatient($this->tenant->id, $this->patient->id);

        $this->assertSame(0.0, $summary['index_card_totals']['net']);
        $this->assertSame(0.0, $summary['index_card_totals']['balance']);
        $this->assertSame(20000.0, $summary['package_remaining_balance']);
        $this->assertSame(20000.0, $summary['total_outstanding']);
        $this->assertSame('PARTIALLY PAID', $summary['financial_status']); // Never false 'CREDIT'!
        $this->assertSame(5000.0, $summary['treatment_plan_totals']['active_estimate']);
    }

    public function test_cross_screen_calculators_agree_on_refunds_zero_value_invoices_and_cancelled_plans(): void
    {
        $ownerMem = TenantMembership::where('tenant_id', $this->tenant->id)->where('user_id', $this->admin->id)->firstOrFail();
        $tc = TenantContext::fromMembership($this->tenant, $this->admin, $ownerMem);
        $bc = new BranchContext($this->branch->id, $this->tenant->id, $this->branch->name, 'active', $this->admin->id, 'branch_admin', true, $this->branch);
        TenantContext::set($tc);
        BranchContext::set($bc);

        $visit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'treating_doctor_id' => $this->doctor->id,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => now(),
        ]);

        // Cancelled & planned rows in prior/current ledger must not inflate balance
        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'visit_id' => null,
            'ledger_date' => now()->subDay()->toDateString(),
            'finding' => 'Cancelled Implant',
            'fee' => 8000,
            'discount_amount' => 0,
            'paid_amount' => 0,
            'status' => 'cancelled',
        ]);
        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'visit_id' => $visit->id,
            'ledger_date' => now()->toDateString(),
            'finding' => 'Prophylaxis',
            'fee' => 1000,
            'discount_amount' => 0,
            'paid_amount' => 1000,
            'status' => 'completed',
        ]);

        // Zero-value finalized invoice + Paid invoice with partial refund
        Invoice::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'visit_id' => $visit->id,
            'doctor_id' => $this->doctor->id,
            'invoice_number' => 'INV-ZERO-01',
            'invoice_status' => 'finalized',
            'payment_status' => 'paid',
            'subtotal' => 0,
            'discount_amount' => 0,
            'total_amount' => 0,
            'amount_paid' => 0,
            'balance_due' => 0,
            'created_by_user_id' => $this->admin->id,
        ]);

        $inv = Invoice::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'visit_id' => $visit->id,
            'doctor_id' => $this->doctor->id,
            'invoice_number' => 'INV-REFUND-01',
            'invoice_status' => 'finalized',
            'payment_status' => 'partial',
            'subtotal' => 2000,
            'discount_amount' => 0,
            'total_amount' => 2000,
            'amount_paid' => 500,
            'balance_due' => 1500,
            'created_by_user_id' => $this->admin->id,
        ]);
        PaymentTransaction::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'invoice_id' => $inv->id,
            'patient_id' => $this->patient->id,
            'payment_number' => 'PAY-R1',
            'action' => 'payment',
            'amount' => 1000,
            'payment_method' => 'cash',
            'recorded_by_user_id' => $this->admin->id,
            'recorded_at' => now(),
        ]);
        PaymentTransaction::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'invoice_id' => $inv->id,
            'patient_id' => $this->patient->id,
            'payment_number' => 'REF-R1',
            'action' => 'refund',
            'amount' => 500,
            'payment_method' => 'cash',
            'recorded_by_user_id' => $this->admin->id,
            'recorded_at' => now(),
        ]);

        // 1. DigitalIndexCardRepository excludes cancelled row
        $dicTotals = app(DigitalIndexCardRepository::class)->calculateLifetimeTotals($this->patient->id, $this->tenant->id);
        $this->assertSame(1000.0, $dicTotals['lifetime_net']);
        $this->assertSame(0.0, $dicTotals['running_balance']);

        $docMem = TenantMembership::where('tenant_id', $this->tenant->id)->where('user_id', $this->doctor->id)->firstOrFail();
        $docProf = \App\Models\DentistProfile::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctor->id,
            'license_number' => 'PRC-10C-001',
            'specialization' => 'General Dentistry',
            'status' => 'active',
        ]);
        $docProf->verify($this->admin);
        $docTc = TenantContext::fromMembership($this->tenant, $this->doctor, $docMem);

        // 2. InitializeClinicalEncounterAction (DCC) matches zero-value paid status, verified paid total (500), and financial_summary
        TenantContext::set($docTc);
        $encounter = app(InitializeClinicalEncounterAction::class)->execute((int) $visit->id, $this->doctor);
        TenantContext::set($tc);
        $this->assertSame(0.0, $encounter['ledger']['patient_balance_summary']['previous_balance']);
        $this->assertSame(500.0, $encounter['billing_totals']['paid']);
        $this->assertSame(1500.0, $encounter['billing_totals']['balance_due']);
        $zeroBill = collect($encounter['billing'])->firstWhere('invoice_number', 'INV-ZERO-01');
        $this->assertSame('paid', $zeroBill['payment_status']);
        $this->assertSame(1500.0, $encounter['financial_summary']['total_outstanding']);

        // 3. ClinicAdminWorkspaceService (Dashboard & Reports) nets refunds out of today_collected / month_collected
        $ws = app(ClinicAdminWorkspaceService::class);
        $adminCtx = $ws->resolveContext($this->admin, $this->tenant->id, $this->branch->id, request());
        $overview = $ws->buildDashboardOverview($this->tenant->id, $adminCtx);
        $reports = $ws->getReportsData($this->tenant->id, $adminCtx);
        $this->assertSame(500.0, (float) $overview['collections']['today_collected']);
        $this->assertSame(500.0, (float) $overview['collections']['month_collected']);
        $this->assertSame(1500.0, (float) $overview['collections']['outstanding_balance']);
        $this->assertSame(500.0, (float) $reports['overview']['collections']['month_collected']);
        $this->assertSame(1500.0, (float) $reports['overview']['collections']['outstanding_balance']);

        // 4. PatientProfileService exposes identical financial metrics
        $profile = app(PatientProfileService::class)->getProfile($this->patient, $this->admin, $tc, $bc);
        $this->assertSame($encounter['financial_summary']['total_outstanding'], $profile['total_outstanding']);
    }

    public function test_phase10c_reconciliation_command_recovers_card_sessions_paid_amounts_and_plans_reversibly(): void
    {
        $ownerMem = TenantMembership::where('tenant_id', $this->tenant->id)->where('user_id', $this->admin->id)->firstOrFail();
        TenantContext::set(TenantContext::fromMembership($this->tenant, $this->admin, $ownerMem));

        // Simulate pre-remediation Phase 9 state for Patient (legacy #29) & Visit (legacy #58)
        $visit58 = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'treating_doctor_id' => $this->doctor->id,
            'status' => 'completed',
            'visit_type' => 'consultation',
            'started_at' => '2026-10-01 09:00:00',
            'completed_at' => '2026-10-01 09:30:00',
        ]);
        // Existing linked ledger item #38 had hardcoded paid_amount = 0.00 in Phase 9
        $ledger38 = VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'visit_id' => $visit58->id,
            'ledger_date' => '2026-10-01',
            'tooth_number' => '12',
            'finding' => 'OP',
            'fee' => 1000,
            'discount_amount' => 0,
            'paid_amount' => 0,
            'status' => 'completed',
        ]);

        foreach ([
            ['users_patient', '29', 'patients', $this->patient->id],
            ['users_workforce', '4', 'users', $this->doctor->id],
            ['patient_visits', '58', 'patient_visits', $visit58->id],
            ['treatment_session_items', '38', 'visit_treatment_ledgers', $ledger38->id],
        ] as [$srcTbl, $srcId, $v2Tbl, $v2Id]) {
            LegacyIdCrosswalk::create([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branch->id,
                'source_system' => LegacyMigrationService::SOURCE_SYSTEM,
                'source_table' => $srcTbl,
                'source_id' => $srcId,
                'v2_table' => $v2Tbl,
                'v2_id' => $v2Id,
                'migration_batch' => 'PHASE9-SIM',
            ]);
        }

        // Unrelated other tenant sentinel plan item (with TenantContext cleared so BelongsToTenant creates safely in otherTenant)
        TenantContext::clear();
        $otherPlan = TreatmentPlanItem::withoutGlobalScopes()->create([
            'tenant_id' => $this->otherTenant->id,
            'patient_id' => Patient::withoutGlobalScopes()->create([
                'tenant_id' => $this->otherTenant->id,
                'chart_number' => 'OTH-001',
                'first_name' => 'Other',
                'last_name' => 'Patient',
                'status' => 'active',
            ])->id,
            'procedure_name' => 'Sentinel',
            'status' => 'pending',
        ]);
        TenantContext::set(TenantContext::fromMembership($this->tenant, $this->admin, $ownerMem));

        // 1. Dry-run mutates zero rows
        Artisan::call('dentra:reconcile-phase10c', [
            '--tenant' => $this->tenant->id,
            '--branch' => $this->branch->id,
            '--source' => $this->sqlFixturePath,
            '--json' => true,
        ]);
        $dryOut = json_decode(Artisan::output(), true);
        $this->assertSame('dry_run', $dryOut['mode']);
        $this->assertSame(1, $dryOut['missing_session_ledgers_to_insert']);
        $this->assertSame(1, $dryOut['existing_ledgers_paid_to_backfill']);
        $this->assertSame(4, $dryOut['treatment_plan_items_to_insert']);
        $this->assertSame(1, VisitTreatmentLedger::where('tenant_id', $this->tenant->id)->count());
        $this->assertSame(0, TreatmentPlanItem::where('tenant_id', $this->tenant->id)->count());

        // 2. Apply creates card-only item #39 (paid 400), backfills #38 (paid 1000), imports 4 plan items
        Artisan::call('dentra:reconcile-phase10c', [
            '--tenant' => $this->tenant->id,
            '--branch' => $this->branch->id,
            '--source' => $this->sqlFixturePath,
            '--apply' => true,
            '--json' => true,
        ]);
        $applyOut = json_decode(Artisan::output(), true);
        $this->assertSame('applied', $applyOut['mode']);
        $this->assertNotNull($applyOut['audit_event_id']);

        $this->assertSame(1000.0, (float) $ledger38->fresh()->paid_amount);
        $this->assertSame(2, VisitTreatmentLedger::where('tenant_id', $this->tenant->id)->count());
        $recovered39 = VisitTreatmentLedger::where('tenant_id', $this->tenant->id)->whereNull('visit_id')->firstOrFail();
        $this->assertSame(400.0, (float) $recovered39->paid_amount);
        $this->assertSame(4, TreatmentPlanItem::where('tenant_id', $this->tenant->id)->count());
        $this->assertSame('archived', TreatmentPlanItem::where('tenant_id', $this->tenant->id)->where('legacy_plan_item_id', 93)->value('status'));

        // Verify card-only paid ledger item + standalone paid invoice NEVER double-count paid_amount into billing_totals.paid
        $inv56 = Invoice::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'visit_id' => null,
            'invoice_number' => 'INV-STANDALONE-56',
            'invoice_status' => 'finalized',
            'payment_status' => 'paid',
            'subtotal' => 400,
            'discount_amount' => 0,
            'total_amount' => 400,
            'amount_paid' => 400,
            'balance_due' => 0,
            'created_by_user_id' => $this->admin->id,
        ]);
        PaymentTransaction::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'invoice_id' => $inv56->id,
            'patient_id' => $this->patient->id,
            'payment_number' => 'PAY-ST-56',
            'action' => 'payment',
            'amount' => 400,
            'payment_method' => 'cash',
            'recorded_by_user_id' => $this->admin->id,
            'recorded_at' => now(),
        ]);

        // Verify collectible balance is now ₱0.00 (scheduled ₱5,000 item stays isolated in treatment_plan_totals)
        $summary = app(PatientFinancialSummaryService::class)->forPatient($this->tenant->id, $this->patient->id);
        $this->assertSame(1400.0, $summary['index_card_totals']['paid']);
        $this->assertSame(1400.0, $summary['billing_totals']['paid']); // 400 standalone invoice + 1000 visit58 ledger, NOT 400+400+1000!
        $this->assertSame(0.0, $summary['total_outstanding']);
        $this->assertSame(5000.0, $summary['treatment_plan_totals']['active_estimate']);

        // 3. Idempotent re-run performs 0 duplicate writes
        Artisan::call('dentra:reconcile-phase10c', [
            '--tenant' => $this->tenant->id,
            '--branch' => $this->branch->id,
            '--source' => $this->sqlFixturePath,
            '--apply' => true,
            '--json' => true,
        ]);
        $rerunOut = json_decode(Artisan::output(), true);
        $this->assertSame(0, $rerunOut['missing_session_ledgers_to_insert']);
        $this->assertSame(0, $rerunOut['existing_ledgers_paid_to_backfill']);
        $this->assertSame(0, $rerunOut['treatment_plan_items_to_insert']);

        // 4. Rollback restores exact pre-reconciliation state without touching otherTenant
        Artisan::call('dentra:reconcile-phase10c', [
            '--tenant' => $this->tenant->id,
            '--rollback' => true,
            '--audit-id' => $applyOut['audit_event_id'],
        ]);
        $this->assertSame(0.0, (float) $ledger38->fresh()->paid_amount);
        $this->assertSame(1, VisitTreatmentLedger::where('tenant_id', $this->tenant->id)->count());
        $this->assertSame(0, TreatmentPlanItem::where('tenant_id', $this->tenant->id)->count());
        $this->assertNotNull(TreatmentPlanItem::withoutGlobalScopes()->find($otherPlan->id));
    }

    public function test_http_cross_screen_inertia_parity_overpaid_package_and_non_fdi_tooth_preservation(): void
    {
        $ownerMem = TenantMembership::where('tenant_id', $this->tenant->id)->where('user_id', $this->admin->id)->firstOrFail();
        $docProf = \App\Models\DentistProfile::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctor->id,
            'license_number' => 'PRC-10C-HTTP',
            'specialization' => 'General Dentistry',
            'status' => 'active',
        ]);
        $docProf->verify($this->admin);

        TenantContext::set(TenantContext::fromMembership($this->tenant, $this->admin, $ownerMem));

        $visit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'treating_doctor_id' => $this->doctor->id,
            'status' => 'completed',
            'visit_type' => 'consultation',
            'started_at' => now()->subDay(),
            'completed_at' => now()->subDay()->addHour(),
        ]);

        // Executed ledger row with preserved ambiguous non-FDI tooth '1'
        $ledger = VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'visit_id' => $visit->id,
            'ledger_date' => now()->subDay()->toDateString(),
            'tooth_number' => '1',
            'finding' => 'Restoration',
            'fee' => 2800,
            'discount_amount' => 0,
            'paid_amount' => 2000,
            'status' => 'completed',
        ]);

        // Unexecuted scheduled plan item (₱5,000 estimate — MUST NOT inflate outstanding)
        TreatmentPlanItem::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'procedure_name' => 'Future Crown',
            'tooth_number' => '16',
            'fee' => 5000,
            'net_amount' => 5000,
            'status' => 'scheduled',
        ]);

        // Invoice #4 equivalent: ₱2,800 total, ₱2,000 paid -> ₱800 due, partial
        $inv = Invoice::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'visit_id' => $visit->id,
            'doctor_id' => $this->doctor->id,
            'invoice_number' => 'INV-CROSS-04',
            'invoice_status' => 'finalized',
            'payment_status' => 'partial',
            'subtotal' => 2800,
            'discount_amount' => 0,
            'total_amount' => 2800,
            'amount_paid' => 2000,
            'balance_due' => 800,
            'created_by_user_id' => $this->admin->id,
        ]);
        PaymentTransaction::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'invoice_id' => $inv->id,
            'patient_id' => $this->patient->id,
            'payment_number' => 'PAY-CROSS-01',
            'action' => 'payment',
            'amount' => 2000,
            'payment_method' => 'cash',
            'recorded_by_user_id' => $this->admin->id,
            'recorded_at' => now()->subDay(),
        ]);

        // Completed package with genuine ₱1,000 source overpayment (₱21k completed on ₱20k contract, rem=0)
        $pkg = ClinicPackage::create(['tenant_id' => $this->tenant->id, 'package_name' => 'Legacy Overpaid Pkg', 'contract_amount' => 20000, 'status' => 'ACTIVE']);
        $pp = PatientPackage::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'package_id' => $pkg->id,
            'contract_amount' => 20000,
            'discount_amount' => 0,
            'total_payable' => 20000,
            'amount_paid' => 20000,
            'remaining_balance' => 0,
            'status' => 'COMPLETED',
            'enrolled_by_user_id' => $this->admin->id,
        ]);
        PackagePayment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_package_id' => $pp->id,
            'amount_paid' => 21000,
            'payment_date' => now()->subDays(5)->toDateString(),
            'status' => 'completed',
            'previous_balance' => 20000,
            'new_balance' => 0,
            'recorded_by_user_id' => $this->admin->id,
        ]);
        TenantContext::clear();

        $adminSession = ['active_tenant_id' => $this->tenant->id, 'active_branch_id' => $this->branch->id];
        $docSession = ['active_tenant_id' => $this->tenant->id, 'active_branch_id' => $this->branch->id];

        // 1. Patient Workspace / Profile Overview / Ledger / Treatment Plan Tab
        $this->actingAs($this->doctor)->withSession($docSession)
            ->get("/app/patients/{$this->patient->id}")
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->where('patient.index_card_totals.balance', 800)
                ->where('patient.billing_totals.balance_due', 800)
                ->where('patient.package_remaining_balance', 0)
                ->where('patient.total_outstanding', 800)
                ->where('patient.financial_status', 'PARTIALLY PAID')
                ->where('patient.treatment_plan_totals.active_estimate', 5000)
                ->where('patient.index_card.0.tooth_number', '1')
            );

        // 2. Doctor Command Center / Clinical Encounter Workspace
        $this->actingAs($this->doctor)->withSession($docSession)
            ->get("/app/clinical/encounters/{$visit->id}")
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->where('encounter.billing_totals.balance_due', 800)
                ->where('encounter.financial_summary.total_outstanding', 800)
                ->where('encounter.financial_summary.package_remaining_balance', 0)
            );

        // 3. Billing Index
        $this->actingAs($this->admin)->withSession($adminSession)
            ->get('/app/billing')
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->where('summary.total_billed', 2800)
                ->where('summary.total_collected', 2000)
                ->where('summary.total_outstanding', 800)
                ->where('summary.unpaid_count', 1)
                ->where('packageSummary.active_balance', 0)
            );

        // 4. Individual Invoice Details
        $this->actingAs($this->admin)->withSession($adminSession)
            ->get("/app/billing/invoices/{$inv->id}")
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->where('invoice.total_amount', 2800)
                ->where('invoice.total_paid', 2000)
                ->where('invoice.balance_due', 800)
                ->where('invoice.payment_status', 'partial')
            );

        // 5. Packages (Clinic Catalog JSON & Patient Packages Endpoint), Dashboard, Reports, Follow-Up Center
        $this->actingAs($this->admin)->withSession($adminSession)
            ->getJson('/app/billing/packages')
            ->assertOk();

        $this->actingAs($this->admin)->withSession($adminSession)
            ->getJson("/app/patients/{$this->patient->id}/packages")
            ->assertOk()
            ->assertJsonPath('patient_id', $this->patient->id)
            ->assertJsonPath('package_history.0.status', 'COMPLETED');

        $this->actingAs($this->admin)->withSession($adminSession)
            ->get('/app/foundation')
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->where('dashboard.collections.outstanding_balance', 800)
                ->where('dashboard.collections.open_invoices_count', 1)
            );

        $this->actingAs($this->admin)->withSession($adminSession)
            ->get('/app/admin/reports')
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->where('reports.overview.collections.outstanding_balance', 800)
                ->where('reports.overview.collections.open_invoices_count', 1)
            );

        $this->actingAs($this->admin)->withSession($adminSession)
            ->get('/app/follow-ups')
            ->assertOk();
    }
}
