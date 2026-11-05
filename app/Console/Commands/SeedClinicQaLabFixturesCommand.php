<?php

namespace App\Console\Commands;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Services\Crypto\CryptoService;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalNote;
use App\Models\DentistChairSession;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientToothRecord;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\QueueTicket;
use App\Models\QueueTicketCounter;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use Carbon\Carbon;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

class SeedClinicQaLabFixturesCommand extends Command
{
    protected $signature = 'dentra:qa-fixtures
                            {--scenario=all : Specific scenario to seed (e.g. QA-CLINIC-01, QA-CLINIC-02, QA-CLINIC-03, QA-CLINIC-04, QA-CLINIC-08, QA-CLINIC-09, QA-CLINIC-11, QA-CLINIC-12, all)}
                            {--dry-run : Simulate execution without writing to database}
                            {--cleanup : Clean up previously seeded QA synthetic records}
                            {--force : Force execution without interactive confirmation in non-local environments}';

    protected $description = 'Safely seed or cleanup idempotent synthetic clinic fixtures for WS1/WS2 multi-clinic SaaS test lab';

    private PatientCryptoService $crypto;
    private string $defaultPasswordHash;

    public function handle(PatientCryptoService $crypto): int
    {
        $this->crypto = $crypto;
        $this->defaultPasswordHash = Hash::make('DentraQALab2026!');

        $scenario = (string) $this->option('scenario');
        $isDryRun = (bool) $this->option('dry-run');
        $isCleanup = (bool) $this->option('cleanup');
        $env = config('app.env');

        $this->info("========================================================================");
        $this->info("DENTRA V2 CLINIC OPERATIONS QA TEST LAB FIXTURE ENGINE");
        $this->info("========================================================================");
        $this->info("Environment: {$env}");
        $this->info("Mode: " . ($isDryRun ? "DRY-RUN (Simulated)" : ($isCleanup ? "CLEANUP (Rollback)" : "LIVE SEED")));
        $this->info("Target Scenario: {$scenario}");
        $this->info("Timestamp: " . now()->toIso8601String());
        $this->info("------------------------------------------------------------------------");

        if ($env === 'production') {
            $this->error("STRICT SECURITY VIOLATION: Cannot run QA test lab fixtures in PRODUCTION environment!");
            return Command::FAILURE;
        }

        if ($isCleanup) {
            return $this->executeCleanup($scenario, $isDryRun);
        }

        if ($isDryRun) {
            $this->warn("[DRY-RUN] Simulating scenario seed impact without mutating database records.");
            $this->summarizeDryRun($scenario);
            return Command::SUCCESS;
        }

        return DB::transaction(function () use ($scenario) {
            $this->seedScenarios($scenario);
            $this->info("------------------------------------------------------------------------");
            $this->info("SUCCESS: QA Test Lab fixtures successfully provisioned.");
            $this->info("========================================================================");
            return Command::SUCCESS;
        });
    }

    private function summarizeDryRun(string $scenario): void
    {
        $manifest = [
            'QA-CLINIC-01' => [
                'tenant' => 'qa-starter-clinic (Apex Dental Starter)',
                'plan' => 'clinic-starter (Active)',
                'records' => '1 Admin, 1 Doctor, 1 Staff, 2 Branches, 3 Patients, 2 Encounters',
            ],
            'QA-CLINIC-02' => [
                'tenant' => 'qa-pro-clinic (Apex Dental Pro Flagship)',
                'plan' => 'clinic-pro (Active)',
                'records' => '1 Admin, 1 Doctor, 1 Staff, 1 Branch, 2 Patients, 1 In-Progress Encounter, 1 Multi-Tender Invoiced Visit',
            ],
            'QA-CLINIC-03' => [
                'tenant' => 'qa-expired-grace-clinic (BGC Smiles Grace)',
                'plan' => 'clinic-starter (Grace Period)',
                'records' => 'Retains full operational write access under approved grace period policy.',
            ],
            'QA-CLINIC-04' => [
                'tenant' => 'qa-expired-lock-clinic (BGC Smiles Expired)',
                'plan' => 'clinic-starter (Expired / Read-Only)',
                'records' => 'Read-only access + Data Export guarantee. Normal operational mutations blocked.',
            ],
            'QA-CLINIC-08' => [
                'tenant' => 'qa-suspended-clinic (Metro Dental Care Suspended)',
                'plan' => 'clinic-pro (Suspended)',
                'records' => 'Administrative suspension. No new mutations. Data export preserved.',
            ],
            'QA-CLINIC-09' => [
                'tenant' => 'qa-unsubscribed-clinic (Unsubscribed Dental Care)',
                'plan' => 'none (Cancelled / No Sub)',
                'records' => 'Access denied with user-friendly plan upgrade modal.',
            ],
            'QA-CLINIC-11' => [
                'tenant' => 'qa-multibranch-clinic (Premier Multi-Branch Dental)',
                'plan' => 'clinic-pro (Active Multi-Branch)',
                'records' => '2 Branches (Makati Hub, Ortigas Hub) with isolated doctors, staff, patients, appointments.',
            ],
            'QA-CLINIC-12' => [
                'tenant' => 'qa-starter-clinic & qa-pro-clinic',
                'plan' => 'Multi-Tenant Cross-Access',
                'records' => 'User (dr.rodriguez@synthetic.xoftware.internal) assigned to two distinct clinics with strict session context switching.',
            ],
        ];

        foreach ($manifest as $key => $info) {
            if ($scenario === 'all' || $scenario === $key) {
                $this->line("<fg=cyan>{$key}</>: Tenant: {$info['tenant']} | Plan: {$info['plan']}");
                $this->line("   Fixture Details: {$info['records']}");
            }
        }
    }

