<?php

declare(strict_types=1);

namespace Tests\Feature\Platform;

use App\Domains\Satellite\Services\SatellitePairingService;
use App\Models\SatellitePairingTrust;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Tests\TestCase;

class SatellitePairingTest extends TestCase
{
    use DatabaseTransactions;

    private User $operator;

    private SatellitePairingService $service;

    protected function setUp(): void
    {
        parent::setUp();

        $this->service = app(SatellitePairingService::class);

        // Platform Operator (No clinical or billing roles)
        $this->operator = User::create([
            'first_name' => 'Platform',
            'last_name' => 'Operator',
            'email' => 'operator.'.uniqid().'@xoftware.internal',
            'password' => bcrypt('password123'),
            'role' => 'system',
            'status' => 'active',
            'is_platform_operator' => true,
        ]);
    }

    public function test_platform_operator_can_generate_satellite_pairing_request(): void
    {
        $response = $this->actingAs($this->operator)
            ->postJson(route('app.platform.integrations.xoftware.pairing-request'), [
                'deployment_name' => 'DENTRA Test Node',
                'environment' => 'staging',
            ]);

        $response->assertStatus(200)
            ->assertJsonPath('status', 'success')
            ->assertJsonStructure([
                'data' => [
                    'deployment_uuid',
                    'deployment_name',
                    'environment',
                    'satellite_public_key',
                    'satellite_fingerprint',
                    'generated_at',
                    'pairing_code',
                ],
            ]);

        $trust = SatellitePairingTrust::current();
        $this->assertNotNull($trust);
        $this->assertEquals('pending', $trust->pairing_status);
        $this->assertNotEmpty($trust->satellite_public_key);
        // Ensure private key is encrypted at rest (not stored in plaintext)
        $this->assertNotEquals($trust->getPrivateKey(), $trust->satellite_private_key_ciphertext);
        $this->assertStringStartsWith('ed25519-sha256:', $trust->metadata['satellite_fingerprint']);
    }

    public function test_complete_pairing_with_valid_central_handshake_proof(): void
    {
        // 1. Generate local satellite pairing request
        $pairingReq = $this->service->generatePairingRequest('DENTRA Staging', 'staging');
        $trust = SatellitePairingTrust::current();

        // 2. Simulate Central Platform generating its own Ed25519 keypair and handshake proof
        $centralKeys = $this->service->generateKeyPair();
        $centralFp = $this->service->computeFingerprint($centralKeys['public_key']);
        $centralKid = 'central-ed25519-v1';

        // Contract: PAIRED:{deployment_uuid}:{satellite_public_key}:{central_signing_kid}
        $proofPayload = "PAIRED:{$trust->deployment_uuid}:{$trust->satellite_public_key}:{$centralKid}";
        $centralSig = $this->service->signDetached($proofPayload, $centralKeys['private_key']);

        $centralResponse = [
            'status' => 'paired',
            'deployment_uuid' => $trust->deployment_uuid,
            'central_identity' => [
                'issuer' => 'https://www.xoftwarex.com',
                'algorithm' => 'Ed25519',
                'key_id' => $centralKid,
                'public_key' => $centralKeys['public_key'],
                'public_key_fingerprint' => $centralFp,
            ],
            'handshake_proof' => [
                'payload' => $proofPayload,
                'signature' => $centralSig,
            ],
        ];

        // 3. Platform operator redeems Central handshake response
        $response = $this->actingAs($this->operator)
            ->postJson(route('app.platform.integrations.xoftware.complete-pairing'), [
                'central_issuer' => 'https://www.xoftwarex.com',
                'pairing_response' => $centralResponse,
                'trusted_fingerprint' => $centralFp,
            ]);

        $response->assertStatus(200)
            ->assertJsonPath('status', 'success')
            ->assertJsonPath('data.status', 'paired');

        $trust->refresh();
        $this->assertTrue($trust->isPaired());
        $this->assertEquals('paired', $trust->pairing_status);
        $this->assertEquals($centralKeys['public_key'], $trust->central_public_key);
        $this->assertEquals($centralKid, $trust->central_signing_kid);
        $this->assertEquals($centralFp, $trust->central_fingerprint);
    }

