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
}