    private function executeCleanup(string $scenario, bool $isDryRun): int
    {
        $slugs = [
            'qa-starter-clinic',
            'qa-pro-clinic',
            'qa-expired-grace-clinic',
            'qa-expired-lock-clinic',
            'qa-suspended-clinic',
            'qa-unsubscribed-clinic',
            'qa-multibranch-clinic',
        ];

        if ($isDryRun) {
            $this->info("[DRY-RUN] Would remove synthetic tenants matching slugs: " . implode(', ', $slugs));
            return Command::SUCCESS;
        }

        $count = 0;
        foreach ($slugs as $slug) {
            $tenant = Tenant::withoutGlobalScopes()->where('slug', $slug)->first();
            if ($tenant) {
                $this->warn("Cleaning up synthetic tenant: {$tenant->name} ({$tenant->slug})...");
                // Clean child tables
                // Disable foreign key checks momentarily for clean synthetic teardown
                DB::statement('SET FOREIGN_KEY_CHECKS=0;');
                PatientToothRecord::withoutGlobalScopes()->where('tenant_id', $tenant->id)->delete();
                VisitTreatmentLedger::withoutGlobalScopes()->where('tenant_id', $tenant->id)->delete();
                PaymentTransaction::withoutGlobalScopes()->where('tenant_id', $tenant->id)->delete();
                InvoiceItem::withoutGlobalScopes()->where('tenant_id', $tenant->id)->delete();
                Invoice::withoutGlobalScopes()->where('tenant_id', $tenant->id)->delete();
                ClinicalNote::withoutGlobalScopes()->where('tenant_id', $tenant->id)->delete();
                PatientVisit::withoutGlobalScopes()->where('tenant_id', $tenant->id)->delete();
                QueueTicket::withoutGlobalScopes()->where('tenant_id', $tenant->id)->delete();
                QueueTicketCounter::withoutGlobalScopes()->where('tenant_id', $tenant->id)->delete();
                DentistChairSession::withoutGlobalScopes()->where('tenant_id', $tenant->id)->delete();
                Appointment::withoutGlobalScopes()->where('tenant_id', $tenant->id)->delete();
                DentistSchedule::withoutGlobalScopes()->where('tenant_id', $tenant->id)->delete();
                DentistProfile::withoutGlobalScopes()->where('tenant_id', $tenant->id)->delete();
                PatientBranchAssignment::withoutGlobalScopes()->where('tenant_id', $tenant->id)->delete();
                Patient::withoutGlobalScopes()->where('tenant_id', $tenant->id)->delete();
                BranchMembership::withoutGlobalScopes()->where('tenant_id', $tenant->id)->delete();
                TenantMembership::withoutGlobalScopes()->where('tenant_id', $tenant->id)->delete();
                Branch::withoutGlobalScopes()->where('tenant_id', $tenant->id)->delete();
                TenantSubscription::withoutGlobalScopes()->where('tenant_id', $tenant->id)->delete();
                $tenant->delete();
                DB::statement('SET FOREIGN_KEY_CHECKS=1;');
                $count++;
            }
        }

        $this->info("Cleanup completed. Removed {$count} synthetic QA clinic organizations.");
        return Command::SUCCESS;
    }


    private function setScopedContext(Tenant $tenant, ?Branch $branch = null, ?User $actor = null): void
    {
        TenantContext::set(new TenantContext(
            tenantId: (int) $tenant->id,
            tenantSlug: (string) $tenant->slug,
            tenantName: (string) $tenant->name,
            status: (string) $tenant->status,
            userId: $actor ? (int) $actor->id : 1,
            role: $actor ? (string) $actor->role : 'admin',
            timezone: 'Asia/Manila',
            currency: 'PHP',
            tenant: $tenant
        ));

        if ($branch) {
            BranchContext::set(new BranchContext(
                branchId: (int) $branch->id,
                tenantId: (int) $tenant->id,
                branchName: (string) $branch->name,
                status: (string) $branch->status,
                userId: $actor ? (int) $actor->id : 1,
                role: $actor ? (string) $actor->role : 'branch_admin',
                isOrgAdminBypass: true,
                branch: $branch
            ));
        }
    }

    private function seedScenarios(string $scenario): void
    {
        if ($scenario === 'all' || $scenario === 'QA-CLINIC-01') {
            $this->seedScenario01();
        }
        if ($scenario === 'all' || $scenario === 'QA-CLINIC-02') {
            $this->seedScenario02();
        }
        if ($scenario === 'all' || $scenario === 'QA-CLINIC-03') {
            $this->seedScenario03();
        }
        if ($scenario === 'all' || $scenario === 'QA-CLINIC-04') {
            $this->seedScenario04();
        }
        if ($scenario === 'all' || $scenario === 'QA-CLINIC-08') {
            $this->seedScenario08();
        }
        if ($scenario === 'all' || $scenario === 'QA-CLINIC-09') {
            $this->seedScenario09();
        }
        if ($scenario === 'all' || $scenario === 'QA-CLINIC-11') {
            $this->seedScenario11();
        }
        if ($scenario === 'all' || $scenario === 'QA-CLINIC-12') {
            $this->seedScenario12();
        }
    }

