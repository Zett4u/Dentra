<?php

namespace Tests\Feature\Patient;

use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Patient\Services\PhoneNormalizationService;
use App\Models\Patient;
use App\Models\PatientPortalInvitation;
use App\Models\Tenant;
use App\Services\Crypto\CryptoService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use InvalidArgumentException;
use RuntimeException;
use Tests\TestCase;

class PatientCryptoTest extends TestCase
{
    use RefreshDatabase;

    private PatientCryptoService $crypto;

    protected function setUp(): void
    {
        parent::setUp();
        $this->crypto = app(PatientCryptoService::class);
    }

    public function test_all_cryptographic_keys_are_configured_and_strictly_32_bytes(): void
    {
        $requiredKeys = [
            'PATIENT_EMAIL_ENC_KEY_V1',
            'PATIENT_EMAIL_LOOKUP_KEY_V1',
            'PATIENT_PHONE_ENC_KEY_V1',
            'PATIENT_PHONE_LOOKUP_KEY_V1',
            'PATIENT_EMERGENCY_PHONE_ENC_KEY_V1',
        ];

        foreach ($requiredKeys as $keyId) {
            $val = config("crypto.keys.{$keyId}");
            $this->assertNotEmpty($val, "Key {$keyId} must be configured.");
            $this->assertStringStartsWith('base64:', $val, "Key {$keyId} must be base64-encoded.");

            $raw = base64_decode(substr($val, 7), true);
            $this->assertNotFalse($raw, "Key {$keyId} must be valid base64.");
            $this->assertSame(32, strlen($raw), "Key {$keyId} must be exactly 32 bytes (256-bit).");
        }
    }

    public function test_encryption_and_hmac_keys_are_mutually_distinct(): void
    {
        $emailEnc = config('crypto.keys.PATIENT_EMAIL_ENC_KEY_V1');
        $emailLookup = config('crypto.keys.PATIENT_EMAIL_LOOKUP_KEY_V1');
        $phoneEnc = config('crypto.keys.PATIENT_PHONE_ENC_KEY_V1');
        $phoneLookup = config('crypto.keys.PATIENT_PHONE_LOOKUP_KEY_V1');
        $emgPhoneEnc = config('crypto.keys.PATIENT_EMERGENCY_PHONE_ENC_KEY_V1');

        $this->assertNotSame($emailEnc, $emailLookup, 'Email encryption and HMAC keys must not be equal.');
        $this->assertNotSame($phoneEnc, $phoneLookup, 'Phone encryption and HMAC keys must not be equal.');
        $this->assertNotSame($phoneEnc, $emgPhoneEnc, 'Phone and emergency phone keys must be distinct.');
        $this->assertNotSame($emailEnc, $phoneEnc, 'Email and phone encryption keys must be distinct.');
    }

    public function test_invalid_or_missing_keys_fail_closed(): void
    {
        $cryptoService = app(CryptoService::class);

        // Missing key
        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage("Cryptographic key 'NON_EXISTENT_KEY' is not configured or revoked.");
        $cryptoService->encryptEnvelope('test', 'NON_EXISTENT_KEY');
    }

    public function test_invalid_key_length_fails_closed(): void
    {
        config(['crypto.keys.SHORT_KEY' => 'base64:' . base64_encode('too_short_only_16')]);
        $cryptoService = app(CryptoService::class);

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage("must be exactly 32 bytes");
        $cryptoService->encryptEnvelope('test', 'SHORT_KEY');
    }

