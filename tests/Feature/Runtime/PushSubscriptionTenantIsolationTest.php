<?php

namespace Tests\Feature\Runtime;

use App\Domains\Notification\Services\NotificationOrchestratorService;
use App\Domains\Realtime\Services\OutboxRelayService;
use App\Models\NotificationDelivery;
use App\Models\PushSubscription;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Database\QueryException;
use Mockery;
use Tests\TestCase;

class PushSubscriptionTenantIsolationTest extends TestCase
{
    public function test_push_subscriptions_are_strictly_isolated_by_tenant(): void
    {
        $tenantA = Tenant::create(['name' => 'Clinic Alpha', 'slug' => 'alpha', 'status' => 'active']);
        $tenantB = Tenant::create(['name' => 'Clinic Beta', 'slug' => 'beta', 'status' => 'active']);

        // User belongs to both Tenant A and Tenant B
        $user = User::create([
            'first_name' => 'Multi',
            'last_name' => 'TenantUser',
            'role' => 'staff',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $tenantA->id,
            'user_id' => $user->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        TenantMembership::create([
            'tenant_id' => $tenantB->id,
            'user_id' => $user->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        // Device registered under Tenant A
        $subA = PushSubscription::create([
            'tenant_id' => $tenantA->id,
            'user_id' => $user->id,
            'device_name' => 'Alpha iPad Pro',
            'endpoint' => 'https://push.example.com/sub/alpha-device-1',
            'public_key' => 'pub-alpha-123',
            'auth_token' => 'auth-alpha-123',
            'status' => 'active',
            'last_seen_at' => now(),
        ]);

        $mockOutbox = Mockery::mock(OutboxRelayService::class);
        $orchestrator = new NotificationOrchestratorService($mockOutbox);

        // 1. Dispatch push in Tenant B context:
        // Although the user belongs to Tenant B, their subscription was registered under Tenant A.
        // It must NOT be picked up for Tenant B!
        $deliveriesB = $orchestrator->dispatchPush(
            tenantId: $tenantB->id,
            userIds: [$user->id],
            category: 'patient_alert',
            referenceId: 99
        );

        $this->assertCount(0, $deliveriesB);
        $this->assertEquals(0, NotificationDelivery::where('tenant_id', $tenantB->id)->count());

        // 2. Dispatch push in Tenant A context:
        // Must find the subscription and create a delivery under Tenant A.
        $deliveriesA = $orchestrator->dispatchPush(
            tenantId: $tenantA->id,
            userIds: [$user->id],
            category: 'patient_alert',
            referenceId: 99
        );

        $this->assertCount(1, $deliveriesA);
        $this->assertEquals($tenantA->id, $deliveriesA[0]->tenant_id);
        $this->assertEquals($subA->endpoint, $deliveriesA[0]->recipient_reference);

        // 3. Model query scope isolation
        $this->assertEquals(1, PushSubscription::forTenant($tenantA->id)->count());
        $this->assertEquals(0, PushSubscription::forTenant($tenantB->id)->count());
    }

    public function test_cannot_register_duplicate_endpoint_for_same_user_under_same_tenant(): void
    {
        $tenant = Tenant::create(['name' => 'Clinic Gamma', 'slug' => 'gamma', 'status' => 'active']);
        $user = User::create(['first_name' => 'Dupe', 'last_name' => 'Test', 'role' => 'staff', 'status' => 'active']);

        PushSubscription::create([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
            'device_name' => 'Phone 1',
            'endpoint' => 'https://push.example.com/unique-endpoint-xyz',
            'public_key' => 'pubkey-1',
            'auth_token' => 'authtoken-1',
            'status' => 'active',
            'last_seen_at' => now(),
        ]);

        $this->expectException(QueryException::class);

        // Attempting to register identical endpoint for the same user in the same tenant must trigger UNIQUE constraint
        PushSubscription::create([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
            'device_name' => 'Phone 2',
            'endpoint' => 'https://push.example.com/unique-endpoint-xyz',
            'public_key' => 'pubkey-2',
            'auth_token' => 'authtoken-2',
            'status' => 'active',
            'last_seen_at' => now(),
        ]);
    }
}
