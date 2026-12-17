<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Notification\Services\ConsentService;
use App\Domains\Security\Services\DentraMigrationIntegrityInspector;
use App\Domains\Security\Services\DentraStagingToProductionMigrationService;
use App\Models\Appointment;
use App\Models\AppointmentRescheduleRequest;
use App\Models\AppointmentToken;
use App\Models\Branch;
use App\Models\ClinicalNote;
use App\Models\Patient;
use App\Models\PatientVisit;
use App\Models\PushSubscription;
use App\Models\SatellitePairingTrust;
use App\Models\Tenant;
use App\Models\User;
use App\Models\VisitAttachment;
use App\Services\Crypto\CryptoService;
use Illuminate\Encryption\Encrypter;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use RuntimeException;
use Tests\TestCase;

class DentraFullMigrationEngineeringTest extends TestCase
{
    use RefreshDatabase;

    private string $tempStorageBase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->tempStorageBase = sys_get_temp_dir().'/dentra_full_mig_'.Str::random(10);
        mkdir($this->tempStorageBase.'/src/private/tenants/1/encounters/1', 0775, true);
        mkdir($this->tempStorageBase.'/src/private/tenants/2/encounters/2', 0775, true);
        mkdir($this->tempStorageBase.'/src/public/tenant_branding/1', 0775, true);
        mkdir($this->tempStorageBase.'/dst', 0775, true);
    }

    protected function tearDown(): void
    {
        if (Schema::hasTable('rogue_unclassified_staging_table')) {
            Schema::drop('rogue_unclassified_staging_table');
        }
        $this->removeTree($this->tempStorageBase);
        parent::tearDown();
    }

    public function test_complete_86_table_catalog_covers_full_schema_and_detects_unknown_and_missing_tables(): void
    {
        $inspector = new DentraMigrationIntegrityInspector;
        $summary = $inspector->assertKnownSchema(DB::connection());

        $this->assertSame(69, $summary['persistent']);
        $this->assertSame(16, $summary['ephemeral']);
        $this->assertSame(1, $summary['system']);
        $this->assertSame(86, $summary['total_tables']);
        $this->assertContains('appointment_reschedule_requests', DentraMigrationIntegrityInspector::PERSISTENT_TABLES);

        // Fail closed when a required table is missing on an isolated SQLite connection
        config()->set('database.connections.sqlite_missing_probe', [
            'driver' => 'sqlite',
            'database' => ':memory:',
            'prefix' => '',
        ]);
        DB::purge('sqlite_missing_probe');
        try {
            $probeConn = DB::connection('sqlite_missing_probe');
            $allExpected = array_merge(
                DentraMigrationIntegrityInspector::PERSISTENT_TABLES,
                DentraMigrationIntegrityInspector::EPHEMERAL_TABLES,
                DentraMigrationIntegrityInspector::SYSTEM_TABLES
            );
            foreach ($allExpected as $tbl) {
                if ($tbl === 'appointment_reschedule_requests') {
                    continue;
                }
                $probeConn->statement("CREATE TABLE \"{$tbl}\" (id INTEGER PRIMARY KEY)");
            }
            try {
                $inspector->assertKnownSchema($probeConn);
                $this->fail('Expected missing expected table RuntimeException.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('Missing expected schema table(s) detected', $e->getMessage());
                $this->assertStringContainsString('appointment_reschedule_requests', $e->getMessage());
            }
        } finally {
            DB::purge('sqlite_missing_probe');
            config()->set('database.connections.sqlite_missing_probe', null);
        }

        // Fail closed when schema drift adds an unclassified table
        DB::statement('CREATE TEMPORARY TABLE rogue_unclassified_staging_table (id INT PRIMARY KEY)');
        // Permanent table check via standard table creation (cleaned in tearDown/finally)
        try {
            DB::statement('DROP TEMPORARY TABLE IF EXISTS rogue_unclassified_staging_table');
            Schema::create('rogue_unclassified_staging_table', static function ($table): void {
                $table->id();
            });
            $this->expectException(RuntimeException::class);
            $this->expectExceptionMessage('Unclassified schema table(s) detected');
            $inspector->assertKnownSchema(DB::connection());
        } finally {
            Schema::dropIfExists('rogue_unclassified_staging_table');
        }
    }

    public function test_full_multi_tenant_migration_consents_identity_reconciliation_dry_run_and_idempotent_retry(): void
    {
        $srcKeys = $this->generateFreshKeySet();
        $dstKeys = $this->generateFreshKeySet();
        $this->applyKeySetToConfig($srcKeys);
        $crypto = app(CryptoService::class);
        $consentService = app(ConsentService::class);

        // Tenant A (Dominguez-like real clinical tenant, synthetic fixture) + Tenant B (QA/Second Clinic)
        $tA = Tenant::create([
            'name' => 'Synthetic Clinic Alpha',
            'slug' => 'synthetic-alpha',
            'xoftware_org_id' => 'stg-org-alpha-1111',
            'custom_domain' => 'clinicstaging.xoftwarex.com',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'operations_mode' => 'team_based',
        ]);
        $tB = Tenant::create([
            'name' => 'Synthetic Clinic Beta',
            'slug' => 'synthetic-beta',
            'xoftware_org_id' => 'stg-org-beta-2222',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'operations_mode' => 'solo_practice',
        ]);

        $bA1 = Branch::create(['tenant_id' => $tA->id, 'name' => 'Alpha Main', 'slug' => 'alpha-main', 'status' => 'active', 'timezone' => 'Asia/Manila']);
        $bA2 = Branch::create(['tenant_id' => $tA->id, 'name' => 'Alpha Annex', 'slug' => 'alpha-annex', 'status' => 'active', 'timezone' => 'Asia/Manila']);
        $bB1 = Branch::create(['tenant_id' => $tB->id, 'name' => 'Beta Main', 'slug' => 'beta-main', 'status' => 'active', 'timezone' => 'Asia/Manila']);

        // Shared global user (admin in Alpha & doctor in Beta)
        $sharedUser = User::create([
            'first_name' => 'Shared',
            'last_name' => 'Practitioner',
            'email' => 'shared.doc@synthetic.example',
            'phone' => '+639171234567',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
        ]);

        DB::table('tenant_memberships')->insert([
            ['tenant_id' => $tA->id, 'user_id' => $sharedUser->id, 'role' => 'admin', 'status' => 'active', 'joined_at' => now(), 'created_at' => now(), 'updated_at' => now()],
            ['tenant_id' => $tB->id, 'user_id' => $sharedUser->id, 'role' => 'doctor', 'status' => 'active', 'joined_at' => now(), 'created_at' => now(), 'updated_at' => now()],
        ]);
        DB::table('branch_memberships')->insert([
            ['tenant_id' => $tA->id, 'branch_id' => $bA1->id, 'user_id' => $sharedUser->id, 'role' => 'branch_admin', 'status' => 'active', 'created_at' => now(), 'updated_at' => now()],
            ['tenant_id' => $tB->id, 'branch_id' => $bB1->id, 'user_id' => $sharedUser->id, 'role' => 'doctor', 'status' => 'active', 'created_at' => now(), 'updated_at' => now()],
        ]);
        DB::table('external_identities')->insert([
            'user_id' => $sharedUser->id,
            'issuer' => 'https://staging.xoftwarex.com',
            'subject' => 'usr_stg_shared_001',
            'linked_at' => now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $pA = $this->createSyntheticPatient($tA->id, 'ALP-001', 'alpha.patient@synthetic.test', '+639181111111', $crypto);
        $pB = $this->createSyntheticPatient($tB->id, 'BET-001', 'beta.patient@synthetic.test', '+639182222222', $crypto);

        $visitA = PatientVisit::create([
            'tenant_id' => $tA->id,
            'branch_id' => $bA2->id,
            'patient_id' => $pA->id,
            'doctor_id' => $sharedUser->id,
            'treating_doctor_id' => $sharedUser->id,
            'status' => 'completed',
            'visit_type' => 'consultation',
            'started_at' => now(),
        ]);
        ClinicalNote::create([
            'tenant_id' => $tA->id,
            'branch_id' => $bA2->id,
            'visit_id' => $visitA->id,
            'patient_id' => $pA->id,
            'doctor_id' => $sharedUser->id,
            'subjective' => 'Checkup',
            'objective' => 'Clean',
            'assessment' => 'Healthy',
            'plan' => 'Recall',
        ]);

        $appointmentA = Appointment::create([
            'tenant_id' => $tA->id,
            'branch_id' => $bA2->id,
            'patient_id' => $pA->id,
            'dentist_user_id' => $sharedUser->id,
            'scheduling_type' => 'fixed_one_hour',
            'purpose' => 'Checkup',
            'appointment_day' => '2026-12-20',
            'scheduled_start_at' => '2026-12-20 09:00:00',
            'scheduled_end_at' => '2026-12-20 10:00:00',
            'duration_minutes' => 60,
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $sharedUser->id,
        ]);
        $apptTokenA = AppointmentToken::create([
            'tenant_id' => $tA->id,
            'branch_id' => $bA2->id,
            'appointment_id' => $appointmentA->id,
            'token_hash' => hash('sha256', 'resched-tok-alpha'),
            'token_type' => 'reschedule',
            'expires_at' => now()->addDays(2),
            'used_at' => now(),
            'created_by' => $sharedUser->id,
        ]);
        $reschedReqA = AppointmentRescheduleRequest::create([
            'tenant_id' => $tA->id,
            'branch_id' => $bA2->id,
            'appointment_id' => $appointmentA->id,
            'appointment_token_id' => $apptTokenA->id,
            'patient_id' => $pA->id,
            'scheduling_type' => 'fixed_one_hour',
            'original_day' => '2026-12-20',
            'original_start_at' => '2026-12-20 09:00:00',
            'original_end_at' => '2026-12-20 10:00:00',
            'original_duration_minutes' => 60,
            'original_status' => 'confirmed',
            'expected_revision' => 1,
            'requested_day' => '2026-12-21',
            'requested_start_at' => '2026-12-21 09:00:00',
            'requested_end_at' => '2026-12-21 10:00:00',
            'time_changed' => false,
            'status' => AppointmentRescheduleRequest::STATUS_PENDING,
        ]);

        // Unchecked legacy-gap tables: clinic_packages, patient_packages, package_payments, invoices, communication_consents
        $pkgId = DB::table('clinic_packages')->insertGetId([
            'tenant_id' => $tA->id,
            'package_name' => 'Synthetic Braces Package',
            'payment_type' => 'Installment',
            'contract_amount' => 30000,
            'status' => 'ACTIVE',
            'created_by' => $sharedUser->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        $patPkgId = DB::table('patient_packages')->insertGetId([
            'tenant_id' => $tA->id,
            'branch_id' => $bA1->id,
            'patient_id' => $pA->id,
            'package_id' => $pkgId,
            'contract_amount' => 30000,
            'total_payable' => 30000,
            'amount_paid' => 5000,
            'remaining_balance' => 25000,
            'status' => 'ACTIVE',
            'enrolled_by_user_id' => $sharedUser->id,
            'enrolled_at' => now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::table('package_payments')->insert([
            'tenant_id' => $tA->id,
            'branch_id' => $bA1->id,
            'patient_package_id' => $patPkgId,
            'amount_paid' => 5000,
            'payment_date' => '2026-12-10',
            'previous_balance' => 30000,
            'new_balance' => 25000,
            'payment_method' => 'cash',
            'status' => 'completed',
            'recorded_by_user_id' => $sharedUser->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // Consents using phone, email, and default "patient_{id}"
        $consentService->grantConsent($tA->id, $pA->id, 'sms', 'staff_recorded', $sharedUser->id, null, '+639181111111');
        $consentService->withdrawConsent($tB->id, $pB->id, 'email', 'patient_portal', null, null, null);

        // Polymorphic notification referencing Patient A
        DB::table('notifications')->insert([
            'tenant_id' => $tA->id,
            'branch_id' => $bA2->id,
            'user_id' => $sharedUser->id,
            'type' => 'clinical_alert',
            'category' => 'clinical',
            'priority' => 'normal',
            'dedup_key' => 'notif-alpha-1',
            'reference_type' => 'patient',
            'reference_id' => $pA->id,
            'data' => json_encode(['msg' => 'test']),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // Ephemeral & staging credential rows that MUST be scrubbed (including personal_access_tokens, sse_events, appointment_tokens)
        DB::table('personal_access_tokens')->insert([
            'tokenable_type' => User::class,
            'tokenable_id' => $sharedUser->id,
            'name' => 'staging-cli',
            'token' => hash('sha256', 'staging-bearer-secret'),
            'abilities' => '["*"]',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::table('sse_events')->insert([
            'tenant_id' => $tA->id,
            'branch_id' => $bA1->id,
            'user_id' => $sharedUser->id,
            'event_type' => 'queue.updated',
            'payload' => json_encode(['ok' => true]),
            'claim_token' => 'staging-sse-claim',
            'created_at' => now(),
        ]);
        PushSubscription::create([
            'tenant_id' => $tA->id,
            'user_id' => $sharedUser->id,
            'branch_id' => $bA1->id,
            'device_name' => 'Staging',
            'endpoint' => 'https://fcm.googleapis.com/fcm/send/stg',
            'public_key' => 'pub',
            'auth_token' => 'tok',
            'content_encoding' => 'aes128gcm',
            'status' => 'active',
            'last_seen_at' => now(),
        ]);
        $trust = new SatellitePairingTrust([
            'deployment_uuid' => (string) Str::uuid(),
            'deployment_name' => 'Staging Pair',
            'environment' => 'staging',
            'satellite_public_key' => base64_encode(random_bytes(32)),
            'central_issuer' => 'https://staging.xoftwarex.com',
            'central_public_key' => base64_encode(random_bytes(32)),
            'central_signing_kid' => 'stg-kid',
            'pairing_status' => 'paired',
        ]);
        $trust->setPrivateKey(base64_encode(random_bytes(64)));
        $trust->save();

        // Attachments for both Tenant A & Tenant B
        $attA = 'tenants/1/encounters/1/alpha.jpg';
        $attB = 'tenants/2/encounters/2/beta.jpg';
        file_put_contents($this->tempStorageBase.'/src/private/'.$attA, 'ALPHA_BYTES_123');
        file_put_contents($this->tempStorageBase.'/src/private/'.$attB, 'BETA_BYTES_456');
        VisitAttachment::create([
            'tenant_id' => $tA->id,
            'branch_id' => $bA2->id,
            'visit_id' => $visitA->id,
            'patient_id' => $pA->id,
            'uploaded_by_user_id' => $sharedUser->id,
            'attachment_type' => 'xray',
            'file_path' => $attA,
            'file_name' => 'alpha.jpg',
            'file_size' => strlen('ALPHA_BYTES_123'),
            'mime_type' => 'image/jpeg',
            'scan_status' => VisitAttachment::SCAN_STATUS_CLEAN,
        ]);
        $visitB = PatientVisit::create([
            'tenant_id' => $tB->id,
            'branch_id' => $bB1->id,
            'patient_id' => $pB->id,
            'doctor_id' => $sharedUser->id,
            'treating_doctor_id' => $sharedUser->id,
            'status' => 'completed',
            'visit_type' => 'consultation',
            'started_at' => now(),
        ]);
        VisitAttachment::create([
            'tenant_id' => $tB->id,
            'branch_id' => $bB1->id,
            'visit_id' => $visitB->id,
            'patient_id' => $pB->id,
            'uploaded_by_user_id' => $sharedUser->id,
            'attachment_type' => 'xray',
            'file_path' => $attB,
            'file_name' => 'beta.jpg',
            'file_size' => strlen('BETA_BYTES_456'),
            'mime_type' => 'image/jpeg',
            'scan_status' => VisitAttachment::SCAN_STATUS_CLEAN,
        ]);

        $identityMap = [
            'target_issuer' => 'xoftware_x',
            'organizations' => [
                'stg-org-alpha-1111' => 'prod-org-alpha-aaaa',
                'stg-org-beta-2222' => 'prod-org-beta-bbbb',
            ],
            'subjects' => [
                'usr_stg_shared_001' => 'usr_prod_shared_999',
            ],
        ];

        $service = app(DentraStagingToProductionMigrationService::class);

        // 1. Dry-Run MUST verify everything cleanly with ZERO DB or storage writes
        $dryReport = $this->asProductionEnv(fn () => $service->executeWithOptions(
            $srcKeys,
            $dstKeys,
            'https://clinic.xoftwarex.com',
            $this->tempStorageBase.'/src',
            $this->tempStorageBase.'/dst',
            DentraStagingToProductionMigrationService::MODE_PRODUCTION,
            true,
            null,
            [
                'dry_run' => true,
                'strict_orphan_storage' => true,
                'identity_map' => $identityMap,
            ]
        ));

        $this->assertSame('dry_run_passed', $dryReport['status']);
        $this->assertTrue($dryReport['dry_run']);
        $this->assertSame(2, $dryReport['rekeyed']['communication_consents_planned']);
        $this->assertSame(2, $dryReport['rekeyed']['communication_consent_events_planned']);
        $this->assertSame(2, $dryReport['reconciliation']['identity_reconciliation']['organizations_reconciled']);
        $this->assertSame(1, $dryReport['reconciliation']['identity_reconciliation']['external_identities_reconciled']);
        $this->assertFileDoesNotExist($this->tempStorageBase.'/dst/private/'.$attA);
        $this->assertSame('stg-org-alpha-1111', Tenant::findOrFail($tA->id)->xoftware_org_id);
        $this->assertSame(1, DB::table('personal_access_tokens')->count());

        // 2. Apply full migration
        $applyReport = $this->asProductionEnv(fn () => $service->executeWithOptions(
            $srcKeys,
            $dstKeys,
            'https://clinic.xoftwarex.com',
            $this->tempStorageBase.'/src',
            $this->tempStorageBase.'/dst',
            DentraStagingToProductionMigrationService::MODE_PRODUCTION,
            true,
            null,
            [
                'dry_run' => false,
                'strict_orphan_storage' => true,
                'identity_map' => $identityMap,
            ]
        ));

        $this->assertSame('completed', $applyReport['status']);
        $this->assertSame(69, $applyReport['schema']['persistent']);
        $this->assertSame(86, $applyReport['schema']['total_tables']);
        $this->assertTrue($applyReport['reconciliation']['count_parity_verified']);
        $this->assertSame(1, DB::table('appointment_reschedule_requests')->count());
        $this->assertNull(DB::table('appointment_reschedule_requests')->where('id', $reschedReqA->id)->value('appointment_token_id'));
        $this->assertSame(0, DB::table('appointment_tokens')->count());
        $this->assertSame(2, $applyReport['rekeyed']['communication_consents']);
        $this->assertSame(2, $applyReport['rekeyed']['communication_consent_events']);
        $this->assertSame(1, $applyReport['sanitized']['staging_custom_domains_cleared']);
        $this->assertSame(1, $applyReport['sanitized']['ephemeral_tables_cleared']['personal_access_tokens']);
        $this->assertSame(1, $applyReport['sanitized']['ephemeral_tables_cleared']['sse_events']);
        $this->assertSame(0, DB::table('personal_access_tokens')->count());
        $this->assertSame(0, DB::table('sse_events')->count());
        $this->assertNull(Tenant::findOrFail($tA->id)->custom_domain);
        $this->assertSame('prod-org-alpha-aaaa', Tenant::findOrFail($tA->id)->xoftware_org_id);
        $this->assertSame('prod-org-beta-bbbb', Tenant::findOrFail($tB->id)->xoftware_org_id);
        $this->assertSame('usr_prod_shared_999', DB::table('external_identities')->where('user_id', $sharedUser->id)->value('subject'));

        // Switch APP_KEY to destination & prove ConsentService + opt-out lookup works cleanly without double-transformation
        $this->applyKeySetToConfig($dstKeys);
        $dstConsentService = app(ConsentService::class);
        $expectedSmsHmac = $dstConsentService->computeContactHmac('+639181111111');
        $optOutResult = $dstConsentService->recordProviderOptOut($tA->id, 'sms', $expectedSmsHmac, 'webhook-evt-1');
        $this->assertNotNull($optOutResult);
        $this->assertSame('withdrawn', $optOutResult->status);

        // 3. Repeat execution returns idempotent_already_migrated without double-hashing consents or duplicating rows
        $repeatReport = $this->asProductionEnv(fn () => $service->executeWithOptions(
            $srcKeys,
            $dstKeys,
            'https://clinic.xoftwarex.com',
            $this->tempStorageBase.'/src',
            $this->tempStorageBase.'/dst',
            DentraStagingToProductionMigrationService::MODE_PRODUCTION,
            true,
            null,
            [
                'dry_run' => false,
                'strict_orphan_storage' => true,
                'identity_map' => $identityMap,
            ]
        ));
        $this->assertSame('already_migrated_idempotent', $repeatReport['status']);
        $this->assertTrue($repeatReport['idempotent_already_migrated']);
        $this->assertSame(2, Tenant::count());
        $this->assertSame(1, DB::table('clinic_packages')->count());
        $this->assertSame(1, DB::table('patient_packages')->count());
        $this->assertSame(1, DB::table('appointment_reschedule_requests')->count());
    }

    public function test_appointment_reschedule_requests_enforces_four_fk_rules_and_tenant_branch_isolation(): void
    {
        $srcKeys = $this->generateFreshKeySet();
        $this->applyKeySetToConfig($srcKeys);
        $crypto = app(CryptoService::class);

        $t1 = Tenant::create(['name' => 'Clinic Alpha', 'slug' => 'arr-alpha', 'xoftware_org_id' => 'stg-arr-1', 'status' => 'active', 'timezone' => 'Asia/Manila', 'currency' => 'PHP', 'operations_mode' => 'team_based']);
        $t2 = Tenant::create(['name' => 'Clinic Beta', 'slug' => 'arr-beta', 'xoftware_org_id' => 'stg-arr-2', 'status' => 'active', 'timezone' => 'Asia/Manila', 'currency' => 'PHP', 'operations_mode' => 'solo_practice']);

        $b1a = Branch::create(['tenant_id' => $t1->id, 'name' => 'A1', 'slug' => 'a1', 'status' => 'active', 'timezone' => 'Asia/Manila']);
        $b1b = Branch::create(['tenant_id' => $t1->id, 'name' => 'A2', 'slug' => 'a2', 'status' => 'active', 'timezone' => 'Asia/Manila']);
        $b2a = Branch::create(['tenant_id' => $t2->id, 'name' => 'B1', 'slug' => 'b1', 'status' => 'active', 'timezone' => 'Asia/Manila']);

        $doc1 = User::create(['first_name' => 'Dr', 'last_name' => 'Alpha', 'email' => 'dralpha@synthetic.test', 'password' => bcrypt('Secret123!'), 'role' => 'doctor']);
        $doc2 = User::create(['first_name' => 'Dr', 'last_name' => 'Beta', 'email' => 'drbeta@synthetic.test', 'password' => bcrypt('Secret123!'), 'role' => 'doctor']);

        $p1a = $this->createSyntheticPatient($t1->id, 'ARR-1A', 'arr1a@synthetic.test', '+639180000101', $crypto);
        $p1b = $this->createSyntheticPatient($t1->id, 'ARR-1B', 'arr1b@synthetic.test', '+639180000102', $crypto);
        $p2a = $this->createSyntheticPatient($t2->id, 'ARR-2A', 'arr2a@synthetic.test', '+639180000201', $crypto);

        $appt1 = Appointment::create([
            'tenant_id' => $t1->id,
            'branch_id' => $b1a->id,
            'patient_id' => $p1a->id,
            'dentist_user_id' => $doc1->id,
            'scheduling_type' => 'fixed_one_hour',
            'purpose' => 'Cleaning',
            'appointment_day' => '2026-12-22',
            'scheduled_start_at' => '2026-12-22 10:00:00',
            'scheduled_end_at' => '2026-12-22 11:00:00',
            'duration_minutes' => 60,
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $doc1->id,
        ]);
        $appt2 = Appointment::create([
            'tenant_id' => $t2->id,
            'branch_id' => $b2a->id,
            'patient_id' => $p2a->id,
            'dentist_user_id' => $doc2->id,
            'scheduling_type' => 'fixed_one_hour',
            'purpose' => 'Checkup',
            'appointment_day' => '2026-12-22',
            'scheduled_start_at' => '2026-12-22 11:00:00',
            'scheduled_end_at' => '2026-12-22 12:00:00',
            'duration_minutes' => 60,
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $doc2->id,
        ]);

        $valid = AppointmentRescheduleRequest::create([
            'tenant_id' => $t1->id,
            'branch_id' => $b1a->id,
            'appointment_id' => $appt1->id,
            'patient_id' => $p1a->id,
            'scheduling_type' => 'fixed_one_hour',
            'original_day' => '2026-12-22',
            'original_start_at' => '2026-12-22 10:00:00',
            'original_end_at' => '2026-12-22 11:00:00',
            'original_duration_minutes' => 60,
            'original_status' => 'confirmed',
            'expected_revision' => 1,
            'requested_day' => '2026-12-23',
            'requested_start_at' => '2026-12-23 10:00:00',
            'requested_end_at' => '2026-12-23 11:00:00',
            'status' => AppointmentRescheduleRequest::STATUS_PENDING,
        ]);

        $inspector = new DentraMigrationIntegrityInspector;
        $ok = $inspector->verifyRelationalIntegrity(DB::connection());
        $this->assertSame(0, $ok['orphan_violations']);

        $insertBad = static function (array $overrides) use ($t1, $b1a, $appt1, $p1a): int {
            DB::statement('SET FOREIGN_KEY_CHECKS=0');
            try {
                return (int) DB::table('appointment_reschedule_requests')->insertGetId(array_merge([
                    'tenant_id' => $t1->id,
                    'branch_id' => $b1a->id,
                    'appointment_id' => $appt1->id,
                    'patient_id' => $p1a->id,
                    'scheduling_type' => 'fixed_one_hour',
                    'original_day' => '2026-12-22',
                    'original_start_at' => '2026-12-22 10:00:00',
                    'original_end_at' => '2026-12-22 11:00:00',
                    'original_duration_minutes' => 60,
                    'original_status' => 'confirmed',
                    'expected_revision' => 1,
                    'requested_day' => '2026-12-24',
                    'status' => 'pending',
                    'created_at' => now(),
                    'updated_at' => now(),
                ], $overrides));
            } finally {
                DB::statement('SET FOREIGN_KEY_CHECKS=1');
            }
        };

        $cases = [
            [['tenant_id' => 99999999], 'appointment_reschedule_requests#', 'references missing tenants.id'],
            [['branch_id' => 99999999], '.branch_id references missing branches.id'],
            [['appointment_id' => 99999999], '.appointment_id references missing appointments.id'],
            [['patient_id' => 99999999], '.patient_id references missing patients.id'],
            [['branch_id' => $b2a->id], 'Cross-tenant foreign key violation detected: appointment_reschedule_requests#'],
            [['appointment_id' => $appt2->id], 'Cross-tenant foreign key violation detected: appointment_reschedule_requests#'],
            [['patient_id' => $p2a->id], 'Cross-tenant foreign key violation detected: appointment_reschedule_requests#'],
            [['branch_id' => $b1b->id], 'Cross-branch foreign key violation detected: appointment_reschedule_requests#'],
            [['patient_id' => $p1b->id], 'patient_id does not match appointments.patient_id'],
        ];

        foreach ($cases as $case) {
            $overrides = $case[0];
            $expectedSubstr = $case[1];
            $badId = $insertBad($overrides);
            try {
                try {
                    $inspector->verifyRelationalIntegrity(DB::connection());
                    $this->fail("Expected integrity exception for {$expectedSubstr}");
                } catch (RuntimeException $e) {
                    $this->assertStringContainsString($expectedSubstr, $e->getMessage());
                    if (isset($case[2])) {
                        $this->assertStringContainsString($case[2], $e->getMessage());
                    }
                }
            } finally {
                DB::table('appointment_reschedule_requests')->where('id', $badId)->delete();
            }
        }

        // Valid request remains unaffected after rejection checks
        $after = $inspector->verifyRelationalIntegrity(DB::connection());
        $this->assertSame(0, $after['orphan_violations']);
        $this->assertSame(1, DB::table('appointment_reschedule_requests')->where('id', $valid->id)->count());
    }

    public function test_fails_closed_on_collision_ambiguous_identity_orphan_fk_and_orphan_storage(): void
    {
        $srcKeys = $this->generateFreshKeySet();
        $dstKeys = $this->generateFreshKeySet();
        $this->applyKeySetToConfig($srcKeys);
        $crypto = app(CryptoService::class);

        $tenant = Tenant::create([
            'name' => 'Collision Clinic',
            'slug' => 'collision-clinic',
            'xoftware_org_id' => 'stg-org-col',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'operations_mode' => 'solo_practice',
        ]);
        $branch = Branch::create(['tenant_id' => $tenant->id, 'name' => 'Main', 'slug' => 'main', 'status' => 'active', 'timezone' => 'Asia/Manila']);
        $user = User::create([
            'first_name' => 'One',
            'last_name' => 'User',
            'email' => 'one@synthetic.example',
            'password' => bcrypt('Secret123!'),
            'role' => 'admin',
        ]);
        DB::table('external_identities')->insert([
            'user_id' => $user->id,
            'issuer' => 'https://staging.xoftwarex.com',
            'subject' => 'usr_stg_1',
            'linked_at' => now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $service = app(DentraStagingToProductionMigrationService::class);

        // 1. Collision guard fails closed
        try {
            $this->asProductionEnv(fn () => $service->executeWithOptions(
                $srcKeys,
                $dstKeys,
                'https://clinic.xoftwarex.com',
                $this->tempStorageBase.'/src',
                $this->tempStorageBase.'/dst',
                DentraStagingToProductionMigrationService::MODE_PRODUCTION,
                true,
                null,
                ['collision_baseline' => ['tenant_slugs' => ['collision-clinic']]]
            ));
            $this->fail('Expected collision exception.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('collision', strtolower($e->getMessage()));
        }

        // 2. Unresolved identity subject fails closed
        try {
            $this->asProductionEnv(fn () => $service->executeWithOptions(
                $srcKeys,
                $dstKeys,
                'https://clinic.xoftwarex.com',
                $this->tempStorageBase.'/src',
                $this->tempStorageBase.'/dst',
                DentraStagingToProductionMigrationService::MODE_PRODUCTION,
                true,
                null,
                [
                    'dry_run' => true,
                    'identity_map' => ['organizations' => ['stg-org-col' => 'prod-org-col'], 'subjects' => []],
                ]
            ));
            $this->fail('Expected unresolved subject exception.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('Unresolved external_identities', $e->getMessage());
        }

        // 3. Orphan private file triggers strict storage failure
        file_put_contents($this->tempStorageBase.'/src/private/tenants/1/encounters/1/untracked.jpg', 'ORPHAN_BYTES');
        try {
            $this->asProductionEnv(fn () => $service->executeWithOptions(
                $srcKeys,
                $dstKeys,
                'https://clinic.xoftwarex.com',
                $this->tempStorageBase.'/src',
                $this->tempStorageBase.'/dst',
                DentraStagingToProductionMigrationService::MODE_PRODUCTION,
                true,
                null,
                ['dry_run' => true, 'strict_orphan_storage' => true]
            ));
            $this->fail('Expected strict orphan storage failure.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('orphan private files', strtolower($e->getMessage()));
        }

        // 4. Cross-tenant polymorphic notification fails closed
        $t2 = Tenant::create([
            'name' => 'Other Clinic',
            'slug' => 'other-clinic',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'operations_mode' => 'solo_practice',
        ]);
        $p2 = $this->createSyntheticPatient($t2->id, 'OTH-001', 'other@synthetic.test', '+639189999999', $crypto);
        DB::table('notifications')->insert([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $user->id,
            'type' => 'clinical_alert',
            'category' => 'clinical',
            'priority' => 'normal',
            'dedup_key' => 'cross-tenant-poly',
            'reference_type' => 'patient',
            'reference_id' => $p2->id,
            'data' => json_encode(['msg' => 'x']),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('Cross-tenant polymorphic notification reference');
        $this->asProductionEnv(fn () => $service->executeWithOptions(
            $srcKeys,
            $dstKeys,
            'https://clinic.xoftwarex.com',
            $this->tempStorageBase.'/src',
            $this->tempStorageBase.'/dst',
            DentraStagingToProductionMigrationService::MODE_PRODUCTION,
            true,
            null,
            ['dry_run' => true]
        ));
    }

    public function test_fails_closed_on_missing_fk_missing_attachment_duplicate_target_and_recovers_interrupted_rollback(): void
    {
        $srcKeys = $this->generateFreshKeySet();
        $dstKeys = $this->generateFreshKeySet();
        $this->applyKeySetToConfig($srcKeys);
        $crypto = app(CryptoService::class);
        $consentService = app(ConsentService::class);

        $t1 = Tenant::create(['name' => 'Clinic 1', 'slug' => 'clinic-1', 'xoftware_org_id' => 'stg-1', 'status' => 'active', 'timezone' => 'Asia/Manila', 'currency' => 'PHP', 'operations_mode' => 'solo_practice']);
        $b1 = Branch::create(['tenant_id' => $t1->id, 'name' => 'B1', 'slug' => 'b1', 'status' => 'active', 'timezone' => 'Asia/Manila']);
        $u1 = User::create(['first_name' => 'Dr', 'last_name' => 'One', 'email' => 'dr1@synthetic.test', 'password' => bcrypt('Secret123!'), 'role' => 'doctor']);
        $p1 = $this->createSyntheticPatient($t1->id, 'SYN-1', 'p1@synthetic.test', '+639180000001', $crypto);
        $consentService->grantConsent($t1->id, $p1->id, 'email', 'staff_recorded', $u1->id, null, 'p1@synthetic.test');
        $v1 = PatientVisit::create(['tenant_id' => $t1->id, 'branch_id' => $b1->id, 'patient_id' => $p1->id, 'doctor_id' => $u1->id, 'treating_doctor_id' => $u1->id, 'status' => 'completed', 'visit_type' => 'consultation', 'started_at' => now()]);

        // Missing attachment must fail closed
        $att = VisitAttachment::create([
            'tenant_id' => $t1->id,
            'branch_id' => $b1->id,
            'visit_id' => $v1->id,
            'patient_id' => $p1->id,
            'uploaded_by_user_id' => $u1->id,
            'attachment_type' => 'xray',
            'file_path' => 'tenants/1/encounters/1/missing_file.jpg',
            'file_name' => 'missing_file.jpg',
            'file_size' => 100,
            'mime_type' => 'image/jpeg',
            'scan_status' => VisitAttachment::SCAN_STATUS_CLEAN,
        ]);

        $service = app(DentraStagingToProductionMigrationService::class);
        try {
            $this->asProductionEnv(fn () => $service->executeWithOptions(
                $srcKeys,
                $dstKeys,
                'https://clinic.xoftwarex.com',
                $this->tempStorageBase.'/src',
                $this->tempStorageBase.'/dst',
                DentraStagingToProductionMigrationService::MODE_PRODUCTION,
                true,
                null,
                ['dry_run' => true]
            ));
            $this->fail('Expected missing attachment RuntimeException.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('missing', strtolower($e->getMessage()));
        }

        // Write file with matching length so attachment passes, then test duplicate identity target ambiguity fails closed
        file_put_contents($this->tempStorageBase.'/src/private/tenants/1/encounters/1/missing_file.jpg', str_repeat('X', 100));
        try {
            $this->asProductionEnv(fn () => $service->executeWithOptions(
                $srcKeys,
                $dstKeys,
                'https://clinic.xoftwarex.com',
                $this->tempStorageBase.'/src',
                $this->tempStorageBase.'/dst',
                DentraStagingToProductionMigrationService::MODE_PRODUCTION,
                true,
                null,
                [
                    'dry_run' => true,
                    'identity_map' => [
                        'organizations' => ['stg-1' => 'prod-dup', 'stg-2' => 'prod-dup'],
                        'subjects' => [],
                    ],
                ]
            ));
            $this->fail('Expected ambiguous duplicate identity mapping exception.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('Ambiguous duplicate destination mapping', $e->getMessage());
        }

        // Simulate missing FK orphan row with FK checks disabled temporarily
        DB::statement('SET FOREIGN_KEY_CHECKS=0');
        $orphanVisitId = DB::table('patient_visits')->insertGetId([
            'tenant_id' => $t1->id,
            'branch_id' => $b1->id,
            'patient_id' => 99999999,
            'doctor_id' => $u1->id,
            'treating_doctor_id' => $u1->id,
            'status' => 'completed',
            'visit_type' => 'consultation',
            'started_at' => now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        DB::statement('SET FOREIGN_KEY_CHECKS=1');

        try {
            $this->asProductionEnv(fn () => $service->executeWithOptions(
                $srcKeys,
                $dstKeys,
                'https://clinic.xoftwarex.com',
                $this->tempStorageBase.'/src',
                $this->tempStorageBase.'/dst',
                DentraStagingToProductionMigrationService::MODE_PRODUCTION,
                true,
                null,
                ['dry_run' => true]
            ));
            $this->fail('Expected orphan FK RuntimeException.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('Relational integrity failure', $e->getMessage());
        } finally {
            DB::table('patient_visits')->where('id', $orphanVisitId)->delete();
        }

        // Interrupted migration simulation: corrupt consent HMAC temporarily -> fails closed mid-transaction -> retry after repair succeeds cleanly
        $goodConsentHmac = (string) DB::table('communication_consents')->where('patient_id', $p1->id)->value('contact_hmac');
        DB::table('communication_consents')->where('patient_id', $p1->id)->update(['contact_hmac' => str_repeat('a', 64)]);
        mkdir($this->tempStorageBase.'/dst/public/tenant_branding/1', 0775, true);
        file_put_contents($this->tempStorageBase.'/dst/public/tenant_branding/1/keep.png', 'KEEP_DEST');
        file_put_contents($this->tempStorageBase.'/src/public/tenant_branding/1/keep.png', 'NEW_SRC');

        try {
            $this->asProductionEnv(fn () => $service->executeWithOptions(
                $srcKeys,
                $dstKeys,
                'https://clinic.xoftwarex.com',
                $this->tempStorageBase.'/src',
                $this->tempStorageBase.'/dst',
                DentraStagingToProductionMigrationService::MODE_PRODUCTION,
                true
            ));
            $this->fail('Expected unresolvable consent HMAC failure.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('Unresolvable contact_hmac', $e->getMessage());
        }
        // Rolled back storage cleanly & restored original destination file
        $this->assertSame('KEEP_DEST', file_get_contents($this->tempStorageBase.'/dst/public/tenant_branding/1/keep.png'));

        // Repair & retry via CLI dry-run + apply cleanly
        DB::table('communication_consents')->where('patient_id', $p1->id)->update(['contact_hmac' => $goodConsentHmac]);
        $mapFile = $this->tempStorageBase.'/idmap.json';
        file_put_contents($mapFile, json_encode(['organizations' => ['stg-1' => 'prod-1'], 'subjects' => []], JSON_THROW_ON_ERROR));

        $envPairs = [];
        foreach (DentraStagingToProductionMigrationService::REQUIRED_KEYS as $id) {
            $envPairs["MIGRATION_SOURCE_{$id}"] = $srcKeys[$id];
            $envPairs["MIGRATION_DEST_{$id}"] = $dstKeys[$id];
        }
        foreach ($envPairs as $k => $v) {
            putenv("{$k}={$v}");
        }
        $prevEnv = $this->app['env'];
        $this->app['env'] = 'production';
        try {
            $dryExit = $this->artisan('dentra:migration:prepare-production', [
                '--authorize-production' => true,
                '--force' => true,
                '--dry-run' => true,
                '--strict-storage' => true,
                '--identity-map' => $mapFile,
                '--target-url' => 'https://clinic.xoftwarex.com',
                '--storage-source' => $this->tempStorageBase.'/src',
                '--storage-dest' => $this->tempStorageBase.'/dst',
            ])->run();
            $this->assertSame(0, $dryExit);
            $this->assertSame('stg-1', Tenant::findOrFail($t1->id)->xoftware_org_id);

            $applyRes = $service->executeWithOptions(
                $srcKeys,
                $dstKeys,
                'https://clinic.xoftwarex.com',
                $this->tempStorageBase.'/src',
                $this->tempStorageBase.'/dst',
                DentraStagingToProductionMigrationService::MODE_PRODUCTION,
                true,
                null,
                ['identity_map' => ['organizations' => ['stg-1' => 'prod-1'], 'subjects' => []], 'strict_orphan_storage' => true]
            );
            $this->assertSame('completed', $applyRes['status']);
            $this->assertSame('NEW_SRC', file_get_contents($this->tempStorageBase.'/dst/public/tenant_branding/1/keep.png'));
        } finally {
            $this->app['env'] = $prevEnv;
            foreach (array_keys($envPairs) as $k) {
                putenv($k);
            }
        }
    }

    private function createSyntheticPatient(int $tenantId, string $chart, string $email, string $phone, CryptoService $crypto): Patient
    {
        $p = new Patient([
            'tenant_id' => $tenantId,
            'chart_number' => $chart,
            'first_name' => 'Synthetic',
            'last_name' => $chart,
            'dob' => '1992-01-01',
            'gender' => 'female',
            'status' => 'active',
        ]);
        $p->email_ciphertext = $crypto->encryptEnvelope($email, 'PATIENT_EMAIL_ENC_KEY_V1');
        $p->email_lookup_hmac = $crypto->computeLookupHmac($email, 'PATIENT_EMAIL_LOOKUP_KEY_V1');
        $p->phone_ciphertext = $crypto->encryptEnvelope($phone, 'PATIENT_PHONE_ENC_KEY_V1');
        $p->phone_lookup_hmac = $crypto->computeLookupHmac($phone, 'PATIENT_PHONE_LOOKUP_KEY_V1');
        $p->save();

        return $p;
    }

    /**
     * @return array<string, string>
     */
    private function generateFreshKeySet(): array
    {
        $set = [];
        foreach (DentraStagingToProductionMigrationService::REQUIRED_KEYS as $id) {
            $set[$id] = 'base64:'.base64_encode(random_bytes(32));
        }

        return $set;
    }

    /**
     * @param  array<string, string>  $keys
     */
    private function applyKeySetToConfig(array $keys): void
    {
        config()->set('app.key', $keys['APP_KEY']);
        $rawAppKey = base64_decode(substr($keys['APP_KEY'], 7), true);
        $this->app->singleton('encrypter', fn () => new Encrypter($rawAppKey, 'AES-256-CBC'));

        foreach ($keys as $keyId => $value) {
            if ($keyId !== 'APP_KEY') {
                config()->set("crypto.keys.{$keyId}", $value);
            }
        }
    }

    /**
     * @template T
     *
     * @param  callable(): T  $callback
     * @return T
     */
    private function asProductionEnv(callable $callback): mixed
    {
        $prev = $this->app['env'];
        $this->app['env'] = 'production';
        try {
            return $callback();
        } finally {
            $this->app['env'] = $prev;
        }
    }

    private function removeTree(string $dir): void
    {
        if (! is_dir($dir)) {
            return;
        }
        $items = new \RecursiveIteratorIterator(
            new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS),
            \RecursiveIteratorIterator::CHILD_FIRST
        );
        foreach ($items as $item) {
            if ($item->isDir() && ! $item->isLink()) {
                @rmdir($item->getPathname());
            } else {
                @unlink($item->getPathname());
            }
        }
        @rmdir($dir);
    }
}
