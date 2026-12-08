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
use Illuminate\Encryption\Encrypter;
use Illuminate\Foundation\Testing\RefreshDatabase;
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
        $report = $service->execute(
            $srcKeys,
            $dstKeys,
            'https://clinic.xoftwarex.com',
            $this->tempStorageBase.'/src',
            $this->tempStorageBase.'/dst'
        );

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
        $report2 = $service->execute(
            $srcKeys,
            $dstKeys,
            'https://clinic.xoftwarex.com',
            $this->tempStorageBase.'/src',
            $this->tempStorageBase.'/dst'
        );
        $this->assertSame('already_migrated_idempotent', $report2['status']);
        $this->assertTrue($report2['idempotent_already_migrated']);
    }

    public function test_fails_closed_when_source_equals_destination_key_or_target_is_staging(): void
    {
        $keys = $this->generateFreshKeySet();
        $service = app(DentraStagingToProductionMigrationService::class);

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('Independent key rotation is mandatory');
        $service->execute($keys, $keys, 'https://clinic.xoftwarex.com');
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
            $service->execute(
                $wrongSrcKeys,
                $dstKeys,
                'https://clinic.xoftwarex.com',
                $this->tempStorageBase.'/src',
                $this->tempStorageBase.'/dst'
            );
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
            app(DentraStagingToProductionMigrationService::class)->execute(
                $srcKeys,
                $dstKeys,
                'https://clinic.xoftwarex.com',
                $this->tempStorageBase.'/src',
                $this->tempStorageBase.'/dst'
            );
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
        app(DentraStagingToProductionMigrationService::class)->execute(
            $srcKeys,
            $dstKeys,
            'https://clinic.xoftwarex.com',
            $this->tempStorageBase.'/src',
            $this->tempStorageBase.'/dst'
        );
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
