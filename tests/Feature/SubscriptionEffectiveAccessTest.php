<?php

namespace Tests\Feature;

use App\Context\TenantContext;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Http\Middleware\EnforceOperationalAccess;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Http\Request;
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
}
