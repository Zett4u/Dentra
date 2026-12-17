<?php

namespace Tests\Feature;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Http\Middleware\ResolveBranchContext;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Http\Request;
use Tests\TestCase;

class BranchIsolationTest extends TestCase
{
    public function test_branch_context_middleware_rejects_unassigned_branch(): void
    {
        $tenant = Tenant::create(['name' => 'City Clinic', 'slug' => 'city', 'status' => 'active']);
        $branch1 = Branch::withoutGlobalScopes()->create(['tenant_id' => $tenant->id, 'name' => 'Branch 1', 'slug' => 'b1', 'status' => 'active']);
        $branch2 = Branch::withoutGlobalScopes()->create(['tenant_id' => $tenant->id, 'name' => 'Branch 2', 'slug' => 'b2', 'status' => 'active']);

        $staffUser = User::create(['first_name' => 'Sara', 'last_name' => 'Staff', 'role' => 'staff', 'status' => 'active']);
        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $staffUser->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        // Staff only belongs to Branch 1
        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch1->id,
            'user_id' => $staffUser->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        TenantContext::set(TenantContext::fromMembership($tenant, $staffUser, $staffUser->tenantMemberships()->first()));

        // Request with X-Branch-Id attempting to access Branch 2
        $request = Request::create('/api/branch-data', 'GET');
        $request->headers->set('X-Branch-Id', (string) $branch2->id);
        $request->setUserResolver(fn () => $staffUser);

        $middleware = new ResolveBranchContext;
        $response = $middleware->handle($request, fn () => response()->json(['ok' => true]));

        $this->assertEquals(403, $response->getStatusCode());
        $data = json_decode($response->getContent(), true);
        $this->assertEquals('BRANCH_ACCESS_DENIED', $data['error']);
    }

    public function test_org_admin_bypass_allows_access_to_all_tenant_branches(): void
    {
        $tenant = Tenant::create(['name' => 'City Clinic', 'slug' => 'city', 'status' => 'active']);
        $branch2 = Branch::withoutGlobalScopes()->create(['tenant_id' => $tenant->id, 'name' => 'Branch 2', 'slug' => 'b2', 'status' => 'active']);

        $adminUser = User::create(['first_name' => 'Oscar', 'last_name' => 'Owner', 'role' => 'admin', 'status' => 'active']);
        $membership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $adminUser->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        TenantContext::set(TenantContext::fromMembership($tenant, $adminUser, $membership));

        // Org owner requests Branch 2 without having an explicit branch_membership row
        $request = Request::create('/api/branch-data', 'GET');
        $request->headers->set('X-Branch-Id', (string) $branch2->id);
        $request->setUserResolver(fn () => $adminUser);

        $middleware = new ResolveBranchContext;
        $response = $middleware->handle($request, function () {
            $branchCtx = BranchContext::current();

            return response()->json([
                'branch_id' => $branchCtx?->getBranchId(),
                'is_bypass' => $branchCtx?->isOrgAdminBypass(),
            ]);
        });

        $this->assertEquals(200, $response->getStatusCode());
        $data = json_decode($response->getContent(), true);
        $this->assertEquals($branch2->id, $data['branch_id']);
        $this->assertTrue($data['is_bypass']);
    }