    // -------------------------------------------------------------------------
    // Scenario 01: Active Starter Clinic
    // -------------------------------------------------------------------------
    private function seedScenario01(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        $this->line("Seeding QA-CLINIC-01: Active Starter Clinic...");

        $tenant = $this->createTenant('qa-starter-clinic', 'Apex Dental Starter');
        $this->setSubscription($tenant, 'clinic-starter', SubscriptionState::ACTIVE, [
            'branches_limit' => 1,
            'dentists_limit' => 2,
            'dcc_enabled' => true,
            'odontogram_enabled' => true,
            'export_enabled' => true,
        ]);

        $branch = $this->createBranch($tenant, 'Main Branch', 'main-branch');

        $admin = $this->createUser('Sarah', 'Admin', 'admin.starter@synthetic.xoftware.internal', 'admin', $tenant, $branch);
        $doctor = $this->createUser('Dr. David', 'Lim', 'doctor.starter@synthetic.xoftware.internal', 'doctor', $tenant, $branch);
        $this->createVerifiedDentistProfile($tenant, $doctor, $admin, 'PRC-STARTER-1001');

        $staff = $this->createUser('Carla', 'Santos', 'staff.starter@synthetic.xoftware.internal', 'staff', $tenant, $branch);
        $this->setScopedContext($tenant, $branch, $admin);

        // Patients
        $patient1 = $this->createPatient($tenant, $branch, 'Juan', 'Dela Cruz', '1990-05-12', 'male', 'CHART-ST-001', '09171112233', 'juan.delacruz@synthetic.test');
        $patient2 = $this->createPatient($tenant, $branch, 'Maria', 'Santos', '1985-08-20', 'female', 'CHART-ST-002', '09182223344', 'maria.santos@synthetic.test');
        // Cross-clinic privacy test patient with duplicate surname
        $patientPrivacy1 = $this->createPatient($tenant, $branch, 'Eduardo', 'Dela Rosa', '1987-04-10', 'male', 'CHART-ST-PRIVACY', '09170001111', 'eduardo.delarosa@synthetic.test');

        // Appointments & Encounter
        $appt1 = Appointment::firstOrCreate([
            'tenant_id' => $tenant->id,
            'patient_id' => $patient1->id,
            'appointment_day' => Carbon::today()->toDateString(),
        ], [
            'branch_id' => $branch->id,
            'dentist_user_id' => $doctor->id,
            'scheduling_type' => 'fixed_one_hour',
            'scheduled_start_at' => Carbon::today()->setHour(9)->setMinute(0),
            'scheduled_end_at' => Carbon::today()->setHour(10)->setMinute(0),
            'status' => 'confirmed',
            'notes' => 'Routine dental consultation and prophylaxis',
            'booked_by_user_id' => $staff->id,
        ]);

        $this->info("   ✓ QA-CLINIC-01 ready (Tenant: {$tenant->slug})");
    }

