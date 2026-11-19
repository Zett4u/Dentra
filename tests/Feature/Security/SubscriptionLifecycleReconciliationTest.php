<?php

declare(strict_types=1);

namespace Tests\Feature\Security;

use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Http\Middleware\EnforceOperationalAccess;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class SubscriptionLifecycleReconciliationTest extends TestCase
{
    use RefreshDatabase;

    private string $secret = 'xoftware_webhook_secret_key_32_bytes_clinic';

    private Tenant $tenant;

    private User $user;

    private TenantMembership $membership;

    private string $centralOrgUuid = 'cb7e4da2-5666-4306-b35f-a0a47a6ea835';

    protected function setUp(): void
    {
        parent::setUp();

        config(['services.xoftware.webhook_secret' => $this->secret]);
        config(['services.xoftware.issuer' => 'xoftware_x']);

        $this->tenant = Tenant::create([
            'name' => 'DENTRA Manila Staging',
            'slug' => 'dentra-manila',
            'status' => 'active',
            'xoftware_org_id' => $this->centralOrgUuid,
        ]);

        $this->user = User::create([
            'first_name' => 'Dr',
            'last_name' => 'Dentist',
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $this->membership = TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->user->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        TenantContext::set(TenantContext::fromMembership($this->tenant, $this->user, $this->membership));
        MockSubscriptionProvider::clearOverrides();
    }

    private function sendCloudEventWebhook(
        string $eventType,
        array $data,
        ?string $webhookId = null,
        ?int $timestamp = null
    ): TestResponse {
        $webhookId = $webhookId ?? 'whk_'.Str::uuid();
        $timestamp = $timestamp ?? time();

        $payload = [
            'specversion' => '1.0',
            'id' => $webhookId,
            'type' => $eventType,
            'source' => 'https://staging.xoftwarex.com',
            'time' => date('c', $timestamp),
            'datacontenttype' => 'application/json',
            'data' => array_merge([
                'organization_uuid' => $this->centralOrgUuid,
            ], $data),
        ];

        $rawPayload = json_encode($payload, JSON_UNESCAPED_SLASHES);
        $signaturePayload = "{$timestamp}.{$rawPayload}";
        $hmac = hash_hmac('sha256', $signaturePayload, $this->secret);

        return $this->call('POST', '/api/v1/webhooks/xoftware', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_XOFTWARE_DELIVERY' => $webhookId,
            'HTTP_X_XOFTWARE_EVENT' => $eventType,
            'HTTP_X_XOFTWARE_SIGNATURE' => "t={$timestamp},v1={$hmac}",
            'HTTP_X_WEBHOOK_ISSUER' => 'xoftware_x',
        ], $rawPayload);
    }

    private function assertOperationalAccess(
        bool $expectWriteAllowed,
        bool $expectReadAllowed,
        bool $expectExportAllowed,
        SubscriptionState $expectedState,
        ?Tenant $targetTenant = null
    ): void {
        $tenant = $targetTenant ?? $this->tenant;
        $resolver = app(EntitlementResolver::class);
        $access = $resolver->resolveForTenant((int) $tenant->id);

        $this->assertEquals($expectedState, $access->getSubscriptionState());
        $this->assertEquals($expectWriteAllowed, $access->getSubscriptionState()->allowsOperationalWrites());
        $this->assertEquals($expectExportAllowed, $access->getSubscriptionState()->allowsDataExport());

        $middleware = app(EnforceOperationalAccess::class);

        // Test Write Permission (POST)
        $writeReq = Request::create('/api/patients', 'POST', ['first_name' => 'Maria']);
        $writeReq->setUserResolver(fn () => $this->user);
        $writeRes = $middleware->handle($writeReq, fn () => response()->json(['success' => true]));

        if ($expectWriteAllowed) {
            $this->assertEquals(200, $writeRes->getStatusCode());
        } else {
            $this->assertEquals(403, $writeRes->getStatusCode());
            $json = json_decode($writeRes->getContent(), true);
            $this->assertEquals('SUBSCRIPTION_EXPIRED_READ_ONLY', $json['error']);
        }

        // Test Read Permission (GET)
        $readReq = Request::create('/api/patients', 'GET');
        $readReq->setUserResolver(fn () => $this->user);
        $readRes = $middleware->handle($readReq, fn () => response()->json(['data' => []]));
        $this->assertEquals($expectReadAllowed ? 200 : 403, $readRes->getStatusCode());
    }

    public function test_gate_4_complete_subscription_lifecycle_reconciliation(): void
    {
        // 1. Activate synthetic subscription
        $t1 = time() - 250;
        $res = $this->sendCloudEventWebhook('subscription.created', [
            'status' => 'active',
            'plan_code' => 'enterprise',
            'valid_until' => now()->addMonths(1)->toIso8601String(),
        ], 'whk_activate_001', $t1);
        $res->assertStatus(200);

        $this->assertDatabaseHas('tenant_subscriptions', [
            'tenant_id' => $this->tenant->id,
            'status' => 'active',
            'plan_code' => 'enterprise',
        ]);
        $this->assertOperationalAccess(
            expectWriteAllowed: true,
            expectReadAllowed: true,
            expectExportAllowed: true,
            expectedState: SubscriptionState::ACTIVE
        );

        // 2. Enter Grace Period (past_due)
        $t2 = time() - 200;
        $res = $this->sendCloudEventWebhook('subscription.updated', [
            'status' => 'past_due',
            'grace_period_ends_at' => now()->addDays(7)->toIso8601String(),
        ], 'whk_grace_002', $t2);
        $res->assertStatus(200);

        $this->assertDatabaseHas('tenant_subscriptions', [
            'tenant_id' => $this->tenant->id,
            'status' => 'grace_period',
        ]);
        // Grace period preserves full operational writes
        $this->assertOperationalAccess(
            expectWriteAllowed: true,
            expectReadAllowed: true,
            expectExportAllowed: true,
            expectedState: SubscriptionState::GRACE_PERIOD
        );

        // 3. Suspend subscription
        $t3 = time() - 150;
        $res = $this->sendCloudEventWebhook('subscription.suspended', [
            'status' => 'suspended',
        ], 'whk_suspend_003', $t3);
        $res->assertStatus(200);

        $this->assertDatabaseHas('tenant_subscriptions', [
            'tenant_id' => $this->tenant->id,
            'status' => 'suspended',
        ]);
        // Suspended blocks operational writes, guarantees read-only and data export
        $this->assertOperationalAccess(
            expectWriteAllowed: false,
            expectReadAllowed: true,
            expectExportAllowed: true,
            expectedState: SubscriptionState::SUSPENDED
        );

        // 4. Expire subscription
        $t4 = time() - 100;
        $res = $this->sendCloudEventWebhook('subscription.updated', [
            'status' => 'expired',
        ], 'whk_expire_004', $t4);
        $res->assertStatus(200);

        $this->assertDatabaseHas('tenant_subscriptions', [
            'tenant_id' => $this->tenant->id,
            'status' => 'expired',
        ]);
        // Expired blocks operational writes, guarantees read-only and data export
        $this->assertOperationalAccess(
            expectWriteAllowed: false,
            expectReadAllowed: true,
            expectExportAllowed: true,
            expectedState: SubscriptionState::EXPIRED
        );

        // 5. Cancel a separate synthetic subscription
        $separateTenant = Tenant::create([
            'name' => 'Smile Cebu Unmapped',
            'slug' => 'smile-cebu',
            'status' => 'active',
            'xoftware_org_id' => '11111111-2222-3333-4444-555555555555',
        ]);
        TenantSubscription::create([
            'tenant_id' => $separateTenant->id,
            'status' => SubscriptionState::CANCELLED,
            'plan_code' => 'pro',
            'effective_from' => now()->subMonths(1),
            'expires_at' => now()->subDay(),
            'last_synced_at' => now()->subDays(5),
        ]);

        $resolver = app(EntitlementResolver::class);
        $cancelAccess = $resolver->resolveForTenant((int) $separateTenant->id);
        $this->assertEquals(SubscriptionState::CANCELLED, $cancelAccess->getSubscriptionState());
        $this->assertFalse($cancelAccess->getSubscriptionState()->allowsOperationalWrites());
        $this->assertFalse($cancelAccess->getSubscriptionState()->allowsDataExport());

        // 6. Renew / reactivate primary tenant through an authorized newer event
        $t5 = time() - 50;
        $res = $this->sendCloudEventWebhook('subscription.renewed', [
            'status' => 'active',
            'valid_until' => now()->addMonths(6)->toIso8601String(),
        ], 'whk_renew_005', $t5);
        $res->assertStatus(200);

        $this->assertDatabaseHas('tenant_subscriptions', [
            'tenant_id' => $this->tenant->id,
            'status' => 'active',
        ]);
        $this->assertOperationalAccess(
            expectWriteAllowed: true,
            expectReadAllowed: true,
            expectExportAllowed: true,
            expectedState: SubscriptionState::ACTIVE
        );

        // 7. Replay a previously processed event (whk_grace_002)
        // Must return 200 acknowledged, without re-opening grace period on active tenant
        $resReplay = $this->sendCloudEventWebhook('subscription.updated', [
            'status' => 'past_due',
        ], 'whk_grace_002', $t2);
        $resReplay->assertStatus(200);
        $resReplay->assertJson([
            'status' => 'acknowledged',
            'webhook_id' => 'whk_grace_002',
        ]);

        // State remains ACTIVE!
        $this->assertDatabaseHas('tenant_subscriptions', [
            'tenant_id' => $this->tenant->id,
            'status' => 'active',
        ]);

        // 8. Deliver an older event after a newer event (timestamp t=t1 vs current synced t=t5)
        $tOld = $t1;
        $resOld = $this->sendCloudEventWebhook('subscription.updated', [
            'status' => 'suspended',
        ], 'whk_old_event_006', $tOld);
        $resOld->assertStatus(200);

        // Status remains ACTIVE, old suspended event ignored due to event ordering
        $this->assertDatabaseHas('tenant_subscriptions', [
            'tenant_id' => $this->tenant->id,
            'status' => 'active',
        ]);

        // 9. Simulate an offline snapshot older than 14 days
        $offlineTenant = Tenant::create([
            'name' => 'Offline 20-Day Clinic',
            'slug' => 'offline-clinic',
            'status' => 'active',
            'xoftware_org_id' => '99999999-8888-7777-6666-555555555555',
        ]);
        TenantSubscription::create([
            'tenant_id' => $offlineTenant->id,
            'status' => SubscriptionState::ACTIVE,
            'plan_code' => 'pro',
            'effective_from' => now()->subMonths(2),
            'expires_at' => null,
            'last_synced_at' => now()->subDays(20), // 20 days since last central webhook
        ]);

        $offlineAccess = $resolver->resolveForTenant((int) $offlineTenant->id);
        // Anti-privilege extension triggers: fails closed to EXPIRED
        $this->assertEquals(SubscriptionState::EXPIRED, $offlineAccess->getSubscriptionState());
        $this->assertFalse($offlineAccess->getSubscriptionState()->allowsOperationalWrites());
        $this->assertTrue($offlineAccess->getSubscriptionState()->allowsDataExport());
    }

    public function test_two_legitimate_transitions_within_the_same_second(): void
    {
        $timestamp = time() - 120;

        // Transition 1: Version 2, status: suspended
        $res1 = $this->sendCloudEventWebhook('subscription.suspended', [
            'status' => 'suspended',
            'version' => 2,
            'subscription_uuid' => 'sub_uuid_same_sec',
        ], 'whk_same_sec_1', $timestamp);
        $res1->assertStatus(200);

        $sub = TenantSubscription::where('tenant_id', $this->tenant->id)->firstOrFail();
        $this->assertEquals(SubscriptionState::SUSPENDED, $sub->status);
        $this->assertEquals(2, $sub->subscription_version);
        $this->assertEquals('sub_uuid_same_sec', $sub->external_subscription_id);

        // Transition 2: Same timestamp (within exact same second), Version 3, status: active (resumed)
        $res2 = $this->sendCloudEventWebhook('subscription.resumed', [
            'status' => 'active',
            'version' => 3,
            'subscription_uuid' => 'sub_uuid_same_sec',
        ], 'whk_same_sec_2', $timestamp);
        $res2->assertStatus(200);

        $sub->refresh();
        $this->assertEquals(SubscriptionState::ACTIVE, $sub->status);
        $this->assertEquals(3, $sub->subscription_version);
    }

    public function test_newer_version_delivered_before_older_version(): void
    {
        // Deliver newer version 5 first (suspended)
        $tNew = time() - 100;
        $resNew = $this->sendCloudEventWebhook('subscription.suspended', [
            'status' => 'suspended',
            'version' => 5,
            'subscription_uuid' => 'sub_uuid_order',
        ], 'whk_v5_delivered_first', $tNew);
        $resNew->assertStatus(200);

        $sub = TenantSubscription::where('tenant_id', $this->tenant->id)->firstOrFail();
        $this->assertEquals(SubscriptionState::SUSPENDED, $sub->status);
        $this->assertEquals(5, $sub->subscription_version);

        // Deliver older version 4 second (active)
        $tOld = time() - 80;
        $resOld = $this->sendCloudEventWebhook('subscription.updated', [
            'status' => 'active',
            'version' => 4,
            'subscription_uuid' => 'sub_uuid_order',
        ], 'whk_v4_delivered_second', $tOld);
        $resOld->assertStatus(200);

        // Stale version 4 MUST BE IGNORED; status remains SUSPENDED, version remains 5
        $sub->refresh();
        $this->assertEquals(SubscriptionState::SUSPENDED, $sub->status);
        $this->assertEquals(5, $sub->subscription_version);
    }

    public function test_duplicate_delivery_of_the_same_version(): void
    {
        // First delivery of Version 2
        $res1 = $this->sendCloudEventWebhook('subscription.created', [
            'status' => 'active',
            'version' => 2,
            'subscription_uuid' => 'sub_uuid_dup',
        ], 'whk_delivery_orig', time() - 100);
        $res1->assertStatus(200);

        $sub = TenantSubscription::where('tenant_id', $this->tenant->id)->firstOrFail();
        $this->assertEquals(SubscriptionState::ACTIVE, $sub->status);
        $this->assertEquals(2, $sub->subscription_version);

        // Duplicate delivery with DIFFERENT delivery ID
        $res2 = $this->sendCloudEventWebhook('subscription.updated', [
            'status' => 'suspended', // Attempting to change status with same duplicate version
            'version' => 2,
            'subscription_uuid' => 'sub_uuid_dup',
        ], 'whk_delivery_dup_diff_id', time() - 90);
        $res2->assertStatus(200);

        // State remains ACTIVE because version 2 was already applied and duplicate version 2 <= 2 is ignored
        $sub->refresh();
        $this->assertEquals(SubscriptionState::ACTIVE, $sub->status);
        $this->assertEquals(2, $sub->subscription_version);

        // Exact replay with same delivery ID (whk_delivery_orig)
        $resReplay = $this->sendCloudEventWebhook('subscription.created', [
            'status' => 'active',
            'version' => 2,
            'subscription_uuid' => 'sub_uuid_dup',
        ], 'whk_delivery_orig', time() - 100);
        $resReplay->assertStatus(200);
        $this->assertEquals('acknowledged', $resReplay->json('status'));
    }

    public function test_concurrent_workers_delivering_different_versions(): void
    {
        // Seed initial subscription at version 1
        $sub = TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'status' => SubscriptionState::ACTIVE,
            'plan_code' => 'pro',
            'effective_from' => now()->subDay(),
            'subscription_version' => 1,
            'external_subscription_id' => 'sub_concurrent',
            'last_synced_at' => now()->subDay(),
        ]);

        // Worker 1 delivers version 3 (suspended)
        $this->sendCloudEventWebhook('subscription.suspended', [
            'status' => 'suspended',
            'version' => 3,
            'subscription_uuid' => 'sub_concurrent',
        ], 'whk_worker_1_v3', time() - 100);

        $sub->refresh();
        $this->assertEquals(3, $sub->subscription_version);
        $this->assertEquals(SubscriptionState::SUSPENDED, $sub->status);

        // Delayed Worker 2 delivers stale version 2 (past_due)
        $this->sendCloudEventWebhook('subscription.updated', [
            'status' => 'past_due',
            'version' => 2,
            'subscription_uuid' => 'sub_concurrent',
        ], 'whk_worker_2_v2', time() - 95);

        // State must remain version 3 and SUSPENDED under transactional concurrency lock
        $sub->refresh();
        $this->assertEquals(3, $sub->subscription_version);
        $this->assertEquals(SubscriptionState::SUSPENDED, $sub->status);
    }

    public function test_suspension_followed_by_stale_activation(): void
    {
        // Suspend tenant at version 4
        $resSuspend = $this->sendCloudEventWebhook('subscription.suspended', [
            'status' => 'suspended',
            'version' => 4,
            'subscription_uuid' => 'sub_stale_test',
        ], 'whk_suspend_v4', time() - 100);
        $resSuspend->assertStatus(200);

        $sub = TenantSubscription::where('tenant_id', $this->tenant->id)->firstOrFail();
        $this->assertEquals(SubscriptionState::SUSPENDED, $sub->status);
        $this->assertEquals(4, $sub->subscription_version);

        // Stale activation attempt with version 3
        $resStale = $this->sendCloudEventWebhook('subscription.updated', [
            'status' => 'active',
            'version' => 3,
            'subscription_uuid' => 'sub_stale_test',
        ], 'whk_stale_active_v3', time() - 50);
        $resStale->assertStatus(200);

        $sub->refresh();
        $this->assertEquals(SubscriptionState::SUSPENDED, $sub->status);
        $this->assertEquals(4, $sub->subscription_version);
        $this->assertOperationalAccess(
            expectWriteAllowed: false,
            expectReadAllowed: true,
            expectExportAllowed: true,
            expectedState: SubscriptionState::SUSPENDED
        );
    }

    public function test_authorized_reactivation_with_a_higher_version(): void
    {
        // Suspend tenant at version 4
        $this->sendCloudEventWebhook('subscription.suspended', [
            'status' => 'suspended',
            'version' => 4,
            'subscription_uuid' => 'sub_reactivate_test',
        ], 'whk_suspend_v4_reactivate', time() - 100);

        // Authorized reactivation with higher version 5
        $resReactivate = $this->sendCloudEventWebhook('subscription.resumed', [
            'status' => 'active',
            'version' => 5,
            'subscription_uuid' => 'sub_reactivate_test',
            'valid_until' => now()->addMonths(3)->toIso8601String(),
        ], 'whk_resume_v5_authorized', time() - 50);
        $resReactivate->assertStatus(200);

        $sub = TenantSubscription::where('tenant_id', $this->tenant->id)->firstOrFail();
        $this->assertEquals(SubscriptionState::ACTIVE, $sub->status);
        $this->assertEquals(5, $sub->subscription_version);
        $this->assertOperationalAccess(
            expectWriteAllowed: true,
            expectReadAllowed: true,
            expectExportAllowed: true,
            expectedState: SubscriptionState::ACTIVE
        );
    }

    public function test_existing_database_records_migrated_safely(): void
    {
        // Create an unversioned legacy record (subscription_version = 0, external_subscription_id = null)
        $legacyTenant = Tenant::create([
            'name' => 'Legacy Migrated Clinic',
            'slug' => 'legacy-migrated',
            'status' => 'active',
            'xoftware_org_id' => '88888888-7777-6666-5555-444444444444',
        ]);
        $legacySub = TenantSubscription::create([
            'tenant_id' => $legacyTenant->id,
            'status' => SubscriptionState::ACTIVE,
            'plan_code' => 'pro',
            'effective_from' => now()->subMonths(3),
            'subscription_version' => 0,
            'external_subscription_id' => null,
            'last_synced_at' => now()->subDays(2),
        ]);

        $resolver = app(EntitlementResolver::class);
        $access = $resolver->resolveForTenant((int) $legacyTenant->id);
        $this->assertEquals(SubscriptionState::ACTIVE, $access->getSubscriptionState());
        $this->assertTrue($access->getSubscriptionState()->allowsOperationalWrites());

        // First versioned webhook arrives for legacy tenant (version = 1)
        $webhookId = 'whk_upgrade_legacy_001';
        $timestamp = time() - 30;
        $payload = [
            'specversion' => '1.0',
            'id' => $webhookId,
            'type' => 'subscription.suspended',
            'source' => 'https://staging.xoftwarex.com',
            'time' => date('c', $timestamp),
            'datacontenttype' => 'application/json',
            'data' => [
                'organization_uuid' => '88888888-7777-6666-5555-444444444444',
                'status' => 'suspended',
                'version' => 1,
                'subscription_uuid' => 'sub_legacy_upgraded_uuid',
            ],
        ];
        $rawPayload = json_encode($payload, JSON_UNESCAPED_SLASHES);
        $signaturePayload = "{$timestamp}.{$rawPayload}";
        $hmac = hash_hmac('sha256', $signaturePayload, $this->secret);

        $response = $this->call('POST', '/api/v1/webhooks/xoftware', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_XOFTWARE_DELIVERY' => $webhookId,
            'HTTP_X_XOFTWARE_EVENT' => 'subscription.suspended',
            'HTTP_X_XOFTWARE_SIGNATURE' => "t={$timestamp},v1={$hmac}",
            'HTTP_X_WEBHOOK_ISSUER' => 'xoftware_x',
        ], $rawPayload);

        $response->assertStatus(200);

        // Record is upgraded and status applied
        $legacySub->refresh();
        $this->assertEquals(SubscriptionState::SUSPENDED, $legacySub->status);
        $this->assertEquals(1, $legacySub->subscription_version);
        $this->assertEquals('sub_legacy_upgraded_uuid', $legacySub->external_subscription_id);

        // A subsequent lower/duplicate version (version = 1) is now rejected
        $dupWebhookId = 'whk_legacy_dup_002';
        $dupPayload = [
            'specversion' => '1.0',
            'id' => $dupWebhookId,
            'type' => 'subscription.updated',
            'source' => 'https://staging.xoftwarex.com',
            'time' => date('c', $timestamp + 5),
            'datacontenttype' => 'application/json',
            'data' => [
                'organization_uuid' => '88888888-7777-6666-5555-444444444444',
                'status' => 'active',
                'version' => 1,
                'subscription_uuid' => 'sub_legacy_upgraded_uuid',
            ],
        ];
        $dupRawPayload = json_encode($dupPayload, JSON_UNESCAPED_SLASHES);
        $dupSignaturePayload = "{$timestamp}.{$dupRawPayload}";
        $dupHmac = hash_hmac('sha256', $dupSignaturePayload, $this->secret);

        $dupResponse = $this->call('POST', '/api/v1/webhooks/xoftware', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_XOFTWARE_DELIVERY' => $dupWebhookId,
            'HTTP_X_XOFTWARE_EVENT' => 'subscription.updated',
            'HTTP_X_XOFTWARE_SIGNATURE' => "t={$timestamp},v1={$dupHmac}",
            'HTTP_X_WEBHOOK_ISSUER' => 'xoftware_x',
        ], $dupRawPayload);

        $dupResponse->assertStatus(200);
        $legacySub->refresh();
        // Remains suspended because version 1 <= 1 is ignored!
        $this->assertEquals(SubscriptionState::SUSPENDED, $legacySub->status);
        $this->assertEquals(1, $legacySub->subscription_version);
    }

    public function test_cr001_entitlement_updated_resolves_bound_subscription_uuid_and_invalidates_cached_capabilities(): void
    {
        $starterSubUuid = 'sub_cr001_bound_'.Str::uuid();
        $branch = \App\Models\Branch::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Manila Main',
            'slug' => 'manila-main',
            'status' => 'active',
        ]);
        \App\Models\BranchMembership::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $this->user->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $verifier = User::create([
            'first_name' => 'Clinic',
            'last_name' => 'Admin',
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $verifier->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        $dentistProfile = \App\Models\DentistProfile::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->user->id,
            'license_number' => 'PRC-CR001-99',
            'can_collect_payments' => true,
        ]);
        $dentistProfile->verify($verifier);

        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'clinic-starter',
            'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subDays(10),
            'expires_at' => now()->addDays(5),
            'entitlements' => ['patients', 'appointments'],
            'last_synced_at' => now()->subHours(2),
            'subscription_version' => 1,
            'external_subscription_id' => $starterSubUuid,
        ]);

        $tCtx = \App\Context\TenantContext::fromMembership($this->tenant, $this->user, $this->membership);
        $bCtx = new \App\Context\BranchContext((int) $branch->id, (int) $this->tenant->id, 'Manila Main', 'active', (int) $this->user->id, 'doctor', false, $branch);
        \App\Context\TenantContext::set($tCtx);
        \App\Context\BranchContext::set($bCtx);

        $capResolver = app(\App\Domains\Subscription\Contracts\CapabilityResolver::class);
        // Warm cache in Starter state
        $starterCaps = $capResolver->resolveCapabilities($this->user, $tCtx, $bCtx);
        $this->assertTrue($starterCaps['patients.view']);
        $this->assertFalse($starterCaps['clinical_records.write']);
        $this->assertFalse($starterCaps['billing.write']);

        // Central dispatches unversioned entitlement.updated (CR-2026-11-09-01 contract) identifying only subscription_uuid
        $tUpgrade = time();
        $newExpiry = now()->addDays(45)->toIso8601String();
        $payload = [
            'specversion' => '1.0',
            'id' => 'whk_ent_upgrade_001',
            'type' => 'entitlement.updated',
            'event_type' => 'entitlement.updated',
            'source' => 'https://staging.xoftwarex.com',
            'time' => date('c', $tUpgrade),
            'datacontenttype' => 'application/json',
            'data' => [
                'subscription_id' => 10,
                'subscription_uuid' => $starterSubUuid,
                'organization_id' => 5,
                'status' => 'active',
                'granted' => true,
                'capabilities' => ['patients', 'appointments', 'emr', 'clinic_billing'],
                'effective_until' => $newExpiry,
            ],
        ];
        $rawPayload = json_encode($payload, JSON_UNESCAPED_SLASHES);
        $hmac = hash_hmac('sha256', "{$tUpgrade}.{$rawPayload}", $this->secret);

        $this->call('POST', '/api/v1/webhooks/xoftware', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_XOFTWARE_DELIVERY' => 'whk_ent_upgrade_001',
            'HTTP_X_XOFTWARE_EVENT' => 'entitlement.updated',
            'HTTP_X_XOFTWARE_SIGNATURE' => "t={$tUpgrade},v1={$hmac}",
            'HTTP_X_SIGNATURE_HMAC_SHA256' => $hmac,
            'HTTP_X_WEBHOOK_ISSUER' => 'xoftware_x',
        ], $rawPayload)->assertStatus(200)->assertJson(['status' => 'processed']);

        $sub = TenantSubscription::where('tenant_id', $this->tenant->id)->firstOrFail();
        $this->assertSame('clinic-pro', $sub->plan_code);
        $this->assertEqualsCanonicalizing(['patients', 'appointments', 'emr', 'clinic_billing'], $sub->entitlements);

        $access = app(EntitlementResolver::class)->resolveForTenant((int) $this->tenant->id);
        $this->assertTrue($access->hasEntitlement('emr'));
        $this->assertTrue($access->hasEntitlement('clinic_billing'));

        // Cached capability resolution must immediately unlock EMR & Billing
        $upgradedCaps = $capResolver->resolveCapabilities($this->user, $tCtx, $bCtx);
        $this->assertTrue($upgradedCaps['clinical_records.write']);
        $this->assertTrue($upgradedCaps['billing.write']);

        // Now revoke entitlement via granted=false -> fails closed to EXPIRED read-only
        $tRevoke = $tUpgrade + 5;
        $revokePayload = [
            'specversion' => '1.0',
            'id' => 'whk_ent_revoke_002',
            'type' => 'entitlement.updated',
            'source' => 'https://staging.xoftwarex.com',
            'time' => date('c', $tRevoke),
            'data' => [
                'subscription_uuid' => $starterSubUuid,
                'granted' => false,
                'capabilities' => [],
            ],
        ];
        $rawRevoke = json_encode($revokePayload, JSON_UNESCAPED_SLASHES);
        $hmacRevoke = hash_hmac('sha256', "{$tRevoke}.{$rawRevoke}", $this->secret);

        $this->call('POST', '/api/v1/webhooks/xoftware', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_XOFTWARE_DELIVERY' => 'whk_ent_revoke_002',
            'HTTP_X_XOFTWARE_EVENT' => 'entitlement.updated',
            'HTTP_X_XOFTWARE_SIGNATURE' => "t={$tRevoke},v1={$hmacRevoke}",
            'HTTP_X_WEBHOOK_ISSUER' => 'xoftware_x',
        ], $rawRevoke)->assertStatus(200);

        $this->assertOperationalAccess(
            expectWriteAllowed: false,
            expectReadAllowed: true,
            expectExportAllowed: true,
            expectedState: SubscriptionState::EXPIRED
        );
    }

    public function test_entitlement_updated_enforces_bound_subscription_mismatch_and_stale_timestamp_rejection(): void
    {
        $boundSubUuid = 'sub_bound_strict_001';
        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'clinic-pro',
            'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addDays(25),
            'entitlements' => ['patients', 'appointments', 'emr', 'clinic_billing'],
            'last_synced_at' => now(),
            'subscription_version' => 2,
            'external_subscription_id' => $boundSubUuid,
        ]);

        // 1. Stale unversioned entitlement.updated (older timestamp) must be ignored
        $resStale = $this->sendCloudEventWebhook('entitlement.updated', [
            'subscription_uuid' => $boundSubUuid,
            'granted' => false,
            'capabilities' => ['patients'],
        ], 'whk_ent_stale_001', time() - 250);
        $resStale->assertStatus(200);

        $sub = TenantSubscription::where('tenant_id', $this->tenant->id)->firstOrFail();
        $this->assertSame(SubscriptionState::ACTIVE, $sub->status);
        $this->assertContains('emr', $sub->entitlements);

        // 2. Mismatched subscription_uuid must NOT mutate bound subscription
        $resMismatch = $this->sendCloudEventWebhook('entitlement.updated', [
            'subscription_uuid' => 'sub_retired_other_999',
            'granted' => false,
            'capabilities' => ['patients'],
        ], 'whk_ent_mismatch_002', time());
        $resMismatch->assertStatus(200);

        $sub->refresh();
        $this->assertSame(SubscriptionState::ACTIVE, $sub->status);
        $this->assertSame($boundSubUuid, $sub->external_subscription_id);

        // 3. Completely unknown subscription_uuid must NEVER auto-provision any tenant
        $initialTenantCount = Tenant::count();
        $tUnknown = time();
        $unknownRaw = json_encode([
            'specversion' => '1.0',
            'id' => 'whk_ent_unknown_003',
            'type' => 'entitlement.updated',
            'source' => 'https://staging.xoftwarex.com',
            'time' => date('c', $tUnknown),
            'data' => [
                'subscription_uuid' => 'sub_nonexistent_000',
                'status' => 'active',
                'granted' => true,
                'capabilities' => ['patients', 'emr'],
            ],
        ], JSON_UNESCAPED_SLASHES);
        $unknownHmac = hash_hmac('sha256', "{$tUnknown}.{$unknownRaw}", $this->secret);

        $this->call('POST', '/api/v1/webhooks/xoftware', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_XOFTWARE_DELIVERY' => 'whk_ent_unknown_003',
            'HTTP_X_XOFTWARE_EVENT' => 'entitlement.updated',
            'HTTP_X_XOFTWARE_SIGNATURE' => "t={$tUnknown},v1={$unknownHmac}",
            'HTTP_X_WEBHOOK_ISSUER' => 'xoftware_x',
        ], $unknownRaw)
            ->assertStatus(422)
            ->assertJsonPath('error', 'UNRESOLVED_TENANT_BINDING');

        $this->assertSame($initialTenantCount, Tenant::count());
    }
}
