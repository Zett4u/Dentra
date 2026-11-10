<?php

namespace Tests\Feature\Security;

use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\ProcessedWebhookEvent;
use App\Models\Tenant;
use App\Models\TenantSubscription;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class WebhookSecurityTest extends TestCase
{
    use RefreshDatabase;

    private string $secret = 'xoftware_webhook_secret_key_32_bytes_clinic';

    private Tenant $tenant;

    protected function setUp(): void
    {
        parent::setUp();

        config(['services.xoftware.webhook_secret' => $this->secret]);
        config(['services.xoftware.issuer' => 'xoftware_x']);

        $this->tenant = Tenant::create([
            'name' => 'Webhook Test Tenant',
            'slug' => 'webhook-test',
            'status' => 'active',
        ]);
    }

    private function generateSignature(string $webhookId, string $rawPayload, int $timestamp): string
    {
        return hash_hmac('sha256', "{$timestamp}.{$webhookId}.{$rawPayload}", $this->secret);
    }

    public function test_valid_signed_webhook_is_processed_and_persisted_in_mysql(): void
    {
        $webhookId = 'whk_'.Str::uuid();
        $timestamp = time();
        $payload = json_encode([
            'event_type' => 'subscription.updated',
            'tenant_id' => $this->tenant->id,
            'status' => 'active',
            'plan_code' => 'pro_tier',
            'valid_until' => now()->addDays(30)->toIso8601String(),
        ]);

        $signature = $this->generateSignature($webhookId, $payload, $timestamp);

        $response = $this->postJson('/api/v1/webhooks/xoftware', json_decode($payload, true), [
            'X-Webhook-ID' => $webhookId,
            'X-Webhook-Timestamp' => $timestamp,
            'X-Webhook-Signature' => $signature,
            'X-Webhook-Issuer' => 'xoftware_x',
        ]);

        $response->assertStatus(200);
        $response->assertJson([
            'status' => 'processed',
            'webhook_id' => $webhookId,
        ]);

        // Verify MySQL durable idempotency record
        $this->assertDatabaseHas('processed_webhook_events', [
            'webhook_id' => $webhookId,
            'event_type' => 'subscription.updated',
            'tenant_id' => $this->tenant->id,
            'status' => 'processed',
        ]);

        // Verify business mutation took effect
        $this->assertDatabaseHas('tenant_subscriptions', [
            'tenant_id' => $this->tenant->id,
            'status' => 'active',
            'plan_code' => 'pro_tier',
        ]);
    }

    public function test_missing_webhook_headers_returns_400(): void
    {
        $response = $this->postJson('/api/v1/webhooks/xoftware', ['event_type' => 'test']);
        $response->assertStatus(400);
        $response->assertJson(['error' => 'MISSING_WEBHOOK_HEADERS']);
    }

    public function test_invalid_webhook_issuer_returns_403(): void
    {
        $webhookId = 'whk_'.Str::uuid();
        $timestamp = time();
        $payload = json_encode(['event_type' => 'test']);
        $signature = $this->generateSignature($webhookId, $payload, $timestamp);

        $response = $this->postJson('/api/v1/webhooks/xoftware', json_decode($payload, true), [
            'X-Webhook-ID' => $webhookId,
            'X-Webhook-Timestamp' => $timestamp,
            'X-Webhook-Signature' => $signature,
            'X-Webhook-Issuer' => 'unauthorized_attacker_issuer',
        ]);

        $response->assertStatus(403);
        $response->assertJson(['error' => 'INVALID_WEBHOOK_ISSUER']);
    }

    public function test_tampered_payload_or_invalid_signature_returns_401(): void
    {
        $webhookId = 'whk_'.Str::uuid();
        $timestamp = time();
        $payload = json_encode(['event_type' => 'test']);

        $response = $this->postJson('/api/v1/webhooks/xoftware', json_decode($payload, true), [
            'X-Webhook-ID' => $webhookId,
            'X-Webhook-Timestamp' => $timestamp,
            'X-Webhook-Signature' => 'invalid_forged_signature_hash',
            'X-Webhook-Issuer' => 'xoftware_x',
        ]);

        $response->assertStatus(401);
        $response->assertJson(['error' => 'INVALID_WEBHOOK_SIGNATURE']);
    }

    public function test_expired_timestamp_drift_exceeding_300s_returns_401(): void
    {
        $webhookId = 'whk_'.Str::uuid();
        $staleTimestamp = time() - 360; // 6 minutes ago
        $payload = json_encode(['event_type' => 'test']);
        $signature = $this->generateSignature($webhookId, $payload, $staleTimestamp);

        $response = $this->postJson('/api/v1/webhooks/xoftware', json_decode($payload, true), [
            'X-Webhook-ID' => $webhookId,
            'X-Webhook-Timestamp' => $staleTimestamp,
            'X-Webhook-Signature' => $signature,
            'X-Webhook-Issuer' => 'xoftware_x',
        ]);

        $response->assertStatus(401);
        $response->assertJson(['error' => 'INVALID_WEBHOOK_SIGNATURE']);
    }

    public function test_duplicate_webhook_is_handled_idempotently_via_mysql_without_duplicate_mutations(): void
    {
        $webhookId = 'whk_durable_'.Str::uuid();
        $timestamp = time();
        $payload = json_encode([
            'event_type' => 'subscription.updated',
            'tenant_id' => $this->tenant->id,
            'status' => 'expired',
            'plan_code' => 'basic_plan',
        ]);
        $signature = $this->generateSignature($webhookId, $payload, $timestamp);

        // First attempt -> processes successfully
        $res1 = $this->postJson('/api/v1/webhooks/xoftware', json_decode($payload, true), [
            'X-Webhook-ID' => $webhookId,
            'X-Webhook-Timestamp' => $timestamp,
            'X-Webhook-Signature' => $signature,
            'X-Webhook-Issuer' => 'xoftware_x',
        ]);
        $res1->assertStatus(200);
        $res1->assertJson(['status' => 'processed']);

        // Second attempt (replay) -> handled idempotently, acknowledged with 200
        $res2 = $this->postJson('/api/v1/webhooks/xoftware', json_decode($payload, true), [
            'X-Webhook-ID' => $webhookId,
            'X-Webhook-Timestamp' => $timestamp,
            'X-Webhook-Signature' => $signature,
            'X-Webhook-Issuer' => 'xoftware_x',
        ]);
        $res2->assertStatus(200);
        $res2->assertJson(['status' => 'acknowledged']);

        // Exactly 1 record in MySQL
        $this->assertEquals(1, ProcessedWebhookEvent::where('webhook_id', $webhookId)->count());
    }

    public function test_adversarial_replay_with_altered_webhook_id_fails_cryptographically(): void
    {
        $originalWebhookId = 'whk_'.Str::uuid();
        $timestamp = time();
        $payload = json_encode(['event_type' => 'test']);

        // Generate valid signature for the original webhook ID
        $signature = $this->generateSignature($originalWebhookId, $payload, $timestamp);

        // Attacker intercepts and tries to replay with a NEW webhook ID to bypass idempotency
        $attackerWebhookId = 'whk_attacker_'.Str::uuid();

        $response = $this->postJson('/api/v1/webhooks/xoftware', json_decode($payload, true), [
            'X-Webhook-ID' => $attackerWebhookId,
            'X-Webhook-Timestamp' => $timestamp,
            'X-Webhook-Signature' => $signature,
            'X-Webhook-Issuer' => 'xoftware_x',
        ]);

        // Must fail with 401 because the signature doesn't match the new webhook ID
        $response->assertStatus(401);
        $response->assertJson(['error' => 'INVALID_WEBHOOK_SIGNATURE']);
    }

    public function test_cloudevents_subscription_updated_resolves_tenant_via_organization_uuid(): void
    {
        $orgUuid = (string) Str::uuid();
        $this->tenant->update(['xoftware_org_id' => $orgUuid]);

        $webhookId = 'whk_ce_'.Str::uuid();
        $timestamp = time();
        $payload = json_encode([
            'specversion' => '1.0',
            'id' => $webhookId,
            'type' => 'subscription.updated',
            'source' => 'https://staging.xoftwarex.com',
            'time' => now()->toIso8601String(),
            'data' => [
                'organization_uuid' => $orgUuid,
                'status' => 'active',
                'plan_code' => 'enterprise_clinic',
                'valid_until' => now()->addDays(90)->toIso8601String(),
            ],
        ]);

        $signature = $this->generateSignature($webhookId, $payload, $timestamp);

        config(['services.xoftware_x.issuer' => 'https://staging.xoftwarex.com']);

        $response = $this->postJson('/api/v1/webhooks/xoftware', json_decode($payload, true), [
            'X-Webhook-ID' => $webhookId,
            'X-Webhook-Timestamp' => $timestamp,
            'X-Webhook-Signature' => $signature,
            'X-Webhook-Issuer' => 'https://staging.xoftwarex.com',
        ]);

        $response->assertStatus(200);
        $response->assertJson(['status' => 'processed']);

        $this->assertDatabaseHas('tenant_subscriptions', [
            'tenant_id' => $this->tenant->id,
            'status' => 'active',
            'plan_code' => 'enterprise_clinic',
        ]);
    }

    public function test_stale_out_of_order_webhook_is_safely_ignored(): void
    {
        // Tenant currently synced at now()
        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'pro_tier',
            'status' => 'active',
            'effective_from' => now()->subMonths(1),
            'last_synced_at' => now(),
        ]);

        $webhookId = 'whk_stale_'.Str::uuid();
        $timestamp = time();
        // Stale event dated 2 hours ago
        $payload = json_encode([
            'event_type' => 'subscription.updated',
            'tenant_id' => $this->tenant->id,
            'status' => 'expired',
            'plan_code' => 'downgraded_tier',
            'time' => now()->subHours(2)->toIso8601String(),
        ]);

        $signature = $this->generateSignature($webhookId, $payload, $timestamp);

        $response = $this->postJson('/api/v1/webhooks/xoftware', json_decode($payload, true), [
            'X-Webhook-ID' => $webhookId,
            'X-Webhook-Timestamp' => $timestamp,
            'X-Webhook-Signature' => $signature,
            'X-Webhook-Issuer' => 'xoftware_x',
        ]);

        $response->assertStatus(200);
        $response->assertJson(['status' => 'processed']);

        // Database status must REMAIN active (not overwritten by stale 'expired' event)
        $this->assertDatabaseHas('tenant_subscriptions', [
            'tenant_id' => $this->tenant->id,
            'status' => 'active',
            'plan_code' => 'pro_tier',
        ]);
    }

    public function test_xoftware_native_headers_and_signature_format_are_accepted(): void
    {
        $webhookId = 'whk_native_'.Str::uuid();
        $timestamp = time();
        $payload = json_encode([
            'type' => 'subscription.updated',
            'tenant_id' => $this->tenant->id,
            'status' => 'grace_period',
            'plan_code' => 'grace_tier',
        ]);

        // Xoftware X signature formula: timestamp.rawPayload
        $rawSig = hash_hmac('sha256', "{$timestamp}.{$payload}", $this->secret);
        $xoftwareSigHeader = "t={$timestamp},v1={$rawSig}";

        $response = $this->postJson('/api/v1/webhooks/xoftware', json_decode($payload, true), [
            'X-Xoftware-Delivery' => $webhookId,
            'X-Xoftware-Signature' => $xoftwareSigHeader,
            'X-Webhook-Issuer' => 'xoftware_x',
        ]);

        $response->assertStatus(200);
        $response->assertJson(['status' => 'processed']);

        $this->assertDatabaseHas('tenant_subscriptions', [
            'tenant_id' => $this->tenant->id,
            'status' => 'grace_period',
        ]);
    }

    public function test_suspended_status_is_preserved_distinctly_from_expired_and_cancelled(): void
    {
        $webhookId = 'whk_susp_'.Str::uuid();
        $timestamp = time();
        $payload = json_encode([
            'type' => 'subscription.updated',
            'tenant_id' => $this->tenant->id,
            'status' => 'suspended',
            'plan_code' => 'pro_tier',
        ]);

        $rawSig = hash_hmac('sha256', "{$timestamp}.{$payload}", $this->secret);
        $xoftwareSigHeader = "t={$timestamp},v1={$rawSig}";

        $response = $this->postJson('/api/v1/webhooks/xoftware', json_decode($payload, true), [
            'X-Xoftware-Delivery' => $webhookId,
            'X-Xoftware-Signature' => $xoftwareSigHeader,
            'X-Webhook-Issuer' => 'xoftware_x',
        ]);

        $response->assertStatus(200);
        $response->assertJson(['status' => 'processed']);

        // Must be saved explicitly as 'suspended' in database, NOT conflated with 'expired'
        $this->assertDatabaseHas('tenant_subscriptions', [
            'tenant_id' => $this->tenant->id,
            'status' => 'suspended',
        ]);

        $provider = app(EntitlementResolver::class);
        $access = $provider->resolveForTenant((int) $this->tenant->id);
        $this->assertEquals(SubscriptionState::SUSPENDED, $access->getSubscriptionState());
        $this->assertTrue($access->getSubscriptionState()->isSuspended());
        $this->assertFalse($access->getSubscriptionState()->allowsOperationalWrites());
        $this->assertTrue($access->getSubscriptionState()->allowsDataExport());
        $this->assertTrue($access->getSubscriptionState()->isReadOnlyMode());
    }

    public function test_out_of_order_event_cannot_reactivate_suspended_or_expired_tenant(): void
    {
        // Tenant is currently suspended and synced at now()
        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'pro_tier',
            'status' => 'suspended',
            'effective_from' => now()->subMonths(2),
            'last_synced_at' => now(),
        ]);

        $webhookId = 'whk_stale_reactivate_'.Str::uuid();
        $timestamp = time();
        // Stale event dated 2 hours ago claiming the tenant is active
        $payload = json_encode([
            'event_type' => 'subscription.updated',
            'tenant_id' => $this->tenant->id,
            'status' => 'active',
            'plan_code' => 'pro_tier',
            'time' => now()->subHours(2)->toIso8601String(),
        ]);

        $signature = $this->generateSignature($webhookId, $payload, $timestamp);

        $response = $this->postJson('/api/v1/webhooks/xoftware', json_decode($payload, true), [
            'X-Webhook-ID' => $webhookId,
            'X-Webhook-Timestamp' => $timestamp,
            'X-Webhook-Signature' => $signature,
            'X-Webhook-Issuer' => 'xoftware_x',
        ]);

        $response->assertStatus(200);
        $response->assertJson(['status' => 'processed']);

        // Database status must REMAIN suspended (reactivation attempt blocked by anti-reactivation guard)
        $this->assertDatabaseHas('tenant_subscriptions', [
            'tenant_id' => $this->tenant->id,
            'status' => 'suspended',
        ]);
    }

    public function test_malformed_xoftware_signature_header_is_rejected(): void
    {
        $webhookId = 'whk_malformed_'.Str::uuid();
        $payload = ['event_type' => 'test'];

        $response = $this->postJson('/api/v1/webhooks/xoftware', $payload, [
            'X-Xoftware-Delivery' => $webhookId,
            'X-Xoftware-Signature' => 'malformed_signature_without_timestamp_or_version',
            'X-Webhook-Issuer' => 'xoftware_x',
        ]);

        // Malformed signature header must be rejected immediately
        $response->assertStatus(400);
    }

    public function test_dual_key_rotation_accepts_previous_and_active_hmac_secrets_while_failing_closed_when_unconfigured(): void
    {
        $activeSecret = 'xoftware_active_secret_v2_32_bytes_key';
        $previousSecret = 'xoftware_previous_secret_v1_32_bytes_key';
        config([
            'services.xoftware.webhook_secret' => $activeSecret,
            'services.xoftware.webhook_previous_secret' => $previousSecret,
        ]);

        // 1. Previous grace secret with v1 signature must succeed
        $whkOld = 'whk_rot_old_'.Str::uuid();
        $ts1 = time() - 20;
        $raw1 = json_encode([
            'type' => 'subscription.updated',
            'tenant_id' => $this->tenant->id,
            'status' => 'active',
            'plan_code' => 'pro_tier',
            'time' => date('c', $ts1),
        ]);
        $sigOld = hash_hmac('sha256', "{$ts1}.{$raw1}", $previousSecret);

        $this->call('POST', '/api/v1/webhooks/xoftware', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_XOFTWARE_DELIVERY' => $whkOld,
            'HTTP_X_XOFTWARE_SIGNATURE' => "t={$ts1},v1={$sigOld}",
            'HTTP_X_WEBHOOK_ISSUER' => 'xoftware_x',
        ], $raw1)->assertStatus(200);

        // 2. Active secret with v2 versioned signature & fallback header must succeed
        $whkNew = 'whk_rot_new_'.Str::uuid();
        $ts2 = time() - 10;
        $raw2 = json_encode([
            'type' => 'subscription.updated',
            'tenant_id' => $this->tenant->id,
            'status' => 'grace_period',
            'plan_code' => 'pro_tier',
            'time' => date('c', $ts2),
        ]);
        $sigNew = hash_hmac('sha256', "{$ts2}.{$raw2}", $activeSecret);

        $this->call('POST', '/api/v1/webhooks/xoftware', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_XOFTWARE_DELIVERY' => $whkNew,
            'HTTP_X_XOFTWARE_SIGNATURE' => "t={$ts2},v2={$sigNew}",
            'HTTP_X_WEBHOOK_ISSUER' => 'xoftware_x',
        ], $raw2)->assertStatus(200);

        $this->assertDatabaseHas('tenant_subscriptions', [
            'tenant_id' => $this->tenant->id,
            'status' => 'grace_period',
        ]);

        // 3. X-Signature-HMAC-SHA256 fallback header works with active key
        $whkFallback = 'whk_rot_fb_'.Str::uuid();
        $ts3 = time();
        $raw3 = json_encode([
            'type' => 'subscription.updated',
            'tenant_id' => $this->tenant->id,
            'status' => 'active',
            'plan_code' => 'pro_tier',
            'time' => date('c', $ts3),
        ]);
        $sigFallback = hash_hmac('sha256', "{$ts3}.{$whkFallback}.{$raw3}", $activeSecret);

        $this->call('POST', '/api/v1/webhooks/xoftware', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_WEBHOOK_ID' => $whkFallback,
            'HTTP_X_WEBHOOK_TIMESTAMP' => (string) $ts3,
            'HTTP_X_SIGNATURE_HMAC_SHA256' => $sigFallback,
            'HTTP_X_WEBHOOK_ISSUER' => 'xoftware_x',
        ], $raw3)->assertStatus(200);

        // 4. Separate mismatch vs expired drift diagnostics remain fail-closed 401
        $this->call('POST', '/api/v1/webhooks/xoftware', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_WEBHOOK_ID' => 'whk_bad_'.Str::uuid(),
            'HTTP_X_WEBHOOK_TIMESTAMP' => (string) $ts3,
            'HTTP_X_SIGNATURE_HMAC_SHA256' => 'forged_sig',
            'HTTP_X_WEBHOOK_ISSUER' => 'xoftware_x',
        ], $raw3)
            ->assertStatus(401)
            ->assertJson(['error' => 'INVALID_WEBHOOK_SIGNATURE', 'reason' => 'signature_mismatch']);

        $expiredTs = time() - 400;
        $this->call('POST', '/api/v1/webhooks/xoftware', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_WEBHOOK_ID' => 'whk_exp_'.Str::uuid(),
            'HTTP_X_WEBHOOK_TIMESTAMP' => (string) $expiredTs,
            'HTTP_X_SIGNATURE_HMAC_SHA256' => hash_hmac('sha256', "{$expiredTs}.whk.{$raw3}", $activeSecret),
            'HTTP_X_WEBHOOK_ISSUER' => 'xoftware_x',
        ], $raw3)
            ->assertStatus(401)
            ->assertJson(['error' => 'INVALID_WEBHOOK_SIGNATURE', 'reason' => 'timestamp_drift_exceeded']);

        // 5. Clearing both secrets MUST still fail closed (401)
        config([
            'services.xoftware.webhook_secret' => null,
            'services.xoftware.webhook_previous_secret' => null,
        ]);

        $this->call('POST', '/api/v1/webhooks/xoftware', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_WEBHOOK_ID' => 'whk_unconf_'.Str::uuid(),
            'HTTP_X_WEBHOOK_TIMESTAMP' => (string) $ts3,
            'HTTP_X_SIGNATURE_HMAC_SHA256' => $sigFallback,
            'HTTP_X_WEBHOOK_ISSUER' => 'xoftware_x',
        ], $raw3)->assertStatus(401);
    }

    public function test_health_check_endpoint_reports_webhook_configuration_from_active_and_previous_secret_keys(): void
    {
        config([
            'services.xoftware.webhook_secret' => 'configured_secret_value',
            'services.xoftware.webhook_previous_secret' => null,
            'services.xoftware_x.jwks_url' => null,
        ]);

        $this->getJson('/api/health')
            ->assertOk()
            ->assertJsonPath('status', 'ok')
            ->assertJsonPath('central_integration.webhook_verification_configured', true);

        config([
            'services.xoftware.webhook_secret' => null,
            'services.xoftware.webhook_previous_secret' => null,
            'services.xoftware_x.jwks_url' => null,
        ]);

        $this->getJson('/api/v1/health')
            ->assertOk()
            ->assertJsonPath('central_integration.webhook_verification_configured', false);
    }
}
