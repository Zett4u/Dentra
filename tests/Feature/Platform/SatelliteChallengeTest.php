<?php

declare(strict_types=1);

namespace Tests\Feature\Platform;

use App\Domains\Satellite\Services\SatellitePairingService;
use App\Models\SatellitePairingTrust;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Tests\TestCase;

class SatelliteChallengeTest extends TestCase
{
    use DatabaseTransactions;

    private SatellitePairingService $service;

    protected function setUp(): void
    {
        parent::setUp();
        $this->service = app(SatellitePairingService::class);
    }

    public function test_satellite_responds_to_valid_central_cryptographic_challenge(): void
    {
        // 1. Setup paired satellite
        $this->service->generatePairingRequest();
        $trust = SatellitePairingTrust::current();

        $centralKeys = $this->service->generateKeyPair();
        $trust->central_public_key = $centralKeys['public_key'];
        $trust->central_signing_kid = 'central-ed25519-v1';
        $trust->central_fingerprint = $this->service->computeFingerprint($centralKeys['public_key']);
        $trust->pairing_status = 'paired';
        $trust->save();

        // 2. Central generates cryptographic challenge
        $nonce = 'test_nonce_' . uniqid();
        $timestamp = time();
        $centralMessage = "CHALLENGE:{$trust->deployment_uuid}:{$nonce}";
        $centralSig = $this->service->signDetached($centralMessage, $centralKeys['private_key']);

        // 3. Central calls Satellite endpoint: POST /api/v1/integration/challenge
        $response = $this->postJson('/api/v1/integration/challenge', [
            'deployment_uuid' => $trust->deployment_uuid,
            'challenge_nonce' => $nonce,
            'central_kid' => 'central-ed25519-v1',
            'central_signature' => $centralSig,
            'timestamp' => $timestamp,
        ]);

        $response->assertStatus(200)
            ->assertJsonPath('status', 'verified')
            ->assertJsonPath('challenge_nonce', $nonce)
            ->assertJsonStructure([
                'status',
                'challenge_nonce',
                'satellite_signature',
                'timestamp',
            ]);

        // 4. Verify Satellite's response signature: RESPONSE:{nonce}
        $satelliteSig = $response->json('satellite_signature');
        $expectedResponseMessage = "RESPONSE:{$nonce}";
        $isSatelliteValid = $this->service->verifyDetached(
            $expectedResponseMessage,
            $satelliteSig,
            $trust->satellite_public_key
        );

        $this->assertTrue($isSatelliteValid, 'Satellite challenge response signature must be valid.');
    }

    public function test_challenge_rejected_when_central_signature_is_forged(): void
    {
        $this->service->generatePairingRequest();
        $trust = SatellitePairingTrust::current();

        $centralKeys = $this->service->generateKeyPair();
        $otherKeys = $this->service->generateKeyPair(); // Forged key

        $trust->central_public_key = $centralKeys['public_key'];
        $trust->pairing_status = 'paired';
        $trust->save();

        $nonce = 'forged_nonce_' . uniqid();
        $centralMessage = "CHALLENGE:{$trust->deployment_uuid}:{$nonce}";
        // Signed with forged key!
        $forgedSig = $this->service->signDetached($centralMessage, $otherKeys['private_key']);

        $response = $this->postJson('/api/v1/integration/challenge', [
            'deployment_uuid' => $trust->deployment_uuid,
            'challenge_nonce' => $nonce,
            'central_kid' => 'central-ed25519-v1',
            'central_signature' => $forgedSig,
            'timestamp' => time(),
        ]);

        $response->assertStatus(422)
            ->assertJsonPath('error', 'CHALLENGE_VERIFICATION_FAILED')
            ->assertJsonFragment([
                'message' => 'Untrusted challenge: Central platform signature verification failed.',
            ]);
    }

    public function test_challenge_rejected_when_clock_skew_exceeds_300_seconds(): void
    {
        $this->service->generatePairingRequest();
        $trust = SatellitePairingTrust::current();
        $centralKeys = $this->service->generateKeyPair();
        $trust->central_public_key = $centralKeys['public_key'];
        $trust->pairing_status = 'paired';
        $trust->save();

        $nonce = 'nonce_skew_' . uniqid();
        $staleTimestamp = time() - 3600; // 1 hour in the past
        $centralMessage = "CHALLENGE:{$trust->deployment_uuid}:{$nonce}";
        $centralSig = $this->service->signDetached($centralMessage, $centralKeys['private_key']);

        $response = $this->postJson('/api/v1/integration/challenge', [
            'deployment_uuid' => $trust->deployment_uuid,
            'challenge_nonce' => $nonce,
            'central_kid' => 'central-ed25519-v1',
            'central_signature' => $centralSig,
            'timestamp' => $staleTimestamp,
        ]);

        $response->assertStatus(422)
            ->assertJsonPath('error', 'CHALLENGE_VERIFICATION_FAILED')
            ->assertJsonFragment([
                'message' => 'Challenge rejected: clock drift exceeded (> 300s).',
            ]);
    }
}

