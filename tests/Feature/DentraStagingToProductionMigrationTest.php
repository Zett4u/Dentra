<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Notification\Services\CredentialEncryptionService;
use App\Domains\Security\Services\DentraStagingToProductionMigrationService;
use App\Models\Branch;
use App\Models\ClinicalNote;
use App\Models\DataExport;
use App\Models\Patient;
use App\Models\PatientVisit;
use App\Models\PushSubscription;
use App\Models\SatellitePairingTrust;
use App\Models\Tenant;
use App\Models\TenantProviderConfig;
use App\Models\TenantProviderCredential;
use App\Models\User;
use App\Models\VisitAttachment;
use App\Models\WorkforceInvitation;
use App\Services\Crypto\CryptoService;
use Illuminate\Database\ConnectionInterface;
use Illuminate\Database\MySqlConnection;
use Illuminate\Encryption\Encrypter;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\ConfigurationUrlParser;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use RuntimeException;
use Tests\TestCase;

class DentraStagingToProductionMigrationTest extends TestCase
{
    use RefreshDatabase;

    private string $tempStorageBase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->tempStorageBase = sys_get_temp_dir().'/dentra_mig_test_'.Str::random(10);
        mkdir($this->tempStorageBase.'/src/private/tenants/1/encounters/1', 0775, true);
        mkdir($this->tempStorageBase.'/src/private/exports/tenant_1', 0775, true);
        mkdir($this->tempStorageBase.'/src/public/tenant_branding/1', 0775, true);
        mkdir($this->tempStorageBase.'/dst', 0775, true);
    }

    protected function tearDown(): void
    {
        $this->removeTree($this->tempStorageBase);
        parent::tearDown();
    }

    public function test_rekeys_all_eleven_keys_preserves_clinical_integrity_and_is_idempotent(): void
    {
        $srcKeys = $this->generateFreshKeySet();
        $dstKeys = $this->generateFreshKeySet();

        $this->applyKeySetToConfig($srcKeys);
        $crypto = app(CryptoService::class);
        $credService = app(CredentialEncryptionService::class);

        $tenant = Tenant::create([
            'name' => 'Dominguez Dental Aesthetic',
            'slug' => 'dominguez-dental-aesthetic',
            'xoftware_org_id' => 'b5b27bf3-4f10-4516-8127-145eb6056fb3',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'operations_mode' => 'solo_practice',
        ]);

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Main Branch',
            'slug' => 'main-branch',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $centralSubjectUuid = (string) Str::uuid();
        $doctor = new User([
            'first_name' => 'Dominguez',
            'last_name' => 'Doctor',
            'email' => 'doctor@dominguez.example',
            'phone' => '+639171112233',
            'password' => bcrypt('SecretPass123!'),
            'role' => 'doctor',
        ]);
        $doctor->auth_origin = 'central_sso';
        $doctor->save();

        $patient = new Patient([
            'tenant_id' => $tenant->id,
            'chart_number' => 'DDA-0001',
            'first_name' => 'Maria',
            'last_name' => 'Santos',
            'dob' => '1991-05-12',
            'gender' => 'female',
            'status' => 'active',
        ]);
        $patient->email_ciphertext = $crypto->encryptEnvelope('maria@example.test', 'PATIENT_EMAIL_ENC_KEY_V1');
        $patient->email_lookup_hmac = $crypto->computeLookupHmac('maria@example.test', 'PATIENT_EMAIL_LOOKUP_KEY_V1');
        $patient->phone_ciphertext = $crypto->encryptEnvelope('+639189998877', 'PATIENT_PHONE_ENC_KEY_V1');
        $patient->phone_lookup_hmac = $crypto->computeLookupHmac('+639189998877', 'PATIENT_PHONE_LOOKUP_KEY_V1');
        $patient->emergency_contact_phone_ciphertext = $crypto->encryptEnvelope('+639170000001', 'PATIENT_EMERGENCY_PHONE_ENC_KEY_V1');
        $patient->allergies_ciphertext = $crypto->encryptEnvelope('Penicillin allergy', 'CLINICAL_ENC_KEY_V1');
        $patient->medical_alerts_ciphertext = $crypto->encryptEnvelope('Hypertension stage 1', 'CLINICAL_ENC_KEY_V1');
        $patient->save();

        WorkforceInvitation::create([
            'uuid' => (string) Str::uuid(),
            'tenant_id' => $tenant->id,
            'invited_by_user_id' => $doctor->id,
            'first_name' => 'Clinic',
            'last_name' => 'Nurse',
            'role' => 'staff',
            'email_ciphertext' => $crypto->encryptEnvelope('nurse@dominguez.example', 'EMAIL_ENC_KEY_V1'),
            'email_lookup_hmac' => $crypto->computeLookupHmac('nurse@dominguez.example', 'EMAIL_LOOKUP_KEY_V1'),
            'email_masked' => 'n***@dominguez.example',
            'token_hash' => hash('sha256', 'invite-tok-1'),
            'status' => 'pending',
            'expires_at' => now()->addDays(5),
        ]);

        $visit = PatientVisit::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'patient_id' => $patient->id,
            'doctor_id' => $doctor->id,
            'treating_doctor_id' => $doctor->id,
            'status' => 'completed',
            'visit_type' => 'consultation',
            'started_at' => now(),
        ]);

        ClinicalNote::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'visit_id' => $visit->id,
            'patient_id' => $patient->id,
            'doctor_id' => $doctor->id,
            'subjective' => 'Toothache',
            'objective' => 'Caries #16',
            'assessment' => 'Irreversible pulpitis',
            'plan' => 'RCT',
            'is_locked' => true,
            'locked_at' => now(),
            'locked_by' => $doctor->id,
        ]);

        $attachmentRel = 'tenants/1/encounters/1/xray_test.jpg';
        $attachmentBytes = 'JPEG_BINARY_STUB_'.Str::random(32);
        file_put_contents($this->tempStorageBase.'/src/private/'.$attachmentRel, $attachmentBytes);
        $expectedAttachmentSha = hash('sha256', $attachmentBytes);
        VisitAttachment::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'visit_id' => $visit->id,
            'patient_id' => $patient->id,
            'uploaded_by_user_id' => $doctor->id,
            'attachment_type' => 'xray',
            'file_path' => $attachmentRel,
            'file_name' => 'xray_test.jpg',
            'file_size' => strlen($attachmentBytes),
            'mime_type' => 'image/jpeg',
            'scan_status' => VisitAttachment::SCAN_STATUS_CLEAN,
        ]);

        $logoRel = 'public/tenant_branding/1/logo.png';
        file_put_contents($this->tempStorageBase.'/src/'.$logoRel, 'PNG_LOGO_STUB');

        // Active encrypted export + already-expired null export
        $exportPlainJson = json_encode(['export_version' => '2.0', 'tenant_id' => $tenant->id, 'patient_count' => 1], JSON_THROW_ON_ERROR);
        $exportSrcEnvelope = $crypto->encryptEnvelope($exportPlainJson, 'CLINICAL_ENC_KEY_V1');
        $exportRel = 'exports/tenant_1/export_business_1.enc.json';
        file_put_contents($this->tempStorageBase.'/src/private/'.$exportRel, $exportSrcEnvelope);
        $activeExport = DataExport::create([
            'tenant_id' => $tenant->id,
            'requested_by_user_id' => $doctor->id,
            'status' => 'completed',
            'scope' => 'business',
            'archive_path' => $exportRel,
            'checksum' => hash('sha256', $exportSrcEnvelope),
            'file_size_bytes' => strlen($exportSrcEnvelope),
            'expires_at' => now()->addDays(2),
            'completed_at' => now(),
        ]);
        DataExport::create([
            'tenant_id' => $tenant->id,
            'requested_by_user_id' => $doctor->id,
            'status' => 'completed',
            'scope' => 'business',
            'archive_path' => null,
            'checksum' => hash('sha256', 'expired'),
            'file_size_bytes' => 512,
            'expires_at' => now()->subDays(10),
            'completed_at' => now()->subDays(17),
        ]);

        $providerConfig = TenantProviderConfig::create([
            'tenant_id' => $tenant->id,
            'channel' => 'sms',
            'driver' => 'semaphore',
            'mode' => 'byo',
            'priority' => 1,
            'provider_account_id' => 'acct-sms-1',
            'status' => 'active',
        ]);

        TenantProviderCredential::create([
            'provider_config_id' => $providerConfig->id,
            'credential_version' => 1,
            'encryption_algorithm' => 'AES-256-GCM',
            'key_purpose' => 'provider_credential',
            'key_version' => CredentialEncryptionService::DEFAULT_KEY_VERSION,
            'lifecycle' => 'active',
            'credentials_enc' => $credService->encrypt(['api_key' => 'secret-sms-key-123']),
        ]);

        $trust = new SatellitePairingTrust([
            'deployment_uuid' => (string) Str::uuid(),
            'deployment_name' => 'DENTRA V2 Staging',
            'environment' => 'staging',
            'satellite_public_key' => base64_encode(random_bytes(32)),
            'central_issuer' => 'https://staging.xoftwarex.com',
            'central_public_key' => base64_encode(random_bytes(32)),
            'central_signing_kid' => 'staging-kid',
            'pairing_status' => 'paired',
        ]);
        $trust->setPrivateKey(base64_encode(random_bytes(64)));
        $trust->save();

        PushSubscription::create([
            'tenant_id' => $tenant->id,
            'user_id' => $doctor->id,
            'branch_id' => $branch->id,
            'device_name' => 'Staging Phone',
            'endpoint' => 'https://fcm.googleapis.com/fcm/send/staging-sub-1',
            'public_key' => 'staging-p256dh-pub',
            'auth_token' => 'staging-auth-secret',
            'content_encoding' => 'aes128gcm',
            'status' => 'active',
            'last_seen_at' => now(),
        ]);

        DB::table('external_identities')->insert([
            'user_id' => $doctor->id,
            'issuer' => 'xoftware_x',
            'subject' => $centralSubjectUuid,
            'linked_at' => now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $service = app(DentraStagingToProductionMigrationService::class);
        $report = $this->asProductionEnv(fn () => $service->execute(
            $srcKeys,
            $dstKeys,
            'https://clinic.xoftwarex.com',
            $this->tempStorageBase.'/src',
            $this->tempStorageBase.'/dst',
            DentraStagingToProductionMigrationService::MODE_PRODUCTION,
            true
        ));

        $this->assertSame('completed', $report['status']);
        $this->assertFalse($report['idempotent_already_migrated']);
        $this->assertSame(1, $report['rekeyed']['users_email']);
        $this->assertSame(1, $report['rekeyed']['users_phone']);
        $this->assertSame(1, $report['rekeyed']['workforce_invitations_email']);
        $this->assertSame(1, $report['rekeyed']['patients_email']);
        $this->assertSame(1, $report['rekeyed']['patients_phone']);
        $this->assertSame(1, $report['rekeyed']['patients_emergency_phone']);
        $this->assertSame(1, $report['rekeyed']['patients_allergies']);
        $this->assertSame(1, $report['rekeyed']['patients_medical_alerts']);
        $this->assertSame(1, $report['rekeyed']['tenant_provider_credentials']);
        $this->assertSame(1, $report['rekeyed']['data_exports_reencrypted']);
        $this->assertSame(1, $report['sanitized']['satellite_pairing_trust_cleared']);
        $this->assertSame(1, $report['sanitized']['push_subscriptions_cleared']);
        $this->assertTrue($report['reconciliation']['count_parity_verified']);
        $this->assertSame(1, $report['reconciliation']['external_identities_preserved']);
        $this->assertSame(1, $report['storage']['visit_attachments']['verified']);
        $this->assertSame($expectedAttachmentSha, $report['storage']['visit_attachments']['items'][0]['sha256']);

        // Switch runtime config to destination keys and confirm Laravel models & export decrypt cleanly
        $this->applyKeySetToConfig($dstKeys);
        $dstCrypto = app(CryptoService::class);
        $dstCredService = app(CredentialEncryptionService::class);

        $reloadedDoctor = User::findByEmail('doctor@dominguez.example');
        $this->assertNotNull($reloadedDoctor);
        $this->assertSame((int) $doctor->id, (int) $reloadedDoctor->id);
        $this->assertSame('+639171112233', $reloadedDoctor->getPhoneNumber());

        $reloadedPatient = Patient::withoutGlobalScopes()->findOrFail($patient->id);
        $this->assertSame('maria@example.test', $reloadedPatient->email);
        $this->assertSame('+639189998877', $reloadedPatient->phone);
        $this->assertSame('Penicillin allergy', $dstCrypto->decryptEnvelope($reloadedPatient->allergies_ciphertext));
        $this->assertSame('Hypertension stage 1', $dstCrypto->decryptEnvelope($reloadedPatient->medical_alerts_ciphertext));

        $reloadedCred = TenantProviderCredential::firstOrFail();
        $this->assertSame(['api_key' => 'secret-sms-key-123'], $dstCredService->decryptCredential($reloadedCred));

        $reloadedExport = DataExport::withoutGlobalScopes()->findOrFail($activeExport->id);
        $destExportContents = (string) file_get_contents($this->tempStorageBase.'/dst/private/'.$exportRel);
        $this->assertSame(hash('sha256', $destExportContents), $reloadedExport->checksum);
        $this->assertSame($exportPlainJson, $dstCrypto->decryptEnvelope($destExportContents));
        $this->assertFileExists($this->tempStorageBase.'/dst/'.$logoRel);

        // Repeat execution must be idempotent without re-encrypting twice
        $report2 = $this->asProductionEnv(fn () => $service->execute(
            $srcKeys,
            $dstKeys,
            'https://clinic.xoftwarex.com',
            $this->tempStorageBase.'/src',
            $this->tempStorageBase.'/dst',
            DentraStagingToProductionMigrationService::MODE_PRODUCTION,
            true
        ));
        $this->assertSame('already_migrated_idempotent', $report2['status']);
        $this->assertTrue($report2['idempotent_already_migrated']);
    }

    public function test_fails_closed_when_source_equals_destination_key_or_target_is_staging(): void
    {
        $keys = $this->generateFreshKeySet();
        $service = app(DentraStagingToProductionMigrationService::class);

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('Independent key rotation is mandatory');
        $this->asProductionEnv(fn () => $service->execute(
            $keys,
            $keys,
            'https://clinic.xoftwarex.com',
            $this->tempStorageBase.'/src',
            $this->tempStorageBase.'/dst',
            DentraStagingToProductionMigrationService::MODE_PRODUCTION,
            true
        ));
    }

    public function test_fails_closed_and_rolls_back_db_and_files_on_decryption_error(): void
    {
        $srcKeys = $this->generateFreshKeySet();
        $wrongSrcKeys = $this->generateFreshKeySet();
        $dstKeys = $this->generateFreshKeySet();

        $this->applyKeySetToConfig($srcKeys);
        $crypto = app(CryptoService::class);

        $user = User::create([
            'first_name' => 'Admin',
            'last_name' => 'User',
            'email' => 'admin@dentra.example',
            'password' => bcrypt('SecretPass123!'),
            'role' => 'admin',
        ]);
        $originalCipher = $user->email_ciphertext;

        $service = app(DentraStagingToProductionMigrationService::class);

        try {
            $this->asProductionEnv(fn () => $service->execute(
                $wrongSrcKeys,
                $dstKeys,
                'https://clinic.xoftwarex.com',
                $this->tempStorageBase.'/src',
                $this->tempStorageBase.'/dst',
                DentraStagingToProductionMigrationService::MODE_PRODUCTION,
                true
            ));
            $this->fail('Expected RuntimeException on mismatched source keys.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('failed decryption', strtolower($e->getMessage()));
        }

        // Database must remain completely untouched with original source ciphertext
        $this->assertSame($originalCipher, User::findOrFail($user->id)->email_ciphertext);
    }

    public function test_rolls_back_overwritten_and_newly_created_storage_files_on_db_transaction_failure(): void
    {
        $srcKeys = $this->generateFreshKeySet();
        $dstKeys = $this->generateFreshKeySet();
        $this->applyKeySetToConfig($srcKeys);

        // Encrypt user email with wrong envelope 'kid' using real source key so applyStagedStorage runs before DB fails
        $rawEmailKey = base64_decode(substr($srcKeys['EMAIL_ENC_KEY_V1'], 7), true);
        $nonce = random_bytes(12);
        $tag = '';
        $ct = openssl_encrypt('rollback@dentra.example', 'aes-256-gcm', $rawEmailKey, OPENSSL_RAW_DATA, $nonce, $tag, '', 16);
        $wrongKidEnvelope = json_encode([
            'v' => 1,
            'alg' => 'AES-256-GCM',
            'kid' => 'UNEXPECTED_KID',
            'nonce' => base64_encode($nonce),
            'ct' => base64_encode($ct),
            'tag' => base64_encode($tag),
        ], JSON_THROW_ON_ERROR);

        $user = new User([
            'first_name' => 'Rollback',
            'last_name' => 'Target',
            'password' => bcrypt('SecretPass123!'),
            'role' => 'admin',
        ]);
        $user->email_ciphertext = $wrongKidEnvelope;
        $user->email_lookup_hmac = hash_hmac('sha256', 'rollback@dentra.example', base64_decode(substr($srcKeys['EMAIL_LOOKUP_KEY_V1'], 7), true));
        $user->save();

        // Pre-populate destination with an existing file to verify overwrite backup restoration + new file unlink
        mkdir($this->tempStorageBase.'/dst/public/tenant_branding/1', 0775, true);
        file_put_contents($this->tempStorageBase.'/dst/public/tenant_branding/1/logo.png', 'ORIGINAL_DEST_LOGO');
        file_put_contents($this->tempStorageBase.'/src/public/tenant_branding/1/logo.png', 'OVERWRITTEN_SRC_LOGO');
        file_put_contents($this->tempStorageBase.'/src/public/tenant_branding/1/new_badge.png', 'NEW_BADGE_BYTES');

        try {
            $this->asProductionEnv(fn () => app(DentraStagingToProductionMigrationService::class)->execute(
                $srcKeys,
                $dstKeys,
                'https://clinic.xoftwarex.com',
                $this->tempStorageBase.'/src',
                $this->tempStorageBase.'/dst',
                DentraStagingToProductionMigrationService::MODE_PRODUCTION,
                true
            ));
            $this->fail('Expected RuntimeException on unexpected envelope kid inside DB transaction.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString("Unexpected envelope kid 'UNEXPECTED_KID'", $e->getMessage());
        }

        // Verify overwritten file was restored to original contents, new file removed, and DB ciphertext preserved
        $this->assertSame('ORIGINAL_DEST_LOGO', file_get_contents($this->tempStorageBase.'/dst/public/tenant_branding/1/logo.png'));
        $this->assertFileDoesNotExist($this->tempStorageBase.'/dst/public/tenant_branding/1/new_badge.png');
        $this->assertSame($wrongKidEnvelope, User::findOrFail($user->id)->email_ciphertext);
    }

    public function test_cli_refuses_staging_environment_and_rejects_symlinks(): void
    {
        $previousEnv = app()->environment();
        app()->detectEnvironment(fn () => 'staging');
        try {
            $this->artisan('dentra:migration:prepare-production')
                ->assertExitCode(1);
        } finally {
            app()->detectEnvironment(fn () => $previousEnv);
        }

        // Symlink inside source storage must fail closed
        $srcKeys = $this->generateFreshKeySet();
        $dstKeys = $this->generateFreshKeySet();
        symlink('/etc/passwd', $this->tempStorageBase.'/src/private/escape_link');

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('Refusing symlink');
        $this->asProductionEnv(fn () => app(DentraStagingToProductionMigrationService::class)->execute(
            $srcKeys,
            $dstKeys,
            'https://clinic.xoftwarex.com',
            $this->tempStorageBase.'/src',
            $this->tempStorageBase.'/dst',
            DentraStagingToProductionMigrationService::MODE_PRODUCTION,
            true
        ));
    }

    public function test_rejects_missing_identical_and_overlapping_storage_paths_before_mutation(): void
    {
        $srcKeys = $this->generateFreshKeySet();
        $dstKeys = $this->generateFreshKeySet();
        $this->applyKeySetToConfig($srcKeys);
        $sentinelFile = $this->tempStorageBase.'/src/public/tenant_branding/1/logo.png';
        file_put_contents($sentinelFile, 'SOURCE_UNMODIFIED');

        $user = User::create([
            'first_name' => 'Safe',
            'last_name' => 'Guard',
            'email' => 'safeguard@dentra.example',
            'password' => bcrypt('SecretPass123!'),
            'role' => 'admin',
        ]);
        $originalCipher = $user->email_ciphertext;

        $service = app(DentraStagingToProductionMigrationService::class);

        // 1. Missing storage-dest fails in service
        try {
            $this->asProductionEnv(fn () => $service->execute(
                $srcKeys,
                $dstKeys,
                'https://clinic.xoftwarex.com',
                $this->tempStorageBase.'/src',
                null,
                DentraStagingToProductionMigrationService::MODE_PRODUCTION,
                true
            ));
            $this->fail('Expected missing storage_dest to fail closed.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('Missing required --storage-dest', $e->getMessage());
        }

        // 2. Identical storage-source and storage-dest fails
        try {
            $this->asProductionEnv(fn () => $service->execute(
                $srcKeys,
                $dstKeys,
                'https://clinic.xoftwarex.com',
                $this->tempStorageBase.'/src',
                $this->tempStorageBase.'/src',
                DentraStagingToProductionMigrationService::MODE_PRODUCTION,
                true
            ));
            $this->fail('Expected identical paths to fail closed.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('must be distinct from source', $e->getMessage());
        }

        // 3a. Dest inside source fails without creating dir
        $nestedDest = $this->tempStorageBase.'/src/private/nested_dst';
        try {
            $this->asProductionEnv(fn () => $service->execute(
                $srcKeys,
                $dstKeys,
                'https://clinic.xoftwarex.com',
                $this->tempStorageBase.'/src',
                $nestedDest,
                DentraStagingToProductionMigrationService::MODE_PRODUCTION,
                true
            ));
            $this->fail('Expected dest-inside-source overlap to fail closed.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('Overlapping storage paths', $e->getMessage());
            $this->assertDirectoryDoesNotExist($nestedDest);
        }

        // 3b. Source inside dest fails
        try {
            $this->asProductionEnv(fn () => $service->execute(
                $srcKeys,
                $dstKeys,
                'https://clinic.xoftwarex.com',
                $this->tempStorageBase.'/src',
                $this->tempStorageBase,
                DentraStagingToProductionMigrationService::MODE_PRODUCTION,
                true
            ));
            $this->fail('Expected source-inside-dest overlap to fail closed.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('Overlapping storage paths', $e->getMessage());
        }

        // 4. CLI without --storage-dest fails closed in APP_ENV=production
        $this->withMigrationEnv($srcKeys, $dstKeys, function () {
            $this->asProductionEnv(function () {
                $this->artisan('dentra:migration:prepare-production', [
                    '--storage-source' => $this->tempStorageBase.'/src',
                    '--target-url' => 'https://clinic.xoftwarex.com',
                    '--authorize-production' => true,
                    '--force' => true,
                ])
                    ->expectsOutputToContain('Missing required --storage-dest')
                    ->assertExitCode(1);
            });
        });

        // Source file and DB record must remain untouched
        $this->assertSame('SOURCE_UNMODIFIED', file_get_contents($sentinelFile));
        $this->assertSame($originalCipher, User::findOrFail($user->id)->email_ciphertext);
    }

    public function test_rejects_missing_invalid_and_runtime_fallback_destination_keys_before_mutation(): void
    {
        $srcKeys = $this->generateFreshKeySet();
        $dstKeys = $this->generateFreshKeySet();
        $this->applyKeySetToConfig($srcKeys);

        $user = User::create([
            'first_name' => 'Key',
            'last_name' => 'Guard',
            'email' => 'keyguard@dentra.example',
            'password' => bcrypt('SecretPass123!'),
            'role' => 'admin',
        ]);
        $originalCipher = $user->email_ciphertext;
        $sentinelFile = $this->tempStorageBase.'/src/public/tenant_branding/1/logo.png';
        file_put_contents($sentinelFile, 'KEY_TEST_UNTOUCHED');

        $service = app(DentraStagingToProductionMigrationService::class);

        // Missing destination key in service
        $missingDst = $dstKeys;
        unset($missingDst['CLINICAL_ENC_KEY_V1']);
        try {
            $this->asProductionEnv(fn () => $service->execute(
                $srcKeys,
                $missingDst,
                'https://clinic.xoftwarex.com',
                $this->tempStorageBase.'/src',
                $this->tempStorageBase.'/dst',
                DentraStagingToProductionMigrationService::MODE_PRODUCTION,
                true
            ));
            $this->fail('Expected missing destination key to fail.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString("Missing destination cryptographic key 'CLINICAL_ENC_KEY_V1'", $e->getMessage());
        }

        // Invalid short destination key (never leak raw key material)
        $badDst = $dstKeys;
        $shortRaw = 'TOO_SHORT_RAW_SECRET';
        $badDst['EMAIL_ENC_KEY_V1'] = 'base64:'.base64_encode($shortRaw);
        try {
            $this->asProductionEnv(fn () => $service->execute(
                $srcKeys,
                $badDst,
                'https://clinic.xoftwarex.com',
                $this->tempStorageBase.'/src',
                $this->tempStorageBase.'/dst',
                DentraStagingToProductionMigrationService::MODE_PRODUCTION,
                true
            ));
            $this->fail('Expected short destination key to fail.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('must be exactly 32 bytes', $e->getMessage());
            $this->assertStringNotContainsString($shortRaw, $e->getMessage());
        }

        // CLI rejects runtime-key fallback even when runtime APP_KEY and crypto.keys.* are populated
        $partialDst = $dstKeys;
        unset($partialDst['EMAIL_ENC_KEY_V1']);
        $this->withMigrationEnv($srcKeys, $partialDst, function () {
            $this->asProductionEnv(function () {
                $this->artisan('dentra:migration:prepare-production', [
                    '--storage-source' => $this->tempStorageBase.'/src',
                    '--storage-dest' => $this->tempStorageBase.'/dst',
                    '--target-url' => 'https://clinic.xoftwarex.com',
                    '--authorize-production' => true,
                    '--force' => true,
                ])
                    ->expectsOutputToContain('Runtime key fallback is prohibited')
                    ->assertExitCode(1);
            });
        });

        $this->assertSame('KEY_TEST_UNTOUCHED', file_get_contents($sentinelFile));
        $this->assertSame($originalCipher, User::findOrFail($user->id)->email_ciphertext);
    }

    public function test_rejects_unexpected_connected_database_identity_mismatch_and_wrong_db(): void
    {
        $srcKeys = $this->generateFreshKeySet();
        $dstKeys = $this->generateFreshKeySet();
        $this->applyKeySetToConfig($srcKeys);
        config()->set('mail.default', 'log');
        config()->set('notifications.web_push.enabled', false);
        $origXwx = config('services.xoftware_x.enabled');
        config()->set('services.xoftware_x.enabled', false);

        try {
            $user = User::create([
                'first_name' => 'Db',
                'last_name' => 'Guard',
                'email' => 'dbguard@dentra.example',
                'password' => bcrypt('SecretPass123!'),
                'role' => 'admin',
            ]);
            $originalCipher = $user->email_ciphertext;
            $service = app(DentraStagingToProductionMigrationService::class);

            // 1. Expected DB mismatch against live SELECT DATABASE()
            try {
                $service->execute(
                    $srcKeys,
                    $dstKeys,
                    'https://rehearsal.dentra.internal',
                    $this->tempStorageBase.'/src',
                    $this->tempStorageBase.'/dst',
                    DentraStagingToProductionMigrationService::MODE_REHEARSAL,
                    false,
                    'dentra_prod_rehearsal'
                );
                $this->fail('Expected live SELECT DATABASE() mismatch to fail.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('does not match expected database', $e->getMessage());
            }

            // 2. Config DB spoofed to another DB while connected PDO is clinic_v2_phpunit_test
            $originalConfiguredDb = config('database.connections.mysql.database');
            config()->set('database.connections.mysql.database', 'dentra_prod');
            try {
                $service->execute(
                    $srcKeys,
                    $dstKeys,
                    'https://rehearsal.dentra.internal',
                    $this->tempStorageBase.'/src',
                    $this->tempStorageBase.'/dst',
                    DentraStagingToProductionMigrationService::MODE_REHEARSAL,
                    false
                );
                $this->fail('Expected configured vs actual connected DB mismatch to fail.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('does not match configured database', $e->getMessage());
            } finally {
                config()->set('database.connections.mysql.database', $originalConfiguredDb);
            }

            // 3. Reconnecting to unexpected local test DB (clinic_v2_testing) fails in BOTH production & rehearsal modes
            $origHost = config('database.connections.mysql.host');
            config()->set('database.connections.other_test', array_merge(config('database.connections.mysql'), [
                'host' => $origHost,
                'database' => 'clinic_v2_testing',
            ]));
            $origDefault = config('database.default');
            config()->set('database.default', 'other_test');
            DB::purge('other_test');
            try {
                $this->asProductionEnv(fn () => $service->execute(
                    $srcKeys,
                    $dstKeys,
                    'https://clinic.xoftwarex.com',
                    $this->tempStorageBase.'/src',
                    $this->tempStorageBase.'/dst',
                    DentraStagingToProductionMigrationService::MODE_PRODUCTION,
                    true
                ));
                $this->fail('Expected unexpected connected DB clinic_v2_testing to fail in production mode.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString("outside disposable 'clinic_v2_phpunit_test'", $e->getMessage());
            }

            try {
                $service->execute(
                    $srcKeys,
                    $dstKeys,
                    'https://rehearsal.dentra.internal',
                    $this->tempStorageBase.'/src',
                    $this->tempStorageBase.'/dst',
                    DentraStagingToProductionMigrationService::MODE_REHEARSAL,
                    false
                );
                $this->fail('Expected unexpected connected DB clinic_v2_testing to fail in rehearsal mode.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString("refuses connected database 'clinic_v2_testing'", $e->getMessage());
            } finally {
                config()->set('database.default', $origDefault);
                DB::purge('other_test');
            }

            $this->assertSame($originalCipher, User::findOrFail($user->id)->email_ciphertext);
        } finally {
            config()->set('services.xoftware_x.enabled', $origXwx);
        }
    }

    public function test_enforces_strict_production_environment_force_url_and_mode_separation(): void
    {
        $srcKeys = $this->generateFreshKeySet();
        $dstKeys = $this->generateFreshKeySet();
        $this->applyKeySetToConfig($srcKeys);
        $user = User::create([
            'first_name' => 'Mode',
            'last_name' => 'Guard',
            'email' => 'modeguard@dentra.example',
            'password' => bcrypt('SecretPass123!'),
            'role' => 'admin',
        ]);
        $originalCipher = $user->email_ciphertext;
        $service = app(DentraStagingToProductionMigrationService::class);

        // 1a. Production mode rejects local, testing, and staging APP_ENV before any mutation
        $previousEnv = app()->environment();
        foreach (['local', 'testing', 'staging'] as $nonProdEnv) {
            app()->detectEnvironment(fn () => $nonProdEnv);
            try {
                $service->execute(
                    $srcKeys,
                    $dstKeys,
                    'https://clinic.xoftwarex.com',
                    $this->tempStorageBase.'/src',
                    $this->tempStorageBase.'/dst',
                    DentraStagingToProductionMigrationService::MODE_PRODUCTION,
                    true
                );
                $this->fail("Expected MODE_PRODUCTION in '{$nonProdEnv}' to fail closed.");
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('requires APP_ENV=production', $e->getMessage());
            } finally {
                app()->detectEnvironment(fn () => $previousEnv);
            }

            $expectedCliError = $nonProdEnv === 'staging'
                ? 'Refusing to run production migration tooling inside staging environment.'
                : 'requires APP_ENV=production';

            $this->withMigrationEnv($srcKeys, $dstKeys, function () use ($nonProdEnv, $previousEnv, $expectedCliError) {
                app()->detectEnvironment(fn () => $nonProdEnv);
                try {
                    $this->artisan('dentra:migration:prepare-production', [
                        '--storage-source' => $this->tempStorageBase.'/src',
                        '--storage-dest' => $this->tempStorageBase.'/dst',
                        '--target-url' => 'https://clinic.xoftwarex.com',
                        '--authorize-production' => true,
                        '--force' => true,
                    ])
                        ->expectsOutputToContain($expectedCliError)
                        ->assertExitCode(1);
                } finally {
                    app()->detectEnvironment(fn () => $previousEnv);
                }
            });
        }

        // 1b. Production mode in APP_ENV=production requires explicit --force and explicit --target-url (no APP_URL fallback)
        $this->withMigrationEnv($srcKeys, $dstKeys, function () {
            $this->asProductionEnv(function () {
                $this->artisan('dentra:migration:prepare-production', [
                    '--storage-source' => $this->tempStorageBase.'/src',
                    '--storage-dest' => $this->tempStorageBase.'/dst',
                    '--target-url' => 'https://clinic.xoftwarex.com',
                    '--authorize-production' => true,
                ])
                    ->expectsOutputToContain('Pass --force to execute migration command in APP_ENV=production.')
                    ->assertExitCode(1);

                config()->set('app.url', 'https://clinic.xoftwarex.com');
                $this->artisan('dentra:migration:prepare-production', [
                    '--storage-source' => $this->tempStorageBase.'/src',
                    '--storage-dest' => $this->tempStorageBase.'/dst',
                    '--authorize-production' => true,
                    '--force' => true,
                ])
                    ->expectsOutputToContain('Silent APP_URL fallback is prohibited')
                    ->assertExitCode(1);
            });
        });

        // 2. Production mode requires explicit authorization
        try {
            $this->asProductionEnv(fn () => $service->execute(
                $srcKeys,
                $dstKeys,
                'https://clinic.xoftwarex.com',
                $this->tempStorageBase.'/src',
                $this->tempStorageBase.'/dst',
                DentraStagingToProductionMigrationService::MODE_PRODUCTION,
                false
            ));
            $this->fail('Expected unauthorized production mode to fail.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('requires explicit authorization', $e->getMessage());
        }

        // 3. Production mode cannot use rehearsal target host
        try {
            $this->asProductionEnv(fn () => $service->execute(
                $srcKeys,
                $dstKeys,
                'https://rehearsal.dentra.internal',
                $this->tempStorageBase.'/src',
                $this->tempStorageBase.'/dst',
                DentraStagingToProductionMigrationService::MODE_PRODUCTION,
                true
            ));
            $this->fail('Expected production mode with rehearsal URL to fail.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('refuses non-production target host', $e->getMessage());
        }

        // 4. Rehearsal mode cannot target clinic.xoftwarex.com or combine with --authorize-production
        try {
            $service->execute(
                $srcKeys,
                $dstKeys,
                'https://clinic.xoftwarex.com',
                $this->tempStorageBase.'/src',
                $this->tempStorageBase.'/dst',
                DentraStagingToProductionMigrationService::MODE_REHEARSAL,
                false
            );
            $this->fail('Expected rehearsal mode with clinic.xoftwarex.com to fail.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('Rehearsal mode refuses production or external target host', $e->getMessage());
        }

        $this->withMigrationEnv($srcKeys, $dstKeys, function () {
            $this->artisan('dentra:migration:prepare-production', [
                '--storage-source' => $this->tempStorageBase.'/src',
                '--storage-dest' => $this->tempStorageBase.'/dst',
                '--target-url' => 'https://rehearsal.dentra.internal',
                '--rehearsal' => true,
                '--authorize-production' => true,
            ])
                ->expectsOutputToContain('Specify exactly one mode')
                ->assertExitCode(1);
        });

        // 5. Rehearsal separately rejects SMTP, WEB_PUSH_ENABLED=true, phpunit default XOFTWARE_INTEGRATION_ENABLED=true, missing/wrong config
        $origMail = config('mail.default');
        $origPush = config('notifications.web_push.enabled');
        $origXwx = config('services.xoftware_x.enabled');
        $origWrongXwx = config('services.xoftware.enabled');
        try {
            // Default from phpunit.xml has XOFTWARE_INTEGRATION_ENABLED=true -> must fail rehearsal even when services.xoftware.enabled is false
            config()->set('mail.default', 'log');
            config()->set('notifications.web_push.enabled', false);
            config()->set('services.xoftware.enabled', false);
            try {
                $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                $this->fail('Expected phpunit.xml default XOFTWARE_INTEGRATION_ENABLED=true to fail rehearsal.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('XOFTWARE_INTEGRATION_ENABLED=false', $e->getMessage());
            }

            config()->set('services.xoftware_x.enabled', null);
            try {
                $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                $this->fail('Expected missing/null services.xoftware_x.enabled to fail closed in rehearsal.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('XOFTWARE_INTEGRATION_ENABLED=false', $e->getMessage());
            }

            config()->set('mail.default', 'smtp');
            config()->set('notifications.web_push.enabled', false);
            config()->set('services.xoftware_x.enabled', false);
            try {
                $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                $this->fail('Expected SMTP to fail in rehearsal.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('outbound mail suppressed', $e->getMessage());
            }

            config()->set('mail.default', 'log');
            config()->set('notifications.web_push.enabled', true);
            try {
                $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                $this->fail('Expected WEB_PUSH_ENABLED=true to fail in rehearsal.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('WEB_PUSH_ENABLED=false', $e->getMessage());
            }

            config()->set('notifications.web_push.enabled', false);
            config()->set('services.xoftware_x.enabled', true);
            try {
                $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                $this->fail('Expected XOFTWARE_INTEGRATION_ENABLED=true to fail in rehearsal.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('XOFTWARE_INTEGRATION_ENABLED=false', $e->getMessage());
            }
        } finally {
            config()->set('mail.default', $origMail);
            config()->set('notifications.web_push.enabled', $origPush);
            config()->set('services.xoftware_x.enabled', $origXwx);
            config()->set('services.xoftware.enabled', $origWrongXwx);
        }

        $this->assertSame($originalCipher, User::findOrFail($user->id)->email_ciphertext);
    }

    public function test_enforces_queue_and_redis_prefix_isolation_during_rehearsal(): void
    {
        $srcKeys = $this->generateFreshKeySet();
        $dstKeys = $this->generateFreshKeySet();
        $this->applyKeySetToConfig($srcKeys);
        config()->set('mail.default', 'log');
        config()->set('notifications.web_push.enabled', false);

        $service = app(DentraStagingToProductionMigrationService::class);

        $origXwx = config('services.xoftware_x.enabled');
        $origQueue = config('queue.default');
        $origCache = config('cache.default');
        $origCachePrefix = config('cache.prefix');
        $origSession = config('session.driver');
        $origSessionCookie = config('session.cookie');
        $origNotifQueue = config('notifications.queue_connection');
        $origRedisPrefix = config('database.redis.options.prefix');
        $origRedisQueue = config('queue.connections.redis.queue');
        $origRedisDefault = config('database.redis.default');
        $origRedisCache = config('database.redis.cache');
        $origDbQueueConn = config('queue.connections.database.connection');

        try {
            config()->set('services.xoftware_x.enabled', false);

            // 1. Rejects external SQS queue driver on queue.default AND on notifications.queue_connection
            config()->set('queue.default', 'sqs');
            try {
                $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                $this->fail('Expected sqs queue driver to fail in rehearsal.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString("external queue driver 'sqs'", $e->getMessage());
            }

            config()->set('queue.default', 'sync');
            config()->set('notifications.queue_connection', 'sqs');
            try {
                $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                $this->fail('Expected notifications.queue_connection=sqs to fail when queue.default=sync.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('notifications.queue_connection', $e->getMessage());
            }
            config()->set('notifications.queue_connection', 'sync');

            // 2. Rejects database queue pointing at external connection
            config()->set('queue.default', 'database');
            config()->set('queue.connections.database.connection', 'external_prod');
            try {
                $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                $this->fail('Expected cross-DB queue connection to fail.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('must not point outside the verified rehearsal database', $e->getMessage());
            } finally {
                config()->set('queue.connections.database.connection', $origDbQueueConn);
            }

            // 3. Rejects Redis prefix referencing production even with test/rehearsal token, AND rejects production Redis host
            config()->set('queue.default', 'redis');
            config()->set('notifications.queue_connection', 'redis');
            config()->set('database.redis.options.prefix', 'dentra_rehearsal_dentra_prod_');
            config()->set('queue.connections.redis.queue', 'dentra_rehearsal_default');
            try {
                $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                $this->fail('Expected prefix combining rehearsal + dentra_prod to fail in rehearsal.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('dedicated isolated REDIS_PREFIX', $e->getMessage());
            }

            config()->set('database.redis.options.prefix', 'dentra_rehearsal_');
            config()->set('database.redis.default.host', 'redis');
            try {
                $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                $this->fail('Expected ambiguous production compose Redis host to fail in rehearsal.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('non-isolated Redis endpoint', $e->getMessage());
            }
            config()->set('database.redis.default', $origRedisDefault);

            // 4. Rejects Redis cache without isolated CACHE_PREFIX and Redis session without isolated SESSION_COOKIE
            config()->set('cache.default', 'redis');
            config()->set('cache.prefix', 'dentra-cache-');
            try {
                $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                $this->fail('Expected default non-isolated CACHE_PREFIX with Redis cache to fail.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('isolated CACHE_PREFIX', $e->getMessage());
            }
            config()->set('cache.prefix', 'dentra_rehearsal_cache_');

            config()->set('session.driver', 'redis');
            config()->set('session.cookie', 'dentra_session');
            try {
                $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                $this->fail('Expected non-isolated SESSION_COOKIE with Redis session to fail.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('isolated SESSION_COOKIE', $e->getMessage());
            }
            config()->set('session.cookie', 'dentra_rehearsal_session');

            // 5. Accepts Redis when prefix, queue, cache prefix, session cookie, and endpoints are all isolated
            User::create([
                'first_name' => 'Redis',
                'last_name' => 'Isolated',
                'email' => 'redissafe@dentra.example',
                'password' => bcrypt('SecretPass123!'),
                'role' => 'admin',
            ]);
            config()->set('database.redis.default.host', '127.0.0.1');
            config()->set('database.redis.cache.host', '127.0.0.1');
            $result = $service->execute(
                $srcKeys,
                $dstKeys,
                'https://rehearsal.dentra.internal',
                $this->tempStorageBase.'/src',
                $this->tempStorageBase.'/dst',
                DentraStagingToProductionMigrationService::MODE_REHEARSAL,
                false
            );
            $this->assertSame('completed', $result['status']);
            $this->assertSame('rehearsal', $result['mode']);
        } finally {
            config()->set('services.xoftware_x.enabled', $origXwx);
            config()->set('queue.default', $origQueue);
            config()->set('cache.default', $origCache);
            config()->set('cache.prefix', $origCachePrefix);
            config()->set('session.driver', $origSession);
            config()->set('session.cookie', $origSessionCookie);
            config()->set('notifications.queue_connection', $origNotifQueue);
            config()->set('database.redis.options.prefix', $origRedisPrefix);
            config()->set('queue.connections.redis.queue', $origRedisQueue);
            config()->set('database.redis.default', $origRedisDefault);
            config()->set('database.redis.cache', $origRedisCache);
        }
    }

    public function test_revalidates_database_identity_inside_transaction_before_commit_and_rolls_back(): void
    {
        $srcKeys = $this->generateFreshKeySet();
        $dstKeys = $this->generateFreshKeySet();
        $this->applyKeySetToConfig($srcKeys);
        $origXwx = config('services.xoftware_x.enabled');
        config()->set('mail.default', 'log');
        config()->set('notifications.web_push.enabled', false);
        config()->set('services.xoftware_x.enabled', false);

        try {

            $user = User::create([
                'first_name' => 'Reval',
                'last_name' => 'Guard',
                'email' => 'reval@dentra.example',
                'password' => bcrypt('SecretPass123!'),
                'role' => 'admin',
            ]);
            $originalCipher = $user->email_ciphertext;

            mkdir($this->tempStorageBase.'/dst/public/tenant_branding/1', 0775, true);
            file_put_contents($this->tempStorageBase.'/dst/public/tenant_branding/1/logo.png', 'ORIG_DEST');
            file_put_contents($this->tempStorageBase.'/src/public/tenant_branding/1/logo.png', 'NEW_SRC');

            // Subclass triggers mismatch specifically on the 3rd SELECT DATABASE() check (pre-commit revalidation)
            $revalidationFailingService = new class extends DentraStagingToProductionMigrationService
            {
                private int $calls = 0;

                protected function resolveConnectedDatabaseName(ConnectionInterface $connection): string
                {
                    $this->calls++;
                    if ($this->calls >= 3) {
                        return 'dentra_prod';
                    }

                    return parent::resolveConnectedDatabaseName($connection);
                }
            };

            try {
                $revalidationFailingService->execute(
                    $srcKeys,
                    $dstKeys,
                    'https://rehearsal.dentra.internal',
                    $this->tempStorageBase.'/src',
                    $this->tempStorageBase.'/dst',
                    DentraStagingToProductionMigrationService::MODE_REHEARSAL,
                    false
                );
                $this->fail('Expected mid-transaction pre-commit DB revalidation to fail.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('does not match configured database', $e->getMessage());
            }

            // Both DB ciphertext AND overwritten storage file must roll back cleanly
            $this->assertSame($originalCipher, User::findOrFail($user->id)->email_ciphertext);
            $this->assertSame('ORIG_DEST', file_get_contents($this->tempStorageBase.'/dst/public/tenant_branding/1/logo.png'));
        } finally {
            config()->set('services.xoftware_x.enabled', $origXwx);
        }
    }

    public function test_enforces_manifest_directory_and_file_permissions_and_direct_cli_production_success(): void
    {
        $srcKeys = $this->generateFreshKeySet();
        $dstKeys = $this->generateFreshKeySet();
        $this->applyKeySetToConfig($srcKeys);

        $user = User::create([
            'first_name' => 'CliProd',
            'last_name' => 'User',
            'email' => 'cliprod@dentra.example',
            'password' => bcrypt('SecretPass123!'),
            'role' => 'admin',
        ]);
        $originalCipher = $user->email_ciphertext;

        // 1. Permissive existing manifest output dir (0755) fails cleanly with exit code 1 (does NOT weaken dir perms)
        $looseDir = $this->tempStorageBase.'/loose_dir';
        mkdir($looseDir, 0755, true);
        chmod($looseDir, 0755);
        $looseManifest = $looseDir.'/manifest.json';

        $this->withMigrationEnv($srcKeys, $dstKeys, function () use ($looseManifest) {
            $this->asProductionEnv(function () use ($looseManifest) {
                $this->artisan('dentra:migration:prepare-production', [
                    '--storage-source' => $this->tempStorageBase.'/src',
                    '--storage-dest' => $this->tempStorageBase.'/dst_strict',
                    '--manifest-out' => $looseManifest,
                    '--target-url' => 'https://clinic.xoftwarex.com',
                    '--expected-db' => 'clinic_v2_phpunit_test',
                    '--authorize-production' => true,
                    '--force' => true,
                ])
                    ->expectsOutputToContain('must restrict group/world permissions')
                    ->assertExitCode(1);
            });
        });

        $this->assertFileDoesNotExist($looseManifest);
        $this->assertDirectoryDoesNotExist($this->tempStorageBase.'/dst_strict');
        $this->assertSame($originalCipher, User::findOrFail($user->id)->email_ciphertext);

        // 2. Valid strict 0700 / 0600 direct CLI production run succeeds
        $strictDir = $this->tempStorageBase.'/strict_manifest_dir';
        $strictManifest = $strictDir.'/manifest.json';

        $this->withMigrationEnv($srcKeys, $dstKeys, function () use ($strictManifest) {
            $this->asProductionEnv(function () use ($strictManifest) {
                $this->artisan('dentra:migration:prepare-production', [
                    '--storage-source' => $this->tempStorageBase.'/src',
                    '--storage-dest' => $this->tempStorageBase.'/dst_prod_cli',
                    '--manifest-out' => $strictManifest,
                    '--target-url' => 'https://clinic.xoftwarex.com',
                    '--expected-db' => 'clinic_v2_phpunit_test',
                    '--authorize-production' => true,
                    '--force' => true,
                ])->assertExitCode(0);
            });
        });

        $this->assertSame('0700', substr(sprintf('%o', fileperms($strictDir)), -4));
        $this->assertSame('0600', substr(sprintf('%o', fileperms($strictManifest)), -4));
        $manifest = json_decode((string) file_get_contents($strictManifest), true, 512, JSON_THROW_ON_ERROR);
        $this->assertSame('completed', $manifest['status']);
        $this->assertSame('production', $manifest['mode']);
        $this->assertSame('clinic_v2_phpunit_test', $manifest['connected_database']);
        $this->assertNotSame($originalCipher, User::findOrFail($user->id)->email_ciphertext);
    }

    public function test_isolated_rehearsal_mode_succeeds_with_explicit_safe_inputs(): void
    {
        $srcKeys = $this->generateFreshKeySet();
        $dstKeys = $this->generateFreshKeySet();
        $this->applyKeySetToConfig($srcKeys);
        $origXwx = config('services.xoftware_x.enabled');
        config()->set('mail.default', 'log');
        config()->set('notifications.web_push.enabled', false);
        config()->set('services.xoftware_x.enabled', false);

        try {
            $user = User::create([
                'first_name' => 'Rehearsal',
                'last_name' => 'User',
                'email' => 'rehearsal@dentra.example',
                'password' => bcrypt('SecretPass123!'),
                'role' => 'admin',
            ]);
            file_put_contents($this->tempStorageBase.'/src/public/tenant_branding/1/logo.png', 'REHEARSAL_LOGO');

            $manifestPath = $this->tempStorageBase.'/rehearsal_out/manifest.json';

            $this->withMigrationEnv($srcKeys, $dstKeys, function () use ($manifestPath) {
                $this->artisan('dentra:migration:prepare-production', [
                    '--storage-source' => $this->tempStorageBase.'/src',
                    '--storage-dest' => $this->tempStorageBase.'/dst',
                    '--manifest-out' => $manifestPath,
                    '--target-url' => 'https://rehearsal.dentra.internal',
                    '--expected-db' => 'clinic_v2_phpunit_test',
                    '--rehearsal' => true,
                ])->assertExitCode(0);
            });

            $this->assertDirectoryExists($this->tempStorageBase.'/rehearsal_out');
            $this->assertSame('0700', substr(sprintf('%o', fileperms($this->tempStorageBase.'/rehearsal_out')), -4));
            $this->assertFileExists($manifestPath);
            $this->assertSame('0600', substr(sprintf('%o', fileperms($manifestPath)), -4));
            $manifest = json_decode((string) file_get_contents($manifestPath), true, 512, JSON_THROW_ON_ERROR);
            $this->assertSame('completed', $manifest['status']);
            $this->assertSame('rehearsal', $manifest['mode']);
            $this->assertSame('clinic_v2_phpunit_test', $manifest['connected_database']);
            $this->assertSame(1, $manifest['rekeyed']['users_email']);
            $this->assertFileExists($this->tempStorageBase.'/dst/public/tenant_branding/1/logo.png');

            // Confirm source remained unmodified & dest keys decrypt re-keyed user cleanly
            $this->assertSame('REHEARSAL_LOGO', file_get_contents($this->tempStorageBase.'/src/public/tenant_branding/1/logo.png'));
            $this->applyKeySetToConfig($dstKeys);
            $this->assertNotNull(User::findByEmail('rehearsal@dentra.example'));
            $this->assertSame((int) $user->id, (int) User::findByEmail('rehearsal@dentra.example')->id);
        } finally {
            config()->set('services.xoftware_x.enabled', $origXwx);
        }
    }

    public function test_rejects_unsafe_manifest_ancestors_symlinks_and_owner_mismatch_cleanly(): void
    {
        $srcKeys = $this->generateFreshKeySet();
        $dstKeys = $this->generateFreshKeySet();
        $this->applyKeySetToConfig($srcKeys);
        $origXwx = config('services.xoftware_x.enabled');
        config()->set('mail.default', 'log');
        config()->set('notifications.web_push.enabled', false);
        config()->set('services.xoftware_x.enabled', false);

        try {
            // 1. Symlinked existing ancestor with missing child dir must fail before creating child
            $realTarget = $this->tempStorageBase.'/real_manifest_target';
            mkdir($realTarget, 0700, true);
            $symParent = $this->tempStorageBase.'/sym_ancestor';
            symlink($realTarget, $symParent);

            $this->withMigrationEnv($srcKeys, $dstKeys, function () use ($symParent) {
                $this->artisan('dentra:migration:prepare-production', [
                    '--storage-source' => $this->tempStorageBase.'/src',
                    '--storage-dest' => $this->tempStorageBase.'/dst_sym',
                    '--manifest-out' => $symParent.'/missing_child/manifest.json',
                    '--target-url' => 'https://rehearsal.dentra.internal',
                    '--expected-db' => 'clinic_v2_phpunit_test',
                    '--rehearsal' => true,
                ])
                    ->expectsOutputToContain('Refusing symlink component in manifest path')
                    ->assertExitCode(1);
            });
            $this->assertDirectoryDoesNotExist($realTarget.'/missing_child');

            // 2. Group/world-writable non-sticky existing ancestor with missing child dir must fail
            $writableAncestor = $this->tempStorageBase.'/writable_ancestor';
            mkdir($writableAncestor, 0775, true);
            chmod($writableAncestor, 0775);

            $this->withMigrationEnv($srcKeys, $dstKeys, function () use ($writableAncestor) {
                $this->artisan('dentra:migration:prepare-production', [
                    '--storage-source' => $this->tempStorageBase.'/src',
                    '--storage-dest' => $this->tempStorageBase.'/dst_wr',
                    '--manifest-out' => $writableAncestor.'/nested/manifest.json',
                    '--target-url' => 'https://rehearsal.dentra.internal',
                    '--expected-db' => 'clinic_v2_phpunit_test',
                    '--rehearsal' => true,
                ])
                    ->expectsOutputToContain('must not be group/world-writable')
                    ->assertExitCode(1);
            });
            $this->assertDirectoryDoesNotExist($writableAncestor.'/nested');

            // 3. Owner mismatch on strict 0700 manifest dir (tested when running as root UID 0)
            if (function_exists('posix_geteuid') && posix_geteuid() === 0) {
                $foreignDir = $this->tempStorageBase.'/foreign_owned';
                mkdir($foreignDir, 0700, true);
                chmod($foreignDir, 0700);
                if (@chown($foreignDir, 65534)) {
                    $this->withMigrationEnv($srcKeys, $dstKeys, function () use ($foreignDir) {
                        $this->artisan('dentra:migration:prepare-production', [
                            '--storage-source' => $this->tempStorageBase.'/src',
                            '--storage-dest' => $this->tempStorageBase.'/dst_own',
                            '--manifest-out' => $foreignDir.'/manifest.json',
                            '--target-url' => 'https://rehearsal.dentra.internal',
                            '--expected-db' => 'clinic_v2_phpunit_test',
                            '--rehearsal' => true,
                        ])
                            ->expectsOutputToContain('owner mismatch')
                            ->assertExitCode(1);
                    });
                }
            }
        } finally {
            config()->set('services.xoftware_x.enabled', $origXwx);
        }
    }

    public function test_pins_db_connection_and_validates_database_endpoint_identity(): void
    {
        $srcKeys = $this->generateFreshKeySet();
        $dstKeys = $this->generateFreshKeySet();
        $this->applyKeySetToConfig($srcKeys);
        $origXwx = config('services.xoftware_x.enabled');
        $origHost = config('database.connections.mysql.host');
        config()->set('mail.default', 'log');
        config()->set('notifications.web_push.enabled', false);
        config()->set('services.xoftware_x.enabled', false);

        try {
            $user = User::create([
                'first_name' => 'Pin',
                'last_name' => 'Db',
                'email' => 'pindb@dentra.example',
                'password' => bcrypt('SecretPass123!'),
                'role' => 'admin',
            ]);
            $originalCipher = $user->email_ciphertext;
            $service = app(DentraStagingToProductionMigrationService::class);

            // 1. Missing/empty DB host fails closed
            config()->set('database.connections.mysql.host', '');
            try {
                $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                $this->fail('Expected empty database host to fail closed.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('must define a valid host and port', $e->getMessage());
            }

            // 2. Staging DB host fails in both modes
            config()->set('database.connections.mysql.host', 'dentra_staging_mysql.internal');
            try {
                $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                $this->fail('Expected staging DB host to fail.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('forbidden staging/external database host', $e->getMessage());
            }

            // 3. PHPUnit cannot run production mode even if resolved & connected DB were dentra_prod
            config()->set('database.connections.mysql.host', $origHost);
            $prodDbSpoofService = new class extends DentraStagingToProductionMigrationService
            {
                protected function resolveConnectedDatabaseName(ConnectionInterface $connection): string
                {
                    return 'dentra_prod';
                }
            };
            $this->withResolvedEndpointConnection([
                'host' => $origHost,
                'port' => config('database.connections.mysql.port'),
                'database' => 'dentra_prod',
            ], function () use ($prodDbSpoofService, $srcKeys, $dstKeys) {
                try {
                    $this->asProductionEnv(fn () => $prodDbSpoofService->execute(
                        $srcKeys,
                        $dstKeys,
                        'https://clinic.xoftwarex.com',
                        $this->tempStorageBase.'/src',
                        $this->tempStorageBase.'/dst',
                        DentraStagingToProductionMigrationService::MODE_PRODUCTION,
                        true,
                        'dentra_prod'
                    ));
                    $this->fail('Expected PHPUnit run to refuse dentra_prod even in production mode.');
                } catch (RuntimeException $e) {
                    $this->assertStringContainsString("outside disposable 'clinic_v2_phpunit_test'", $e->getMessage());
                }
            });

            // 4. Switching default DB connection mid-execution keeps all migration queries on original pinned connection, detects drift, and rolls back
            $origDefaultConn = (string) config('database.default');
            config()->set('database.connections.secondary_drift', array_merge(config('database.connections.mysql'), [
                'database' => 'clinic_v2_phpunit_test',
            ]));
            $origConn = DB::connection($origDefaultConn);
            $secondaryConn = DB::connection('secondary_drift');
            $origConn->flushQueryLog();
            $secondaryConn->flushQueryLog();
            $origConn->enableQueryLog();
            $secondaryConn->enableQueryLog();

            $driftService = new class extends DentraStagingToProductionMigrationService
            {
                private int $calls = 0;

                protected function resolveConnectedDatabaseName(ConnectionInterface $connection): string
                {
                    $this->calls++;
                    if ($this->calls === 2) {
                        DB::setDefaultConnection('secondary_drift');
                    }

                    return parent::resolveConnectedDatabaseName($connection);
                }
            };

            try {
                $driftService->execute(
                    $srcKeys,
                    $dstKeys,
                    'https://rehearsal.dentra.internal',
                    $this->tempStorageBase.'/src',
                    $this->tempStorageBase.'/dst',
                    DentraStagingToProductionMigrationService::MODE_REHEARSAL,
                    false
                );
                $this->fail('Expected mid-execution DB::setDefaultConnection drift to fail and roll back.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('changed unexpectedly during migration execution', $e->getMessage());
            } finally {
                $origQueries = $origConn->getQueryLog();
                $secondaryQueries = $secondaryConn->getQueryLog();
                $origConn->disableQueryLog();
                $secondaryConn->disableQueryLog();
                DB::setDefaultConnection($origDefaultConn);
                config()->set('database.default', $origDefaultConn);
                DB::purge('secondary_drift');
            }

            // Prove zero migration queries executed on secondary_drift while transactional migration ran on original connection and rolled back
            $this->assertSame([], $secondaryQueries);
            $this->assertNotEmpty($origQueries);
            $origSqlJoined = strtolower(implode("\n", array_column($origQueries, 'query')));
            $this->assertStringContainsString('update `users`', $origSqlJoined);
            $this->assertSame($originalCipher, User::findOrFail($user->id)->email_ciphertext);
        } finally {
            config()->set('database.connections.mysql.host', $origHost);
            config()->set('services.xoftware_x.enabled', $origXwx);
        }
    }

    public function test_manifest_preflight_rejects_unsafe_targets_before_service_execution_and_accepts_existing_secure_manifest(): void
    {
        $srcKeys = $this->generateFreshKeySet();
        $dstKeys = $this->generateFreshKeySet();
        $this->applyKeySetToConfig($srcKeys);
        $origXwx = config('services.xoftware_x.enabled');
        config()->set('mail.default', 'log');
        config()->set('notifications.web_push.enabled', false);
        config()->set('services.xoftware_x.enabled', false);

        $user = User::create([
            'first_name' => 'Manifest',
            'last_name' => 'Preflight',
            'email' => 'manifestpreflight@dentra.example',
            'password' => bcrypt('SecretPass123!'),
            'role' => 'admin',
        ]);
        $originalCipher = $user->email_ciphertext;
        $sentinel = $this->tempStorageBase.'/src/public/tenant_branding/1/logo.png';
        file_put_contents($sentinel, 'PREFLIGHT_SRC');

        $spy = new class extends DentraStagingToProductionMigrationService
        {
            public bool $executed = false;

            public function execute(
                array $sourceKeys,
                array $destKeys,
                string $targetUrl,
                ?string $storageSourceRoot = null,
                ?string $storageDestRoot = null,
                string $mode = self::MODE_PRODUCTION,
                bool $authorizeProduction = false,
                ?string $expectedDatabase = null,
            ): array {
                $this->executed = true;
                throw new RuntimeException('Spy service execute() must never run for invalid manifest destination.');
            }
        };

        $strictRoot = $this->tempStorageBase.'/preflight_strict';
        mkdir($strictRoot, 0700, true);
        chmod($strictRoot, 0700);

        $runPreflightReject = function (string $manifestOut, string $expectedError) use ($srcKeys, $dstKeys, $spy) {
            $spy->executed = false;
            $this->app->instance(DentraStagingToProductionMigrationService::class, $spy);
            try {
                $this->withMigrationEnv($srcKeys, $dstKeys, function () use ($manifestOut, $expectedError) {
                    $this->artisan('dentra:migration:prepare-production', [
                        '--storage-source' => $this->tempStorageBase.'/src',
                        '--storage-dest' => $this->tempStorageBase.'/dst_preflight',
                        '--manifest-out' => $manifestOut,
                        '--target-url' => 'https://rehearsal.dentra.internal',
                        '--expected-db' => 'clinic_v2_phpunit_test',
                        '--rehearsal' => true,
                    ])
                        ->expectsOutputToContain($expectedError)
                        ->assertExitCode(1);
                });
                $this->assertFalse($spy->executed, "Migration execute() ran unexpectedly for invalid target: {$manifestOut}");
            } finally {
                $this->app->forgetInstance(DentraStagingToProductionMigrationService::class);
            }
        };

        try {
            // 1. Existing directory as --manifest-out
            $existingDir = $strictRoot.'/dir_target';
            mkdir($existingDir, 0700);
            $runPreflightReject($existingDir, 'Refusing non-regular manifest output target');

            // 2. FIFO named pipe as --manifest-out
            if (function_exists('posix_mkfifo')) {
                $fifoPath = $strictRoot.'/pipe_target';
                $this->assertTrue(@posix_mkfifo($fifoPath, 0600));
                $runPreflightReject($fifoPath, 'Refusing non-regular manifest output target');
            }

            // 3. Live symlink target
            $realLeaf = $strictRoot.'/real_leaf.json';
            file_put_contents($realLeaf, '{}');
            chmod($realLeaf, 0600);
            $symLeaf = $strictRoot.'/sym_leaf.json';
            symlink($realLeaf, $symLeaf);
            $runPreflightReject($symLeaf, 'Refusing symlink or dangling symlink manifest target');

            // 4. Dangling symlink target
            $danglingLeaf = $strictRoot.'/dangling_leaf.json';
            symlink($strictRoot.'/does_not_exist_target.json', $danglingLeaf);
            $runPreflightReject($danglingLeaf, 'Refusing symlink or dangling symlink manifest target');

            // 5. Hard-linked file (nlink > 1)
            $hardSource = $this->tempStorageBase.'/hardlink_outside.json';
            file_put_contents($hardSource, '{}');
            chmod($hardSource, 0600);
            $hardLeaf = $strictRoot.'/hard_leaf.json';
            $this->assertTrue(@link($hardSource, $hardLeaf));
            $runPreflightReject($hardLeaf, 'Refusing hard-linked manifest output file');

            // 6. Foreign-owned file (UID 65534) when running as root UID 0
            if (function_exists('posix_geteuid') && posix_geteuid() === 0) {
                $foreignLeaf = $strictRoot.'/foreign_leaf.json';
                file_put_contents($foreignLeaf, '{}');
                chmod($foreignLeaf, 0600);
                if (@chown($foreignLeaf, 65534)) {
                    $runPreflightReject($foreignLeaf, 'owner mismatch');
                }
            }

            // 7. Existing regular file with permissive 0644 mode
            $looseLeaf = $strictRoot.'/loose_leaf.json';
            file_put_contents($looseLeaf, '{}');
            chmod($looseLeaf, 0644);
            $runPreflightReject($looseLeaf, 'must restrict group/world permissions');

            // Zero DB or storage mutation occurred
            $this->assertDirectoryDoesNotExist($this->tempStorageBase.'/dst_preflight');
            $this->assertSame('PREFLIGHT_SRC', file_get_contents($sentinel));
            $this->assertSame($originalCipher, User::findOrFail($user->id)->email_ciphertext);

            // 8. Fresh valid manifest creation works with 0700 / 0600
            $validManifest = $strictRoot.'/fresh_subdir/manifest.json';
            $this->withMigrationEnv($srcKeys, $dstKeys, function () use ($validManifest) {
                $this->artisan('dentra:migration:prepare-production', [
                    '--storage-source' => $this->tempStorageBase.'/src',
                    '--storage-dest' => $this->tempStorageBase.'/dst_valid_fresh',
                    '--manifest-out' => $validManifest,
                    '--target-url' => 'https://rehearsal.dentra.internal',
                    '--expected-db' => 'clinic_v2_phpunit_test',
                    '--rehearsal' => true,
                ])->assertExitCode(0);
            });
            $this->assertSame('0700', substr(sprintf('%o', fileperms(dirname($validManifest))), -4));
            $this->assertSame('0600', substr(sprintf('%o', fileperms($validManifest)), -4));

            // 9. Re-running against an existing safe 0600 regular manifest (nlink=1, owner=euid) inside 0700 dir succeeds cleanly
            $this->withMigrationEnv($srcKeys, $dstKeys, function () use ($validManifest) {
                $this->artisan('dentra:migration:prepare-production', [
                    '--storage-source' => $this->tempStorageBase.'/src',
                    '--storage-dest' => $this->tempStorageBase.'/dst_valid_fresh',
                    '--manifest-out' => $validManifest,
                    '--target-url' => 'https://rehearsal.dentra.internal',
                    '--expected-db' => 'clinic_v2_phpunit_test',
                    '--rehearsal' => true,
                ])->assertExitCode(0);
            });
            $this->assertSame('0600', substr(sprintf('%o', fileperms($validManifest)), -4));
            $decoded = json_decode((string) file_get_contents($validManifest), true, 512, JSON_THROW_ON_ERROR);
            $this->assertTrue($decoded['idempotent_already_migrated']);
        } finally {
            config()->set('services.xoftware_x.enabled', $origXwx);
        }
    }

    public function test_validates_resolved_read_write_url_and_unix_socket_database_endpoints(): void
    {
        $srcKeys = $this->generateFreshKeySet();
        $dstKeys = $this->generateFreshKeySet();
        $this->applyKeySetToConfig($srcKeys);
        $origXwx = config('services.xoftware_x.enabled');
        config()->set('mail.default', 'log');
        config()->set('notifications.web_push.enabled', false);
        config()->set('services.xoftware_x.enabled', false);

        User::create([
            'first_name' => 'Endpoint',
            'last_name' => 'Matrix',
            'email' => 'epmatrix@dentra.example',
            'password' => bcrypt('SecretPass123!'),
            'role' => 'admin',
        ]);

        $service = app(DentraStagingToProductionMigrationService::class);
        $baseHost = (string) config('database.connections.mysql.host');
        $basePort = (int) config('database.connections.mysql.port', 3306);

        try {
            // 1. Unexpected read.host fails closed
            $this->withResolvedEndpointConnection([
                'host' => $baseHost,
                'port' => $basePort,
                'database' => 'clinic_v2_phpunit_test',
                'read' => ['host' => 'prod-replica.internal', 'port' => $basePort],
                'write' => ['host' => $baseHost, 'port' => $basePort],
            ], function () use ($service, $srcKeys, $dstKeys) {
                try {
                    $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                    $this->fail('Expected unsafe read.host to fail closed.');
                } catch (RuntimeException $e) {
                    $this->assertStringContainsString('refuses production or unapproved database host', $e->getMessage());
                }
            });

            // 2. Unexpected write.host fails closed
            $this->withResolvedEndpointConnection([
                'host' => $baseHost,
                'port' => $basePort,
                'database' => 'clinic_v2_phpunit_test',
                'read' => ['host' => $baseHost, 'port' => $basePort],
                'write' => ['host' => 'dentra_staging_mysql.internal', 'port' => $basePort],
            ], function () use ($service, $srcKeys, $dstKeys) {
                try {
                    $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                    $this->fail('Expected unsafe write.host to fail closed.');
                } catch (RuntimeException $e) {
                    $this->assertStringContainsString('forbidden staging/external database host', $e->getMessage());
                }
            });

            // 3. Read/write host divergence (both approved individually) fails closed
            $this->withResolvedEndpointConnection([
                'host' => '127.0.0.1',
                'port' => $basePort,
                'database' => 'clinic_v2_phpunit_test',
                'read' => ['host' => '127.0.0.1', 'port' => $basePort],
                'write' => ['host' => 'localhost', 'port' => $basePort],
            ], function () use ($service, $srcKeys, $dstKeys) {
                try {
                    $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                    $this->fail('Expected read/write host divergence to fail.');
                } catch (RuntimeException $e) {
                    $this->assertStringContainsString('read/write endpoint divergence rejected', $e->getMessage());
                }
            });

            // 4. Read/write port mismatch fails closed
            $this->withResolvedEndpointConnection([
                'host' => $baseHost,
                'port' => $basePort,
                'database' => 'clinic_v2_phpunit_test',
                'read' => ['host' => $baseHost, 'port' => 3307],
                'write' => ['host' => $baseHost, 'port' => $basePort],
            ], function () use ($service, $srcKeys, $dstKeys) {
                try {
                    $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                    $this->fail('Expected read/write port mismatch to fail.');
                } catch (RuntimeException $e) {
                    $this->assertStringContainsString('read/write endpoint divergence rejected', $e->getMessage());
                }
            });

            // 5. Production URL-based endpoint fails in rehearsal mode
            $this->withResolvedEndpointConnection([
                'url' => 'mysql://root:secret@prod-db.internal:3306/clinic_v2_phpunit_test',
                'database' => 'clinic_v2_phpunit_test',
            ], function () use ($service, $srcKeys, $dstKeys) {
                try {
                    $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                    $this->fail('Expected production URL endpoint to fail in rehearsal.');
                } catch (RuntimeException $e) {
                    $this->assertStringContainsString('refuses production or unapproved database host', $e->getMessage());
                }
            });

            // 6. Staging URL-based endpoint fails in both modes
            $this->withResolvedEndpointConnection([
                'url' => 'mysql://root:secret@clinicstaging-db.internal:3306/clinic_v2_phpunit_test',
                'database' => 'clinic_v2_phpunit_test',
            ], function () use ($service, $srcKeys, $dstKeys) {
                try {
                    $this->asProductionEnv(fn () => $service->execute($srcKeys, $dstKeys, 'https://clinic.xoftwarex.com', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_PRODUCTION, true));
                    $this->fail('Expected staging URL endpoint to fail in production.');
                } catch (RuntimeException $e) {
                    $this->assertStringContainsString('forbidden staging/external database host', $e->getMessage());
                }
            });

            // 7. Unexpected / unapproved Unix socket path fails closed
            $this->withResolvedEndpointConnection([
                'unix_socket' => '/var/tmp/unapproved.sock',
                'database' => 'clinic_v2_phpunit_test',
            ], function () use ($service, $srcKeys, $dstKeys) {
                try {
                    $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                    $this->fail('Expected unapproved unix_socket path to fail.');
                } catch (RuntimeException $e) {
                    $this->assertStringContainsString('unapproved unix_socket directory', $e->getMessage());
                }
            });

            $this->withResolvedEndpointConnection([
                'unix_socket' => '/var/run/mysqld/dentra_prod.sock',
                'database' => 'clinic_v2_phpunit_test',
            ], function () use ($service, $srcKeys, $dstKeys) {
                try {
                    $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                    $this->fail('Expected prod unix_socket path to fail in rehearsal.');
                } catch (RuntimeException $e) {
                    $this->assertStringContainsString('refuses production unix_socket', $e->getMessage());
                }
            });

            // 8 & 9. Valid resolved live Laravel read/write rehearsal connection succeeds cleanly
            $origDefaultConn = (string) config('database.default');
            config()->set('database.connections.ep_live', array_merge(config('database.connections.mysql'), [
                'host' => $baseHost,
                'port' => $basePort,
                'database' => 'clinic_v2_phpunit_test',
                'read' => ['host' => $baseHost, 'port' => $basePort],
                'write' => ['host' => $baseHost, 'port' => $basePort],
            ]));
            DB::purge('ep_live');
            DB::setDefaultConnection('ep_live');
            config()->set('database.default', 'ep_live');
            try {
                $result = $service->execute(
                    $srcKeys,
                    $dstKeys,
                    'https://rehearsal.dentra.internal',
                    $this->tempStorageBase.'/src',
                    $this->tempStorageBase.'/dst_ep_ok',
                    DentraStagingToProductionMigrationService::MODE_REHEARSAL,
                    false,
                    'clinic_v2_phpunit_test'
                );
                $this->assertSame('completed', $result['status']);
                $this->assertSame('clinic_v2_phpunit_test', $result['connected_database']);
            } finally {
                DB::setDefaultConnection($origDefaultConn);
                config()->set('database.default', $origDefaultConn);
                DB::purge('ep_live');
                config()->set('database.connections.ep_live', null);
            }
        } finally {
            config()->set('services.xoftware_x.enabled', $origXwx);
        }
    }

    public function test_enforces_connection_level_and_custom_redis_prefix_and_endpoint_isolation(): void
    {
        $srcKeys = $this->generateFreshKeySet();
        $dstKeys = $this->generateFreshKeySet();
        $this->applyKeySetToConfig($srcKeys);
        $origXwx = config('services.xoftware_x.enabled');
        $origQueue = config('queue.default');
        $origQueueConns = config('queue.connections');
        $origNotifQueue = config('notifications.queue_connection');
        $origCache = config('cache.default');
        $origSession = config('session.driver');
        $origRedisConfig = config('database.redis');

        config()->set('mail.default', 'log');
        config()->set('notifications.web_push.enabled', false);
        config()->set('services.xoftware_x.enabled', false);

        $service = app(DentraStagingToProductionMigrationService::class);

        try {
            config()->set('queue.default', 'redis');
            config()->set('notifications.queue_connection', 'redis');
            config()->set('database.redis.options.prefix', 'dentra_rehearsal_');
            config()->set('queue.connections.redis.queue', 'dentra_rehearsal_default');
            config()->set('database.redis.default.host', '127.0.0.1');
            config()->set('database.redis.cache.host', '127.0.0.1');

            // 1. Connection-level production prefix rejected even when global REDIS_PREFIX is rehearsal
            config()->set('database.redis.default.prefix', 'dentra_prod_rehearsal_');
            try {
                $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                $this->fail('Expected connection-level production prefix override to fail.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('prefix override must use an isolated rehearsal token', $e->getMessage());
            }

            // 2. Connection-level staging prefix rejected
            config()->set('database.redis.default.prefix', 'staging_rehearsal_');
            try {
                $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                $this->fail('Expected connection-level staging prefix override to fail.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('prefix override must use an isolated rehearsal token', $e->getMessage());
            }
            config()->set('database.redis.default', $origRedisConfig['default'] ?? ['host' => '127.0.0.1', 'port' => 6379, 'database' => '0']);
            config()->set('database.redis.default.host', '127.0.0.1');

            // 3. Connection options.prefix production override rejected
            config()->set('cache.default', 'redis');
            config()->set('cache.prefix', 'dentra_rehearsal_cache_');
            config()->set('database.redis.cache.options.prefix', 'prod_cache_override_');
            try {
                $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                $this->fail('Expected options.prefix production override to fail.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('options.prefix override must use an isolated rehearsal token', $e->getMessage());
            }

            // 4. Connection options.prefix staging override rejected
            config()->set('database.redis.cache.options.prefix', 'dentra_staging_cache_');
            try {
                $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                $this->fail('Expected options.prefix staging override to fail.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('options.prefix override must use an isolated rehearsal token', $e->getMessage());
            }
            config()->set('database.redis.cache.options.prefix', 'dentra_rehearsal_cache_opt_');

            // 5. Custom queue connection pointing to unisolated custom Redis connection cannot bypass checks
            config()->set('queue.default', 'custom_rq');
            config()->set('queue.connections.custom_rq', [
                'driver' => 'redis',
                'connection' => 'custom_hidden_redis',
                'queue' => 'dentra_rehearsal_custom',
            ]);
            config()->set('database.redis.custom_hidden_redis', [
                'host' => '10.0.1.99',
                'port' => 6379,
                'database' => '0',
            ]);
            try {
                $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                $this->fail('Expected custom Redis connection endpoint 10.0.1.99 to fail.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('non-isolated Redis endpoint', $e->getMessage());
            }

            // 6. Unexpected Redis endpoint dentra-s0-redis (not an approved rehearsal token) is rejected
            config()->set('database.redis.custom_hidden_redis.host', 'dentra-s0-redis');
            try {
                $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
                $this->fail('Expected ambiguous dentra-s0-redis host to fail.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('non-isolated Redis endpoint', $e->getMessage());
            }

            // 7. Valid isolated Redis configuration (including explicit isolated connection & options prefixes) succeeds
            User::create([
                'first_name' => 'Redis2',
                'last_name' => 'Custom',
                'email' => 'redis2custom@dentra.example',
                'password' => bcrypt('SecretPass123!'),
                'role' => 'admin',
            ]);
            config()->set('database.redis.custom_hidden_redis', [
                'host' => '127.0.0.1',
                'port' => 6379,
                'database' => '2',
                'prefix' => 'dentra_rehearsal_conn_',
                'options' => ['prefix' => 'dentra_rehearsal_opt_'],
            ]);
            $redisOk = $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst_redis_ok', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
            $this->assertSame('completed', $redisOk['status']);

            // 8. Safe non-Redis rehearsal configuration (sync/database + array cache/session) continues working without Redis prefix
            $this->applyKeySetToConfig($srcKeys);
            User::withTrashed()->forceDelete();
            User::create([
                'first_name' => 'NonRedis',
                'last_name' => 'Safe',
                'email' => 'nonredissafe@dentra.example',
                'password' => bcrypt('SecretPass123!'),
                'role' => 'admin',
            ]);
            config()->set('queue.default', 'sync');
            config()->set('notifications.queue_connection', 'database');
            config()->set('cache.default', 'array');
            config()->set('session.driver', 'array');
            config()->set('database.redis.options.prefix', 'laravel-database-');
            $syncOk = $service->execute($srcKeys, $dstKeys, 'https://rehearsal.dentra.internal', $this->tempStorageBase.'/src', $this->tempStorageBase.'/dst_sync_ok', DentraStagingToProductionMigrationService::MODE_REHEARSAL, false);
            $this->assertSame('completed', $syncOk['status']);
        } finally {
            config()->set('services.xoftware_x.enabled', $origXwx);
            config()->set('queue.default', $origQueue);
            config()->set('queue.connections', $origQueueConns);
            config()->set('notifications.queue_connection', $origNotifQueue);
            config()->set('cache.default', $origCache);
            config()->set('session.driver', $origSession);
            config()->set('database.redis', $origRedisConfig);
        }
    }

    /**
     * Bind a real MySqlConnection sharing the active live PDO so $connection->getConfig() reflects parsed Laravel endpoint config.
     *
     * @param  array<string, mixed>  $rawConfig
     */
    private function withResolvedEndpointConnection(array $rawConfig, callable $callback): void
    {
        $origDefault = (string) config('database.default');
        $livePdo = DB::connection($origDefault)->getPdo();
        $parsed = (new ConfigurationUrlParser)->parseConfiguration(array_merge([
            'driver' => 'mysql',
        ], $rawConfig));

        $driverName = 'ep_probe_driver';
        DB::extend($driverName, function (array $cfg, string $name) use ($livePdo, $parsed) {
            return new MySqlConnection(
                fn () => $livePdo,
                (string) ($parsed['database'] ?? 'clinic_v2_phpunit_test'),
                '',
                array_merge($parsed, ['driver' => 'mysql', 'name' => $name])
            );
        });

        config()->set('database.connections.ep_probe', array_merge($parsed, ['driver' => $driverName]));
        config()->set('database.default', 'ep_probe');
        DB::purge('ep_probe');
        DB::setDefaultConnection('ep_probe');

        try {
            $callback();
        } finally {
            DB::setDefaultConnection($origDefault);
            config()->set('database.default', $origDefault);
            DB::purge('ep_probe');
            config()->set('database.connections.ep_probe', null);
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
        $previousEnv = app()->environment();
        app()->detectEnvironment(fn () => 'production');
        try {
            return $callback();
        } finally {
            app()->detectEnvironment(fn () => $previousEnv);
        }
    }

    /**
     * @param  array<string, string>  $srcKeys
     * @param  array<string, string>  $dstKeys
     */
    private function withMigrationEnv(array $srcKeys, array $dstKeys, callable $callback): void
    {
        $setVars = [];
        try {
            foreach (DentraStagingToProductionMigrationService::REQUIRED_KEYS as $id) {
                if (isset($srcKeys[$id])) {
                    $name = "MIGRATION_SOURCE_{$id}";
                    putenv("{$name}={$srcKeys[$id]}");
                    $setVars[] = $name;
                }
                if (isset($dstKeys[$id])) {
                    $name = "MIGRATION_DEST_{$id}";
                    putenv("{$name}={$dstKeys[$id]}");
                    $setVars[] = $name;
                }
            }
            $callback();
        } finally {
            foreach ($setVars as $name) {
                putenv($name);
            }
        }
    }

    /**
     * @return array<string, string>
     */
    private function generateFreshKeySet(): array
    {
        $keys = [];
        foreach (DentraStagingToProductionMigrationService::REQUIRED_KEYS as $id) {
            $keys[$id] = 'base64:'.base64_encode(random_bytes(32));
        }

        return $keys;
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
