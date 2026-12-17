<?php

namespace Tests\Feature;

use App\Context\TenantContext;
use App\Domains\Export\Contracts\DataExportAuthorization;
use App\Domains\Navigation\Services\NavigationCapabilityModel;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\CustomRole;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class DynamicNavigationTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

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
            planCode: 'clinic-pro',
            entitlements: ['appointments', 'patients', 'emr', 'clinic_billing', 'queue', 'data_export']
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

        // Check export item is present and enabled for expired Pro portability (zero data hostage policy)
        $exportItem = collect($navigation['items'])->firstWhere('id', 'data_export');
        $this->assertNotNull($exportItem);
        $this->assertTrue($exportItem['enabled']);
        $this->assertTrue(app(DataExportAuthorization::class)->canRequestExport($admin, (int) $tenant->id));
    }

    public function test_subscription_and_export_boundaries_across_starter_cancelled_custom_role_and_overrides(): void
    {
        $tenant = Tenant::create(['name' => 'Boundary Clinic', 'slug' => 'boundary-'.uniqid(), 'status' => 'active']);
        $branch = Branch::withoutGlobalScopes()->create([
            'tenant_id' => $tenant->id,
            'name' => 'Main Branch',
            'slug' => 'main-'.uniqid(),
            'status' => 'active',
        ]);

        $owner = User::create(['first_name' => 'Owner', 'last_name' => 'One', 'role' => 'admin', 'status' => 'active']);
        $ownerMem = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $owner->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create(['tenant_id' => $tenant->id, 'branch_id' => $branch->id, 'user_id' => $owner->id, 'role' => 'branch_admin', 'status' => 'active']);

        $staff = User::create(['first_name' => 'Staff', 'last_name' => 'One', 'role' => 'staff', 'status' => 'active']);
        $staffMem = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $staff->id,
            'role' => 'staff',
            'capability_overrides' => ['data.export' => true, 'patients.create' => true],
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create(['tenant_id' => $tenant->id, 'branch_id' => $branch->id, 'user_id' => $staff->id, 'role' => 'staff', 'status' => 'active']);

        // Force-insert a forged custom role claiming data.export to prove defense-in-depth at resolver/nav/export
        $customRoleId = DB::table('custom_roles')->insertGetId([
            'tenant_id' => $tenant->id,
            'name' => 'Forged Exporter',
            'slug' => 'forged-exporter',
            'permissions' => json_encode(['data.export', 'reports.view']),
            'status' => CustomRole::STATUS_ACTIVE,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        $staffMem->update(['custom_role_id' => $customRoleId]);

        $navModel = app(NavigationCapabilityModel::class);
        $resolver = app(CapabilityResolver::class);
        $exportAuth = app(DataExportAuthorization::class);

        // 1. Active Pro: Owner has data.export; Staff with forged custom role + override STILL denied data.export
        MockSubscriptionProvider::setMockOverride((int) $tenant->id, new TenantEffectiveAccess(
            state: SubscriptionState::ACTIVE,
            planCode: 'clinic-pro',
            entitlements: ['appointments', 'patients', 'emr', 'clinic_billing', 'queue', 'reports', 'data_export']
        ));
        $resolver->clearCache();

        $ownerCtx = TenantContext::fromMembership($tenant, $owner, $ownerMem);
        TenantContext::set($ownerCtx);
        $this->assertTrue($resolver->can($owner, 'data.export', $ownerCtx));
        $this->assertTrue($exportAuth->canRequestExport($owner, (int) $tenant->id));
        $this->assertNotNull(collect($navModel->buildNavigation($owner, $ownerCtx)['items'])->firstWhere('id', 'data_export'));

        $staffCtx = TenantContext::fromMembership($tenant, $staff, $staffMem);
        TenantContext::set($staffCtx);
        $this->assertFalse($resolver->can($staff, 'data.export', $staffCtx));
        $this->assertFalse($exportAuth->canRequestExport($staff, (int) $tenant->id));
        $this->assertNull(collect($navModel->buildNavigation($staff, $staffCtx)['items'])->firstWhere('id', 'data_export'));

        // 2. Expired Starter: Owner denied data_export in nav, resolver, and backend export service
        MockSubscriptionProvider::setMockOverride((int) $tenant->id, new TenantEffectiveAccess(
            state: SubscriptionState::EXPIRED,
            planCode: 'starter',
            entitlements: ['data_export' => true]
        ));
        $resolver->clearCache();
        TenantContext::set($ownerCtx);
        $this->assertFalse($resolver->can($owner, 'data.export', $ownerCtx));
        $this->assertFalse($exportAuth->canRequestExport($owner, (int) $tenant->id));
        $this->assertNull(collect($navModel->buildNavigation($owner, $ownerCtx)['items'])->firstWhere('id', 'data_export'));

        // 3. Cancelled Pro: Owner denied data_export and operational writes everywhere
        MockSubscriptionProvider::setMockOverride((int) $tenant->id, new TenantEffectiveAccess(
            state: SubscriptionState::CANCELLED,
            planCode: 'clinic-pro',
            entitlements: ['appointments', 'patients', 'emr', 'clinic_billing', 'queue', 'reports', 'data_export']
        ));
        $resolver->clearCache();
        $this->assertFalse($resolver->can($owner, 'data.export', $ownerCtx));
        $this->assertFalse($exportAuth->canRequestExport($owner, (int) $tenant->id));
        $this->assertNull(collect($navModel->buildNavigation($owner, $ownerCtx)['items'])->firstWhere('id', 'data_export'));

        // 4. Owner attempting custom role write or staff write under Expired/Read-Only subscription returns 403
        MockSubscriptionProvider::setMockOverride((int) $tenant->id, new TenantEffectiveAccess(
            state: SubscriptionState::EXPIRED,
            planCode: 'clinic-pro',
            entitlements: ['appointments', 'patients', 'emr', 'clinic_billing', 'queue', 'reports', 'data_export']
        ));
        $resolver->clearCache();
        $this->assertFalse($resolver->can($staff, 'patients.create', $staffCtx));
        $this->actingAs($owner)
            ->withSession(['active_tenant_id' => $tenant->id, 'active_branch_id' => $branch->id])
            ->postJson('/app/foundation/custom-roles', ['name' => 'Blocked In Expired', 'permissions' => ['reports.view']])
            ->assertStatus(403);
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