    public function test_ciphertext_contains_version_and_key_metadata_for_rotation(): void
    {
        $result = $this->crypto->encryptEmail('patient@example.com');
        $this->assertArrayHasKey('ciphertext', $result);

        $envelope = json_decode($result['ciphertext'], true);
        $this->assertIsArray($envelope);
        $this->assertSame(1, $envelope['v']);
        $this->assertSame('AES-256-GCM', $envelope['alg']);
        $this->assertSame('PATIENT_EMAIL_ENC_KEY_V1', $envelope['kid']);
        $this->assertNotEmpty($envelope['nonce']);
        $this->assertNotEmpty($envelope['ct']);
        $this->assertNotEmpty($envelope['tag']);

        // Decryption roundtrip
        $decrypted = $this->crypto->decryptEmail($result['ciphertext']);
        $this->assertSame('patient@example.com', $decrypted);
    }

    public function test_phone_normalization_and_e164_encryption(): void
    {
        $result = $this->crypto->encryptPhone('09171234567', 'PH');
        $this->assertSame('+639171234567', $result['normalized']);

        $decrypted = $this->crypto->decryptPhone($result['ciphertext']);
        $this->assertSame('+639171234567', $decrypted);

        // Deterministic lookup HMAC match
        $searchHmac = $this->crypto->computePhoneHmac('+63 917 123 4567', 'PH');
        $this->assertSame($result['hmac'], $searchHmac);
    }

    public function test_ciphertext_and_hmac_never_leak_through_model_serialization(): void
    {
        $tenant = Tenant::create(['name' => 'Crypto Clinic', 'slug' => 'crypto-clinic']);

        $emailData = $this->crypto->encryptEmail('secret@clinic.ph');
        $phoneData = $this->crypto->encryptPhone('09181234567', 'PH');
        $emgData = $this->crypto->encryptEmergencyPhone('09191234567', 'PH');

        $patient = Patient::create([
            'tenant_id' => $tenant->id,
            'chart_number' => '2026-00001',
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
            'email_ciphertext' => $emailData['ciphertext'],
            'email_lookup_hmac' => $emailData['hmac'],
            'phone_ciphertext' => $phoneData['ciphertext'],
            'phone_lookup_hmac' => $phoneData['hmac'],
            'emergency_contact_phone_ciphertext' => $emgData['ciphertext'],
            'status' => 'active',
        ]);

        $array = $patient->toArray();
        $json = $patient->toJson();

        // Model serialization must never contain raw ciphertexts or HMACs
        $this->assertArrayNotHasKey('email_ciphertext', $array);
        $this->assertArrayNotHasKey('phone_ciphertext', $array);
        $this->assertArrayNotHasKey('emergency_contact_phone_ciphertext', $array);
        $this->assertArrayNotHasKey('email_lookup_hmac', $array);
        $this->assertArrayNotHasKey('phone_lookup_hmac', $array);

        $this->assertStringNotContainsString('email_ciphertext', $json);
        $this->assertStringNotContainsString('phone_ciphertext', $json);
        $this->assertStringNotContainsString('email_lookup_hmac', $json);
        $this->assertStringNotContainsString('phone_lookup_hmac', $json);
        $this->assertStringNotContainsString($emailData['hmac'], $json);
        $this->assertStringNotContainsString($phoneData['hmac'], $json);
    }

    public function test_invitation_token_hash_never_leaks_through_serialization(): void
    {
        $tenant = Tenant::create(['name' => 'Crypto Clinic 2', 'slug' => 'crypto-clinic-2']);
        $patient = Patient::create([
            'tenant_id' => $tenant->id,
            'chart_number' => '2026-00002',
            'first_name' => 'Maria',
            'last_name' => 'Santos',
            'status' => 'active',
        ]);

        $invitation = PatientPortalInvitation::create([
            'tenant_id' => $tenant->id,
            'patient_id' => $patient->id,
            'token_hash' => hash('sha256', 'secret_token_123'),
            'status' => 'pending',
            'expires_at' => now()->addDays(7),
        ]);

        $array = $invitation->toArray();
        $json = $invitation->toJson();

        $this->assertArrayNotHasKey('token_hash', $array);
        $this->assertStringNotContainsString('token_hash', $json);
        $this->assertStringNotContainsString($invitation->token_hash, $json);
    }
}