    // -------------------------------------------------------------------------
    // Scenario 02: Active Pro Clinic (Full DCC, Treatment, Invoicing & Receipts)
    // -------------------------------------------------------------------------
    private function seedScenario02(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        $this->line("Seeding QA-CLINIC-02: Active Pro Clinic & DCC Master Fixture...");

        $tenant = $this->createTenant('qa-pro-clinic', 'Apex Dental Pro Flagship');
        $this->setSubscription($tenant, 'clinic-pro', SubscriptionState::ACTIVE, [
            'branches_limit' => 5,
            'dentists_limit' => 10,
            'dcc_enabled' => true,
            'odontogram_enabled' => true,
            'export_enabled' => true,
            'analytics_enabled' => true,
        ]);

        $branch = $this->createBranch($tenant, 'Makati Medical Center Branch', 'makati-flagship');

        $admin = $this->createUser('Dr. Patricia', 'Reyes', 'admin.pro@synthetic.xoftware.internal', 'admin', $tenant, $branch);
        $doctor = $this->createUser('Dr. Marcus', 'Velasco', 'doctor.pro@synthetic.xoftware.internal', 'doctor', $tenant, $branch);
        $this->createVerifiedDentistProfile($tenant, $doctor, $admin, 'PRC-PRO-2002');

        $staff = $this->createUser('Jenny', 'Mercado', 'staff.pro@synthetic.xoftware.internal', 'staff', $tenant, $branch);
        $this->setScopedContext($tenant, $branch, $doctor);

        // ---------------------------------------------------------------------
        // Case A: Patient with Completed Multi-Visit Treatment History & Formal Invoice
        // Model Financial Fixture: Gross ₱2,500, Disc ₱300, Net ₱2,200, Paid ₱1,000, Bal ₱1,200
        // ---------------------------------------------------------------------
        $patientA = $this->createPatient($tenant, $branch, 'Gabriel', 'Mendoza', '1992-11-04', 'male', 'CHART-PRO-001', '09193334455', 'gabriel.mendoza@synthetic.test');

        // Past Visit #1: Completed with partial payment
        $visitPast = PatientVisit::firstOrCreate([
            'tenant_id' => $tenant->id,
            'patient_id' => $patientA->id,
            'visit_type' => 'consultation',
        ], [
            'branch_id' => $branch->id,
            'doctor_id' => $doctor->id,
            'treating_doctor_id' => $doctor->id,
            'status' => 'completed',
            'started_at' => Carbon::yesterday()->setHour(10)->setMinute(0),
            'completed_at' => Carbon::yesterday()->setHour(11)->setMinute(15),
            'chief_complaint' => 'Moderate toothache lower right molar (#46) and routine prophylaxis',
            'clinical_summary' => 'Performed deep restoration on FDI 46 and non-tooth-specific oral prophylaxis.',
            'follow_up_decision' => 'none',
            'total_billed' => 2200.00,
            'total_paid' => 1000.00,
            'balance_due' => 1200.00,
            'receipt_number' => 'INV-' . Carbon::yesterday()->format('Ymd') . '-0001',
        ]);

        // Visit Clinical Note
        ClinicalNote::firstOrCreate([
            'tenant_id' => $tenant->id,
            'visit_id' => $visitPast->id,
        ], [
            'branch_id' => $branch->id,
            'patient_id' => $patientA->id,
            'doctor_id' => $doctor->id,
            'subjective' => 'Patient complained of dull ache on chewing, tooth 46.',
            'objective' => 'FDI 46 occlusal caries into dentin. Generalized supragingival calculus.',
            'assessment' => 'Class I dental caries FDI #46; Mild chronic gingivitis.',
            'plan' => '1. Light-cured composite restoration #46. 2. Full mouth scaling and polishing.',
            'is_locked' => true,
            'version' => 1,
        ]);

        // Treatment Ledger Rows:
        // Row 1: Tooth 46, Light-Cure Composite Restoration, Gross ₱1,500, Disc ₱200, Net ₱1,300, Paid ₱600, Bal ₱700
        VisitTreatmentLedger::firstOrCreate([
            'tenant_id' => $tenant->id,
            'visit_id' => $visitPast->id,
            'tooth_number' => '46',
        ], [
            'branch_id' => $branch->id,
            'patient_id' => $patientA->id,
            'doctor_id' => $doctor->id,
            'ledger_date' => Carbon::yesterday()->toDateString(),
            'finding' => 'Light-Cure Composite Restoration (FDI #46 Occlusal)',
            'fee' => 1500.00,
            'discount_amount' => 200.00,
            'paid_amount' => 600.00,
            'signed_by_user_id' => $doctor->id,
            'sort_order' => 1,
        ]);

        // Row 2: Non-tooth specific procedure: Oral Prophylaxis (Scaling & Polishing), Gross ₱1,000, Disc ₱100, Net ₱900, Paid ₱400, Bal ₱500
        VisitTreatmentLedger::firstOrCreate([
            'tenant_id' => $tenant->id,
            'visit_id' => $visitPast->id,
            'tooth_number' => null,
            'finding' => 'Oral Prophylaxis (Full Mouth Scaling & Polishing)',
        ], [
            'branch_id' => $branch->id,
            'patient_id' => $patientA->id,
            'doctor_id' => $doctor->id,
            'ledger_date' => Carbon::yesterday()->toDateString(),
            'fee' => 1000.00,
            'discount_amount' => 100.00,
            'paid_amount' => 400.00,
            'signed_by_user_id' => $doctor->id,
            'sort_order' => 2,
        ]);

        // Tooth record on Odontogram for Tooth 46
        PatientToothRecord::firstOrCreate([
            'tenant_id' => $tenant->id,
            'patient_id' => $patientA->id,
            'tooth_number' => 46,
            'surface' => 'occlusal',
        ], [
            'branch_id' => $branch->id,
            'visit_id' => $visitPast->id,
            'condition' => 'restored',
            'severity' => 'mild',
            'notes' => 'Completed composite restoration',
            'recorded_by_user_id' => $doctor->id,
            'recorded_at' => Carbon::yesterday(),
            'is_active' => true,
        ]);

        // Formal Invoice for VisitPast
        $invoice = Invoice::firstOrCreate([
            'tenant_id' => $tenant->id,
            'visit_id' => $visitPast->id,
        ], [
            'branch_id' => $branch->id,
            'invoice_number' => 'INV-' . Carbon::yesterday()->format('Ymd') . '-0001',
            'patient_id' => $patientA->id,
            'doctor_id' => $doctor->id,
            'invoice_status' => 'issued',
            'payment_status' => 'partial',
            'subtotal' => 2500.00,
            'discount_amount' => 300.00,
            'tax_amount' => 0.00,
            'total_amount' => 2200.00,
            'amount_paid' => 1000.00,
            'balance_due' => 1200.00,
            'notes' => 'Synthetic QA Multi-Tender Test Invoice',
            'created_by_user_id' => $doctor->id,
            'finalized_at' => Carbon::yesterday(),
        ]);

        InvoiceItem::firstOrCreate([
            'tenant_id' => $tenant->id,
            'invoice_id' => $invoice->id,
            'service_name_snapshot' => 'Light-Cure Composite Restoration',
        ], [
            'source_type' => 'treatment_ledger',
            'tooth_number_snapshot' => '46',
            'unit_price_snapshot' => 1500.00,
            'quantity' => 1,
            'discount_amount' => 200.00,
            'line_total' => 1300.00,
        ]);

        InvoiceItem::firstOrCreate([
            'tenant_id' => $tenant->id,
            'invoice_id' => $invoice->id,
            'service_name_snapshot' => 'Oral Prophylaxis (Full Mouth)',
        ], [
            'source_type' => 'treatment_ledger',
            'tooth_number_snapshot' => null,
            'unit_price_snapshot' => 1000.00,
            'quantity' => 1,
            'discount_amount' => 100.00,
            'line_total' => 900.00,
        ]);

        // Payment Transaction #1: ₱1,000 paid via Cash
        PaymentTransaction::firstOrCreate([
            'tenant_id' => $tenant->id,
            'invoice_id' => $invoice->id,
            'payment_number' => 'PAY-' . Carbon::yesterday()->format('Ymd') . '-0001',
        ], [
            'branch_id' => $branch->id,
            'action' => 'payment',
            'amount' => 1000.00,
            'payment_method' => 'cash',
            'reference_number' => 'CASH-REC-1001',
            'previous_payment_status' => 'unpaid',
            'new_payment_status' => 'partial',
            'recorded_by_user_id' => $doctor->id,
            'reason' => 'First partial payment at visit checkout',
            'recorded_at' => Carbon::yesterday(),
        ]);

        // ---------------------------------------------------------------------
        // Case B: Live Unpaid Encounter Ready for Manual Doctor Checkout
        // Patient has checked-in, occupied dental chair, with draft billable procedures
        // ---------------------------------------------------------------------
        $patientB = $this->createPatient($tenant, $branch, 'Beatrice', 'Alonzo', '1995-02-14', 'female', 'CHART-PRO-002', '09174445566', 'beatrice.alonzo@synthetic.test');
        // Cross-clinic privacy test patient with identical name in separate clinic
        $patientPrivacy2 = $this->createPatient($tenant, $branch, 'Eduardo', 'Dela Rosa', '1987-04-10', 'male', 'CHART-PRO-PRIVACY', '09180002222', 'eduardo.delarosa.pro@synthetic.test');

        // Queue ticket
        $ticket = QueueTicket::withoutGlobalScopes()->where('tenant_id', $tenant->id)
            ->where('patient_id', $patientB->id)
            ->first();

        if (! $ticket) {
            $ticket = QueueTicket::create([
                'tenant_id' => $tenant->id,
                'branch_id' => $branch->id,
                'patient_id' => $patientB->id,
                'dentist_user_id' => $doctor->id,
                'queue_date' => Carbon::today()->toDateString(),
                'queue_number' => 1,
                'queue_code' => 'A-001',
                'status' => 'current',
                'queue_type' => 'fixed_one_hour',
                'check_in_time' => Carbon::now()->subMinutes(20),
                'started_at' => Carbon::now()->subMinutes(15),
                'revision' => 1,
                'checked_in_by_user_id' => $staff->id,
            ]);
        }

        // Active In-Progress Visit
        $visitActive = PatientVisit::firstOrCreate([
            'tenant_id' => $tenant->id,
            'patient_id' => $patientB->id,
            'status' => 'open',
        ], [
            'branch_id' => $branch->id,
            'doctor_id' => $doctor->id,
            'treating_doctor_id' => $doctor->id,
            'queue_ticket_id' => $ticket->id,
            'visit_type' => 'consultation',
            'started_at' => Carbon::now()->subMinutes(20),
            'chief_complaint' => 'Upper anterior aesthetic composite and dental checkup',
            'clinical_summary' => 'Initial clinical examination complete. Prepared composite restoration.',
            'total_billed' => 2200.00,
            'total_paid' => 0.00,
            'balance_due' => 2200.00,
        ]);

        // Occupy Chair Session for DCC
        DentistChairSession::updateOrCreate([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'dentist_user_id' => $doctor->id,
        ], [
            'status' => 'occupied',
            'queue_ticket_id' => $ticket->id,
            'patient_id' => $patientB->id,
            'visit_id' => $visitActive->id,
            'occupied_at' => Carbon::now()->subMinutes(20),
        ]);

        // Draft Treatment Ledger Rows on Active Visit (Ready for Discharge & POS Checkout)
        // Row 1: FDI 11 (Composite Restoration) Gross ₱1,500, Disc ₱200, Net ₱1,300, Paid ₱0
        VisitTreatmentLedger::firstOrCreate([
            'tenant_id' => $tenant->id,
            'visit_id' => $visitActive->id,
            'tooth_number' => '11',
        ], [
            'branch_id' => $branch->id,
            'patient_id' => $patientB->id,
            'doctor_id' => $doctor->id,
            'ledger_date' => Carbon::today()->toDateString(),
            'finding' => 'Composite Restoration (FDI #11 Mesial-Incisal)',
            'fee' => 1500.00,
            'discount_amount' => 200.00,
            'paid_amount' => 0.00,
            'sort_order' => 1,
        ]);

        // Row 2: Non-tooth specific Consultation Gross ₱1,000, Disc ₱100, Net ₱900, Paid ₱0
        VisitTreatmentLedger::firstOrCreate([
            'tenant_id' => $tenant->id,
            'visit_id' => $visitActive->id,
            'tooth_number' => null,
            'finding' => 'Comprehensive Dental Consultation & Treatment Planning',
        ], [
            'branch_id' => $branch->id,
            'patient_id' => $patientB->id,
            'doctor_id' => $doctor->id,
            'ledger_date' => Carbon::today()->toDateString(),
            'fee' => 1000.00,
            'discount_amount' => 100.00,
            'paid_amount' => 0.00,
            'sort_order' => 2,
        ]);

        // Tooth record on Odontogram for Tooth 11 (Caries / Under Treatment)
        PatientToothRecord::firstOrCreate([
            'tenant_id' => $tenant->id,
            'patient_id' => $patientB->id,
            'tooth_number' => 11,
            'surface' => 'mesial',
        ], [
            'branch_id' => $branch->id,
            'visit_id' => $visitActive->id,
            'condition' => 'caries',
            'severity' => 'moderate',
            'notes' => 'Mesial incisal decay excavated',
            'recorded_by_user_id' => $doctor->id,
            'recorded_at' => Carbon::now(),
            'is_active' => true,
        ]);

        $this->info("   ✓ QA-CLINIC-02 ready (Tenant: {$tenant->slug})");
        $this->info("      - Past Visit Invoice ID: {$invoice->id} ({$invoice->invoice_number})");
        $this->info("      - Active DCC Visit ID: {$visitActive->id} (Patient: Beatrice Alonzo)");
    }

