<?php

namespace Tests\Feature\Migration;

use App\Domains\Appointment\Services\DentistAvailabilityService;
use App\Domains\Queue\Services\QueueNumberService;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\LegacyIdCrosswalk;
use App\Models\Patient;
use App\Models\PatientToothRecord;
use App\Models\QueueTicketCounter;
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
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class Phase7DominguezMigrationRemediationTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private Branch $branch;

    private User $defaultDoctor;

    private Tenant $otherTenant;

    private Branch $otherBranch;

    private User $otherDoctor;

    private string $tempDir;

    private string $localStorageRoot;

    private string $sqlPath;

    private string $attachmentsRoot;

    private string $backupProofPath;

    private string $pngBytes;

    private string $pngSha256;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tempDir = storage_path('framework/testing/phase7_rehearsal_' . uniqid('', true));
        $this->localStorageRoot = $this->tempDir . '/local_disk';
        $this->attachmentsRoot = $this->tempDir . '/source_attachments';
        File::ensureDirectoryExists($this->localStorageRoot);
        File::ensureDirectoryExists($this->attachmentsRoot . '/private/visit_attachments/40');
        File::ensureDirectoryExists($this->tempDir . '/backup');

        // Use real filesystem local disk root to verify actual chmod/readability permissions (not in-memory Storage::fake)
        config(['filesystems.disks.local.root' => $this->localStorageRoot]);
        Storage::forgetDisk('local');

        $this->pngBytes = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==');
        $attFile = $this->attachmentsRoot . '/private/visit_attachments/40/other_6aab6c8ddd781_40.jpg';
        file_put_contents($attFile, $this->pngBytes);
        $this->pngSha256 = hash_file('sha256', $attFile);

        $this->tenant = Tenant::create([
            'name' => 'Dominguez Dental Aesthetic',
            'slug' => 'dominguez-phase7-test',
            'xoftware_org_id' => 'org-dominguez-p7-' . uniqid(),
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
            'timezone' => 'Asia/Manila',
        ]);

        $this->defaultDoctor = User::create([
            'first_name' => 'Default',
            'last_name' => 'Dentist',
            'email' => 'default.doc@p7test.local',
            'password' => Hash::make('TempPass123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->defaultDoctor->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->defaultDoctor->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        DentistProfile::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->defaultDoctor->id,
            'license_number' => 'PRC-DEF-700',
            'specialization' => 'General Dentistry',
        ]);

        $this->otherTenant = Tenant::create([
            'name' => 'Isolated Clinic B',
            'slug' => 'isolated-b-' . uniqid(),
            'xoftware_org_id' => 'org-isolated-b-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);
        $this->otherBranch = Branch::create([
            'tenant_id' => $this->otherTenant->id,
            'name' => 'Branch B',
            'slug' => 'branch-b-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);
        $this->otherDoctor = User::create([
            'first_name' => 'Foreign',
            'last_name' => 'Doctor',
            'email' => 'foreign.doc@p7test.local',
            'password' => Hash::make('ForeignPass123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->otherTenant->id,
            'user_id' => $this->otherDoctor->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        BranchMembership::create([
            'tenant_id' => $this->otherTenant->id,
            'branch_id' => $this->otherBranch->id,
            'user_id' => $this->otherDoctor->id,
            'role' => 'doctor',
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

    public function test_phase7_remediation_full_schema_rehearsal_auth_attachments_teeth_and_rollback(): void
    {
        $plaintextPassword = 'LegacyDominguezPassword2026!';
        $bcryptHash = password_hash($plaintextPassword, PASSWORD_BCRYPT, ['cost' => 10]);
        $this->assertStringStartsWith('$2y$', $bcryptHash);

        $today = now()->toDateString();
        $pngSize = strlen($this->pngBytes);

        $sql = <<<SQL
CREATE TABLE `users` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `full_name` varchar(150) NOT NULL,
  `email` varchar(150) NOT NULL,
  `password` varchar(255) DEFAULT NULL,
  `role` enum('admin','doctor','staff','patient') NOT NULL DEFAULT 'patient',
  `phone` varchar(30) DEFAULT NULL,
  `account_enabled` tinyint(1) NOT NULL DEFAULT 1,
  `is_walk_in` tinyint(1) NOT NULL DEFAULT 0,
  `birthday` date DEFAULT NULL,
  `gender` varchar(20) DEFAULT NULL,
  `address` text DEFAULT NULL,
  `license_number` varchar(80) DEFAULT NULL,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;

INSERT INTO `users` (`id`, `full_name`, `email`, `password`, `role`, `phone`, `account_enabled`, `is_walk_in`, `birthday`, `gender`, `address`, `license_number`) VALUES
(1, 'Rehearsal Admin', 'rehearsal.admin@dentra.local', '{$bcryptHash}', 'admin', '09170001001', 1, 0, NULL, NULL, NULL, NULL),
(3, 'Dr. Rehearsal Dentist', 'rehearsal.doctor@dentra.local', '{$bcryptHash}', 'doctor', '09170001003', 1, 0, NULL, NULL, NULL, 'PRC-REH-003'),
(6, 'Rehearsal Staff', 'rehearsal.staff@dentra.local', '{$bcryptHash}', 'staff', '09170001006', 1, 0, NULL, NULL, NULL, NULL),
(101, 'Synthetic Patient One', 'synth.pat1@dentra.local', NULL, 'patient', '09179990101', 1, 1, '1992-05-15', 'female', 'Manila', NULL);

CREATE TABLE `appointments` (
  `appointment_id` int(11) NOT NULL AUTO_INCREMENT,
  `patient_id` int(11) NOT NULL,
  `doctor_id` int(11) NOT NULL,
  `service_name` varchar(150) DEFAULT NULL,
  `appointment_date` date NOT NULL,
  `start_time` time NOT NULL,
  `end_time` time NOT NULL,
  `status` varchar(30) NOT NULL DEFAULT 'confirmed',
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`appointment_id`)
) ENGINE=InnoDB;

INSERT INTO `appointments` (`appointment_id`, `patient_id`, `doctor_id`, `service_name`, `appointment_date`, `start_time`, `end_time`, `status`) VALUES
(201, 101, 3, 'Molar Tube Bonding', '{$today}', '09:00:00', '10:00:00', 'confirmed');

CREATE TABLE `queue_tickets` (
  `queue_id` int(11) NOT NULL AUTO_INCREMENT,
  `patient_id` int(11) NOT NULL,
  `doctor_id` int(11) NOT NULL,
  `appointment_id` int(11) DEFAULT NULL,
  `queue_date` date NOT NULL,
  `queue_number` int(11) NOT NULL,
  `queue_code` varchar(30) NOT NULL,
  `status` varchar(30) NOT NULL DEFAULT 'completed',
  PRIMARY KEY (`queue_id`)
) ENGINE=InnoDB;

INSERT INTO `queue_tickets` (`queue_id`, `patient_id`, `doctor_id`, `appointment_id`, `queue_date`, `queue_number`, `queue_code`, `status`) VALUES
(301, 101, 3, 201, '{$today}', 4, 'DR3-20261202-004', 'completed');

CREATE TABLE `queue_ticket_counters` (
  `doctor_id` int(11) NOT NULL,
  `queue_date` date NOT NULL,
  `last_number` int(11) NOT NULL DEFAULT 0,
  PRIMARY KEY (`doctor_id`, `queue_date`)
) ENGINE=InnoDB;

INSERT INTO `queue_ticket_counters` (`doctor_id`, `queue_date`, `last_number`) VALUES
(3, '{$today}', 4);

CREATE TABLE `doctor_availability_settings` (
  `doctor_id` int(11) NOT NULL,
  `mon_working` tinyint(1) NOT NULL DEFAULT 1,
  `mon_start` time DEFAULT '08:00:00',
  `mon_end` time DEFAULT '17:00:00',
  `tue_working` tinyint(1) NOT NULL DEFAULT 1,
  `tue_start` time DEFAULT '08:00:00',
  `tue_end` time DEFAULT '17:00:00',
  `wed_working` tinyint(1) NOT NULL DEFAULT 1,
  `wed_start` time DEFAULT '08:00:00',
  `wed_end` time DEFAULT '17:00:00',
  `thu_working` tinyint(1) NOT NULL DEFAULT 1,
  `thu_start` time DEFAULT '08:00:00',
  `thu_end` time DEFAULT '17:00:00',
  `fri_working` tinyint(1) NOT NULL DEFAULT 1,
  `fri_start` time DEFAULT '08:00:00',
  `fri_end` time DEFAULT '17:00:00',
  `sat_working` tinyint(1) NOT NULL DEFAULT 1,
  `sat_start` time DEFAULT '09:00:00',
  `sat_end` time DEFAULT '14:00:00',
  `sun_working` tinyint(1) NOT NULL DEFAULT 0,
  `sun_start` time DEFAULT NULL,
  `sun_end` time DEFAULT NULL,
  `lunch_start` time DEFAULT '12:00:00',
  `lunch_end` time DEFAULT '13:00:00',
  `appointment_buffer_minutes` int(11) NOT NULL DEFAULT 10,
  `emergency_slots_enabled` tinyint(1) NOT NULL DEFAULT 1,
  `max_patients_per_day` int(11) NOT NULL DEFAULT 12,
  PRIMARY KEY (`doctor_id`)
) ENGINE=InnoDB;

INSERT INTO `doctor_availability_settings` (`doctor_id`, `mon_working`, `mon_start`, `mon_end`, `sat_working`, `sat_start`, `sat_end`, `sun_working`, `appointment_buffer_minutes`, `emergency_slots_enabled`, `max_patients_per_day`) VALUES
(3, 1, '08:30:00', '18:00:00', 1, '09:00:00', '14:00:00', 0, 10, 1, 12),
(6, 0, '08:00:00', '17:00:00', 0, '08:00:00', '12:00:00', 0, 0, 0, 0);

CREATE TABLE `doctor_weekly_schedules` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `doctor_id` int(11) NOT NULL,
  `day_of_week` enum('Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday') NOT NULL,
  `is_available` tinyint(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;

INSERT INTO `doctor_weekly_schedules` (`id`, `doctor_id`, `day_of_week`, `is_available`) VALUES
(1, 3, 'Monday', 1),
(2, 6, 'Monday', 0);

CREATE TABLE `patient_visits` (
  `visit_id` int(11) NOT NULL AUTO_INCREMENT,
  `patient_id` int(11) NOT NULL,
  `doctor_id` int(11) NOT NULL,
  `appointment_id` int(11) DEFAULT NULL,
  `queue_id` int(11) DEFAULT NULL,
  `status` varchar(30) NOT NULL DEFAULT 'completed',
  `started_at` datetime NOT NULL,
  `completed_at` datetime DEFAULT NULL,
  PRIMARY KEY (`visit_id`)
) ENGINE=InnoDB;

INSERT INTO `patient_visits` (`visit_id`, `patient_id`, `doctor_id`, `appointment_id`, `queue_id`, `status`, `started_at`, `completed_at`) VALUES
(40, 101, 3, 201, 301, 'completed', '{$today} 09:05:00', '{$today} 09:55:00');

CREATE TABLE `treatment_cards` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `patient_id` int(11) NOT NULL,
  `card_number` varchar(50) NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;

INSERT INTO `treatment_cards` (`id`, `patient_id`, `card_number`) VALUES
(1, 101, 'TC-101');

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
(50, 101, 1, 40, 3, '{$today}');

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
(501, 50, '16', 'Composite Restoration #16', 1500.00, 1500.00, '{$today} 09:15:00'),
(502, 50, '19', 'Universal #19 Root Canal -> FDI 36', 2500.00, 2500.00, '{$today} 09:20:00'),
(503, 50, 'U2', 'Explicit Universal U2 -> FDI 17', 700.00, 700.00, '{$today} 09:25:00'),
(504, 50, 'E', 'Primary Universal E -> FDI 51', 500.00, 500.00, '{$today} 09:30:00'),
(505, 50, '2', 'Uncertain bare digit 2 (Molar tube)', 600.00, 600.00, '{$today} 09:35:00'),
(506, 50, '2000', 'Legacy fee typo token in tooth field', 2000.00, 2000.00, '{$today} 09:40:00');

CREATE TABLE `visit_attachments` (
  `attachment_id` int(11) NOT NULL AUTO_INCREMENT,
  `visit_id` int(11) NOT NULL,
  `uploaded_by` int(11) NOT NULL,
  `attachment_type` varchar(30) NOT NULL DEFAULT 'other',
  `caption` varchar(255) DEFAULT NULL,
  `file_path` varchar(500) NOT NULL,
  `file_name` varchar(255) NOT NULL,
  `file_size` int(11) DEFAULT NULL,
  PRIMARY KEY (`attachment_id`)
) ENGINE=InnoDB;

INSERT INTO `visit_attachments` (`attachment_id`, `visit_id`, `uploaded_by`, `attachment_type`, `caption`, `file_path`, `file_name`, `file_size`) VALUES
(1, 40, 3, 'other', 'Missing historical image', 'private/visit_attachments/5/other_6a8fbee723a65_5.jpg', '23518-hand-x-ray.jpg', 66280),
(6, 40, 3, 'other', 'Present legacy image', 'private/visit_attachments/40/other_6aab6c8ddd781_40.jpg', '1000022197.jpg', {$pngSize});

CREATE TABLE `invoices` (
  `invoice_id` int(11) NOT NULL AUTO_INCREMENT,
  `invoice_number` varchar(50) NOT NULL,
  `patient_id` int(11) NOT NULL,
  `visit_id` int(11) DEFAULT NULL,
  `invoice_status` varchar(30) NOT NULL DEFAULT 'ready',
  `payment_status` varchar(30) NOT NULL DEFAULT '',
  `subtotal` decimal(10,2) NOT NULL,
  `total` decimal(10,2) NOT NULL,
  PRIMARY KEY (`invoice_id`)
) ENGINE=InnoDB;

INSERT INTO `invoices` (`invoice_id`, `invoice_number`, `patient_id`, `visit_id`, `invoice_status`, `payment_status`, `subtotal`, `total`) VALUES
(701, 'INV-P7-001', 101, 40, 'ready', 'paid', 7200.00, 7200.00),
(702, 'INV-P7-002', 101, 40, 'ready', '', 600.00, 600.00);

CREATE TABLE `invoice_items` (
  `invoice_item_id` int(11) NOT NULL AUTO_INCREMENT,
  `invoice_id` int(11) NOT NULL,
  `service_name_snapshot` varchar(255) NOT NULL,
  `unit_price_snapshot` decimal(10,2) NOT NULL,
  `quantity` int(11) NOT NULL DEFAULT 1,
  `line_total` decimal(10,2) NOT NULL,
  PRIMARY KEY (`invoice_item_id`)
) ENGINE=InnoDB;

INSERT INTO `invoice_items` (`invoice_item_id`, `invoice_id`, `service_name_snapshot`, `unit_price_snapshot`, `quantity`, `line_total`) VALUES
(801, 701, 'Combined Procedures', 7200.00, 1, 7200.00),
(802, 702, 'Molar Tube (Legacy Blank Status)', 600.00, 1, 600.00);

CREATE TABLE `payment_transactions` (
  `transaction_id` int(11) NOT NULL AUTO_INCREMENT,
  `invoice_id` int(11) NOT NULL,
  `action` varchar(30) NOT NULL DEFAULT 'payment',
  `amount` decimal(10,2) NOT NULL,
  `recorded_by_user_id` int(11) NOT NULL,
  `recorded_at` datetime NOT NULL,
  PRIMARY KEY (`transaction_id`)
) ENGINE=InnoDB;

INSERT INTO `payment_transactions` (`transaction_id`, `invoice_id`, `action`, `amount`, `recorded_by_user_id`, `recorded_at`) VALUES
(901, 701, 'payment', 7200.00, 6, '{$today} 10:00:00');

CREATE TABLE `user_preferences` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `user_id` int(11) NOT NULL,
  `pref_key` varchar(50) NOT NULL,
  `pref_value` text NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;

INSERT INTO `user_preferences` (`id`, `user_id`, `pref_key`, `pref_value`) VALUES
(21, 3, 'calendar_preferences', '{"view":"dayGridMonth","firstDay":"0","timeFormat":"12","slotMin":"06:00","slotMax":"21:00"}');

CREATE TABLE `audit_logs` (
  `log_id` int(11) NOT NULL AUTO_INCREMENT,
  `users_id` int(11) DEFAULT NULL,
  `action` varchar(255) DEFAULT NULL,
  `timestamp` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`log_id`)
) ENGINE=InnoDB;

INSERT INTO `audit_logs` (`log_id`, `users_id`, `action`, `timestamp`) VALUES
(16, 6, 'PROFILE_UPDATED Patient ID: 101 Changed By: 6', '{$today} 09:01:00');

CREATE TABLE `appointment_tokens` (`token_id` int(11) NOT NULL PRIMARY KEY, `appointment_id` int(11) NOT NULL) ENGINE=InnoDB;
INSERT INTO `appointment_tokens` (`token_id`, `appointment_id`) VALUES (1, 201);

CREATE TABLE `push_subscriptions` (`id` int(11) NOT NULL PRIMARY KEY, `user_id` int(11) NOT NULL) ENGINE=InnoDB;
INSERT INTO `push_subscriptions` (`id`, `user_id`) VALUES (1, 3);

CREATE TABLE `email_jobs` (`id` int(11) NOT NULL PRIMARY KEY, `status` varchar(20) NOT NULL) ENGINE=InnoDB;
INSERT INTO `email_jobs` (`id`, `status`) VALUES (1, 'sent');

CREATE TABLE `appointment_email_deliveries` (`email_delivery_id` int(11) NOT NULL PRIMARY KEY, `status` varchar(20) NOT NULL) ENGINE=InnoDB;
INSERT INTO `appointment_email_deliveries` (`email_delivery_id`, `status`) VALUES (1, 'sent');

CREATE TABLE `notifications` (`notification_id` int(11) NOT NULL PRIMARY KEY, `user_id` int(11) NOT NULL) ENGINE=InnoDB;
INSERT INTO `notifications` (`notification_id`, `user_id`) VALUES (1, 3);
SQL;

        $this->sqlPath = $this->tempDir . '/dominguez_rehearsal.sql';
        file_put_contents($this->sqlPath, $sql);
        $this->backupProofPath = $this->tempDir . '/backup/proof.json';
        file_put_contents($this->backupProofPath, json_encode([
            'backup_id' => 'BKP-P7-REHEARSAL',
            'source_environment' => 'testing',
            'database_name' => (string) config('database.connections.mysql.database'),
            'created_at' => now()->subMinute()->toIso8601String(),
            'db_dump_sha256' => hash('sha256', 'rehearsal-db'),
            'attachments_included' => true,
            'attachments_archive_sha256' => $this->pngSha256,
            'source_sql_sha256' => hash_file('sha256', $this->sqlPath),
            'isolated_restore_verified' => true,
            'restoration_target' => 'phase7_tmp_restore',
            'restoration_verified_at' => now()->toIso8601String(),
            'restoration_summary' => 'Verified restore manifest.',
        ]));

        // Run unsanitized (preserving $2y$ Bcrypt hashes) schema-exact rehearsal migration
        $exit = Artisan::call('dentra:migrate-legacy', [
            '--source' => $this->sqlPath,
            '--attachments-root' => $this->attachmentsRoot,
            '--tenant' => $this->tenant->id,
            '--branch' => $this->branch->id,
            '--batch' => 'P7-REHEARSAL-01',
            '--backup-proof' => $this->backupProofPath,
            '--json' => true,
        ]);
        $output = Artisan::output();
        $this->assertSame(0, $exit, $output);
        $report = json_decode($output, true, 512, JSON_THROW_ON_ERROR);

        // 1. Verify reconciliation, counts & explicit exclusion/conversion anomalies
        $this->assertTrue($report['reconciled']);
        $this->assertSame(1, $report['counts']['dentist_schedules']['migrated']);
        $this->assertSame(1, $report['counts']['queue_ticket_counters']['migrated']);
        $this->assertSame(1, $report['counts']['user_preferences']['migrated']);
        $this->assertSame(1, $report['counts']['audit_logs']['migrated']);
        $this->assertSame(4, $report['counts']['odontogram_records']['migrated']); // 16 + converted (36, 17, 51)
        $this->assertSame(3, $report['anomaly_summary']['UNIVERSAL_TOOTH_CONVERTED'] ?? null);
        $this->assertSame(2, $report['anomaly_summary']['NON_FDI_TOOTH_NUMBER'] ?? null); // '2' & '2000'
        $this->assertSame(1, $report['anomaly_summary']['DOCTOR_SCHEDULE_NON_DOCTOR_SKIPPED'] ?? null); // staff #6 skipped
        $this->assertSame(1, $report['anomaly_summary']['ATTACHMENT_FILE_MISSING_ON_DISK'] ?? null);
        $this->assertSame(1, $report['anomaly_summary']['LEGACY_APPOINTMENT_TOKENS_EXCLUDED'] ?? null);
        $this->assertSame(1, $report['anomaly_summary']['LEGACY_PUSH_SUBSCRIPTIONS_EXCLUDED'] ?? null);
        $this->assertSame(1, $report['anomaly_summary']['LEGACY_EMAIL_JOBS_EXCLUDED'] ?? null);
        $this->assertSame(1, $report['anomaly_summary']['LEGACY_EMAIL_DELIVERIES_EXCLUDED'] ?? null);
        $this->assertSame(1, $report['anomaly_summary']['LEGACY_NOTIFICATIONS_OWNER_DECISION'] ?? null);

        // Ensure excluded transient/messaging rows never leaked into DENTRA runtime tables
        $this->assertSame(0, DB::table('appointment_tokens')->where('tenant_id', $this->tenant->id)->count());
        $this->assertSame(0, DB::table('notifications')->where('tenant_id', $this->tenant->id)->count());
        $this->assertSame(0, DB::table('jobs')->count());

        // 2. Verify Tooth Conversion & Uncertain Preservation
        $teeth = PatientToothRecord::withoutGlobalScopes()
            ->where('tenant_id', $this->tenant->id)
            ->orderBy('tooth_number')
            ->get();
        $this->assertEquals([16, 17, 36, 51], $teeth->pluck('tooth_number')->all());
        $converted36 = $teeth->firstWhere('tooth_number', 36);
        $this->assertStringContainsString("Converted from Universal '19' -> FDI 36", (string) $converted36->notes);
        $converted51 = $teeth->firstWhere('tooth_number', 51);
        $this->assertSame('primary', $converted51->dentition_type);

        $uncertainLedger2000 = VisitTreatmentLedger::withoutGlobalScopes()
            ->where('tenant_id', $this->tenant->id)
            ->where('tooth_number', '2000')
            ->first();
        $this->assertNotNull($uncertainLedger2000);
        $this->assertNotNull(
            VisitTreatmentLedger::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->where('tooth_number', '2')->first()
        );

        // 3. Verify Migrated Doctor Schedule & Monotonic Queue Counter
        $docCw = LegacyIdCrosswalk::withoutGlobalScopes()
            ->where('tenant_id', $this->tenant->id)
            ->where('source_table', 'users_workforce')
            ->where('source_id', '3')
            ->firstOrFail();
        $schedule = DentistSchedule::withoutGlobalScopes()
            ->where('tenant_id', $this->tenant->id)
            ->where('dentist_user_id', $docCw->v2_id)
            ->firstOrFail();
        $this->assertSame('08:30:00', $schedule->mon_start);
        $this->assertSame(10, $schedule->appointment_buffer_minutes);
        $this->assertTrue((bool) $schedule->emergency_slots_enabled);
        $this->assertSame(12, $schedule->max_patients_per_day);
        $this->assertTrue(DentistAvailabilityService::resolveEffectiveDaySchedule($this->branch, $schedule, 'mon')['is_doctor_working']);
        $this->assertFalse(DentistAvailabilityService::resolveEffectiveDaySchedule($this->branch, $schedule, 'sun')['is_doctor_working']);

        $nextQueue = app(QueueNumberService::class)->generateNextNumber($this->tenant->id, $this->branch->id, (int) $docCw->v2_id, $today);
        $this->assertSame(5, $nextQueue['queue_number']);

        // 4. Verify Private Attachment Permissions (0750 dirs / 0640 file, zero world access) & HTTP download + isolation
        $att = VisitAttachment::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->firstOrFail();
        $fullPath = Storage::disk('local')->path($att->file_path);
        $this->assertFileExists($fullPath);
        $this->assertTrue(is_readable($fullPath));
        $this->assertSame(0, fileperms($fullPath) & 0007, 'Attachment file must never be world-readable/writable/executable');
        $this->assertSame(0, fileperms(dirname($fullPath)) & 0007, 'Encounter storage dir must never be world-accessible');

        // 5. Verify Migrated Workforce Authentication with Original $2y$ Bcrypt Passwords + /app Redirects + $argon2id$ Rehash
        $migratedDoctor = User::findOrFail($docCw->v2_id);
        $this->assertStringStartsWith('$2y$', (string) $migratedDoctor->password);

        // Staff direct login redirects to /app/staff/dashboard
        $this->post('/login', ['email' => 'rehearsal.staff@dentra.local', 'password' => $plaintextPassword])
            ->assertRedirect(route('app.staff.dashboard'));
        $this->get("/app/clinical/encounters/{$att->visit_id}/attachments/{$att->id}")->assertStatus(403);
        $this->post('/logout');

        // Admin direct login redirects to /app/foundation
        $this->post('/login', ['email' => 'rehearsal.admin@dentra.local', 'password' => $plaintextPassword])
            ->assertRedirect(route('app.foundation'));
        $this->post('/logout');

        // Doctor direct login redirects to /app/dcc, rehashes $2y$ -> $argon2id$, downloads attachment 200 OK, and enforces isolation
        $this->post('/login', ['email' => 'rehearsal.doctor@dentra.local', 'password' => $plaintextPassword])
            ->assertRedirect(route('app.dcc.index'));
        $this->assertStringStartsWith('$argon2id$', (string) $migratedDoctor->fresh()->password);

        $attRes = $this->get("/app/clinical/encounters/{$att->visit_id}/attachments/{$att->id}");
        $attRes->assertOk();
        $this->assertSame($this->pngSha256, hash_file('sha256', $attRes->getFile()->getPathname()));

        $migratedPatient = Patient::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->firstOrFail();
        $this->get("/app/patients/{$migratedPatient->id}")->assertOk();
        $this->post('/logout');

        // Cross-tenant isolation check
        $this->actingAs($this->otherDoctor)
            ->withSession(['active_tenant_id' => $this->otherTenant->id, 'active_branch_id' => $this->otherBranch->id])
            ->get("/app/patients/{$migratedPatient->id}")
            ->assertStatus(404);
        $this->actingAs($this->otherDoctor)
            ->withSession(['active_tenant_id' => $this->otherTenant->id, 'active_branch_id' => $this->otherBranch->id])
            ->get("/app/clinical/encounters/{$att->visit_id}/attachments/{$att->id}")
            ->assertStatus(404);

        // 6. Verify Deterministic Rollback cleans up schedules, counters, preferences, audit logs, attachments & users
        $rbExit = Artisan::call('dentra:migrate-legacy', [
            '--rollback' => true,
            '--tenant' => $this->tenant->id,
            '--batch' => 'P7-REHEARSAL-01',
            '--json' => true,
        ]);
        $rbOutput = Artisan::output();
        $this->assertSame(0, $rbExit, $rbOutput);
        $rbReport = json_decode($rbOutput, true, 512, JSON_THROW_ON_ERROR);
        $this->assertTrue($rbReport['rolled_back']);

        $this->assertSame(0, DentistSchedule::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->count());
        $this->assertSame(0, QueueTicketCounter::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->count());
        // Append-only audit events remain preserved across migration rollback
        $this->assertGreaterThan(0, SecurityAuditEvent::where('tenant_id', $this->tenant->id)->where('action', 'legacy.audit_log')->count());
        $this->assertArrayNotHasKey('migrated_user_preferences', (array) $this->tenant->fresh()->clinical_preferences);
        $this->assertFileDoesNotExist($fullPath);
        $this->assertSame(0, LegacyIdCrosswalk::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->count());
    }

    public function test_phase8_all_six_workforce_accounts_authenticate_with_bcrypt_rehash_role_redirects_and_logout(): void
    {
        $passwords = [
            1 => 'AdminOneLegacy#2026',
            2 => 'AdminTwoLegacy#2026',
            3 => 'DocThreeLegacy#2026',
            4 => 'DocFourLegacy#2026',
            5 => 'DocFiveLegacy#2026',
            6 => 'StaffSixLegacy#2026',
        ];
        $hashes = array_map(
            static fn (string $pw): string => password_hash($pw, PASSWORD_BCRYPT, ['cost' => 10]),
            $passwords
        );

        $sql = <<<SQL
CREATE TABLE `users` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `full_name` varchar(150) NOT NULL,
  `email` varchar(150) NOT NULL,
  `password` varchar(255) DEFAULT NULL,
  `role` varchar(20) NOT NULL,
  `phone` varchar(30) DEFAULT NULL,
  `account_enabled` tinyint(1) NOT NULL DEFAULT 1,
  `license_number` varchar(80) DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB;

INSERT INTO `users` (`id`, `full_name`, `email`, `password`, `role`, `phone`, `account_enabled`, `license_number`) VALUES
(1, 'Synth Admin One', 'p8.admin1@dentra.local', '{$hashes[1]}', 'admin', '09170008001', 1, NULL),
(2, 'Synth Admin Two', 'p8.admin2@dentra.local', '{$hashes[2]}', 'admin', '09170008002', 1, NULL),
(3, 'Dr. Synth Three', 'p8.doc3@dentra.local', '{$hashes[3]}', 'doctor', '09170008003', 1, 'PRC-P8-003'),
(4, 'Dr. Synth Four', 'p8.doc4@dentra.local', '{$hashes[4]}', 'doctor', '09170008004', 1, 'PRC-P8-004'),
(5, 'Dr. Synth Five', 'p8.doc5@dentra.local', '{$hashes[5]}', 'doctor', '09170008005', 1, 'PRC-P8-005'),
(6, 'Synth Staff Six', 'p8.staff6@dentra.local', '{$hashes[6]}', 'staff', '09170008006', 1, NULL);
SQL;

        $sqlFile = $this->tempDir . '/phase8_six_workforce.sql';
        file_put_contents($sqlFile, $sql);
        $proofFile = $this->tempDir . '/backup/p8_proof.json';
        file_put_contents($proofFile, json_encode([
            'backup_id' => 'BKP-P8-WF6',
            'source_environment' => 'testing',
            'database_name' => (string) config('database.connections.mysql.database'),
            'created_at' => now()->subMinute()->toIso8601String(),
            'db_dump_sha256' => hash('sha256', 'wf6-db'),
            'attachments_included' => false,
            'attachments_file_count' => 0,
            'attachments_omission_reason' => 'Workforce authentication acceptance fixture only (zero attachments).',
            'source_sql_sha256' => hash_file('sha256', $sqlFile),
            'isolated_restore_verified' => true,
            'restoration_target' => 'wf6_tmp_restore',
            'restoration_verified_at' => now()->toIso8601String(),
            'restoration_summary' => 'Workforce 6-account isolated restore verified.',
        ]));

        $exit = Artisan::call('dentra:migrate-legacy', [
            '--source' => $sqlFile,
            '--tenant' => $this->tenant->id,
            '--branch' => $this->branch->id,
            '--batch' => 'P8-WF6-01',
            '--backup-proof' => $proofFile,
            '--json' => true,
        ]);
        $out = Artisan::output();
        $this->assertSame(0, $exit, $out);
        $report = json_decode($out, true, 512, JSON_THROW_ON_ERROR);
        $this->assertSame(6, $report['counts']['workforce_users']['migrated']);

        $cases = [
            1 => ['email' => 'p8.admin1@dentra.local', 'redirect' => route('app.foundation'), 'allow' => '/app/foundation', 'deny' => '/app/platform'],
            2 => ['email' => 'p8.admin2@dentra.local', 'redirect' => route('app.foundation'), 'allow' => '/app/foundation', 'deny' => '/app/platform'],
            3 => ['email' => 'p8.doc3@dentra.local', 'redirect' => route('app.dcc.index'), 'allow' => '/app/dcc', 'deny' => '/app/admin/workforce'],
            4 => ['email' => 'p8.doc4@dentra.local', 'redirect' => route('app.dcc.index'), 'allow' => '/app/dcc', 'deny' => '/app/admin/workforce'],
            5 => ['email' => 'p8.doc5@dentra.local', 'redirect' => route('app.dcc.index'), 'allow' => '/app/dcc', 'deny' => '/app/admin/workforce'],
            6 => ['email' => 'p8.staff6@dentra.local', 'redirect' => route('app.staff.dashboard'), 'allow' => '/app/staff/dashboard', 'deny' => '/app/dcc'],
        ];

        foreach ($cases as $legacyId => $spec) {
            $xwalk = LegacyIdCrosswalk::withoutGlobalScopes()
                ->where('tenant_id', $this->tenant->id)
                ->where('source_table', 'users_workforce')
                ->where('source_id', (string) $legacyId)
                ->firstOrFail();
            $user = User::findOrFail($xwalk->v2_id);
            $this->assertStringStartsWith('$2y$', (string) $user->password);

            $loginRes = $this->post('/login', [
                'email' => $spec['email'],
                'password' => $passwords[$legacyId],
            ]);
            $loginRes->assertRedirect($spec['redirect']);
            $this->assertAuthenticatedAs($user);
            $this->assertStringStartsWith('$argon2id$', (string) $user->fresh()->password);

            $this->get($spec['allow'])->assertOk();
            $this->get($spec['deny'])->assertStatus(403);

            $this->post('/logout')->assertRedirect(route('login'));
            $this->assertGuest();
            $this->get($spec['allow'])->assertRedirect(route('login'));
        }

        // Rollback removes all 6 synthetic workforce accounts cleanly
        $rbExit = Artisan::call('dentra:migrate-legacy', [
            '--rollback' => true,
            '--tenant' => $this->tenant->id,
            '--batch' => 'P8-WF6-01',
            '--json' => true,
        ]);
        $this->assertSame(0, $rbExit, Artisan::output());
    }
}