    public function test_cross_tenant_branch_request_is_rejected(): void
    {
        $tenantA = Tenant::create(['name' => 'Clinic A', 'slug' => 'clinic-a', 'status' => 'active']);
        $tenantB = Tenant::create(['name' => 'Clinic B', 'slug' => 'clinic-b', 'status' => 'active']);

        $branchB = Branch::withoutGlobalScopes()->create(['tenant_id' => $tenantB->id, 'name' => 'Branch B', 'slug' => 'bb', 'status' => 'active']);

        $adminA = User::create(['first_name' => 'Alice', 'last_name' => 'Admin', 'role' => 'admin', 'status' => 'active']);
        $membershipA = TenantMembership::create([
            'tenant_id' => $tenantA->id,
            'user_id' => $adminA->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        TenantContext::set(TenantContext::fromMembership($tenantA, $adminA, $membershipA));

        // Admin of Tenant A requests Branch belonging to Tenant B
        $request = Request::create('/api/branch-data', 'GET');
        $request->headers->set('X-Branch-Id', (string) $branchB->id);
        $request->setUserResolver(fn () => $adminA);

        $middleware = new ResolveBranchContext;
        $response = $middleware->handle($request, fn () => response()->json(['ok' => true]));

        $this->assertEquals(403, $response->getStatusCode());
        $data = json_decode($response->getContent(), true);
        $this->assertEquals('INVALID_BRANCH', $data['error']);
    }

    public function test_org_admin_without_branch_membership_resolves_safely_within_tenant_and_fails_closed_when_empty(): void
    {
        $otherTenant = Tenant::create(['name' => 'Other Clinic', 'slug' => 'other-clinic-rbc', 'status' => 'active']);
        Branch::withoutGlobalScopes()->create(['tenant_id' => $otherTenant->id, 'name' => 'Other Active', 'slug' => 'other-act', 'status' => 'active']);

        $tenant = Tenant::create(['name' => 'Fresh SSO Clinic', 'slug' => 'fresh-sso', 'status' => 'active']);
        $inactive = Branch::withoutGlobalScopes()->create(['tenant_id' => $tenant->id, 'name' => 'Old Inactive', 'slug' => 'old-inact', 'status' => 'inactive']);
        $active = Branch::withoutGlobalScopes()->create(['tenant_id' => $tenant->id, 'name' => 'Main Active', 'slug' => 'main-act', 'status' => 'active']);

        $owner = User::create(['first_name' => 'Olivia', 'last_name' => 'Owner', 'role' => 'admin', 'status' => 'active']);
        $membership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $owner->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        TenantContext::set(TenantContext::fromMembership($tenant, $owner, $membership));

        // No X-Branch-Id, no session, no BranchMembership -> resolves to first active branch of $tenant only
        $request = Request::create('/app/admin', 'GET');
        $request->setUserResolver(fn () => $owner);

        $middleware = new ResolveBranchContext;
        $response = $middleware->handle($request, function () {
            $ctx = BranchContext::current();

            return response()->json([
                'branch_id' => $ctx?->getBranchId(),
                'tenant_id' => $ctx?->getTenantId(),
                'role' => $ctx?->getRole(),
                'is_bypass' => $ctx?->isOrgAdminBypass(),
            ]);
        });

        $this->assertEquals(200, $response->getStatusCode());
        $data = json_decode($response->getContent(), true);
        $this->assertSame($active->id, $data['branch_id']);
        $this->assertSame($tenant->id, $data['tenant_id']);
        $this->assertSame('org_owner', $data['role']);
        $this->assertTrue($data['is_bypass']);
        $this->assertNotSame($inactive->id, $data['branch_id']);

        // When tenant has zero active branches, fail closed with null BranchContext (never pick other tenant's branch)
        $active->update(['status' => 'inactive']);
        BranchContext::clear();
        $emptyRes = $middleware->handle(Request::create('/app/admin', 'GET'), function () {
            return response()->json(['has_branch' => BranchContext::current() !== null]);
        });
        $this->assertEquals(200, $emptyRes->getStatusCode());
        $this->assertFalse(json_decode($emptyRes->getContent(), true)['has_branch']);
    }

    public function test_admin_and_staff_session_and_explicit_branch_boundaries(): void
    {
        $tenantA = Tenant::create(['name' => 'Clinic Alpha', 'slug' => 'alpha-rbc', 'status' => 'active']);
        $tenantB = Tenant::create(['name' => 'Clinic Beta', 'slug' => 'beta-rbc', 'status' => 'active']);

        $branchA1 = Branch::withoutGlobalScopes()->create(['tenant_id' => $tenantA->id, 'name' => 'A1', 'slug' => 'a1', 'status' => 'active']);
        $branchA2 = Branch::withoutGlobalScopes()->create(['tenant_id' => $tenantA->id, 'name' => 'A2', 'slug' => 'a2', 'status' => 'active']);
        $branchAInactive = Branch::withoutGlobalScopes()->create(['tenant_id' => $tenantA->id, 'name' => 'A3', 'slug' => 'a3', 'status' => 'inactive']);
        $branchB1 = Branch::withoutGlobalScopes()->create(['tenant_id' => $tenantB->id, 'name' => 'B1', 'slug' => 'b1', 'status' => 'active']);

        $admin = User::create(['first_name' => 'Ada', 'last_name' => 'Admin', 'role' => 'admin', 'status' => 'active']);
        $adminTm = TenantMembership::create(['tenant_id' => $tenantA->id, 'user_id' => $admin->id, 'role' => 'admin', 'status' => 'active', 'joined_at' => now()]);

        $staff = User::create(['first_name' => 'Sam', 'last_name' => 'Staff', 'role' => 'staff', 'status' => 'active']);
        $staffTm = TenantMembership::create(['tenant_id' => $tenantA->id, 'user_id' => $staff->id, 'role' => 'staff', 'status' => 'active', 'joined_at' => now()]);
        BranchMembership::create(['tenant_id' => $tenantA->id, 'branch_id' => $branchA1->id, 'user_id' => $staff->id, 'role' => 'staff', 'status' => 'active']);

        $unassignedStaff = User::create(['first_name' => 'Ula', 'last_name' => 'Unassigned', 'role' => 'staff', 'status' => 'active']);
        $unassignedTm = TenantMembership::create(['tenant_id' => $tenantA->id, 'user_id' => $unassignedStaff->id, 'role' => 'staff', 'status' => 'active', 'joined_at' => now()]);
        BranchMembership::create(['tenant_id' => $tenantA->id, 'branch_id' => $branchAInactive->id, 'user_id' => $unassignedStaff->id, 'role' => 'staff', 'status' => 'active']);

        $middleware = new ResolveBranchContext;
        $sessionStore = app('session')->driver();

        // 1. Admin with valid active_branch_id in session resolves to branchA2
        TenantContext::set(TenantContext::fromMembership($tenantA, $admin, $adminTm));
        BranchContext::clear();
        $sessionStore->flush();
        $sessionStore->put('active_branch_id', $branchA2->id);
        $reqSess = Request::create('/app/admin', 'GET');
        $reqSess->setLaravelSession($sessionStore);
        $reqSess->setUserResolver(fn () => $admin);
        $resSess = $middleware->handle($reqSess, fn () => response()->json(['branch_id' => BranchContext::current()?->getBranchId()]));
        $this->assertEquals(200, $resSess->getStatusCode());
        $this->assertSame($branchA2->id, json_decode($resSess->getContent(), true)['branch_id']);

        // 2. Admin with cross-tenant active_branch_id in session clears bad session and resolves only within tenantA
        BranchContext::clear();
        $sessionStore->put('active_branch_id', $branchB1->id);
        $reqCrossSess = Request::create('/app/admin', 'GET');
        $reqCrossSess->setLaravelSession($sessionStore);
        $reqCrossSess->setUserResolver(fn () => $admin);
        $resCrossSess = $middleware->handle($reqCrossSess, fn () => response()->json(['branch_id' => BranchContext::current()?->getBranchId()]));
        $this->assertEquals(200, $resCrossSess->getStatusCode());
        $this->assertSame($branchA1->id, json_decode($resCrossSess->getContent(), true)['branch_id']);
        $this->assertNull($sessionStore->get('active_branch_id'));

        // 3. Admin with invalid non-existent X-Branch-Id fails closed (403 INVALID_BRANCH) and inactive X-Branch-Id fails 403 BRANCH_ACCESS_DENIED
        $reqInvalid = Request::create('/app/admin', 'GET');
        $reqInvalid->headers->set('X-Branch-Id', '999999');
        $reqInvalid->setUserResolver(fn () => $admin);
        $this->assertEquals(403, $middleware->handle($reqInvalid, fn () => response()->json(['ok' => true]))->getStatusCode());

        $reqInactive = Request::create('/app/admin', 'GET');
        $reqInactive->headers->set('X-Branch-Id', (string) $branchAInactive->id);
        $reqInactive->setUserResolver(fn () => $admin);
        $resInact = $middleware->handle($reqInactive, fn () => response()->json(['ok' => true]));
        $this->assertEquals(403, $resInact->getStatusCode());
        $this->assertSame('BRANCH_ACCESS_DENIED', json_decode($resInact->getContent(), true)['error']);

        // 4. Staff with valid branch membership resolves strictly without bypass
        TenantContext::set(TenantContext::fromMembership($tenantA, $staff, $staffTm));
        BranchContext::clear();
        $reqStaff = Request::create('/app/staff/dashboard', 'GET');
        $reqStaff->setUserResolver(fn () => $staff);
        $resStaff = $middleware->handle($reqStaff, function () {
            $ctx = BranchContext::current();

            return response()->json([
                'branch_id' => $ctx?->getBranchId(),
                'role' => $ctx?->getRole(),
                'is_bypass' => $ctx?->isOrgAdminBypass(),
            ]);
        });
        $staffData = json_decode($resStaff->getContent(), true);
        $this->assertSame($branchA1->id, $staffData['branch_id']);
        $this->assertSame('staff', $staffData['role']);
        $this->assertFalse($staffData['is_bypass']);

        // 5. Staff whose only membership is inactive fails closed (no BranchContext and no admin bypass)
        TenantContext::set(TenantContext::fromMembership($tenantA, $unassignedStaff, $unassignedTm));
        BranchContext::clear();
        $reqBadStaff = Request::create('/app/staff/dashboard', 'GET');
        $reqBadStaff->setUserResolver(fn () => $unassignedStaff);
        $resBadStaff = $middleware->handle($reqBadStaff, fn () => response()->json(['has_branch' => BranchContext::current() !== null]));
        $this->assertFalse(json_decode($resBadStaff->getContent(), true)['has_branch']);
    }
}