    // -------------------------------------------------------------------------
    // Scenario 03: Expired Subscription in Grace Period
    // -------------------------------------------------------------------------
    private function seedScenario03(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        $this->line("Seeding QA-CLINIC-03: Expired Grace Period Clinic...");

        $tenant = $this->createTenant('qa-expired-grace-clinic', 'BGC Smiles Grace Period');
        $this->setSubscription($tenant, 'clinic-starter', SubscriptionState::GRACE_PERIOD, [
            'branches_limit' => 1,
            'dentists_limit' => 2,
            'dcc_enabled' => true,
            'export_enabled' => true,
        ], Carbon::now()->subDays(2), Carbon::now()->addDays(5));

        $branch = $this->createBranch($tenant, 'BGC Main', 'bgc-main');
        $admin = $this->createUser('Dr. Grace', 'Admin', 'admin.grace@synthetic.xoftware.internal', 'admin', $tenant, $branch);
        $this->setScopedContext($tenant, $branch, $admin);
        $patient = $this->createPatient($tenant, $branch, 'Roberto', 'Navarro', '1988-03-15', 'male', 'CHART-GR-001', '09175556677', 'roberto.navarro@synthetic.test');

        $this->info("   ✓ QA-CLINIC-03 ready (Tenant: {$tenant->slug}, State: GRACE_PERIOD - Operational Writes Permitted)");
    }

