<?php

namespace Tests\Feature\Migration;

use App\Domains\Migration\Services\LegacyMigrationService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalFollowUp;
use App\Models\ClinicalNote;
use App\Models\ClinicPackage;
use App\Models\DentistProfile;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\LedgerEditLog;
use App\Models\LegacyIdCrosswalk;
use App\Models\PackagePayment;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientDoctorAssignment;
use App\Models\PatientPackage;
use App\Models\PatientReleaseLog;
use App\Models\PatientToothRecord;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\QueueTicket;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\VisitAttachment;
use App\Models\VisitTreatmentLedger;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class Slice7LegacySqlMigrationParityTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenantA;

    private Branch $branchA;

    private User $adminA;

    private User $doctorA;

    private User $staffA;

    private Tenant $tenantB;

    private Branch $branchB;

    private User $doctorB;

    private Patient $preExistingPatientA;

    private ClinicPackage $preExistingPackageA;

    private Patient $preExistingPatientB;

    private string $tempDir;

    private string $sqlDumpPath;

    private string $attachmentsRoot;

    private string $backupProofPath;

    private string $validPngBytes;

    private string $validPngSha256;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('local');

        $this->tempDir = storage_path('framework/testing/slice7_' . uniqid('', true));
        $this->attachmentsRoot = $this->tempDir . '/private/visit_attachments';
        File::ensureDirectoryExists($this->attachmentsRoot . '/21');
        File::ensureDirectoryExists($this->tempDir . '/backup');

        // Minimal valid 1x1 PNG binary payload for authentic byte & SHA-256 verification
        $this->validPngBytes = base64_decode(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
        );
        $validFile1 = $this->attachmentsRoot . '/21/att_xray_101.png';
        $validFile2 = $this->attachmentsRoot . '/21/att_photo_104.png';
        file_put_contents($validFile1, $this->validPngBytes);
        file_put_contents($validFile2, $this->validPngBytes . 'EXTRA');
        $this->validPngSha256 = hash_file('sha256', $validFile1);

        // Setup Tenant A (Primary Migration Target)
        $this->tenantA = Tenant::create([
            'name' => 'Slice 7 Primary Dental',
            'slug' => 'slice7-primary',
            'xoftware_org_id' => 'org-s7-primary',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'default_clinical_chart' => 'split',
        ]);
        TenantSubscription::create([
            'tenant_id' => $this->tenantA->id,
            'plan_code' => 'pro',
            'status' => 'active',
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addDays(25),
            'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations']
        ]);
        $this->branchA = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Main Branch A',
            'slug' => 'main-branch-a',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->adminA = $this->createWorkforceUser($this->tenantA, $this->branchA, 'admin', 'admin.a@testclinic.local', 'Admin', 'Alpha');
        $this->doctorA = $this->createWorkforceUser($this->tenantA, $this->branchA, 'doctor', 'doctor.a@testclinic.local', 'Doctor', 'Alpha', $this->adminA);
        $this->staffA = $this->createWorkforceUser($this->tenantA, $this->branchA, 'staff', 'staff.a@testclinic.local', 'Staff', 'Alpha');

        $crypto = app(PatientCryptoService::class);
        $phoneA = $crypto->encryptPhone('09171110001');
        $emailA = $crypto->encryptEmail('existing.a@testclinic.local');
        $this->preExistingPatientA = Patient::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'chart_number' => 'PRE-A-0001',
            'first_name' => 'Existing',
            'last_name' => 'PatientA',
            'dob' => '1988-02-14',
            'gender' => 'female',
            'phone_ciphertext' => $phoneA['ciphertext'],
            'phone_lookup_hmac' => $phoneA['hmac'],
            'email_ciphertext' => $emailA['ciphertext'],
            'email_lookup_hmac' => $emailA['hmac'],
            'status' => 'active',
        ]);
        PatientBranchAssignment::create([
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $this->preExistingPatientA->id,
            'branch_id' => $this->branchA->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);

        $this->preExistingPackageA = ClinicPackage::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'package_name' => 'Existing Orthodontic Package',
            'payment_type' => 'Installment',
            'discount_percent' => 10.00,
            'contract_amount' => 45000.00,
            'status' => 'ACTIVE',
            'created_by' => $this->adminA->id,
        ]);

        // Setup Tenant B (Isolated Non-Target Tenant)
        $this->tenantB = Tenant::create([
            'name' => 'Isolated Tenant B Dental',
            'slug' => 'slice7-tenant-b',
            'xoftware_org_id' => 'org-s7-tenant-b',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);
        TenantSubscription::create([
            'tenant_id' => $this->tenantB->id,
            'plan_code' => 'pro',
            'status' => 'active',
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addDays(25),
            'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations']
        ]);
        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Branch B',
            'slug' => 'branch-b',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);
        $adminB = $this->createWorkforceUser($this->tenantB, $this->branchB, 'admin', 'admin.b@testclinic.local', 'Admin', 'Beta');
        $this->doctorB = $this->createWorkforceUser($this->tenantB, $this->branchB, 'doctor', 'doctor.b@testclinic.local', 'Doctor', 'Beta', $adminB);

        $phoneB = $crypto->encryptPhone('09172220002');
        $this->preExistingPatientB = Patient::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantB->id,
            'chart_number' => 'PRE-B-0001',
            'first_name' => 'Protected',
            'last_name' => 'TenantB',
            'dob' => '1991-09-09',
            'gender' => 'male',
            'phone_ciphertext' => $phoneB['ciphertext'],
            'phone_lookup_hmac' => $phoneB['hmac'],
            'status' => 'active',
        ]);

        // Write synthetic MySQL SQL dump matching Legacy V1 clinic_db.sql structure + anomalies
        $this->sqlDumpPath = $this->tempDir . '/synthetic_legacy_v1.sql';
        file_put_contents($this->sqlDumpPath, $this->buildSyntheticSqlDump(strlen($this->validPngBytes)));

        // Write verified structured JSON backup manifest proof (required on staging/production imports)
        $this->backupProofPath = $this->tempDir . '/backup/pre_import_manifest.json';
        file_put_contents($this->backupProofPath, json_encode([
            'backup_id' => 'BKP-S7-TEST-001',
            'source_environment' => 'testing',
            'database_name' => (string) config('database.connections.mysql.database'),
            'created_at' => now()->subMinutes(5)->toIso8601String(),
            'db_dump_sha256' => hash('sha256', 'synthetic-v2-preimport-db-dump'),
            'attachments_included' => true,
            'attachments_archive_sha256' => hash('sha256', 'synthetic-v2-attachments-archive'),
            'source_sql_sha256' => hash_file('sha256', $this->sqlDumpPath),
            'isolated_restore_verified' => true,
            'restoration_target' => 'clinic_v2_phpunit_restore_tmp',
            'restoration_verified_at' => now()->subMinutes(1)->toIso8601String(),
            'restoration_summary' => 'Isolated MySQL + private attachment SHA-256 restore proof passed cleanly.',
        ], JSON_PRETTY_PRINT));
    }

    protected function tearDown(): void
    {
        if (isset($this->tempDir) && is_dir($this->tempDir)) {
            File::deleteDirectory($this->tempDir);
        }

        parent::tearDown();
    }

    public function test_cli_fails_closed_without_explicit_source_rollback_or_sample_opt_in_and_validates_backup_proof(): void
    {
        // DEF-S7-01: Default command invocation without --source/--rollback/--use-sample-dataset must FAIL (non-zero)
        $exitNoArgs = Artisan::call('dentra:migrate-legacy', [
            '--tenant' => $this->tenantA->id,
            '--branch' => $this->branchA->id,
        ]);
        $this->assertNotSame(0, $exitNoArgs);
        $this->assertStringContainsString('Missing migration input', Artisan::output());

        // Mutually exclusive --source + --use-sample-dataset rejected
        $exitConflict = Artisan::call('dentra:migrate-legacy', [
            '--source' => $this->sqlDumpPath,
            '--use-sample-dataset' => true,
            '--tenant' => $this->tenantA->id,
        ]);
        $this->assertNotSame(0, $exitConflict);

        // Non-existent --backup-proof rejected cleanly
        $exitBadProof = Artisan::call('dentra:migrate-legacy', [
            '--source' => $this->sqlDumpPath,
            '--attachments-root' => $this->attachmentsRoot,
            '--backup-proof' => $this->tempDir . '/does_not_exist.sql',
            '--tenant' => $this->tenantA->id,
            '--branch' => $this->branchA->id,
        ]);
        $this->assertNotSame(0, $exitBadProof);
        $this->assertStringContainsString('Invalid or empty --backup-proof', Artisan::output());

        // Staging live import without --backup-proof fails closed
        $origEnv = app()->environment();
        app()->detectEnvironment(fn () => 'staging');
        try {
            $exitStagingNoProof = Artisan::call('dentra:migrate-legacy', [
                '--source' => $this->sqlDumpPath,
                '--attachments-root' => $this->attachmentsRoot,
                '--tenant' => $this->tenantA->id,
                '--branch' => $this->branchA->id,
                '--sanitize' => true,
            ]);
            $this->assertNotSame(0, $exitStagingNoProof);
            $this->assertStringContainsString('BACKUP_PROOF_REQUIRED', Artisan::output());
        } finally {
            app()->detectEnvironment(fn () => $origEnv);
        }

        // Explicit --use-sample-dataset --dry-run still works without writes
        $beforePatients = Patient::withoutGlobalScopes()->where('tenant_id', $this->tenantA->id)->count();
        $exitSample = Artisan::call('dentra:migrate-legacy', [
            '--use-sample-dataset' => true,
            '--dry-run' => true,
            '--sanitize' => true,
            '--tenant' => $this->tenantA->id,
            '--branch' => $this->branchA->id,
        ]);
        $this->assertSame(0, $exitSample);
        $this->assertSame($beforePatients, Patient::withoutGlobalScopes()->where('tenant_id', $this->tenantA->id)->count());
    }

    public function test_sql_dump_dry_run_parses_mysql_dump_detects_anomalies_and_verifies_attachments_with_zero_writes(): void
    {
        $beforeCounts = $this->snapshotTableCounts($this->tenantA->id);

        $exitCode = Artisan::call('dentra:migrate-legacy', [
            '--source' => $this->sqlDumpPath,
            '--attachments-root' => $this->attachmentsRoot,
            '--tenant' => $this->tenantA->id,
            '--branch' => $this->branchA->id,
            '--dry-run' => true,
            '--sanitize' => true,
            '--json' => true,
        ]);

        $output = Artisan::output();
        $this->assertSame(0, $exitCode, $output);
        $report = json_decode($output, true, 512, JSON_THROW_ON_ERROR);

        $this->assertTrue($report['dry_run']);
        $this->assertTrue($report['sanitized']);
        $this->assertTrue($report['reconciled']);
        $this->assertSame(0, $report['crosswalk_count']);
        $this->assertGreaterThanOrEqual(21, $report['schema_tables_count']);
        $this->assertSame(hash_file('sha256', $this->sqlDumpPath), $report['source_file_sha256']);

        // Verify parsed counts and orphan filtering
        $this->assertSame(2, $report['counts']['workforce_users']['source']);
        $this->assertSame(2, $report['counts']['patients']['source']);
        $this->assertSame(1, $report['counts']['doctor_assignments']['source']);
        $this->assertSame(1, $report['counts']['release_logs']['source']);
        $this->assertSame(2, $report['counts']['appointments']['source']);
        $this->assertSame(2, $report['counts']['queue_tickets']['source']);
        $this->assertSame(3, $report['counts']['visits']['source']); // 2 visits + 1 standalone medical_record
        $this->assertSame(2, $report['counts']['attachments']['source']); // #101 + #104 valid on disk
        $this->assertSame(1, $report['counts']['odontogram_records']['source']); // Tooth '16' only; tooth '3' rejected as non-FDI

        // Financial reconciliation check
        $this->assertEquals(8500.00, $report['financials']['source_total_fees']);
        $this->assertEquals(6500.00, $report['financials']['source_total_paid']); // 5000 paid_without_tx + 1500 payment_tx
        $this->assertEquals(2000.00, $report['financials']['source_total_balance']);
        $this->assertEquals(1500.00, $report['financials']['source_payment_transactions_total']);
        $this->assertEquals(45000.00, $report['financials']['source_package_contracts_total']);
        $this->assertEquals(30000.00, $report['financials']['source_package_remaining_total']);
        $this->assertEquals(10000.00, $report['financials']['source_package_payments_total']);

        // Attachment disk verification + SHA-256 parity
        $attRep = $report['attachments_report'];
        $this->assertSame(4, $attRep['source_total']);
        $this->assertSame(2, $attRep['verified_on_disk']);
        $this->assertSame(1, $attRep['missing_on_disk']);
        $this->assertSame(1, $attRep['orphan_visit']);
        $this->assertSame(1, $attRep['size_mismatches']);
        $this->assertSame(0, $attRep['copied']); // Zero copy in dry-run
        $this->assertSame($this->validPngSha256, $attRep['sha256_verified'][0]['sha256']);

        // Expected legacy anomalies flagged safely
        $anomalies = $report['anomaly_summary'];
        $this->assertSame(1, $anomalies['PATIENT_ASSIGNMENT_ORPHAN_PATIENT'] ?? null);
        $this->assertSame(1, $anomalies['RELEASE_LOG_ORPHAN_PATIENT'] ?? null);
        $this->assertSame(1, $anomalies['APPT_LEGACY_UNKNOWN_SCHEDULING_TYPE'] ?? null);
        $this->assertSame(1, $anomalies['APPT_TRANSFERRED_STATUS_MAPPED'] ?? null);
        $this->assertSame(1, $anomalies['QUEUE_BLANK_STATUS'] ?? null);
        $this->assertSame(1, $anomalies['PRESCRIPTION_ORPHAN_RECORD_REF'] ?? null);
        $this->assertSame(1, $anomalies['NON_FDI_TOOTH_NUMBER'] ?? null);
        $this->assertSame(1, $anomalies['ATTACHMENT_FILE_MISSING_ON_DISK'] ?? null);
        $this->assertSame(1, $anomalies['ATTACHMENT_ORPHAN_VISIT_ID'] ?? null);
        $this->assertSame(1, $anomalies['ATTACHMENT_BYTE_SIZE_MISMATCH'] ?? null);
        $this->assertSame(1, $anomalies['PATIENT_PACKAGE_BALANCE_VARIANCE'] ?? null);
        $this->assertSame(1, $anomalies['INVOICE_ITEM_ORPHAN_INVOICE_ID'] ?? null);
        $this->assertSame(1, $anomalies['INVOICE_PAID_WITHOUT_TX'] ?? null);
        $this->assertSame(1, $anomalies['AVAILABILITY_INVITE_ORPHAN_PATIENT'] ?? null);
        $this->assertSame(1, $anomalies['TREATMENT_HISTORY_VALID_CARD_ARCHIVE'] ?? null);
        $this->assertSame(1, $anomalies['TREATMENT_HISTORY_ORPHAN_CARD'] ?? null);

        // Zero DB writes occurred
        $afterCounts = $this->snapshotTableCounts($this->tenantA->id);
        $this->assertSame($beforeCounts, $afterCounts);
        $this->assertEmpty(Storage::disk('local')->allFiles());
    }

    public function test_live_sanitized_sql_import_encrypts_pii_writes_crosswalks_copies_attachments_and_enforces_security(): void
    {
        $exitCode = Artisan::call('dentra:migrate-legacy', [
            '--source' => $this->sqlDumpPath,
            '--attachments-root' => $this->attachmentsRoot,
            '--tenant' => $this->tenantA->id,
            '--branch' => $this->branchA->id,
            '--batch' => 'S7-LIVE-01',
            '--backup-proof' => $this->backupProofPath,
            '--sanitize' => true,
            '--json' => true,
        ]);

        $output = Artisan::output();
        $this->assertSame(0, $exitCode, $output);
        $report = json_decode($output, true, 512, JSON_THROW_ON_ERROR);

        $this->assertFalse($report['dry_run']);
        $this->assertTrue($report['sanitized']);
        $this->assertTrue($report['reconciled']);
        $this->assertSame(hash_file('sha256', $this->backupProofPath), $report['backup_proof_sha256']);
        $this->assertSame('BKP-S7-TEST-001', $report['backup_manifest']['backup_id'] ?? null);
        $this->assertTrue((bool) ($report['backup_manifest']['isolated_restore_verified'] ?? false));
        $this->assertSame(2, $report['attachments_report']['copied']);
        $this->assertGreaterThan(15, $report['crosswalk_count']);

        // Verify raw SQL PII was masked cleanly in --sanitize mode (neither patient nor workforce raw PII stored)
        $rawPiiMarkers = ['O\'Connor', 'RawPatientSecretName', 'raw.patient@legacy.ph', 'RawDoctorSecretName'];
        $allPatientText = Patient::withoutGlobalScopes()->where('tenant_id', $this->tenantA->id)
            ->get()
            ->map(fn ($p) => $p->first_name . ' ' . $p->last_name . ' ' . $p->address)
            ->implode(' ');
        $allUserText = User::all()->map(fn ($u) => $u->first_name . ' ' . $u->last_name . ' ' . $u->email_lookup_hmac)->implode(' ');

        foreach ($rawPiiMarkers as $marker) {
            $this->assertStringNotContainsString($marker, $allPatientText);
            $this->assertStringNotContainsString($marker, $allUserText);
        }

        // Verify patient PII stored in AES-256-GCM envelope ciphertext
        $xwalkPatient = LegacyIdCrosswalk::withoutGlobalScopes()
            ->where('tenant_id', $this->tenantA->id)
            ->where('source_table', 'users_patient')
            ->where('source_id', '201')
            ->firstOrFail();
        $migratedPatient = Patient::withoutGlobalScopes()->findOrFail($xwalkPatient->v2_id);
        $this->assertStringContainsString('"alg":"AES-256-GCM"', (string) $migratedPatient->phone_ciphertext);
        $this->assertStringContainsString('"ct":', (string) $migratedPatient->phone_ciphertext);
        $this->assertStringContainsString('"alg":"AES-256-GCM"', (string) $migratedPatient->email_ciphertext);
        $this->assertStringContainsString('"ct":', (string) $migratedPatient->email_ciphertext);
        $this->assertStringNotContainsString('raw.patient@legacy.ph', (string) $migratedPatient->email_ciphertext);
        $this->assertNull($migratedPatient->dob); // Legacy '0000-00-00' mapped to null safely

        // Verify reused Existing ClinicPackage crosswalk recorded reused_existing=true while ARCHIVED package was created
        $reusedPkgXwalk = LegacyIdCrosswalk::withoutGlobalScopes()
            ->where('tenant_id', $this->tenantA->id)
            ->where('source_table', 'clinic_packages')
            ->where('source_id', '1')
            ->firstOrFail();
        $this->assertTrue((bool) ($reusedPkgXwalk->metadata['reused_existing'] ?? false));
        $this->assertSame($this->preExistingPackageA->id, (int) $reusedPkgXwalk->v2_id);

        // Verify PatientPackage preserves historical contract/remaining amounts despite package_payments sum variance
        $migratedPkg = PatientPackage::withoutGlobalScopes()->where('tenant_id', $this->tenantA->id)->firstOrFail();
        $this->assertEquals(45000.00, (float) $migratedPkg->contract_amount);
        $this->assertEquals(30000.00, (float) $migratedPkg->remaining_balance);
        $this->assertEquals(15000.00, (float) $migratedPkg->amount_paid);

        // Verify Odontogram excluded invalid FDI tooth '3' and kept valid FDI tooth '16'
        $odontogramRows = PatientToothRecord::withoutGlobalScopes()->where('tenant_id', $this->tenantA->id)->get();
        $this->assertCount(1, $odontogramRows);
        $this->assertSame(16, (int) $odontogramRows->first()->tooth_number);

        // Verify Standalone Medical Record migrated as historical completed visit with locked ClinicalNote
        $standaloneMrXwalk = LegacyIdCrosswalk::withoutGlobalScopes()
            ->where('tenant_id', $this->tenantA->id)
            ->where('source_table', 'medical_records')
            ->where('source_id', '902')
            ->firstOrFail();
        $standaloneVisit = PatientVisit::withoutGlobalScopes()->findOrFail($standaloneMrXwalk->v2_id);
        $this->assertSame('completed', $standaloneVisit->status);
        $this->assertTrue((bool) ClinicalNote::withoutGlobalScopes()->where('visit_id', $standaloneVisit->id)->firstOrFail()->is_locked);

        // Verify Attachment file copy SHA-256 parity and HTTP RBAC + Tenant Isolation
        $attXwalk = LegacyIdCrosswalk::withoutGlobalScopes()
            ->where('tenant_id', $this->tenantA->id)
            ->where('source_table', 'visit_attachments')
            ->where('source_id', '101')
            ->firstOrFail();
        $att = VisitAttachment::withoutGlobalScopes()->findOrFail($attXwalk->v2_id);
        $this->assertTrue(Storage::disk('local')->exists($att->file_path));
        $this->assertSame($this->validPngSha256, hash_file('sha256', Storage::disk('local')->path($att->file_path)));

        // Authorized doctor in Tenant A receives 200 OK with exact binary content
        $docRes = $this->actingAs($this->doctorA)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA->id])
            ->get("/app/clinical/encounters/{$att->visit_id}/attachments/{$att->id}");
        $docRes->assertOk();
        $this->assertSame($this->validPngSha256, hash_file('sha256', $docRes->getFile()->getPathname()));

        // Unauthorized reception staff in Tenant A receives 403 Forbidden
        $staffRes = $this->actingAs($this->staffA)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA->id])
            ->get("/app/clinical/encounters/{$att->visit_id}/attachments/{$att->id}");
        $staffRes->assertStatus(403);

        // Cross-tenant doctor in Tenant B receives 404 Not Found
        $crossTenantRes = $this->actingAs($this->doctorB)
            ->withSession(['active_tenant_id' => $this->tenantB->id, 'active_branch_id' => $this->branchB->id])
            ->get("/app/clinical/encounters/{$att->visit_id}/attachments/{$att->id}");
        $crossTenantRes->assertStatus(404);

        // Verify security audit trail recorded SQL execution
        $this->assertTrue(
            SecurityAuditEvent::where('tenant_id', $this->tenantA->id)
                ->where('action', 'legacy.sql_migration.executed')
                ->exists()
        );
    }

    public function test_live_unsanitized_import_encrypts_malformed_non_e164_phone_without_failure(): void
    {
        $service = app(LegacyMigrationService::class);
        $report = $service->migrateFromSqlDump(
            tenantId: $this->tenantA->id,
            branchId: $this->branchA->id,
            defaultDoctorId: $this->doctorA->id,
            sqlPath: $this->sqlDumpPath,
            attachmentsRoot: $this->attachmentsRoot,
            dryRun: false,
            sanitize: false,
            batchId: 'S7-UNSANITIZED-01'
        );

        $this->assertTrue($report['reconciled']);
        $this->assertGreaterThanOrEqual(1, $report['anomaly_summary']['NON_STANDARD_PHONE_FORMAT'] ?? 0);

        $xwalk = LegacyIdCrosswalk::withoutGlobalScopes()
            ->where('tenant_id', $this->tenantA->id)
            ->where('source_table', 'users_patient')
            ->where('source_id', '202')
            ->firstOrFail();
        $patient202 = Patient::withoutGlobalScopes()->findOrFail($xwalk->v2_id);
        $this->assertNotEmpty($patient202->phone_ciphertext);
        $this->assertStringNotContainsString('-#-#####', (string) $patient202->phone_ciphertext);
    }

    public function test_live_sql_rerun_is_strictly_idempotent_without_duplicates_or_balance_drift(): void
    {
        $service = app(LegacyMigrationService::class);

        $first = $service->migrateFromSqlDump(
            tenantId: $this->tenantA->id,
            branchId: $this->branchA->id,
            defaultDoctorId: $this->doctorA->id,
            sqlPath: $this->sqlDumpPath,
            attachmentsRoot: $this->attachmentsRoot,
            dryRun: false,
            sanitize: true,
            batchId: 'S7-IDEMP-01'
        );
        $this->assertTrue($first['reconciled']);
        $afterFirstCounts = $this->snapshotTableCounts($this->tenantA->id);

        $second = $service->migrateFromSqlDump(
            tenantId: $this->tenantA->id,
            branchId: $this->branchA->id,
            defaultDoctorId: $this->doctorA->id,
            sqlPath: $this->sqlDumpPath,
            attachmentsRoot: $this->attachmentsRoot,
            dryRun: false,
            sanitize: true,
            batchId: 'S7-IDEMP-02'
        );
        $this->assertTrue($second['reconciled']);

        // Every migrated entity should have 0 newly migrated rows on second run
        foreach ($second['counts'] as $entity => $stat) {
            $this->assertSame(0, $stat['migrated'], "Expected 0 newly migrated rows on idempotent rerun for {$entity}");
        }

        $afterSecondCounts = $this->snapshotTableCounts($this->tenantA->id);
        $this->assertSame($afterFirstCounts, $afterSecondCounts);
    }

    public function test_deterministic_batch_rollback_restores_pre_import_state_preserving_existing_and_other_tenant_data(): void
    {
        $preCountsA = $this->snapshotTableCounts($this->tenantA->id);
        $preCountsB = $this->snapshotTableCounts($this->tenantB->id);

        // Live import under S7-RB-01
        $exitImport = Artisan::call('dentra:migrate-legacy', [
            '--source' => $this->sqlDumpPath,
            '--attachments-root' => $this->attachmentsRoot,
            '--tenant' => $this->tenantA->id,
            '--branch' => $this->branchA->id,
            '--batch' => 'S7-RB-01',
            '--backup-proof' => $this->backupProofPath,
            '--sanitize' => true,
            '--json' => true,
        ]);
        $this->assertSame(0, $exitImport);
        $this->assertGreaterThan($preCountsA['patients'], Patient::withoutGlobalScopes()->where('tenant_id', $this->tenantA->id)->count());

        $attPaths = VisitAttachment::withoutGlobalScopes()->where('tenant_id', $this->tenantA->id)->pluck('file_path')->all();
        $this->assertCount(2, $attPaths);

        // Dry-run rollback previews without deleting anything
        $exitDryRb = Artisan::call('dentra:migrate-legacy', [
            '--rollback' => true,
            '--tenant' => $this->tenantA->id,
            '--batch' => 'S7-RB-01',
            '--dry-run' => true,
            '--json' => true,
        ]);
        $dryRbOut = Artisan::output();
        $this->assertSame(0, $exitDryRb, $dryRbOut);
        $dryRb = json_decode($dryRbOut, true, 512, JSON_THROW_ON_ERROR);
        $this->assertTrue($dryRb['dry_run']);
        $this->assertTrue($dryRb['rolled_back']);
        $this->assertGreaterThan(0, $dryRb['crosswalks_removed']);
        foreach ($attPaths as $p) {
            $this->assertTrue(Storage::disk('local')->exists($p));
        }

        // Execute live rollback
        $exitLiveRb = Artisan::call('dentra:migrate-legacy', [
            '--rollback' => true,
            '--tenant' => $this->tenantA->id,
            '--batch' => 'S7-RB-01',
            '--json' => true,
        ]);
        $liveRbOut = Artisan::output();
        $this->assertSame(0, $exitLiveRb, $liveRbOut);
        $liveRb = json_decode($liveRbOut, true, 512, JSON_THROW_ON_ERROR);

        $this->assertFalse($liveRb['dry_run']);
        $this->assertTrue($liveRb['rolled_back']);
        $this->assertSame(2, $liveRb['files_deleted']);

        // Exact pre-import DB state restored for Tenant A (pre-existing patient & reused ClinicPackage preserved!)
        $postCountsA = $this->snapshotTableCounts($this->tenantA->id);
        $this->assertSame($preCountsA, $postCountsA);
        $this->assertNotNull(Patient::withoutGlobalScopes()->find($this->preExistingPatientA->id));
        $this->assertNotNull(ClinicPackage::withoutGlobalScopes()->find($this->preExistingPackageA->id));

        // Tenant B remained completely isolated & untouched
        $postCountsB = $this->snapshotTableCounts($this->tenantB->id);
        $this->assertSame($preCountsB, $postCountsB);
        $this->assertNotNull(Patient::withoutGlobalScopes()->find($this->preExistingPatientB->id));

        // Copied attachment files physically deleted from private storage
        foreach ($attPaths as $p) {
            $this->assertFalse(Storage::disk('local')->exists($p));
        }

        // Crosswalks cleared & rollback audit event recorded
        $this->assertSame(0, LegacyIdCrosswalk::withoutGlobalScopes()->where('tenant_id', $this->tenantA->id)->count());
        $this->assertTrue(
            SecurityAuditEvent::where('tenant_id', $this->tenantA->id)
                ->where('action', 'legacy.migration.rolled_back')
                ->exists()
        );
    }

    public function test_backup_proof_rejects_malformed_json_unverified_restore_and_source_sha_mismatch(): void
    {
        // 1. Plain SQL / non-JSON proof rejected
        $plainSqlProof = $this->tempDir . '/backup/plain_sql.sql';
        file_put_contents($plainSqlProof, "SELECT 1;\n");
        $exitPlain = Artisan::call('dentra:migrate-legacy', [
            '--source' => $this->sqlDumpPath,
            '--attachments-root' => $this->attachmentsRoot,
            '--backup-proof' => $plainSqlProof,
            '--tenant' => $this->tenantA->id,
            '--branch' => $this->branchA->id,
            '--sanitize' => true,
        ]);
        $this->assertNotSame(0, $exitPlain);
        $this->assertStringContainsString('BACKUP_PROOF_INVALID', Artisan::output());

        // 2. JSON with isolated_restore_verified = false rejected
        $unverifiedProof = $this->tempDir . '/backup/unverified.json';
        $validManifest = json_decode((string) file_get_contents($this->backupProofPath), true, 512, JSON_THROW_ON_ERROR);
        $validManifest['isolated_restore_verified'] = false;
        file_put_contents($unverifiedProof, json_encode($validManifest));
        $exitUnverified = Artisan::call('dentra:migrate-legacy', [
            '--source' => $this->sqlDumpPath,
            '--attachments-root' => $this->attachmentsRoot,
            '--backup-proof' => $unverifiedProof,
            '--tenant' => $this->tenantA->id,
            '--branch' => $this->branchA->id,
            '--sanitize' => true,
        ]);
        $this->assertNotSame(0, $exitUnverified);
        $this->assertStringContainsString('BACKUP_PROOF_INVALID', Artisan::output());

        // 3. JSON with missing database_name / attachment checksum rejected
        $missingFieldsProof = $this->tempDir . '/backup/missing_fields.json';
        $badManifest = $validManifest;
        $badManifest['isolated_restore_verified'] = true;
        unset($badManifest['database_name']);
        file_put_contents($missingFieldsProof, json_encode($badManifest));
        $exitMissing = Artisan::call('dentra:migrate-legacy', [
            '--source' => $this->sqlDumpPath,
            '--attachments-root' => $this->attachmentsRoot,
            '--backup-proof' => $missingFieldsProof,
            '--tenant' => $this->tenantA->id,
            '--branch' => $this->branchA->id,
            '--sanitize' => true,
        ]);
        $this->assertNotSame(0, $exitMissing);
        $this->assertStringContainsString('BACKUP_PROOF_INVALID', Artisan::output());

        // 4. JSON with mismatched source_sql_sha256 rejected
        $mismatchProof = $this->tempDir . '/backup/mismatch.json';
        $mismatchManifest = $validManifest;
        $mismatchManifest['isolated_restore_verified'] = true;
        $mismatchManifest['source_sql_sha256'] = str_repeat('0', 64);
        file_put_contents($mismatchProof, json_encode($mismatchManifest));
        $exitMismatch = Artisan::call('dentra:migrate-legacy', [
            '--source' => $this->sqlDumpPath,
            '--attachments-root' => $this->attachmentsRoot,
            '--backup-proof' => $mismatchProof,
            '--tenant' => $this->tenantA->id,
            '--branch' => $this->branchA->id,
            '--sanitize' => true,
        ]);
        $this->assertNotSame(0, $exitMismatch);
        $this->assertStringContainsString('BACKUP_PROOF_SOURCE_MISMATCH', Artisan::output());

        // Zero DB writes occurred across all rejected backup manifests
        $this->assertSame(0, LegacyIdCrosswalk::withoutGlobalScopes()->where('tenant_id', $this->tenantA->id)->count());
    }

    public function test_changed_source_checksum_conflict_aborts_cleanly_without_partial_overwrite_or_drift(): void
    {
        // Step 1: Initial live import succeeds cleanly
        $exitInitial = Artisan::call('dentra:migrate-legacy', [
            '--source' => $this->sqlDumpPath,
            '--attachments-root' => $this->attachmentsRoot,
            '--tenant' => $this->tenantA->id,
            '--branch' => $this->branchA->id,
            '--batch' => 'S7-CONF-01',
            '--backup-proof' => $this->backupProofPath,
            '--sanitize' => true,
            '--json' => true,
        ]);
        $this->assertSame(0, $exitInitial, Artisan::output());

        $snapshotBefore = $this->snapshotTableCounts($this->tenantA->id);
        $origInvoice = Invoice::withoutGlobalScopes()
            ->where('tenant_id', $this->tenantA->id)
            ->where('invoice_number', 'INV-L-0301')
            ->firstOrFail();

        // Step 2: Mutate SQL dump for already-migrated invoice #301
        $modifiedSql = str_replace(
            "(301, 'INV-L-0301', 201, 10, 21, 31, 41, 'ready', 'paid', 5000.00, 5000.00",
            "(301, 'INV-L-0301', 201, 10, 21, 31, 41, 'ready', 'paid', 7500.00, 7500.00",
            (string) file_get_contents($this->sqlDumpPath)
        );
        $modifiedPath = $this->tempDir . '/modified_conflict.sql';
        file_put_contents($modifiedPath, $modifiedSql);

        // Step 3: Dry-run detects checksum conflict cleanly and exits non-zero
        $exitDryConflict = Artisan::call('dentra:migrate-legacy', [
            '--source' => $modifiedPath,
            '--attachments-root' => $this->attachmentsRoot,
            '--tenant' => $this->tenantA->id,
            '--branch' => $this->branchA->id,
            '--dry-run' => true,
            '--sanitize' => true,
            '--json' => true,
        ]);
        $dryOut = Artisan::output();
        $this->assertNotSame(0, $exitDryConflict);
        $dryReport = json_decode($dryOut, true, 512, JSON_THROW_ON_ERROR);
        $this->assertFalse($dryReport['reconciled']);
        $this->assertTrue((bool) ($dryReport['aborted_on_conflict'] ?? false));
        $this->assertGreaterThanOrEqual(1, $dryReport['checksum_conflicts_detected'] ?? 0);

        // Step 4: Live run against modified SQL aborts BEFORE mutating DB and audits event
        $exitLiveConflict = Artisan::call('dentra:migrate-legacy', [
            '--source' => $modifiedPath,
            '--attachments-root' => $this->attachmentsRoot,
            '--tenant' => $this->tenantA->id,
            '--branch' => $this->branchA->id,
            '--batch' => 'S7-CONF-02',
            '--sanitize' => true,
            '--json' => true,
        ]);
        $liveOut = Artisan::output();
        $this->assertNotSame(0, $exitLiveConflict);
        $liveReport = json_decode($liveOut, true, 512, JSON_THROW_ON_ERROR);
        $this->assertFalse($liveReport['reconciled']);
        $this->assertTrue((bool) ($liveReport['aborted_on_conflict'] ?? false));

        // Verify original DB rows remain completely untouched
        $this->assertSame($snapshotBefore, $this->snapshotTableCounts($this->tenantA->id));
        $origInvoice->refresh();
        $this->assertEquals(5000.00, (float) $origInvoice->total_amount);
        $this->assertTrue(
            SecurityAuditEvent::where('tenant_id', $this->tenantA->id)
                ->where('action', 'legacy.sql_migration.conflict_aborted')
                ->exists()
        );
    }

    public function test_rollback_preserves_shared_attachments_and_handles_missing_and_failed_file_cleanup(): void
    {
        // Step 1: Run live import cleanly
        $exitImport = Artisan::call('dentra:migrate-legacy', [
            '--source' => $this->sqlDumpPath,
            '--attachments-root' => $this->attachmentsRoot,
            '--tenant' => $this->tenantA->id,
            '--branch' => $this->branchA->id,
            '--batch' => 'S7-RB-GUARD',
            '--backup-proof' => $this->backupProofPath,
            '--sanitize' => true,
            '--json' => true,
        ]);
        $this->assertSame(0, $exitImport, Artisan::output());

        $attRows = VisitAttachment::withoutGlobalScopes()
            ->where('tenant_id', $this->tenantA->id)
            ->orderBy('id')
            ->get();
        $this->assertCount(2, $attRows);
        $sharedPath = (string) $attRows[0]->file_path;
        $failingPath = (string) $attRows[1]->file_path;

        // Create an independent pre-existing visit & non-batch attachment pointing at $sharedPath (shared storage protection check)
        $independentVisit = PatientVisit::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->preExistingPatientA->id,
            'doctor_id' => $this->doctorA->id,
            'treating_doctor_id' => $this->doctorA->id,
            'status' => 'completed',
            'visit_type' => 'consultation',
            'started_at' => now()->subDays(2),
            'completed_at' => now()->subDays(2),
        ]);
        VisitAttachment::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'visit_id' => $independentVisit->id,
            'patient_id' => $this->preExistingPatientA->id,
            'uploaded_by_user_id' => $this->doctorA->id,
            'attachment_type' => 'other',
            'file_path' => $sharedPath,
            'file_name' => basename($sharedPath),
            'file_size' => 68,
            'mime_type' => 'image/png',
        ]);

        // Mock disk so deleting $failingPath fails while shared file check & DB rollback run cleanly
        $innerDisk = Storage::disk('local');
        $diskProxy = new class($innerDisk, $failingPath)
        {
            public function __construct(
                private readonly object $inner,
                private readonly string $failPath
            ) {}

            public function exists(string $path): bool
            {
                return $this->inner->exists($path);
            }

            public function delete(string $path): bool
            {
                if ($path === $this->failPath) {
                    return false;
                }

                return $this->inner->delete($path);
            }
        };
        Storage::set('local', $diskProxy);

        $exitPartial = Artisan::call('dentra:migrate-legacy', [
            '--rollback' => true,
            '--tenant' => $this->tenantA->id,
            '--batch' => 'S7-RB-GUARD',
            '--json' => true,
        ]);
        $partialOut = Artisan::output();
        $partialReport = json_decode($partialOut, true, 512, JSON_THROW_ON_ERROR);

        $this->assertNotSame(0, $exitPartial);
        $this->assertFalse($partialReport['rolled_back']);
        $this->assertTrue((bool) ($partialReport['db_rolled_back'] ?? false));
        $this->assertTrue((bool) ($partialReport['partial_failure'] ?? false));
        $this->assertContains($sharedPath, $partialReport['skipped_shared_files'] ?? []);
        $this->assertContains($failingPath, $partialReport['failed_files'] ?? []);

        // Shared file MUST still physically exist AND non-batch DB row remains intact
        $this->assertTrue($innerDisk->exists($sharedPath));
        $this->assertSame(0, LegacyIdCrosswalk::withoutGlobalScopes()->where('tenant_id', $this->tenantA->id)->count());
    }

    private function createWorkforceUser(
        Tenant $tenant,
        Branch $branch,
        string $role,
        string $email,
        string $first,
        string $last,
        ?User $verifier = null
    ): User {
        $user = new User([
            'first_name' => $first,
            'last_name' => $last,
            'role' => $role,
            'status' => 'active',
            'password' => 'password123',
        ]);
        $user->setEmailAddress($email);
        $user->save();

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
            'role' => $role,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $user->id,
            'role' => $role === 'admin' ? 'branch_admin' : $role,
            'status' => 'active',
        ]);

        if ($role === 'doctor') {
            $dp = DentistProfile::create([
                'tenant_id' => $tenant->id,
                'user_id' => $user->id,
                'license_number' => 'PRC-S7-' . $user->id,
                'specialization' => 'General Dentistry',
            ]);
            if ($verifier) {
                $dp->verify($verifier);
            }
        }

        return $user;
    }

    /**
     * @return array<string, int>
     */
    private function snapshotTableCounts(int $tenantId): array
    {
        return [
            'patients' => Patient::withoutGlobalScopes()->where('tenant_id', $tenantId)->count(),
            'doctor_assignments' => PatientDoctorAssignment::withoutGlobalScopes()->where('tenant_id', $tenantId)->count(),
            'release_logs' => PatientReleaseLog::withoutGlobalScopes()->where('tenant_id', $tenantId)->count(),
            'appointments' => Appointment::withoutGlobalScopes()->where('tenant_id', $tenantId)->count(),
            'queue_tickets' => QueueTicket::withoutGlobalScopes()->where('tenant_id', $tenantId)->count(),
            'patient_visits' => PatientVisit::withoutGlobalScopes()->where('tenant_id', $tenantId)->count(),
            'clinical_notes' => ClinicalNote::withoutGlobalScopes()->where('tenant_id', $tenantId)->count(),
            'visit_ledgers' => VisitTreatmentLedger::withoutGlobalScopes()->where('tenant_id', $tenantId)->count(),
            'ledger_edit_logs' => LedgerEditLog::withoutGlobalScopes()->where('tenant_id', $tenantId)->count(),
            'tooth_records' => PatientToothRecord::withoutGlobalScopes()->where('tenant_id', $tenantId)->count(),
            'visit_attachments' => VisitAttachment::withoutGlobalScopes()->where('tenant_id', $tenantId)->count(),
            'clinic_packages' => ClinicPackage::withoutGlobalScopes()->where('tenant_id', $tenantId)->count(),
            'patient_packages' => PatientPackage::withoutGlobalScopes()->where('tenant_id', $tenantId)->count(),
            'package_payments' => PackagePayment::withoutGlobalScopes()->where('tenant_id', $tenantId)->count(),
            'invoices' => Invoice::withoutGlobalScopes()->where('tenant_id', $tenantId)->count(),
            'invoice_items' => InvoiceItem::withoutGlobalScopes()->where('tenant_id', $tenantId)->count(),
            'payment_transactions' => PaymentTransaction::withoutGlobalScopes()->where('tenant_id', $tenantId)->count(),
            'clinical_follow_ups' => ClinicalFollowUp::withoutGlobalScopes()->where('tenant_id', $tenantId)->count(),
            'crosswalks' => LegacyIdCrosswalk::withoutGlobalScopes()->where('tenant_id', $tenantId)->count(),
        ];
    }

    private function buildSyntheticSqlDump(int $validPngBytesLen): string
    {
        return <<<SQL
-- Synthetic Legacy V1 SQL Dump for Slice 7 Parity Testing
/* Multi-line header comment */

CREATE TABLE `users` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `full_name` varchar(255) DEFAULT NULL,
  `first_name` varchar(100) DEFAULT NULL,
  `middle_name` varchar(100) DEFAULT NULL,
  `last_name` varchar(100) DEFAULT NULL,
  `suffix` varchar(20) DEFAULT NULL,
  `email` varchar(255) DEFAULT NULL,
  `password` varchar(255) DEFAULT NULL,
  `role` enum('admin','doctor','staff','patient') DEFAULT 'patient',
  `is_walk_in` tinyint(1) NOT NULL DEFAULT 0,
  `account_enabled` tinyint(1) NOT NULL DEFAULT 0,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `birthday` date DEFAULT NULL,
  `gender` varchar(16) DEFAULT NULL,
  `phone` varchar(32) DEFAULT NULL,
  `address` varchar(255) DEFAULT NULL,
  `specialization` varchar(255) DEFAULT NULL,
  `license_number` varchar(100) DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;

INSERT INTO `users` (`id`, `full_name`, `first_name`, `middle_name`, `last_name`, `suffix`, `email`, `password`, `role`, `is_walk_in`, `account_enabled`, `created_at`, `birthday`, `gender`, `phone`, `address`, `specialization`, `license_number`) VALUES
(10, 'RawDoctorSecretName', 'RawDoctorSecretName', NULL, 'LegacyDoc', NULL, 'doctor.legacy10@testclinic.local', NULL, 'doctor', 0, 1, '2026-01-10 08:00:00', NULL, NULL, '09171234567', NULL, 'Endodontics', 'PRC-99881'),
(11, 'RawStaffSecretName', 'RawStaffSecretName', NULL, 'LegacyStaff', NULL, 'staff.legacy11@testclinic.local', NULL, 'staff', 0, 1, '2026-01-10 08:05:00', NULL, NULL, '', NULL, NULL, NULL),
(201, 'RawPatientSecretName O''Connor', 'RawPatientSecretName', NULL, 'O\\'Connor', NULL, 'raw.patient@legacy.ph', NULL, 'patient', 0, 1, '2026-01-11 09:00:00', '0000-00-00', 'F', '09179990201', '123 Synthetic Ave, Makati', NULL, NULL),
(202, 'Second Synthetic Patient', 'Second', NULL, 'Patient', NULL, NULL, NULL, 'patient', 1, 1, '2026-01-12 09:00:00', '1992-07-04', 'M', '-#-#####', 'Walk-In Desk', NULL, NULL);

CREATE TABLE `patient_assignments` (
  `assignment_id` int(11) NOT NULL AUTO_INCREMENT,
  `patient_id` int(11) NOT NULL,
  `doctor_id` int(11) NOT NULL,
  `assigned_by` int(11) NOT NULL,
  `assigned_at` datetime NOT NULL,
  `transfer_type` varchar(40) DEFAULT 'direct_assignment',
  `transfer_reason` text DEFAULT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `closed_by_user_id` int(11) DEFAULT NULL,
  `closed_at` datetime DEFAULT NULL,
  PRIMARY KEY (`assignment_id`)
) ENGINE=InnoDB;

INSERT INTO `patient_assignments` (`assignment_id`, `patient_id`, `doctor_id`, `assigned_by`, `assigned_at`, `transfer_type`, `transfer_reason`, `is_active`, `closed_by_user_id`, `closed_at`) VALUES
(1, 201, 10, 11, '2026-01-11 09:10:00', 'direct_assignment', 'Initial intake assignment', 1, NULL, NULL),
(2, 999, 10, 11, '2026-01-11 09:15:00', 'direct_assignment', 'Orphan patient row', 1, NULL, NULL);

CREATE TABLE `patient_release_logs` (
  `release_id` int(11) NOT NULL AUTO_INCREMENT,
  `patient_id` int(11) NOT NULL,
  `from_doctor_id` int(11) NOT NULL,
  `released_by` int(11) NOT NULL,
  `released_by_role` varchar(40) DEFAULT 'doctor',
  `reason` text DEFAULT NULL,
  `released_at` datetime NOT NULL,
  PRIMARY KEY (`release_id`)
) ENGINE=InnoDB;

INSERT INTO `patient_release_logs` (`release_id`, `patient_id`, `from_doctor_id`, `released_by`, `released_by_role`, `reason`, `released_at`) VALUES
(1, 201, 10, 10, 'doctor', 'Completed ortho consult', '2026-01-15 16:00:00'),
(2, 888, 10, 10, 'doctor', 'Orphan release log', '2026-01-15 16:05:00');

CREATE TABLE `appointments` (
  `appointment_id` int(11) NOT NULL AUTO_INCREMENT,
  `patient_id` int(11) NOT NULL,
  `doctor_id` int(11) NOT NULL,
  `appointment_date` datetime NOT NULL,
  `scheduling_type` enum('fixed_one_hour','open_time','legacy_unknown') NOT NULL DEFAULT 'legacy_unknown',
  `purpose` varchar(255) DEFAULT NULL,
  `appointment_day` date DEFAULT NULL,
  `scheduled_start_at` datetime DEFAULT NULL,
  `scheduled_end_at` datetime DEFAULT NULL,
  `status` enum('pending_confirmation','confirmed','completed','cancelled','no_show','needs_reschedule','transferred') NOT NULL DEFAULT 'pending_confirmation',
  `notes` text DEFAULT NULL,
  `cancelled_at` datetime DEFAULT NULL,
  PRIMARY KEY (`appointment_id`)
) ENGINE=InnoDB;

INSERT INTO `appointments` (`appointment_id`, `patient_id`, `doctor_id`, `appointment_date`, `scheduling_type`, `purpose`, `appointment_day`, `scheduled_start_at`, `scheduled_end_at`, `status`, `notes`, `cancelled_at`) VALUES
(31, 201, 10, '2026-02-01 10:00:00', 'legacy_unknown', 'Consultation & X-ray, checkup', '2026-02-01', '2026-02-01 10:00:00', '2026-02-01 11:00:00', 'completed', 'Synthetic appointment, note with escaped quote: it\\'s fine', NULL),
(32, 202, 10, '2026-02-02 14:00:00', 'open_time', 'Reschedule test', '2026-02-02', NULL, NULL, 'transferred', 'Needs reschedule check', NULL);

CREATE TABLE `queue_tickets` (
  `queue_id` int(11) NOT NULL AUTO_INCREMENT,
  `patient_id` int(11) NOT NULL,
  `doctor_id` int(11) DEFAULT NULL,
  `scheduled_doctor_id` int(11) DEFAULT NULL,
  `appointment_id` int(11) DEFAULT NULL,
  `queue_date` date NOT NULL,
  `queue_number` int(11) NOT NULL,
  `queue_code` varchar(32) NOT NULL,
  `status` varchar(32) NOT NULL,
  `queue_type` varchar(32) NOT NULL,
  `scheduled_start_at` datetime DEFAULT NULL,
  `scheduled_end_at` datetime DEFAULT NULL,
  `is_walk_in` tinyint(1) NOT NULL DEFAULT 0,
  `checked_in_by_user_id` int(11) NOT NULL,
  `check_in_time` datetime NOT NULL,
  `started_at` datetime DEFAULT NULL,
  `completed_time` datetime DEFAULT NULL,
  PRIMARY KEY (`queue_id`)
) ENGINE=InnoDB;

INSERT INTO `queue_tickets` (`queue_id`, `patient_id`, `doctor_id`, `scheduled_doctor_id`, `appointment_id`, `queue_date`, `queue_number`, `queue_code`, `status`, `queue_type`, `scheduled_start_at`, `scheduled_end_at`, `is_walk_in`, `checked_in_by_user_id`, `check_in_time`, `started_at`, `completed_time`) VALUES
(41, 201, 10, 10, 31, '2026-02-01', 1, 'Q-001', 'done', 'fixed_one_hour', '2026-02-01 10:00:00', '2026-02-01 11:00:00', 0, 11, '2026-02-01 09:50:00', '2026-02-01 10:02:00', '2026-02-01 10:45:00'),
(42, 202, 10, NULL, NULL, '2026-02-02', 2, 'Q-002', '', 'walk_in', NULL, NULL, 1, 11, '2026-02-02 11:00:00', NULL, NULL);

CREATE TABLE `patient_visits` (
  `visit_id` int(11) NOT NULL AUTO_INCREMENT,
  `patient_id` int(11) NOT NULL,
  `doctor_id` int(11) NOT NULL,
  `treating_doctor_id` int(11) DEFAULT NULL,
  `appointment_id` int(11) DEFAULT NULL,
  `queue_id` int(11) DEFAULT NULL,
  `status` varchar(20) NOT NULL,
  `started_at` datetime NOT NULL,
  `completed_at` datetime DEFAULT NULL,
  `chief_complaint` text DEFAULT NULL,
  `findings` text DEFAULT NULL,
  `progress_notes` text DEFAULT NULL,
  `treatment_notes` text DEFAULT NULL,
  `clinical_summary` text DEFAULT NULL,
  `additional_notes` text DEFAULT NULL,
  `follow_up_recommendation` text DEFAULT NULL,
  PRIMARY KEY (`visit_id`)
) ENGINE=InnoDB;

INSERT INTO `patient_visits` (`visit_id`, `patient_id`, `doctor_id`, `treating_doctor_id`, `appointment_id`, `queue_id`, `status`, `started_at`, `completed_at`, `chief_complaint`, `findings`, `progress_notes`, `treatment_notes`, `clinical_summary`, `additional_notes`, `follow_up_recommendation`) VALUES
(21, 201, 10, 10, 31, 41, 'completed', '2026-02-01 10:02:00', '2026-02-01 10:45:00', 'Tooth sensitivity on #16', 'Occlusal caries #16', 'Isolated with rubber dam', 'Composite Class I #16', 'Completed restoration #16', 'No complications', 'Review in 6 months'),
(22, 202, 10, 10, 9999, 9998, 'completed', '2026-02-02 11:15:00', '2026-02-02 11:45:00', 'Consultation only', NULL, NULL, NULL, 'Legacy walk-in checkup', NULL, NULL);

CREATE TABLE `medical_records` (
  `record_id` int(11) NOT NULL AUTO_INCREMENT,
  `appointment_id` int(11) DEFAULT NULL,
  `patient_id` int(11) NOT NULL,
  `doctor_id` int(11) NOT NULL,
  `diagnosis` text DEFAULT NULL,
  `treatment` text DEFAULT NULL,
  `visit_date` datetime DEFAULT NULL,
  `record_date` datetime DEFAULT NULL,
  PRIMARY KEY (`record_id`)
) ENGINE=InnoDB;

INSERT INTO `medical_records` (`record_id`, `appointment_id`, `patient_id`, `doctor_id`, `diagnosis`, `treatment`, `visit_date`, `record_date`) VALUES
(901, 31, 201, 10, 'Reversible Pulpitis #16', 'Light-cure Composite', '2026-02-01 10:15:00', '2026-02-01 10:45:00'),
(902, NULL, 201, 10, 'Historical Gingivitis', 'Full-mouth Scaling & Polishing', '2025-11-10 09:30:00', '2025-11-10 10:00:00');

CREATE TABLE `prescriptions` (
  `prescription_id` int(11) NOT NULL AUTO_INCREMENT,
  `record_id` int(11) NOT NULL,
  `medication` varchar(255) NOT NULL,
  PRIMARY KEY (`prescription_id`)
) ENGINE=InnoDB;

INSERT INTO `prescriptions` (`prescription_id`, `record_id`, `medication`) VALUES
(1, 99999, 'Mefenamic Acid 500mg');

CREATE TABLE `visit_treatment_ledger` (
  `ledger_id` int(11) NOT NULL AUTO_INCREMENT,
  `patient_id` int(11) NOT NULL,
  `doctor_id` int(11) NOT NULL,
  `visit_id` int(11) NOT NULL,
  `ledger_date` date NOT NULL,
  `tooth_number` varchar(30) DEFAULT NULL,
  `finding` text DEFAULT NULL,
  `fee` decimal(10,2) DEFAULT NULL,
  `discount_amount` decimal(10,2) NOT NULL DEFAULT 0.00,
  `paid_amount` decimal(10,2) DEFAULT NULL,
  `visit_service_id` int(11) DEFAULT NULL,
  `signed_by_user_id` int(11) DEFAULT NULL,
  `sort_order` int(11) NOT NULL DEFAULT 0,
  `is_deleted` tinyint(1) NOT NULL DEFAULT 0,
  `deleted_at` datetime DEFAULT NULL,
  PRIMARY KEY (`ledger_id`)
) ENGINE=InnoDB;

INSERT INTO `visit_treatment_ledger` (`ledger_id`, `patient_id`, `doctor_id`, `visit_id`, `ledger_date`, `tooth_number`, `finding`, `fee`, `discount_amount`, `paid_amount`, `visit_service_id`, `signed_by_user_id`, `sort_order`, `is_deleted`, `deleted_at`) VALUES
(601, 201, 10, 21, '2026-02-01', '16', 'Composite Restoration #16', 5000.00, 0.00, 5000.00, 701, 10, 1, 0, NULL);

CREATE TABLE `ledger_edit_log` (
  `log_id` int(11) NOT NULL AUTO_INCREMENT,
  `ledger_id` int(11) NOT NULL,
  `visit_id` int(11) NOT NULL,
  `patient_id` int(11) NOT NULL,
  `doctor_id` int(11) NOT NULL,
  `field_changed` varchar(30) NOT NULL,
  `old_value` text DEFAULT NULL,
  `new_value` text DEFAULT NULL,
  `edit_reason` text DEFAULT NULL,
  `edited_by_user_id` int(11) NOT NULL,
  PRIMARY KEY (`log_id`)
) ENGINE=InnoDB;

INSERT INTO `ledger_edit_log` (`log_id`, `ledger_id`, `visit_id`, `patient_id`, `doctor_id`, `field_changed`, `old_value`, `new_value`, `edit_reason`, `edited_by_user_id`) VALUES
(801, 601, 21, 201, 10, 'finding', 'Resto #16', 'Composite Restoration #16', 'Clarified procedure terminology', 10);

CREATE TABLE `visit_services` (
  `visit_service_id` int(11) NOT NULL AUTO_INCREMENT,
  `visit_id` int(11) NOT NULL,
  `service_id` int(11) NOT NULL,
  `service_name_snapshot` varchar(255) NOT NULL,
  `unit_price_snapshot` decimal(10,2) NOT NULL,
  `quantity` int(11) NOT NULL DEFAULT 1,
  `line_total` decimal(10,2) NOT NULL,
  `recorded_by_doctor_id` int(11) NOT NULL,
  `recorded_at` datetime NOT NULL,
  PRIMARY KEY (`visit_service_id`)
) ENGINE=InnoDB;

INSERT INTO `visit_services` (`visit_service_id`, `visit_id`, `service_id`, `service_name_snapshot`, `unit_price_snapshot`, `quantity`, `line_total`, `recorded_by_doctor_id`, `recorded_at`) VALUES
(701, 21, 1, 'Composite Restoration #16', 5000.00, 1, 5000.00, 10, '2026-02-01 10:30:00'),
(702, 22, 2, 'Panoramic X-Ray', 3500.00, 1, 3500.00, 10, '2026-02-02 11:30:00'),
(703, 99999, 3, 'Orphan Visit Service', 500.00, 1, 500.00, 10, '2026-02-02 11:35:00');

CREATE TABLE `treatment_cards` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `patient_id` int(11) NOT NULL,
  `card_number` varchar(50) NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;

INSERT INTO `treatment_cards` (`id`, `patient_id`, `card_number`) VALUES
(1, 201, 'TC-201');

CREATE TABLE `treatment_sessions` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `patient_id` int(11) NOT NULL,
  `card_id` int(11) NOT NULL,
  `visit_id` int(11) DEFAULT NULL,
  `doctor_id` int(11) NOT NULL,
  `session_date` date NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;

INSERT INTO `treatment_sessions` (`id`, `patient_id`, `card_id`, `visit_id`, `doctor_id`, `session_date`) VALUES
(501, 201, 1, 21, 10, '2026-02-01');

CREATE TABLE `treatment_session_items` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `session_id` int(11) NOT NULL,
  `tooth_number` varchar(30) DEFAULT NULL,
  `procedure_name` varchar(255) NOT NULL,
  `standard_fee` decimal(10,2) NOT NULL DEFAULT 0.00,
  `actual_charged_fee` decimal(10,2) NOT NULL DEFAULT 0.00,
  `created_at` datetime NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;

INSERT INTO `treatment_session_items` (`id`, `session_id`, `tooth_number`, `procedure_name`, `standard_fee`, `actual_charged_fee`, `created_at`) VALUES
(551, 501, '3', 'Legacy Quadrant Tooth Label', 1000.00, 1000.00, '2026-02-01 10:35:00');

CREATE TABLE `treatment_history` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `card_id` int(11) NOT NULL,
  `session_id` int(11) DEFAULT NULL,
  `action` varchar(50) NOT NULL,
  `change_summary` text DEFAULT NULL,
  `performed_by_user_id` int(11) DEFAULT NULL,
  `created_at` datetime NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;

INSERT INTO `treatment_history` (`id`, `card_id`, `session_id`, `action`, `change_summary`, `performed_by_user_id`, `created_at`) VALUES
(701, 1, 501, 'session_locked', 'Locked session #501 after composite #16', 10, '2026-02-01 10:45:00'),
(702, 999, NULL, 'note_updated', 'Orphan history entry referencing deleted card', 10, '2026-02-01 10:46:00');

CREATE TABLE `visit_attachments` (
  `attachment_id` int(11) NOT NULL AUTO_INCREMENT,
  `visit_id` int(11) NOT NULL,
  `uploaded_by` int(11) NOT NULL,
  `attachment_type` enum('xray','before','after','clinical_photo','other') NOT NULL DEFAULT 'other',
  `caption` varchar(255) DEFAULT NULL,
  `description` text DEFAULT NULL,
  `file_path` varchar(500) NOT NULL,
  `file_name` varchar(255) NOT NULL,
  `file_size` int(11) DEFAULT NULL,
  PRIMARY KEY (`attachment_id`)
) ENGINE=InnoDB;

INSERT INTO `visit_attachments` (`attachment_id`, `visit_id`, `uploaded_by`, `attachment_type`, `caption`, `description`, `file_path`, `file_name`, `file_size`) VALUES
(101, 21, 10, 'xray', 'Periapical X-ray #16', NULL, 'private/visit_attachments/21/att_xray_101.png', 'att_xray_101.png', {$validPngBytesLen}),
(102, 21, 10, 'before', 'Missing file on disk', NULL, 'private/visit_attachments/21/does_not_exist.png', 'does_not_exist.png', 1024),
(103, 0, 10, 'other', 'Orphan visit_id 0', NULL, 'private/visit_attachments/21/att_xray_101.png', 'att_xray_101.png', {$validPngBytesLen}),
(104, 21, 10, 'after', 'After photo mismatch bytes', NULL, 'private/visit_attachments/21/att_photo_104.png', 'att_photo_104.png', 12);

CREATE TABLE `clinic_packages` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `package_name` varchar(100) NOT NULL,
  `payment_type` enum('Installment','Full Payment') DEFAULT 'Installment',
  `discount_percent` decimal(5,2) DEFAULT 0.00,
  `contract_amount` decimal(10,2) NOT NULL,
  `status` enum('ACTIVE','ARCHIVED') DEFAULT 'ACTIVE',
  `created_by` int(11) DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;

INSERT INTO `clinic_packages` (`id`, `package_name`, `payment_type`, `discount_percent`, `contract_amount`, `status`, `created_by`) VALUES
(1, 'Existing Orthodontic Package', 'Installment', 10.00, 45000.00, 'ACTIVE', NULL),
(2, 'Legacy Archived Braces Package', 'Installment', 0.00, 35000.00, 'ARCHIVED', 10);

CREATE TABLE `patient_packages` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `patient_id` int(11) NOT NULL,
  `package_id` int(11) NOT NULL,
  `contract_amount` decimal(10,2) NOT NULL,
  `remaining_balance` decimal(10,2) NOT NULL,
  `status` varchar(20) NOT NULL,
  `enrolled_at` datetime NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;

INSERT INTO `patient_packages` (`id`, `patient_id`, `package_id`, `contract_amount`, `remaining_balance`, `status`, `enrolled_at`) VALUES
(11, 201, 1, 45000.00, 30000.00, 'ACTIVE', '2026-01-15 10:00:00');

CREATE TABLE `package_payments` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `patient_package_id` int(11) NOT NULL,
  `visit_id` int(11) DEFAULT NULL,
  `amount_paid` decimal(10,2) NOT NULL,
  `payment_date` date NOT NULL,
  `status` enum('draft','completed') NOT NULL DEFAULT 'completed',
  `previous_balance` decimal(10,2) NOT NULL,
  `new_balance` decimal(10,2) NOT NULL,
  `remarks` varchar(255) DEFAULT NULL,
  `recorded_by` int(11) NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;

INSERT INTO `package_payments` (`id`, `patient_package_id`, `visit_id`, `amount_paid`, `payment_date`, `status`, `previous_balance`, `new_balance`, `remarks`, `recorded_by`) VALUES
(201, 11, 21, 10000.00, '2026-02-01', 'completed', 40000.00, 30000.00, 'Downpayment installment', 11);

CREATE TABLE `invoices` (
  `invoice_id` int(11) NOT NULL AUTO_INCREMENT,
  `invoice_number` varchar(50) NOT NULL,
  `patient_id` int(11) NOT NULL,
  `doctor_id` int(11) NOT NULL,
  `visit_id` int(11) DEFAULT NULL,
  `appointment_id` int(11) DEFAULT NULL,
  `queue_id` int(11) DEFAULT NULL,
  `invoice_status` enum('draft','ready','void') NOT NULL DEFAULT 'draft',
  `payment_status` enum('unpaid','partial','paid') NOT NULL DEFAULT 'unpaid',
  `subtotal` decimal(10,2) NOT NULL DEFAULT 0.00,
  `total` decimal(10,2) NOT NULL DEFAULT 0.00,
  `created_by_user_id` int(11) NOT NULL,
  `finalized_at` datetime DEFAULT NULL,
  `voided_at` datetime DEFAULT NULL,
  PRIMARY KEY (`invoice_id`)
) ENGINE=InnoDB;

INSERT INTO `invoices` (`invoice_id`, `invoice_number`, `patient_id`, `doctor_id`, `visit_id`, `appointment_id`, `queue_id`, `invoice_status`, `payment_status`, `subtotal`, `total`, `created_by_user_id`, `finalized_at`, `voided_at`) VALUES
(301, 'INV-L-0301', 201, 10, 21, 31, 41, 'ready', 'paid', 5000.00, 5000.00, 11, '2026-02-01 10:50:00', NULL),
(302, 'INV-L-0302', 202, 10, 22, NULL, NULL, 'ready', 'partial', 3500.00, 3500.00, 11, '2026-02-02 11:50:00', NULL);

CREATE TABLE `invoice_items` (
  `invoice_item_id` int(11) NOT NULL AUTO_INCREMENT,
  `invoice_id` int(11) NOT NULL,
  `source_type` enum('service','package') NOT NULL DEFAULT 'service',
  `source_id` int(11) DEFAULT NULL,
  `visit_service_id` int(11) DEFAULT NULL,
  `service_name_snapshot` varchar(255) NOT NULL,
  `unit_price_snapshot` decimal(10,2) NOT NULL,
  `quantity` int(11) NOT NULL DEFAULT 1,
  `line_total` decimal(10,2) NOT NULL,
  PRIMARY KEY (`invoice_item_id`)
) ENGINE=InnoDB;

INSERT INTO `invoice_items` (`invoice_item_id`, `invoice_id`, `source_type`, `source_id`, `visit_service_id`, `service_name_snapshot`, `unit_price_snapshot`, `quantity`, `line_total`) VALUES
(401, 301, 'service', 701, 701, 'Composite Restoration #16', 5000.00, 1, 5000.00),
(402, 302, 'service', 702, 702, 'Panoramic X-Ray', 3500.00, 1, 3500.00),
(403, 99999, 'service', NULL, NULL, 'Orphan Invoice Item', 999.00, 1, 999.00);

CREATE TABLE `payment_transactions` (
  `transaction_id` int(11) NOT NULL AUTO_INCREMENT,
  `invoice_id` int(11) NOT NULL,
  `action` varchar(30) NOT NULL,
  `amount` decimal(10,2) NOT NULL,
  `previous_payment_status` varchar(20) NOT NULL,
  `new_payment_status` varchar(20) NOT NULL,
  `recorded_by_user_id` int(11) NOT NULL,
  `reason` varchar(255) DEFAULT NULL,
  `recorded_at` datetime NOT NULL,
  PRIMARY KEY (`transaction_id`)
) ENGINE=InnoDB;

INSERT INTO `payment_transactions` (`transaction_id`, `invoice_id`, `action`, `amount`, `previous_payment_status`, `new_payment_status`, `recorded_by_user_id`, `reason`, `recorded_at`) VALUES
(501, 302, 'payment', 1500.00, 'unpaid', 'partial', 11, 'Partial payment collected at reception', '2026-02-02 11:55:00');

CREATE TABLE `patient_availability_invitations` (
  `invitation_id` int(11) NOT NULL AUTO_INCREMENT,
  `patient_id` int(11) NOT NULL,
  `invited_by` int(11) NOT NULL,
  `reviewed_by` int(11) DEFAULT NULL,
  `scheduled_appt_id` int(11) DEFAULT NULL,
  `status` varchar(30) NOT NULL,
  `patient_notes` text DEFAULT NULL,
  `submitted_at` datetime DEFAULT NULL,
  `reviewed_at` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL,
  PRIMARY KEY (`invitation_id`)
) ENGINE=InnoDB;

INSERT INTO `patient_availability_invitations` (`invitation_id`, `patient_id`, `invited_by`, `reviewed_by`, `scheduled_appt_id`, `status`, `patient_notes`, `submitted_at`, `reviewed_at`, `created_at`) VALUES
(601, 201, 11, 10, 31, 'scheduled', 'Prefers morning slot', '2026-01-20 10:00:00', '2026-01-20 14:00:00', '2026-01-19 09:00:00'),
(602, 77777, 11, NULL, NULL, 'pending', 'Orphan follow-up invite', NULL, NULL, '2026-01-19 09:05:00');
SQL;
    }
}