    public function test_pairing_rejected_when_handshake_proof_signature_is_invalid(): void
    {
        $this->service->generatePairingRequest();
        $trust = SatellitePairingTrust::current();

        $centralKeys = $this->service->generateKeyPair();
        $otherKeys = $this->service->generateKeyPair(); // Different keypair for forgery

        $proofPayload = "PAIRED:{$trust->deployment_uuid}:{$trust->satellite_public_key}:central-ed25519-v1";
        // Signature signed with wrong private key!
        $forgedSig = $this->service->signDetached($proofPayload, $otherKeys['private_key']);

        $centralResponse = [
            'status' => 'paired',
            'deployment_uuid' => $trust->deployment_uuid,
            'central_identity' => [
                'issuer' => 'https://www.xoftwarex.com',
                'key_id' => 'central-ed25519-v1',
                'public_key' => $centralKeys['public_key'],
            ],
            'handshake_proof' => [
                'payload' => $proofPayload,
                'signature' => $forgedSig,
            ],
        ];

        $centralFp = $this->service->computeFingerprint($centralKeys['public_key']);

        $response = $this->actingAs($this->operator)
            ->postJson(route('app.platform.integrations.xoftware.complete-pairing'), [
                'central_issuer' => 'https://www.xoftwarex.com',
                'pairing_response' => $centralResponse,
                'trusted_fingerprint' => $centralFp,
            ]);

        $response->assertStatus(422)
            ->assertJsonPath('status', 'error')
            ->assertJsonFragment([
                'message' => 'Central platform proof verification failed. Untrusted remote server signature.',
            ]);

        $trust->refresh();
        $this->assertFalse($trust->isPaired());
    }

    public function test_pairing_rejected_when_bridge_payload_has_unanchored_public_key(): void
    {
        $this->service->generatePairingRequest();
        $trust = SatellitePairingTrust::current();

        $centralKeys = $this->service->generateKeyPair();
        $proofPayload = "PAIRED:{$trust->deployment_uuid}:{$trust->satellite_public_key}:central-ed25519-v1";
        $validSig = $this->service->signDetached($proofPayload, $centralKeys['private_key']);

        $centralResponse = [
            'status' => 'paired',
            'deployment_uuid' => $trust->deployment_uuid,
            'central_identity' => [
                'issuer' => 'https://untrusted-attacker.internal',
                'key_id' => 'attacker-key-1',
                'public_key' => $centralKeys['public_key'],
            ],
            'handshake_proof' => [
                'payload' => $proofPayload,
                'signature' => $validSig,
            ],
        ];

        // Omit trusted_fingerprint and trusted_public_key: must be rejected fail-closed
        $response = $this->actingAs($this->operator)
            ->postJson(route('app.platform.integrations.xoftware.complete-pairing'), [
                'central_issuer' => 'https://untrusted-attacker.internal',
                'pairing_response' => $centralResponse,
            ]);

        $response->assertStatus(422)
            ->assertJsonPath('status', 'error')
            ->assertJsonFragment([
                'message' => 'Untrusted Central public key. Bridge response public key must be verified against an out-of-band fingerprint, pinned key, or Central authority discovery.',
            ]);

        $trust->refresh();
        $this->assertFalse($trust->isPaired());
    }

    public function test_key_rotation_preserves_previous_public_keys_for_grace(): void
    {
        $this->service->generatePairingRequest();
        $trust = SatellitePairingTrust::current();
        $originalPk = $trust->satellite_public_key;

        $response = $this->actingAs($this->operator)
            ->postJson(route('app.platform.integrations.xoftware.rotate-keys'));

        $response->assertStatus(200)
            ->assertJsonPath('status', 'success');

        $trust->refresh();
        $this->assertNotEquals($originalPk, $trust->satellite_public_key);
        $this->assertNotEmpty($trust->metadata['previous_keys']);
        $this->assertEquals($originalPk, $trust->metadata['previous_keys'][0]['public_key']);
    }