    // -------------------------------------------------------------------------
    // Scenario 04: Expired Subscription Locked (Read-Only + Export Allowed)
    // -------------------------------------------------------------------------
    private function seedScenario04(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        $this->line("Seeding QA-CLINIC-04: Expired Locked Clinic (Read-Only)...");

        $tenant = $this->createTenant('qa-expired-lock-clinic', 'BGC Smiles Expired Locked');
        $this->setSubscription($tenant, 'clinic-starter', SubscriptionState::EXPIRED, [
            'branches_limit' => 1,
            'dentists_limit' => 2,
            'dcc_enabled' => false,
            'export_enabled' => true,
        ], Carbon::now()->subDays(15), Carbon::now()->subDays(5));

        $branch = $this->createBranch($tenant, 'BGC Branch', 'bgc-expired');
        $admin = $this->createUser('Dr. Lock', 'Admin', 'admin.locked@synthetic.xoftware.internal', 'admin', $tenant, $branch);
        $this->setScopedContext($tenant, $branch, $admin);
        $patient = $this->createPatient($tenant, $branch, 'Teresa', 'Estrada', '1991-07-22', 'female', 'CHART-LK-001', '09176667788', 'teresa.estrada@synthetic.test');

        $this->info("   ✓ QA-CLINIC-04 ready (Tenant: {$tenant->slug}, State: EXPIRED - Read-Only / Export Guaranteed)");
    }

    // -------------------------------------------------------------------------
    // Scenario 08: Suspended Organization
    // -------------------------------------------------------------------------
    private function seedScenario08(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        $this->line("Seeding QA-CLINIC-08: Suspended Organization...");

        $tenant = $this->createTenant('qa-suspended-clinic', 'Metro Dental Care Suspended');
        $this->setSubscription($tenant, 'clinic-pro', SubscriptionState::SUSPENDED, [
            'branches_limit' => 3,
            'dentists_limit' => 5,
            'dcc_enabled' => false,
            'export_enabled' => true,
        ], Carbon::now()->subDays(30), null);

        $branch = $this->createBranch($tenant, 'Ortigas Hub', 'ortigas-suspended');
        $admin = $this->createUser('Dr. Suspended', 'Owner', 'admin.suspended@synthetic.xoftware.internal', 'admin', $tenant, $branch);
        $this->setScopedContext($tenant, $branch, $admin);
        $patient = $this->createPatient($tenant, $branch, 'Oscar', 'Bautista', '1984-01-30', 'male', 'CHART-SP-001', '09177778899', 'oscar.bautista@synthetic.test');

        $this->info("   ✓ QA-CLINIC-08 ready (Tenant: {$tenant->slug}, State: SUSPENDED - Mutations Denied)");
    }

    // -------------------------------------------------------------------------
    // Scenario 09: Unsubscribed Organization
    // -------------------------------------------------------------------------
    private function seedScenario09(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        $this->line("Seeding QA-CLINIC-09: Unsubscribed Organization...");

        $tenant = $this->createTenant('qa-unsubscribed-clinic', 'Unsubscribed Dental Care');
        // No subscription record, or CANCELLED status
        $this->setSubscription($tenant, 'none', SubscriptionState::CANCELLED, [
            'dcc_enabled' => false,
            'export_enabled' => false,
        ], Carbon::now()->subMonths(2), Carbon::now()->subMonth());

        $branch = $this->createBranch($tenant, 'Quezon City Clinic', 'qc-unsubscribed');
        $admin = $this->createUser('Dr. Unsub', 'User', 'admin.unsub@synthetic.xoftware.internal', 'admin', $tenant, $branch);

        $this->info("   ✓ QA-CLINIC-09 ready (Tenant: {$tenant->slug}, State: CANCELLED - Access Blocked)");
    }

