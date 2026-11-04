<?php

declare(strict_types=1);

namespace Tests\Feature\Security;

use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class AuthoritativeSubscriptionVersionOrderingTest extends TestCase
{
    use RefreshDatabase;

    private string $secret = 'xoftware_webhook_secret_key_32_bytes_clinic';

    private Tenant $tenant;

    private User $user;

    private TenantMembership $membership;

    private string $centralOrgUuid = 'cb7e4da2-5666-4306-b35f-a0a47a6ea835';

    private string $subUuid = 'sub_uuid_authoritative_test_001';

    protected function setUp(): void
    {
        parent::setUp();

        config(['services.xoftware.webhook_secret' => $this->secret]);
        config(['services.xoftware.issuer' => 'xoftware_x']);

        $this->tenant = Tenant::create([
            'name' => 'DENTRA Version Ordering Staging',
            'slug' => 'dentra-version-ordering',
            'status' => 'active',
            'xoftware_org_id' => $this->centralOrgUuid,
        ]);

        $this->user = User::create([
            'first_name' => 'Dr',
            'last_name' => 'Ortho',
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
                'subscription_uuid' => $this->subUuid,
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

    /**
     * Requirement 1: Two legitimate transitions within the exact same second.
     */
    public function test_two_legitimate_transitions_within_same_second(): void
    {
        $exactSameSecond = time();

        // Event 1: past_due (version 2)
        $res1 = $this->sendCloudEventWebhook('subscription.past_due', [
            'status' => 'past_due',
            'version' => 2,
        ], 'whk_same_sec_001', $exactSameSecond);
        $res1->assertStatus(200);

        $sub = TenantSubscription::where('tenant_id', $this->tenant->id)->firstOrFail();
        $this->assertEquals(SubscriptionState::GRACE_PERIOD, $sub->status);
        $this->assertEquals(2, $sub->subscription_version);

        // Event 2: suspended (version 3) at the EXACT SAME integer second
        $res2 = $this->sendCloudEventWebhook('subscription.suspended', [
            'status' => 'suspended',
            'version' => 3,
        ], 'whk_same_sec_002', $exactSameSecond);
        $res2->assertStatus(200);

        $sub->refresh();
        $this->assertEquals(SubscriptionState::SUSPENDED, $sub->status);
        $this->assertEquals(3, $sub->subscription_version);

        // Verify write access is restricted under suspended state
        $resolver = app(EntitlementResolver::class);
        $access = $resolver->resolveForTenant((int) $this->tenant->id);
        $this->assertEquals(SubscriptionState::SUSPENDED, $access->getSubscriptionState());
        $this->assertFalse($access->getSubscriptionState()->allowsOperationalWrites());
    }

    /**
     * Requirement 2: Newer version delivered before older version (out-of-order delivery).
     */
    public function test_newer_version_delivered_before_older_version(): void
    {
        $now = time();

        // 1. Deliver newer version 4 first (suspended)
        $resNewer = $this->sendCloudEventWebhook('subscription.suspended', [
            'status' => 'suspended',
            'version' => 4,
        ], 'whk_newer_004', $now);
        $resNewer->assertStatus(200);

        $sub = TenantSubscription::where('tenant_id', $this->tenant->id)->firstOrFail();
        $this->assertEquals(SubscriptionState::SUSPENDED, $sub->status);
        $this->assertEquals(4, $sub->subscription_version);

        // 2. Deliver delayed older version 2 (past_due) at a later arrival time
        $resOlder = $this->sendCloudEventWebhook('subscription.past_due', [
            'status' => 'past_due',
            'version' => 2,
        ], 'whk_delayed_older_002', $now + 5);
        $resOlder->assertStatus(200);

        // Subscription MUST remain at version 4 with SUSPENDED state
        $sub->refresh();
        $this->assertEquals(SubscriptionState::SUSPENDED, $sub->status);
        $this->assertEquals(4, $sub->subscription_version);
    }

    /**
     * Requirement 3: Duplicate delivery of the same version.
     */
    public function test_duplicate_delivery_of_same_version(): void
    {
        $now = time();

        // Deliver version 5 (active)
        $res1 = $this->sendCloudEventWebhook('subscription.resumed', [
            'status' => 'active',
            'version' => 5,
        ], 'whk_delivery_first', $now);
        $res1->assertStatus(200);

        $sub = TenantSubscription::where('tenant_id', $this->tenant->id)->firstOrFail();
        $this->assertEquals(SubscriptionState::ACTIVE, $sub->status);
        $this->assertEquals(5, $sub->subscription_version);

        // Subcase A: Exact duplicate delivery ID (idempotency layer catches it)
        $resDuplicateId = $this->sendCloudEventWebhook('subscription.resumed', [
            'status' => 'active',
            'version' => 5,
        ], 'whk_delivery_first', $now);
        $resDuplicateId->assertStatus(200);
        $resDuplicateId->assertJson(['status' => 'acknowledged']);

        // Subcase B: Different delivery ID but identical version (monotonic version guard catches it)
        $resDuplicateVersion = $this->sendCloudEventWebhook('subscription.updated', [
            'status' => 'past_due',
            'version' => 5,
        ], 'whk_delivery_second_same_version', $now + 2);
        $resDuplicateVersion->assertStatus(200);

        // Must still remain ACTIVE at version 5, not past_due
        $sub->refresh();
        $this->assertEquals(SubscriptionState::ACTIVE, $sub->status);
        $this->assertEquals(5, $sub->subscription_version);
    }

    /**
     * Requirement 4: Concurrent workers delivering different versions.
     */
    public function test_concurrent_workers_delivering_different_versions(): void
    {
        $now = time();

        // Seed base subscription at version 5
        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'status' => SubscriptionState::ACTIVE,
            'plan_code' => 'pro',
            'effective_from' => now()->subMonth(),
            'last_synced_at' => now()->subMinute(),
            'subscription_version' => 5,
            'external_subscription_id' => $this->subUuid,
        ]);

        // Simulate Worker A processing version 6 (past_due) and Worker B processing version 7 (suspended)
        // Under pessimistic locking (lockForUpdate), both transactions execute safely in sequence
        DB::transaction(function () use ($now) {
            $this->sendCloudEventWebhook('subscription.past_due', [
                'status' => 'past_due',
                'version' => 6,
            ], 'whk_worker_a', $now);
        });

        DB::transaction(function () use ($now) {
            $this->sendCloudEventWebhook('subscription.suspended', [
                'status' => 'suspended',
                'version' => 7,
            ], 'whk_worker_b', $now + 1);
        });

        $sub = TenantSubscription::where('tenant_id', $this->tenant->id)->firstOrFail();
        $this->assertEquals(SubscriptionState::SUSPENDED, $sub->status);
        $this->assertEquals(7, $sub->subscription_version);
    }

    /**
     * Requirement 5: Suspension followed by stale activation rejected.
     */
    public function test_suspension_followed_by_stale_activation_rejected(): void
    {
        $now = time();

        // 1. Legitimate suspension at version 8
        $resSusp = $this->sendCloudEventWebhook('subscription.suspended', [
            'status' => 'suspended',
            'version' => 8,
        ], 'whk_susp_008', $now);
        $resSusp->assertStatus(200);

        $sub = TenantSubscription::where('tenant_id', $this->tenant->id)->firstOrFail();
        $this->assertEquals(SubscriptionState::SUSPENDED, $sub->status);
        $this->assertEquals(8, $sub->subscription_version);

        // 2. Delayed stale activation event arrives with version 7
        $resStaleActive = $this->sendCloudEventWebhook('subscription.resumed', [
            'status' => 'active',
            'version' => 7,
        ], 'whk_stale_active_007', $now + 5);
        $resStaleActive->assertStatus(200);

        // Subscription remains firmly SUSPENDED at version 8
        $sub->refresh();
        $this->assertEquals(SubscriptionState::SUSPENDED, $sub->status);
        $this->assertEquals(8, $sub->subscription_version);

        $resolver = app(EntitlementResolver::class);
        $access = $resolver->resolveForTenant((int) $this->tenant->id);
        $this->assertFalse($access->getSubscriptionState()->allowsOperationalWrites());
    }

    /**
     * Requirement 6: Authorized reactivation with a higher version succeeds.
     */
    public function test_authorized_reactivation_with_higher_version_succeeds(): void
    {
        $now = time();

        // 1. Establish suspended state at version 8
        $this->sendCloudEventWebhook('subscription.suspended', [
            'status' => 'suspended',
            'version' => 8,
        ], 'whk_susp_008b', $now);

        $sub = TenantSubscription::where('tenant_id', $this->tenant->id)->firstOrFail();
        $this->assertEquals(SubscriptionState::SUSPENDED, $sub->status);

        // 2. Authorized reactivation from central with version 9
        $resReactivate = $this->sendCloudEventWebhook('subscription.resumed', [
            'status' => 'active',
            'version' => 9,
            'valid_until' => now()->addMonth()->toIso8601String(),
        ], 'whk_reactivate_009', $now + 10);
        $resReactivate->assertStatus(200);

        $sub->refresh();
        $this->assertEquals(SubscriptionState::ACTIVE, $sub->status);
        $this->assertEquals(9, $sub->subscription_version);

        $resolver = app(EntitlementResolver::class);
        $access = $resolver->resolveForTenant((int) $this->tenant->id);
        $this->assertTrue($access->getSubscriptionState()->allowsOperationalWrites());
    }

    /**
     * Requirement 7: Existing database records migrated safely.
     */
    public function test_existing_database_records_migrated_safely(): void
    {
        // 1. Simulate a legacy unversioned subscription (version = 0)
        $legacySub = TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'status' => SubscriptionState::ACTIVE,
            'plan_code' => 'pro',
            'effective_from' => now()->subMonths(3),
            'last_synced_at' => now()->subDays(10),
            'subscription_version' => 0,
            'external_subscription_id' => null,
        ]);

        $this->assertEquals(0, $legacySub->subscription_version);
        $this->assertEquals(SubscriptionState::ACTIVE, $legacySub->status);

        // 2. Incoming versioned event (version 1) safely upgrades the record
        $res = $this->sendCloudEventWebhook('subscription.suspended', [
            'status' => 'suspended',
            'version' => 1,
        ], 'whk_upgrade_001', time());
        $res->assertStatus(200);

        $legacySub->refresh();
        $this->assertEquals(SubscriptionState::SUSPENDED, $legacySub->status);
        $this->assertEquals(1, $legacySub->subscription_version);
        $this->assertEquals($this->subUuid, $legacySub->external_subscription_id);
    }

    /**
     * Requirement 8: Missing subscription ID cannot bypass or mutate an established subscription.
     */
    public function test_missing_subscription_id_cannot_bypass_bound_subscription(): void
    {
        // 1. Establish subscription with known authoritative external_subscription_id
        $this->sendCloudEventWebhook('subscription.created', [
            'status' => 'active',
            'version' => 1,
        ], 'whk_establish_id', time());

        $sub = TenantSubscription::where('tenant_id', $this->tenant->id)->firstOrFail();
        $this->assertEquals($this->subUuid, $sub->external_subscription_id);
        $this->assertEquals(SubscriptionState::ACTIVE, $sub->status);

        // 2. Incoming event that omits subscription_uuid completely
        $now = time();
        $webhookId = 'whk_missing_id_001';
        $payload = [
            'specversion' => '1.0',
            'id' => $webhookId,
            'type' => 'subscription.suspended',
            'source' => 'https://staging.xoftwarex.com',
            'time' => date('c', $now),
            'datacontenttype' => 'application/json',
            'data' => [
                'organization_uuid' => $this->centralOrgUuid,
                // subscription_uuid intentionally OMITTED
                'status' => 'suspended',
                'version' => 2,
            ],
        ];

        $rawPayload = json_encode($payload, JSON_UNESCAPED_SLASHES);
        $signaturePayload = "{$now}.{$rawPayload}";
        $hmac = hash_hmac('sha256', $signaturePayload, $this->secret);

        $res = $this->call('POST', '/api/v1/webhooks/xoftware', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_XOFTWARE_DELIVERY' => $webhookId,
            'HTTP_X_XOFTWARE_EVENT' => 'subscription.suspended',
            'HTTP_X_XOFTWARE_SIGNATURE' => "t={$now},v1={$hmac}",
            'HTTP_X_WEBHOOK_ISSUER' => 'xoftware_x',
        ], $rawPayload);

        $res->assertStatus(200);

        // Status MUST NOT have changed to suspended!
        $sub->refresh();
        $this->assertEquals(SubscriptionState::ACTIVE, $sub->status);
        $this->assertEquals(1, $sub->subscription_version);
    }

    /**
     * Requirement 9: Stale retired subscription cannot reactivate or mutate tenant after replacement.
     */
    public function test_stale_retired_subscription_cannot_reactivate_or_mutate_tenant(): void
    {
        $oldSubId = 'sub_retired_original_001';
        $newSubId = 'sub_replacement_active_002';

        // 1. Establish initial subscription that eventually cancels
        $payloadOld = [
            'status' => 'cancelled',
            'version' => 5,
            'subscription_uuid' => $oldSubId,
        ];
        $this->sendCloudEventWebhook('subscription.created', $payloadOld, 'whk_old_created', time());

        $sub = TenantSubscription::where('tenant_id', $this->tenant->id)->firstOrFail();
        $this->assertEquals($oldSubId, $sub->external_subscription_id);
        $this->assertEquals(SubscriptionState::CANCELLED, $sub->status);

        // 2. Legitimate replacement subscription created
        $payloadNew = [
            'status' => 'active',
            'version' => 1,
            'subscription_uuid' => $newSubId,
        ];
        $resReplace = $this->sendCloudEventWebhook('subscription.created', $payloadNew, 'whk_new_replacement', time() + 1);
        $resReplace->assertStatus(200);

        $sub->refresh();
        $this->assertEquals($newSubId, $sub->external_subscription_id);
        $this->assertEquals(SubscriptionState::ACTIVE, $sub->status);
        $this->assertEquals(1, $sub->subscription_version);

        // 3. Stale event from old retired subscription arrives attempting to change state
        $payloadStaleOld = [
            'status' => 'suspended',
            'version' => 99, // Even with higher version number!
            'subscription_uuid' => $oldSubId,
        ];
        $resStale = $this->sendCloudEventWebhook('subscription.suspended', $payloadStaleOld, 'whk_stale_retired_event', time() + 2);
        $resStale->assertStatus(200);

        // Active replacement subscription is NOT hijacked or changed by retired subscription!
        $sub->refresh();
        $this->assertEquals($newSubId, $sub->external_subscription_id);
        $this->assertEquals(SubscriptionState::ACTIVE, $sub->status);
        $this->assertEquals(1, $sub->subscription_version);
    }

    /**
     * Requirement 10: Legitimate subscription replacement resets version sequence for new identity.
     */
    public function test_legitimate_subscription_replacement_resets_version(): void
    {
        $sub1 = 'sub_contract_alpha_2026';
        $sub2 = 'sub_contract_beta_2026';

        // 1. Contract Alpha reaches version 10 before termination
        $this->sendCloudEventWebhook('subscription.created', [
            'status' => 'active',
            'version' => 10,
            'subscription_uuid' => $sub1,
        ], 'whk_alpha_v10', time());

        $sub = TenantSubscription::where('tenant_id', $this->tenant->id)->firstOrFail();
        $this->assertEquals($sub1, $sub->external_subscription_id);
        $this->assertEquals(10, $sub->subscription_version);

        // 2. Replacement Contract Beta arrives with version starting at 1
        $this->sendCloudEventWebhook('subscription.created', [
            'status' => 'active',
            'version' => 1,
            'subscription_uuid' => $sub2,
            'is_replacement' => true,
        ], 'whk_beta_v1', time() + 5);

        $sub->refresh();
        $this->assertEquals($sub2, $sub->external_subscription_id);
        $this->assertEquals(1, $sub->subscription_version);
        $this->assertEquals(SubscriptionState::ACTIVE, $sub->status);

        // 3. Subsequent transition on Contract Beta advances to version 2
        $this->sendCloudEventWebhook('subscription.suspended', [
            'status' => 'suspended',
            'version' => 2,
            'subscription_uuid' => $sub2,
        ], 'whk_beta_v2', time() + 6);

        $sub->refresh();
        $this->assertEquals(SubscriptionState::SUSPENDED, $sub->status);
        $this->assertEquals(2, $sub->subscription_version);
    }
}
