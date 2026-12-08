<?php

namespace Tests\Feature\Subscription;

use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\SseEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Tests\TestCase;

class RealtimeSubscriptionSyncTest extends TestCase
{
    use RefreshDatabase;

    private string $secret = 'xoftware_webhook_secret_key_32_bytes_clinic';

    private Tenant $tenant;

    private string $orgUuid;

    private string $subUuid;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();

        config(['services.xoftware.webhook_secret' => $this->secret]);
        config(['services.xoftware.issuer' => 'xoftware_x']);

        $this->orgUuid = (string) Str::uuid();
        $this->subUuid = (string) Str::uuid();

        $this->tenant = Tenant::create([
            'name' => 'Realtime Clinic Dental',
            'slug' => 'realtime-clinic',
            'status' => 'active',
            'xoftware_org_id' => $this->orgUuid,
        ]);

        $this->owner = new User([
            'first_name' => 'Clinic',
            'last_name' => 'Owner',
            'role' => 'admin',
            'status' => 'active',
        ]);
        $this->owner->setEmailAddress('owner@realtime-clinic.com');
        $this->owner->save();

        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->owner->id,
            'role' => 'org_owner',
            'status' => 'active',
        ]);
    }

    private function generateSignature(string $webhookId, string $rawPayload, int $timestamp): string
    {
        return hash_hmac('sha256', "{$timestamp}.{$webhookId}.{$rawPayload}", $this->secret);
    }

    public function test_authoritative_signed_cloudevent_adjusts_subscription_and_emits_outbox_event(): void
    {
        // Initial subscription at version 1
        $subscription = TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'plan_starter_dentra',
            'status' => SubscriptionState::ACTIVE,
            'subscription_version' => 1,
            'external_subscription_id' => $this->subUuid,
            'effective_from' => now()->subDays(10),
            'expires_at' => now()->addDays(20),
            'last_synced_at' => now()->subDays(1),
        ]);

        $webhookId = (string) Str::uuid();
        $timestamp = time();
        $newExpiry = now()->addDays(50)->toIso8601String();

        $cloudEvent = [
            'specversion' => '1.0',
            'id' => (string) Str::uuid(),
            'type' => 'subscription.term_adjusted',
            'event_type' => 'subscription.term_adjusted',
            'source' => 'https://staging.xoftwarex.com',
            'time' => now()->toIso8601String(),
            'datacontenttype' => 'application/json',
            'version' => 2,
            'data' => [
                'organization_uuid' => $this->orgUuid,
                'subscription_uuid' => $this->subUuid,
                'status' => 'active',
                'version' => 2,
                'plan_code' => 'plan_enterprise_dentra',
                'current_period_end' => $newExpiry,
                'expires_at' => $newExpiry,
                'action' => 'add_days',
                'days_adjusted' => 30,
                'reason' => 'Administrative trial extension',
                'granted' => true,
            ],
        ];

        $rawPayload = json_encode($cloudEvent);
        $signature = $this->generateSignature($webhookId, $rawPayload, $timestamp);

        $response = $this->call('POST', '/api/v1/webhooks/xoftware', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_WEBHOOK_ID' => $webhookId,
            'HTTP_X_WEBHOOK_TIMESTAMP' => $timestamp,
            'HTTP_X_WEBHOOK_SIGNATURE' => $signature,
            'HTTP_X_WEBHOOK_ISSUER' => 'xoftware_x',
        ], $rawPayload);

        $response->assertStatus(200);
        $response->assertJson([
            'status' => 'processed',
            'webhook_id' => $webhookId,
            'persisted_version' => 2,
            'tenant_id' => $this->tenant->id,
        ]);

        // Verify database persistence
        $freshSub = $subscription->fresh();
        $this->assertEquals(2, $freshSub->subscription_version);
        $this->assertEquals('plan_enterprise_dentra', $freshSub->plan_code);
        $this->assertEquals(SubscriptionState::ACTIVE, $freshSub->status);
        $this->assertEquals(Carbon::parse($newExpiry)->toDateTimeString(), $freshSub->expires_at->toDateTimeString());

        // Verify transactional outbox SseEvent was created
        $this->assertDatabaseHas('sse_events', [
            'tenant_id' => $this->tenant->id,
            'event_type' => 'subscription.updated',
        ]);

        $sseEvent = SseEvent::where('tenant_id', $this->tenant->id)
            ->where('event_type', 'subscription.updated')
            ->latest('id')
            ->first();

        $this->assertNotNull($sseEvent);
        $this->assertEquals('active', $sseEvent->payload['subscription_state']);
        $this->assertEquals('plan_enterprise_dentra', $sseEvent->payload['plan_code']);
        $this->assertEquals(2, $sseEvent->payload['version']);
        $this->assertTrue($sseEvent->payload['allows_write']);
        $this->assertFalse($sseEvent->payload['is_read_only']);
    }

    public function test_duplicate_webhook_is_acknowledged_idempotently_without_duplicate_outbox_records(): void
    {
        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'plan_pro_dentra',
            'status' => SubscriptionState::ACTIVE,
            'subscription_version' => 1,
            'external_subscription_id' => $this->subUuid,
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addDays(25),
        ]);

        $webhookId = (string) Str::uuid();
        $timestamp = time();

        $payloadData = [
            'type' => 'subscription.updated',
            'organization_uuid' => $this->orgUuid,
            'subscription_uuid' => $this->subUuid,
            'status' => 'active',
            'version' => 2,
            'plan_code' => 'plan_pro_dentra',
            'expires_at' => now()->addDays(30)->toIso8601String(),
        ];
        $rawPayload = json_encode($payloadData);
        $signature = $this->generateSignature($webhookId, $rawPayload, $timestamp);

        $headers = [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_WEBHOOK_ID' => $webhookId,
            'HTTP_X_WEBHOOK_TIMESTAMP' => $timestamp,
            'HTTP_X_WEBHOOK_SIGNATURE' => $signature,
            'HTTP_X_WEBHOOK_ISSUER' => 'xoftware_x',
        ];

        // First delivery
        $res1 = $this->call('POST', '/api/v1/webhooks/xoftware', [], [], [], $headers, $rawPayload);
        $res1->assertStatus(200);
        $res1->assertJson(['status' => 'processed']);

        $outboxCountAfterFirst = SseEvent::where('tenant_id', $this->tenant->id)
            ->where('event_type', 'subscription.updated')
            ->count();
        $this->assertEquals(1, $outboxCountAfterFirst);

        // Second delivery (duplicate delivery ID)
        $res2 = $this->call('POST', '/api/v1/webhooks/xoftware', [], [], [], $headers, $rawPayload);
        $res2->assertStatus(200);
        $res2->assertJson(['status' => 'acknowledged']);

        // Outbox count must remain 1
        $outboxCountAfterSecond = SseEvent::where('tenant_id', $this->tenant->id)
            ->where('event_type', 'subscription.updated')
            ->count();
        $this->assertEquals(1, $outboxCountAfterSecond);
    }

    public function test_stale_or_lower_subscription_version_is_safely_ignored(): void
    {
        // Already at version 5
        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'plan_enterprise_dentra',
            'status' => SubscriptionState::ACTIVE,
            'subscription_version' => 5,
            'external_subscription_id' => $this->subUuid,
            'effective_from' => now()->subDays(10),
            'expires_at' => now()->addDays(90),
            'last_synced_at' => now(),
        ]);

        $webhookId = (string) Str::uuid();
        $timestamp = time();

        // Stale event carrying version 3 attempting retrograde downgrade
        $payloadData = [
            'type' => 'subscription.updated',
            'organization_uuid' => $this->orgUuid,
            'subscription_uuid' => $this->subUuid,
            'status' => 'suspended',
            'version' => 3,
            'plan_code' => 'plan_starter_dentra',
            'time' => now()->subMinutes(10)->toIso8601String(),
        ];
        $rawPayload = json_encode($payloadData);
        $signature = $this->generateSignature($webhookId, $rawPayload, $timestamp);

        $response = $this->call('POST', '/api/v1/webhooks/xoftware', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_WEBHOOK_ID' => $webhookId,
            'HTTP_X_WEBHOOK_TIMESTAMP' => $timestamp,
            'HTTP_X_WEBHOOK_SIGNATURE' => $signature,
            'HTTP_X_WEBHOOK_ISSUER' => 'xoftware_x',
        ], $rawPayload);

        $response->assertStatus(200);
        $response->assertJson([
            'status' => 'acknowledged',
            'persisted_version' => 5,
        ]);

        // Subscription must NOT have regressed to suspended or plan_starter
        $this->assertDatabaseHas('tenant_subscriptions', [
            'tenant_id' => $this->tenant->id,
            'subscription_version' => 5,
            'status' => 'active',
            'plan_code' => 'plan_enterprise_dentra',
        ]);
    }

    public function test_unresolved_tenant_returns_422(): void
    {
        $unknownSubUuid = (string) Str::uuid();
        $webhookId = (string) Str::uuid();
        $timestamp = time();

        $payloadData = [
            'type' => 'subscription.updated',
            'subscription_uuid' => $unknownSubUuid,
            'status' => 'active',
            'version' => 2,
            'plan_code' => 'plan_pro_dentra',
        ];
        $rawPayload = json_encode($payloadData);
        $signature = $this->generateSignature($webhookId, $rawPayload, $timestamp);

        $response = $this->call('POST', '/api/v1/webhooks/xoftware', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_WEBHOOK_ID' => $webhookId,
            'HTTP_X_WEBHOOK_TIMESTAMP' => $timestamp,
            'HTTP_X_WEBHOOK_SIGNATURE' => $signature,
            'HTTP_X_WEBHOOK_ISSUER' => 'xoftware_x',
        ], $rawPayload);

        $response->assertStatus(422);
        $response->assertJson(['error' => 'UNRESOLVED_TENANT_BINDING']);
    }

    public function test_active_sse_stream_replays_missed_events_with_last_event_id(): void
    {
        // Seed baseline event
        SseEvent::create([
            'tenant_id' => $this->tenant->id,
            'event_type' => 'baseline',
            'payload' => [],
            'created_at' => now(),
            'published_at' => now(),
        ]);

        // Create subscription.updated event
        $event = SseEvent::create([
            'tenant_id' => $this->tenant->id,
            'event_type' => 'subscription.updated',
            'payload' => [
                'subscription_state' => 'active',
                'plan_code' => 'plan_enterprise_dentra',
                'version' => 7,
                'allows_write' => true,
                'is_read_only' => false,
            ],
            'created_at' => now(),
            'published_at' => now(),
        ]);

        $this->actingAs($this->owner);

        $response = $this->withHeaders([
            'Last-Event-ID' => (string) ($event->id - 1),
            'X-SSE-Test-Mode' => 'true',
        ])->get('/api/v1/sse');

        $response->assertStatus(200);
        $content = $response->streamedContent();

        $this->assertStringContainsString('event: subscription.updated', $content);
        $this->assertStringContainsString("id: {$event->id}", $content);
        $this->assertStringContainsString('plan_enterprise_dentra', $content);
    }

    public function test_sse_rejects_query_string_token_with_401(): void
    {
        $this->actingAs($this->owner);

        // Security Gate 2: Prohibit secrets in URL query string
        $response = $this->get('/api/v1/sse?token=malicious_or_leaked_token');
        $response->assertStatus(401);
    }

    public function test_sse_rejects_unauthenticated_request_with_401(): void
    {
        $response = $this->get('/api/v1/sse');
        $response->assertStatus(401);
    }

    public function test_sse_rejects_revoked_tenant_membership_with_403(): void
    {
        // Revoke the owner's membership
        TenantMembership::where('tenant_id', $this->tenant->id)
            ->where('user_id', $this->owner->id)
            ->update(['status' => 'suspended']);

        $this->actingAs($this->owner);

        $response = $this->get('/api/v1/sse');
        $response->assertStatus(403);
    }

    public function test_sse_accepts_bearer_token_in_authorization_header(): void
    {
        $token = $this->owner->createToken('sse-api-client')->plainTextToken;

        $response = $this->withHeaders([
            'Authorization' => "Bearer {$token}",
            'X-SSE-Test-Mode' => 'true',
        ])->get('/api/v1/sse');

        $response->assertStatus(200);
        $content = $response->streamedContent();
        $this->assertStringContainsString(': connected', $content);
        $this->assertStringContainsString('event: connected', $content);
        $this->assertStringContainsString('last_event_id', $content);
    }

    public function test_sse_stream_enforces_tenant_isolation(): void
    {
        // Another tenant's event
        $otherTenant = Tenant::create([
            'name' => 'Foreign Dental Clinic',
            'slug' => 'foreign-dental-' . Str::random(6),
            'status' => 'active',
        ]);

        $foreignEvent = SseEvent::create([
            'tenant_id' => $otherTenant->id,
            'event_type' => 'subscription.updated',
            'payload' => [
                'subscription_state' => 'active',
                'plan_code' => 'plan_foreign_secret',
                'version' => 99,
                'allows_write' => true,
                'is_read_only' => false,
            ],
            'created_at' => now(),
            'published_at' => now(),
        ]);

        $this->actingAs($this->owner);

        $response = $this->withHeaders([
            'Last-Event-ID' => (string) ($foreignEvent->id - 1),
            'X-SSE-Test-Mode' => 'true',
        ])->get('/api/v1/sse');

        $response->assertStatus(200);
        $content = $response->streamedContent();

        // Foreign event must NOT be leaked to this tenant's SSE stream
        $this->assertStringNotContainsString('plan_foreign_secret', $content);
        $this->assertStringNotContainsString("id: {$foreignEvent->id}", $content);
    }

    public function test_subscription_suspension_via_webhook_enforces_read_only_mode(): void
    {
        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'plan_pro_dentra',
            'status' => SubscriptionState::ACTIVE,
            'subscription_version' => 1,
            'external_subscription_id' => $this->subUuid,
            'effective_from' => now()->subDays(10),
            'expires_at' => now()->addDays(20),
        ]);

        // Central suspends organization subscription
        $webhookId = (string) Str::uuid();
        $timestamp = time();

        $cloudEvent = [
            'specversion' => '1.0',
            'id' => (string) Str::uuid(),
            'type' => 'subscription.suspended',
            'event_type' => 'subscription.suspended',
            'source' => 'https://staging.xoftwarex.com',
            'time' => now()->toIso8601String(),
            'datacontenttype' => 'application/json',
            'version' => 2,
            'data' => [
                'organization_uuid' => $this->orgUuid,
                'subscription_uuid' => $this->subUuid,
                'status' => 'suspended',
                'version' => 2,
                'action' => 'suspend',
                'reason' => 'Administrative billing suspension',
                'granted' => false,
            ],
        ];

        $rawPayload = json_encode($cloudEvent);
        $signature = $this->generateSignature($webhookId, $rawPayload, $timestamp);

        $response = $this->call('POST', '/api/v1/webhooks/xoftware', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_WEBHOOK_ID' => $webhookId,
            'HTTP_X_WEBHOOK_TIMESTAMP' => $timestamp,
            'HTTP_X_WEBHOOK_SIGNATURE' => $signature,
            'HTTP_X_WEBHOOK_ISSUER' => 'xoftware_x',
        ], $rawPayload);

        $response->assertStatus(200);

        // Verify status in DB
        $sub = TenantSubscription::where('tenant_id', $this->tenant->id)->first();
        $this->assertEquals(SubscriptionState::SUSPENDED, $sub->status);
        $this->assertEquals(2, $sub->subscription_version);

        // Verify effective access resolver reflects read-only mode and blocked writes
        $resolver = app(EntitlementResolver::class);
        $effective = $resolver->resolveForTenant($this->tenant->id);

        $this->assertEquals(SubscriptionState::SUSPENDED, $effective->getSubscriptionState());
        $this->assertTrue($effective->isReadOnly());
        $this->assertFalse($effective->isOperational());
        $this->assertTrue($effective->canExport());
    }

    public function test_subscription_reactivation_restores_operational_access(): void
    {
        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'plan_pro_dentra',
            'status' => SubscriptionState::SUSPENDED,
            'subscription_version' => 2,
            'external_subscription_id' => $this->subUuid,
            'effective_from' => now()->subDays(10),
            'expires_at' => now()->addDays(20),
        ]);

        $webhookId = (string) Str::uuid();
        $timestamp = time();

        $cloudEvent = [
            'specversion' => '1.0',
            'id' => (string) Str::uuid(),
            'type' => 'subscription.resumed',
            'event_type' => 'subscription.resumed',
            'source' => 'https://staging.xoftwarex.com',
            'time' => now()->toIso8601String(),
            'datacontenttype' => 'application/json',
            'version' => 3,
            'data' => [
                'organization_uuid' => $this->orgUuid,
                'subscription_uuid' => $this->subUuid,
                'status' => 'active',
                'version' => 3,
                'action' => 'resume',
                'reason' => 'Account reinstated after payment resolution',
                'granted' => true,
            ],
        ];

        $rawPayload = json_encode($cloudEvent);
        $signature = $this->generateSignature($webhookId, $rawPayload, $timestamp);

        $response = $this->call('POST', '/api/v1/webhooks/xoftware', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_WEBHOOK_ID' => $webhookId,
            'HTTP_X_WEBHOOK_TIMESTAMP' => $timestamp,
            'HTTP_X_WEBHOOK_SIGNATURE' => $signature,
            'HTTP_X_WEBHOOK_ISSUER' => 'xoftware_x',
        ], $rawPayload);

        $response->assertStatus(200);

        $sub = TenantSubscription::where('tenant_id', $this->tenant->id)->first();
        $this->assertEquals(SubscriptionState::ACTIVE, $sub->status);
        $this->assertEquals(3, $sub->subscription_version);

        $resolver = app(EntitlementResolver::class);
        $effective = $resolver->resolveForTenant($this->tenant->id);

        $this->assertEquals(SubscriptionState::ACTIVE, $effective->getSubscriptionState());
        $this->assertFalse($effective->isReadOnly());
        $this->assertTrue($effective->isOperational());
    }

    public function test_sse_probe_returns_204_when_authorized_and_401_or_403_without_opening_stream(): void
    {
        $this->withHeaders(['X-SSE-Probe' => '1'])
            ->get('/api/v1/sse')
            ->assertStatus(401);

        $this->actingAs($this->owner);

        $probeRes = $this->withHeaders(['X-SSE-Probe' => '1'])
            ->get('/api/v1/sse');
        $probeRes->assertStatus(204);

        TenantMembership::where('tenant_id', $this->tenant->id)
            ->where('user_id', $this->owner->id)
            ->update(['status' => 'suspended']);

        $this->withHeaders(['X-SSE-Probe' => '1'])
            ->get('/api/v1/sse')
            ->assertStatus(403);
    }
}