    // -------------------------------------------------------------------------
    // Scenario 11: Multi-Branch Clinic Isolation & Switching
    // -------------------------------------------------------------------------
    private function seedScenario11(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        $this->line("Seeding QA-CLINIC-11: Multi-Branch Clinic Isolation...");

        $tenant = $this->createTenant('qa-multibranch-clinic', 'Premier Multi-Branch Dental');
        $this->setSubscription($tenant, 'clinic-pro', SubscriptionState::ACTIVE, [
            'branches_limit' => 5,
            'dentists_limit' => 10,
            'dcc_enabled' => true,
            'odontogram_enabled' => true,
            'export_enabled' => true,
        ]);

        $branch1 = $this->createBranch($tenant, 'Makati Financial Center Branch', 'mb-makati');
        $branch2 = $this->createBranch($tenant, 'Ortigas Business District Branch', 'mb-ortigas');
        $this->setScopedContext($tenant, $branch1);

        $admin = $this->createUser('Victoria', 'CorpAdmin', 'admin.multibranch@synthetic.xoftware.internal', 'admin', $tenant, $branch1);
        // Grant admin access to branch2 as well
        BranchMembership::firstOrCreate([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch2->id,
            'user_id' => $admin->id,
        ], ['role' => 'branch_admin', 'status' => 'active']);

        // Doctor 1 assigned only to Branch 1
        $doctor1 = $this->createUser('Dr. Liam', 'Cruz', 'doctor.makati@synthetic.xoftware.internal', 'doctor', $tenant, $branch1);
        $this->createVerifiedDentistProfile($tenant, $doctor1, $admin, 'PRC-MB-101');

        // Doctor 2 assigned only to Branch 2
        $doctor2 = $this->createUser('Dr. Sophia', 'Bernardo', 'doctor.ortigas@synthetic.xoftware.internal', 'doctor', $tenant, $branch2);
        $this->createVerifiedDentistProfile($tenant, $doctor2, $admin, 'PRC-MB-102');

        // Patient 1 in Branch 1
        $patient1 = $this->createPatient($tenant, $branch1, 'Christian', 'Torres', '1993-09-18', 'male', 'CHART-MB-001', '09178889900', 'christian.torres@synthetic.test');

        // Patient 2 in Branch 2 (Cross-Branch Isolation Test)
        $patient2 = $this->createPatient($tenant, $branch2, 'Stephanie', 'Villanueva', '1996-12-05', 'female', 'CHART-MB-002', '09179990011', 'stephanie.v@synthetic.test');

        $this->info("   ✓ QA-CLINIC-11 ready (Tenant: {$tenant->slug})");
        $this->info("      - Branch 1: {$branch1->name} (Doctor: {$doctor1->email}, Patient: {$patient1->first_name})");
        $this->info("      - Branch 2: {$branch2->name} (Doctor: {$doctor2->email}, Patient: {$patient2->first_name})");
    }

    // -------------------------------------------------------------------------
    // Scenario 12: Multi-Organization User Context Switching
    // -------------------------------------------------------------------------
    private function seedScenario12(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        $this->line("Seeding QA-CLINIC-12: Multi-Organization User Context Switching...");

        $tenantStarter = Tenant::withoutGlobalScopes()->where('slug', 'qa-starter-clinic')->first();
        $tenantPro = Tenant::withoutGlobalScopes()->where('slug', 'qa-pro-clinic')->first();

        if (! $tenantStarter || ! $tenantPro) {
            $this->warn("   Skipping QA-CLINIC-12: Requires QA-CLINIC-01 and QA-CLINIC-02 to be seeded first.");
            return;
        }

        $branchStarter = Branch::withoutGlobalScopes()->where('tenant_id', $tenantStarter->id)->first();
        $branchPro = Branch::withoutGlobalScopes()->where('tenant_id', $tenantPro->id)->first();

        // Cross-org User: Dr. Rafael Rodriguez
        $crossDoctor = User::withoutGlobalScopes()->where('email_lookup_hmac', app(CryptoService::class)->computeLookupHmac('dr.rodriguez@synthetic.xoftware.internal', 'EMAIL_LOOKUP_KEY_V1'))->first();
        if (! $crossDoctor) {
            $crossDoctor = new User([
                'first_name' => 'Dr. Rafael',
                'last_name' => 'Rodriguez',
                'role' => 'doctor',
                'status' => 'active',
            ]);
            $crossDoctor->setEmailAddress('dr.rodriguez@synthetic.xoftware.internal');
            $crossDoctor->setRawHashedPassword($this->defaultPasswordHash);
            $crossDoctor->save();
        }

        // Membership in Tenant Starter
        TenantMembership::firstOrCreate([
            'tenant_id' => $tenantStarter->id,
            'user_id' => $crossDoctor->id,
        ], ['role' => 'doctor', 'status' => 'active', 'joined_at' => now()]);

        BranchMembership::firstOrCreate([
            'tenant_id' => $tenantStarter->id,
            'branch_id' => $branchStarter->id,
            'user_id' => $crossDoctor->id,
        ], ['role' => 'doctor', 'status' => 'active']);

        // Membership in Tenant Pro
        TenantMembership::firstOrCreate([
            'tenant_id' => $tenantPro->id,
            'user_id' => $crossDoctor->id,
        ], ['role' => 'doctor', 'status' => 'active', 'joined_at' => now()]);

        BranchMembership::firstOrCreate([
            'tenant_id' => $tenantPro->id,
            'branch_id' => $branchPro->id,
            'user_id' => $crossDoctor->id,
        ], ['role' => 'doctor', 'status' => 'active']);

        $adminStarter = User::withoutGlobalScopes()->where('email_lookup_hmac', app(CryptoService::class)->computeLookupHmac('admin.starter@synthetic.xoftware.internal', 'EMAIL_LOOKUP_KEY_V1'))->first();
        $adminPro = User::withoutGlobalScopes()->where('email_lookup_hmac', app(CryptoService::class)->computeLookupHmac('admin.pro@synthetic.xoftware.internal', 'EMAIL_LOOKUP_KEY_V1'))->first();

        if ($adminStarter) {
            $this->createVerifiedDentistProfile($tenantStarter, $crossDoctor, $adminStarter, 'PRC-RODRIGUEZ-99');
        }
        if ($adminPro) {
            $this->createVerifiedDentistProfile($tenantPro, $crossDoctor, $adminPro, 'PRC-RODRIGUEZ-99');
        }

        $this->info("   ✓ QA-CLINIC-12 ready (Cross-org Doctor: {$crossDoctor->email})");
        $this->info("      - Authorized in Tenant 1: {$tenantStarter->slug}");
        $this->info("      - Authorized in Tenant 2: {$tenantPro->slug}");
    }

