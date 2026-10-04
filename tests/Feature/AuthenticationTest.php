<?php

namespace Tests\Feature;

use App\Models\ExternalIdentity;
use App\Models\User;
use App\Services\Auth\ExternalIdentityService;
use App\Services\Crypto\CryptoService;
use Tests\TestCase;

class AuthenticationTest extends TestCase
{
    public function test_external_identity_maps_strictly_to_local_user(): void
    {
        $service = app(ExternalIdentityService::class);

        $issuer = 'https://auth.xoftware.internal';
        $subject = 'usr_109283921';

        $user = $service->findOrCreateFromExternalIdentity($issuer, $subject, [
            'first_name' => 'John',
            'last_name' => 'Doe',
            'email' => 'john.doe@example.com',
            'role' => 'doctor',
        ]);

        $this->assertInstanceOf(User::class, $user);
        $this->assertEquals('John', $user->first_name);
        $this->assertEquals('Doe', $user->last_name);
        $this->assertEquals('john.doe@example.com', $user->getEmailAddress());

        // Verify ExternalIdentity record in database
        $identity = ExternalIdentity::where('issuer', $issuer)->where('subject', $subject)->first();
        $this->assertNotNull($identity);
        $this->assertEquals($user->id, $identity->user_id);
    }

    public function test_external_identity_creation_is_idempotent(): void
    {
        $service = app(ExternalIdentityService::class);

        $issuer = 'https://auth.xoftware.internal';
        $subject = 'usr_concurrency_test';

        // Call multiple times simulating repeated logins or retries
        $user1 = $service->findOrCreateFromExternalIdentity($issuer, $subject, [
            'first_name' => 'Jane',
            'last_name' => 'Doe',
            'email' => 'jane.doe@example.com',
        ]);

        $user2 = $service->findOrCreateFromExternalIdentity($issuer, $subject, [
            'first_name' => 'Jane',
            'last_name' => 'Doe',
            'email' => 'jane.doe@example.com',
        ]);

        $this->assertEquals($user1->id, $user2->id);
        $this->assertEquals(1, ExternalIdentity::where('issuer', $issuer)->where('subject', $subject)->count());
        $this->assertEquals(1, User::count());
    }

    public function test_searchable_encryption_and_envelope_integrity(): void
    {
        $crypto = app(CryptoService::class);
        $rawEmail = 'secret.patient@domain.org';

        $envelope = $crypto->encryptEnvelope($rawEmail, 'EMAIL_ENC_KEY_V1');
        $this->assertStringContainsString('"alg":"AES-256-GCM"', $envelope);
        $this->assertStringContainsString('"kid":"EMAIL_ENC_KEY_V1"', $envelope);

        $decrypted = $crypto->decryptEnvelope($envelope);
        $this->assertEquals($rawEmail, $decrypted);

        // Test deterministic search HMAC
        $hmac1 = $crypto->computeLookupHmac('secret.patient@domain.org', 'EMAIL_LOOKUP_KEY_V1');
        $hmac2 = $crypto->computeLookupHmac('  SECRET.PATIENT@domain.org ', 'EMAIL_LOOKUP_KEY_V1');
        $this->assertEquals($hmac1, $hmac2); // Canonicalized

        // User lookup
        $user = new User([
            'first_name' => 'Secret',
            'last_name' => 'Patient',
            'role' => 'patient',
        ]);
        $user->setEmailAddress($rawEmail);
        $user->save();

        $found = User::findByEmail('secret.patient@domain.org');
        $this->assertNotNull($found);
        $this->assertEquals($user->id, $found->id);
        $this->assertEquals($rawEmail, $found->getEmailAddress());
    }
}
