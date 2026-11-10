<?php

declare(strict_types=1);

namespace Tests\Feature\Webhook;

use App\Domains\Satellite\Services\SatellitePairingService;
use App\Models\SatellitePairingTrust;
use App\Models\Tenant;
use App\Models\TenantSubscription;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Str;
use Tests\TestCase;

class SatelliteEd25519WebhookTest extends TestCase
{
    use DatabaseTransactions;

    private SatellitePairingService $pairingService;
    private Tenant $tenant;
    private array $centralKeys;

    protected function setUp(): void
    {
        parent::setUp();
        $this->pairingService = app(SatellitePairingService::class);

        $this->tenant = Tenant::create([
            'name' => 'Smile Webhook Clinic',
            'slug' => 'smile-webhook-' . uniqid(),
            'xoftware_org_id' => 'org_' . Str::uuid(),
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'pro',
            'status' => 'active',
            'effective_from' => now()->subDays(10),
            'expires_at' => now()->addDays(350),
            'subscription_version' => 1,
        ]);

        // Establish paired trust with simulated Central platform
        $this->centralKeys = $this->pairingService->generateKeyPair();
        $satKeys = $this->pairingService->generateKeyPair();

        $trust = SatellitePairingTrust::create([
            'deployment_uuid' => (string) Str::uuid(),
            'deployment_name' => 'DENTRA Test Deployment',
            'environment' => 'testing',
            'satellite_public_key' => $satKeys['public_key'],
            'satellite_private_key_ciphertext' => encrypt($satKeys['private_key']),
            'central_issuer' => 'https://www.xoftwarex.com',
            'central_public_key' => $this->centralKeys['public_key'],
            'central_signing_kid' => 'central-ed25519-v1',
            'central_fingerprint' => $this->pairingService->computeFingerprint($this->centralKeys['public_key']),
            'pairing_status' => 'paired',
        ]);
    }

    public function test_incoming_webhook_verified_with_ed25519_signature(): void
    {
        $timestamp = time();
        $webhookId = 'wh_ed25519_' . Str::uuid();
        $payload = [
            'event_type' => 'entitlement.updated',
            'organization_uuid' => $this->tenant->xoftware_org_id,
            'status' => 'active',
            'plan_code' => 'enterprise',
            'granted' => true,
        ];
        $rawPayload = json_encode($payload);

        // Sign with Central private key: timestamp.payload
        $messageToSign = "{$timestamp}.{$rawPayload}";
        $signature = $this->pairingService->signDetached($messageToSign, $this->centralKeys['private_key']);

        $response = $this->call(
            'POST',
            '/api/v1/webhooks/xoftware',
            [],
            [],
            [],
            [
                'CONTENT_TYPE' => 'application/json',
                'HTTP_ACCEPT' => 'application/json',
                'HTTP_X_SIGNATURE_ED25519' => $signature,
                'HTTP_X_SIGNATURE_ALGORITHM' => 'Ed25519',
                'HTTP_X_WEBHOOK_TIMESTAMP' => (string) $timestamp,
                'HTTP_X_WEBHOOK_ID' => $webhookId,
                'HTTP_X_WEBHOOK_ISSUER' => 'https://www.xoftwarex.com',
            ],
            $rawPayload
        );

        $response->assertStatus(200)
            ->assertJsonPath('status', 'processed');

        $sub = TenantSubscription::where('tenant_id', $this->tenant->id)->first();
        $this->assertEquals('enterprise', $sub->plan_code);
    }

    public function test_ed25519_webhook_with_forged_signature_rejected(): void
    {
        $timestamp = time();
        $webhookId = 'wh_forged_' . Str::uuid();
        $payload = [
            'event_type' => 'entitlement.updated',
            'organization_uuid' => $this->tenant->xoftware_org_id,
            'status' => 'active',
        ];
        $rawPayload = json_encode($payload);

        $otherKeys = $this->pairingService->generateKeyPair();
        $forgedSignature = $this->pairingService->signDetached("{$timestamp}.{$rawPayload}", $otherKeys['private_key']);

        $response = $this->call(
            'POST',
            '/api/v1/webhooks/xoftware',
            [],
            [],
            [],
            [
                'CONTENT_TYPE' => 'application/json',
                'HTTP_ACCEPT' => 'application/json',
                'HTTP_X_SIGNATURE_ED25519' => $forgedSignature,
                'HTTP_X_SIGNATURE_ALGORITHM' => 'Ed25519',
                'HTTP_X_WEBHOOK_TIMESTAMP' => (string) $timestamp,
                'HTTP_X_WEBHOOK_ID' => $webhookId,
                'HTTP_X_WEBHOOK_ISSUER' => 'https://www.xoftwarex.com',
            ],
            $rawPayload
        );

        $response->assertStatus(401)
            ->assertJsonPath('error', 'INVALID_WEBHOOK_SIGNATURE')
            ->assertJsonFragment([
                'message' => 'Webhook Ed25519 signature verification failed.',
            ]);
    }
}