    public function test_disconnect_revokes_trust_and_clears_central_anchors(): void
    {
        $this->service->generatePairingRequest();
        $trust = SatellitePairingTrust::current();
        $trust->pairing_status = 'paired';
        $trust->central_public_key = 'test_pub_key';
        $trust->save();

        $response = $this->actingAs($this->operator)
            ->postJson(route('app.platform.integrations.xoftware.disconnect'));

        $response->assertStatus(200)
            ->assertJsonPath('status', 'success')
            ->assertJsonPath('data.status', 'revoked');

        $trust->refresh();
        $this->assertEquals('revoked', $trust->pairing_status);
        $this->assertNull($trust->central_public_key);
    }

    public function test_diagnostics_suite_executes_all_checks_with_zero_secret_leakage(): void
    {
        $this->service->generatePairingRequest();

        $response = $this->actingAs($this->operator)
            ->postJson(route('app.platform.integrations.xoftware.test-connection'));

        $response->assertStatus(200)
            ->assertJsonPath('status', 'success')
            ->assertJsonStructure([
                'data' => [
                    'is_paired',
                    'is_operational',
                    'is_reachable',
                    'checks' => [
                        'satellite_keypair',
                        'central_identity',
                        'central_reachability',
                        'jwks_resolution',
                        'm2m_signing',
                        'inbound_challenge',
                        'webhook_ed25519',
                        'entitlement_projection',
                        'audit_zero_leakage',
                    ],
                ],
            ]);

        // Verify zero leakage check passes
        $this->assertEquals('passed', $response->json('data.checks.audit_zero_leakage.status'));
    }

    public function test_generating_pairing_request_when_already_paired_preserves_active_trust(): void
    {
        // 1. Establish active paired trust
        $keys = $this->service->generateKeyPair();
        $trust = SatellitePairingTrust::create([
            'deployment_uuid' => 'ee4327ce-154a-41c9-a852-8b26356a782e',
            'deployment_name' => 'Active Clinic',
            'environment' => 'staging',
            'satellite_public_key' => $keys['public_key'],
            'satellite_private_key_ciphertext' => \Illuminate\Support\Facades\Crypt::encryptString($keys['private_key']),
            'central_issuer' => 'https://staging.xoftwarex.com',
            'central_public_key' => 'central-pk-123',
            'central_signing_kid' => 'kid-1',
            'pairing_status' => 'paired',
        ]);

        $activePublicKey = $trust->satellite_public_key;

        // 2. Generate a new pairing request while paired
        $data = $this->service->generatePairingRequest('Active Clinic', 'staging');

        $trust->refresh();

        // 3. MANDATORY INVARIANT: Active pairing MUST NOT be modified or desynchronized!
        $this->assertTrue($data['is_staged']);
        $this->assertEquals('paired', $trust->pairing_status);
        $this->assertEquals($activePublicKey, $trust->satellite_public_key);
        $this->assertNotEquals($data['satellite_public_key'], $trust->satellite_public_key);
        $this->assertNotEmpty($trust->metadata['staged_pairing']);
        $this->assertEquals($data['satellite_public_key'], $trust->metadata['staged_pairing']['public_key']);

        // 4. Cancel staged pairing
        $cancelResult = $this->service->cancelStagedPairing();
        $this->assertEquals('success', $cancelResult['status']);

        $trust->refresh();
        $this->assertEquals('paired', $trust->pairing_status);
        $this->assertEquals($activePublicKey, $trust->satellite_public_key);
        $this->assertArrayNotHasKey('staged_pairing', $trust->metadata ?? []);
    }
}
