<?php

namespace Tests\Feature;

use App\Context\TenantContext;
use App\Domains\Navigation\Services\NavigationCapabilityModel;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Tests\TestCase;

class DynamicNavigationTest extends TestCase
{
    public function test_expired_subscription_renders_read_only_navigation_and_banner(): void
    {
        $tenant = Tenant::create(['name' => 'Expired Clinic', 'slug' => 'exp', 'status' => 'active']);
        $admin = User::create(['first_name' => 'Adam', 'last_name' => 'Admin', 'role' => 'admin', 'status' => 'active']);
        $membership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $admin->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $ctx = TenantContext::fromMembership($tenant, $admin, $membership);
        TenantContext::set($ctx);

        MockSubscriptionProvider::setMockOverride((int) $tenant->id, new TenantEffectiveAccess(
            state: SubscriptionState::EXPIRED,
            planCode: 'starter',
            entitlements: ['data_export' => true]
        ));

        $navModel = app(NavigationCapabilityModel::class);
        $navigation = $navModel->buildNavigation($admin, $ctx);

        $this->assertTrue($navigation['is_read_only']);
        $this->assertEquals('expired', $navigation['subscription_state']);
        $this->assertNotNull($navigation['banner']);
        $this->assertEquals('danger', $navigation['banner']['type']);
        $this->assertStringContainsString('Read-Only Mode', $navigation['banner']['message']);

        // Check patients item
        $patientsItem = collect($navigation['items'])->firstWhere('id', 'patients');
        $this->assertNotNull($patientsItem);
        $this->assertEquals('Read Only', $patientsItem['badge']);
        $this->assertFalse($patientsItem['can_create']);

        // Check export item is present and enabled
        $exportItem = collect($navigation['items'])->firstWhere('id', 'data_export');
        $this->assertNotNull($exportItem);
        $this->assertTrue($exportItem['enabled']);
    }

    public function test_grace_period_renders_warning_banner_but_keeps_write_operations_enabled(): void
    {
        $tenant = Tenant::create(['name' => 'Grace Clinic', 'slug' => 'grace', 'status' => 'active']);
        $admin = User::create(['first_name' => 'Grace', 'last_name' => 'Admin', 'role' => 'admin', 'status' => 'active']);
        $membership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $admin->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $ctx = TenantContext::fromMembership($tenant, $admin, $membership);
        TenantContext::set($ctx);

        MockSubscriptionProvider::setMockOverride((int) $tenant->id, new TenantEffectiveAccess(
            state: SubscriptionState::GRACE_PERIOD,
            planCode: 'starter',
            entitlements: ['data_export' => true]
        ));

        $navModel = app(NavigationCapabilityModel::class);
        $navigation = $navModel->buildNavigation($admin, $ctx);

        $this->assertFalse($navigation['is_read_only']);
        $this->assertEquals('grace_period', $navigation['subscription_state']);
        $this->assertNotNull($navigation['banner']);
        $this->assertEquals('warning', $navigation['banner']['type']);
        $this->assertStringContainsString('Grace Period', $navigation['banner']['message']);

        $patientsItem = collect($navigation['items'])->firstWhere('id', 'patients');
        $this->assertNotNull($patientsItem);
        $this->assertNull($patientsItem['badge']);
        $this->assertTrue($patientsItem['can_create']); // Full operational writes retained!
    }
}
