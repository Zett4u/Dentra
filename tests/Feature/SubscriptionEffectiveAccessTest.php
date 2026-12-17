<?php

namespace Tests\Feature;

use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Domains\Subscription\Services\CentralEntitlementClient;
use App\Http\Middleware\EnforceOperationalAccess;
use App\Models\SatellitePairingTrust;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class SubscriptionEffectiveAccessTest extends TestCase
{
    public function test_grace_period_retains_full_operational_write_access(): void
    {
        $tenant = Tenant::create(['name' => 'Clinic Active', 'slug' => 'active', 'status' => 'active']);
        $user = User::create(['first_name' => 'Dr', 'last_name' => 'Staff', 'role' => 'admin', 'status' => 'active']);
        $membership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        TenantContext::set(TenantContext::fromMembership($tenant, $user, $membership));

        // Configure Grace Period state
        MockSubscriptionProvider::setMockOverride((int) $tenant->id, new TenantEffectiveAccess(
            state: SubscriptionState::GRACE_PERIOD,
            planCode: 'pro',
            entitlements: ['data_export' => true]
        ));

        $middleware = app(EnforceOperationalAccess::class);

        // State-changing POST request
        $request = Request::create('/api/patients', 'POST', ['name' => 'John']);
        $request->setUserResolver(fn () => $user);

        $response = $middleware->handle($request, fn () => response()->json(['created' => true]));

        $this->assertEquals(200, $response->getStatusCode());
        $this->assertTrue(json_decode($response->getContent(), true)['created']);
    }

    public function test_expired_subscription_blocks_operational_writes(): void
    {
        $tenant = Tenant::create(['name' => 'Clinic Expired', 'slug' => 'expired', 'status' => 'active']);
        $user = User::create(['first_name' => 'Dr', 'last_name' => 'Staff', 'role' => 'admin', 'status' => 'active']);
        $membership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        TenantContext::set(TenantContext::fromMembership($tenant, $user, $membership));

        // Configure Expired state
        MockSubscriptionProvider::setMockOverride((int) $tenant->id, new TenantEffectiveAccess(
            state: SubscriptionState::EXPIRED,
            planCode: 'pro',
            entitlements: ['data_export' => true]
        ));

        $middleware = app(EnforceOperationalAccess::class);

        // State-changing POST request must be BLOCKED
        $request = Request::create('/api/patients', 'POST', ['name' => 'John']);
        $request->setUserResolver(fn () => $user);

        $response = $middleware->handle($request, fn () => response()->json(['created' => true]));

        $this->assertEquals(403, $response->getStatusCode());
        $data = json_decode($response->getContent(), true);
        $this->assertEquals('SUBSCRIPTION_EXPIRED_READ_ONLY', $data['error']);
        $this->assertTrue($data['can_export']);
    }

    public function test_expired_subscription_allows_read_only_requests(): void
    {
        $tenant = Tenant::create(['name' => 'Clinic Expired', 'slug' => 'expired', 'status' => 'active']);
        $user = User::create(['first_name' => 'Dr', 'last_name' => 'Staff', 'role' => 'admin', 'status' => 'active']);
        $membership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        TenantContext::set(TenantContext::fromMembership($tenant, $user, $membership));

        MockSubscriptionProvider::setMockOverride((int) $tenant->id, new TenantEffectiveAccess(
            state: SubscriptionState::EXPIRED,
            planCode: 'pro',
            entitlements: ['data_export' => true]
        ));

        $middleware = app(EnforceOperationalAccess::class);

        // Read-only GET request must pass through!
        $request = Request::create('/api/patients', 'GET');
        $request->setUserResolver(fn () => $user);

        $response = $middleware->handle($request, fn () => response()->json(['data' => []]));

        $this->assertEquals(200, $response->getStatusCode());
    }

    public function test_expired_subscription_allows_data_export_creation(): void
    {
        $tenant = Tenant::create(['name' => 'Clinic Expired', 'slug' => 'expired', 'status' => 'active']);
        $user = User::create(['first_name' => 'Dr', 'last_name' => 'Staff', 'role' => 'admin', 'status' => 'active']);
        $membership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        TenantContext::set(TenantContext::fromMembership($tenant, $user, $membership));

        MockSubscriptionProvider::setMockOverride((int) $tenant->id, new TenantEffectiveAccess(
            state: SubscriptionState::EXPIRED,
            planCode: 'pro',
            entitlements: ['data_export' => true]
        ));

        $middleware = app(EnforceOperationalAccess::class);

        // POST /api/exports is whitelisted for expired mode (zero data hostage)
        $request = Request::create('/api/exports', 'POST');
        $request->setUserResolver(fn () => $user);

        $response = $middleware->handle($request, fn () => response()->json(['export_started' => true]));

        $this->assertEquals(200, $response->getStatusCode());
        $this->assertTrue(json_decode($response->getContent(), true)['export_started']);
    }

    public function test_active_subscription_allows_all_operations(): void
    {
        $tenant = Tenant::create(['name' => 'Clinic Active Tier', 'slug' => 'active-tier-'.uniqid(), 'status' => 'active']);
        $user = User::create(['first_name' => 'Dr', 'last_name' => 'Active', 'role' => 'admin', 'status' => 'active']);
        $membership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        TenantContext::set(TenantContext::fromMembership($tenant, $user, $membership));

        MockSubscriptionProvider::setMockOverride((int) $tenant->id, new TenantEffectiveAccess(
            state: SubscriptionState::ACTIVE,
            planCode: 'enterprise',
            entitlements: ['data_export' => true, 'appointments' => true]
        ));

        $middleware = app(EnforceOperationalAccess::class);

        // POST request must succeed
        $request = Request::create('/api/patients', 'POST', ['name' => 'Jane']);
        $request->setUserResolver(fn () => $user);

        $response = $middleware->handle($request, fn () => response()->json(['success' => true]));

        $this->assertEquals(200, $response->getStatusCode());
        $this->assertTrue(json_decode($response->getContent(), true)['success']);
    }

    public function test_cancelled_or_suspended_subscription_blocks_operational_writes_and_disallows_export(): void
    {
        $tenant = Tenant::create(['name' => 'Clinic Cancelled', 'slug' => 'cancelled-'.uniqid(), 'status' => 'active']);
        $user = User::create(['first_name' => 'Dr', 'last_name' => 'Terminated', 'role' => 'admin', 'status' => 'active']);
        $membership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        TenantContext::set(TenantContext::fromMembership($tenant, $user, $membership));

        // CANCELLED state strictly blocks writes and does not permit normal operational export
        MockSubscriptionProvider::setMockOverride((int) $tenant->id, new TenantEffectiveAccess(
            state: SubscriptionState::CANCELLED,
            planCode: 'pro',
            entitlements: []
        ));

        $middleware = app(EnforceOperationalAccess::class);

        // Mutation POST request must be rejected with 403
        $request = Request::create('/api/patients', 'POST', ['name' => 'Disallowed']);
        $request->setUserResolver(fn () => $user);

        $response = $middleware->handle($request, fn () => response()->json(['created' => true]));

        $this->assertEquals(403, $response->getStatusCode());
        $data = json_decode($response->getContent(), true);
        $this->assertEquals('SUBSCRIPTION_EXPIRED_READ_ONLY', $data['error']);
        $this->assertFalse($data['can_export']);
    }

    public function test_provider_resolution_falls_back_to_persisted_subscription_when_central_unavailable(): void
    {
        MockSubscriptionProvider::clearOverrides();

        $tenant = Tenant::create(['name' => 'Offline Resilient Clinic', 'slug' => 'offline-'.uniqid(), 'status' => 'active']);

        // Persist local subscription snapshot
        TenantSubscription::create([
            'tenant_id' => $tenant->id,
            'plan_code' => 'pro',
            'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subMonths(1),
            'expires_at' => now()->addMonths(5),
            'grace_period_ends_at' => now()->addMonths(6),
            'entitlements' => ['appointments' => true, 'billing' => true, 'data_export' => true],
            'last_synced_at' => now()->subDays(2),
        ]);

        // When central provider is offline/unavailable, provider resolves from local persisted database
        $provider = app(EntitlementResolver::class);
        $effectiveAccess = $provider->resolveForTenant((int) $tenant->id);

        $this->assertEquals(SubscriptionState::ACTIVE, $effectiveAccess->getSubscriptionState());
        $this->assertTrue($effectiveAccess->getSubscriptionState()->allowsOperationalWrites());
        $this->assertEquals('pro', $effectiveAccess->getPlanCode());
        $this->assertTrue($effectiveAccess->hasEntitlement('appointments'));
    }

    public function test_stale_offline_snapshot_exceeding_14_days_transitions_to_expired_mode(): void
    {
        MockSubscriptionProvider::clearOverrides();

        $tenant = Tenant::create(['name' => 'Stale Offline Clinic', 'slug' => 'stale-offline-'.uniqid(), 'status' => 'active']);

        // Snapshot synced 20 days ago with no explicit future expiration date
        TenantSubscription::create([
            'tenant_id' => $tenant->id,
            'plan_code' => 'pro',
            'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subMonths(2),
            'expires_at' => null,
            'grace_period_ends_at' => null,
            'last_synced_at' => now()->subDays(20),
        ]);

        $provider = app(EntitlementResolver::class);
        $effectiveAccess = $provider->resolveForTenant((int) $tenant->id);

        // Must fail-closed to EXPIRED mode to prevent indefinite privilege extension
        $this->assertEquals(SubscriptionState::EXPIRED, $effectiveAccess->getSubscriptionState());
        $this->assertFalse($effectiveAccess->getSubscriptionState()->allowsOperationalWrites());
    }

    public function test_suspended_subscription_blocks_operational_writes_but_guarantees_read_only_and_export(): void
    {
        $tenant = Tenant::create(['name' => 'Clinic Suspended', 'slug' => 'suspended', 'status' => 'active']);
        $user = User::create(['first_name' => 'Dr', 'last_name' => 'Staff', 'role' => 'admin', 'status' => 'active']);
        $membership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        TenantContext::set(TenantContext::fromMembership($tenant, $user, $membership));

        MockSubscriptionProvider::setMockOverride((int) $tenant->id, new TenantEffectiveAccess(
            state: SubscriptionState::SUSPENDED,
            planCode: 'pro',
            entitlements: ['data_export' => true]
        ));

        $middleware = app(EnforceOperationalAccess::class);

        // State-changing POST request must be BLOCKED
        $request = Request::create('/api/patients', 'POST', ['name' => 'John']);
        $request->setUserResolver(fn () => $user);

        $response = $middleware->handle($request, fn () => response()->json(['created' => true]));

        $this->assertEquals(403, $response->getStatusCode());
        $data = json_decode($response->getContent(), true);
        $this->assertEquals('SUBSCRIPTION_EXPIRED_READ_ONLY', $data['error']);
        $this->assertEquals('suspended', $data['subscription_state']);
        $this->assertTrue($data['can_export']);

        // Safe GET request must be ALLOWED
        $getRequest = Request::create('/api/patients', 'GET');
        $getRequest->setUserResolver(fn () => $user);
        $getResponse = $middleware->handle($getRequest, fn () => response()->json(['records' => []]));
        $this->assertEquals(200, $getResponse->getStatusCode());
    }

    public function test_unprovisioned_tenant_without_subscription_row_expires_strictly_after_14_days(): void
    {
        MockSubscriptionProvider::clearOverrides();

        // Tenant created 20 days ago without any subscription row
        $tenant = Tenant::create([
            'name' => 'Old Unprovisioned Clinic',
            'slug' => 'old-unprov-'.uniqid(),
            'status' => 'active',
        ]);
        DB::table('tenants')->where('id', $tenant->id)->update(['created_at' => now()->subDays(20)]);

        $provider = app(EntitlementResolver::class);
        $effectiveAccess = $provider->resolveForTenant((int) $tenant->id);

        // Must fail closed (SUSPENDED, none) immediately without granting any unsubscribed 14-day trial
        $this->assertEquals(SubscriptionState::SUSPENDED, $effectiveAccess->getSubscriptionState());
        $this->assertSame('none', $effectiveAccess->getPlanCode());
        $this->assertFalse($effectiveAccess->getSubscriptionState()->allowsOperationalWrites());
        $this->assertFalse($effectiveAccess->hasFeature('appointments'));
        $this->assertFalse($effectiveAccess->hasFeature('emr'));
    }

    public function test_stale_or_contradictory_expired_snapshot_heals_via_central_when_paired(): void
    {
        MockSubscriptionProvider::clearOverrides();

        $trust = SatellitePairingTrust::create([
            'deployment_uuid' => 'dep-uuid-heal-test',
            'deployment_name' => 'Staging Dental',
            'environment' => 'staging',
            'satellite_public_key' => base64_encode('pub-sat'),
            'satellite_private_key_ciphertext' => Crypt::encryptString(base64_encode('priv-sat')),
            'central_issuer' => 'https://staging.xoftwarex.com',
            'central_public_key' => base64_encode('pub-central'),
            'pairing_status' => 'paired',
        ]);

        $tenant = Tenant::create([
            'name' => 'Zen',
            'slug' => 'zen-'.uniqid(),
            'status' => 'active',
            'xoftware_org_id' => 'org-zen-uuid-001',
        ]);

        TenantSubscription::create([
            'tenant_id' => $tenant->id,
            'plan_code' => 'clinic-pro',
            'status' => SubscriptionState::EXPIRED,
            'effective_from' => now()->subDays(30),
            'expires_at' => now()->addDays(75),
            'last_synced_at' => now()->subDays(20),
            'subscription_version' => 1,
        ]);

        $mockClient = $this->createMock(CentralEntitlementClient::class);
        $mockClient->method('assertEntitlements')->willReturn([
            'authorized' => true,
            'commercial_status' => 'active',
            'payment_status' => 'paid',
            'subscription_version' => 1,
            'plan_code' => 'clinic-pro',
            'plan_name' => 'Clinic Professional',
            'valid_until' => now()->addDays(75)->toIso8601String(),
            'is_legacy' => true,
            'entitlements' => ['patients' => 5000, 'users' => 25, 'emr' => true],
            'subscription_uuid' => 'sub-zen-001',
            'reason' => null,
        ]);
        $this->app->instance(CentralEntitlementClient::class, $mockClient);

        $provider = app(EntitlementResolver::class);
        $effectiveAccess = $provider->resolveForTenant((int) $tenant->id);

        $this->assertEquals(SubscriptionState::ACTIVE, $effectiveAccess->getSubscriptionState());
        $this->assertTrue($effectiveAccess->getSubscriptionState()->allowsOperationalWrites());
        $this->assertEquals('clinic-pro', $effectiveAccess->getPlanCode());

        $freshSub = TenantSubscription::where('tenant_id', $tenant->id)->firstOrFail();
        $this->assertSame(SubscriptionState::ACTIVE, $freshSub->status);
        $this->assertNotNull($freshSub->last_synced_at);
        $this->assertTrue($freshSub->last_synced_at->diffInMinutes(now()) < 2);
        $this->assertNotNull($trust->id);
    }
}