    // -------------------------------------------------------------------------
    // Helper Methods
    // -------------------------------------------------------------------------
    private function createTenant(string $slug, string $name): Tenant
    {
        return Tenant::withoutGlobalScopes()->firstOrCreate([
            'slug' => $slug,
        ], [
            'name' => $name,
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);
    }

    private function setSubscription(
        Tenant $tenant,
        string $planCode,
        SubscriptionState $status,
        array $entitlements = [],
        ?Carbon $effectiveFrom = null,
        ?Carbon $expiresAt = null
    ): TenantSubscription {
        return TenantSubscription::withoutGlobalScopes()->updateOrCreate([
            'tenant_id' => $tenant->id,
        ], [
            'plan_code' => $planCode,
            'status' => $status,
            'effective_from' => $effectiveFrom ?? Carbon::now()->subMonths(1),
            'expires_at' => $expiresAt ?? Carbon::now()->addMonths(11),
            'grace_period_ends_at' => $status === SubscriptionState::GRACE_PERIOD ? Carbon::now()->addDays(7) : null,
            'entitlements' => $entitlements,
            'last_synced_at' => Carbon::now(),
            'subscription_version' => 1,
            'external_subscription_id' => 'sub_qa_' . $tenant->slug,
        ]);
    }

    private function createBranch(Tenant $tenant, string $name, string $slug): Branch
    {
        $existing = Branch::withoutGlobalScopes()->where('tenant_id', $tenant->id)->where('slug', $slug)->first();
        if ($existing) {
            return $existing;
        }

        $b = new Branch([
            'slug' => $slug,
            'name' => $name,
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);
        $b->tenant_id = $tenant->id;
        $b->saveQuietly();

        return $b;
    }

    private function createUser(string $firstName, string $lastName, string $email, string $role, Tenant $tenant, Branch $branch): User
    {
        $user = User::withoutGlobalScopes()->where('email_lookup_hmac', app(CryptoService::class)->computeLookupHmac($email, 'EMAIL_LOOKUP_KEY_V1'))->first();
        if (! $user) {
            $user = new User([
                'first_name' => $firstName,
                'last_name' => $lastName,
                'role' => $role === 'admin' ? 'admin' : ($role === 'doctor' ? 'doctor' : 'staff'),
                'status' => 'active',
            ]);
            $user->setEmailAddress($email);
            $user->setRawHashedPassword($this->defaultPasswordHash);
            $user->save();
        }

        TenantMembership::firstOrCreate([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
        ], [
            'role' => $role,
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $branchRole = ($role === 'admin' || $role === 'org_owner') ? 'branch_admin' : ($role === 'doctor' ? 'doctor' : 'staff');

        BranchMembership::firstOrCreate([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $user->id,
        ], [
            'role' => $branchRole,
            'status' => 'active',
        ]);

        return $user;
    }

    private function createVerifiedDentistProfile(Tenant $tenant, User $doctor, User $admin, string $licenseNumber): DentistProfile
    {
        $profile = DentistProfile::withoutGlobalScopes()
            ->where('tenant_id', $tenant->id)
            ->where('user_id', $doctor->id)
            ->first();

        if (! $profile) {
            $profile = new DentistProfile([
                'tenant_id' => $tenant->id,
                'user_id' => $doctor->id,
                'license_number' => $licenseNumber,
                'specialization' => 'General Dentistry & Prosthodontics',
                'can_prescribe' => true,
                'can_supervise' => true,
                'queue_status' => 'available',
                'expires_at' => Carbon::now()->addYear(),
            ]);
            $profile->save();
        }

        if (! $profile->isVerified()) {
            $profile->verify($admin, Carbon::now()->addYear());
        }

        return $profile;
    }

    private function createPatient(
        Tenant $tenant,
        Branch $branch,
        string $firstName,
        string $lastName,
        string $dob,
        string $gender,
        string $chartNumber,
        string $phone,
        string $email
    ): Patient {
        $emailEnc = $this->crypto->encryptEmail($email);
        $phoneEnc = $this->crypto->encryptPhone($phone);

        $patient = Patient::withoutGlobalScopes()->where('tenant_id', $tenant->id)
            ->where('chart_number', $chartNumber)
            ->first();

        if (! $patient) {
            $patient = Patient::create([
                'tenant_id' => $tenant->id,
                'first_name' => $firstName,
                'last_name' => $lastName,
                'dob' => $dob,
                'gender' => $gender,
                'chart_number' => $chartNumber,
                'phone_ciphertext' => $phoneEnc['ciphertext'],
                'phone_lookup_hmac' => $phoneEnc['hmac'],
                'email_ciphertext' => $emailEnc['ciphertext'],
                'email_lookup_hmac' => $emailEnc['hmac'],
                'status' => 'active',
            ]);

            PatientBranchAssignment::create([
                'tenant_id' => $tenant->id,
                'patient_id' => $patient->id,
                'branch_id' => $branch->id,
                'assignment_type' => 'primary',
                'assigned_at' => now(),
            ]);
        }

        return $patient;
    }
}
