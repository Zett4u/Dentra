<?php

namespace Tests\Feature;

use App\Context\TenantContext;
use App\Http\Middleware\ResolveTenantContext;
use App\Models\Branch;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Http\Request;
use RuntimeException;
use Tests\TestCase;

class TenantIsolationTest extends TestCase
{
    public function test_queries_with_active_tenant_context_only_return_records_for_that_tenant(): void
    {
        $tenantA = Tenant::create(['name' => 'Clinic Alpha', 'slug' => 'alpha', 'status' => 'active']);
        $tenantB = Tenant::create(['name' => 'Clinic Beta', 'slug' => 'beta', 'status' => 'active']);

        $userA = User::create(['first_name' => 'Alice', 'last_name' => 'Admin', 'role' => 'admin', 'status' => 'active']);
        $userB = User::create(['first_name' => 'Bob', 'last_name' => 'Admin', 'role' => 'admin', 'status' => 'active']);

        $membershipA = TenantMembership::create([
            'tenant_id' => $tenantA->id,
            'user_id' => $userA->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $membershipB = TenantMembership::create([
            'tenant_id' => $tenantB->id,
            'user_id' => $userB->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        // Create branches under Tenant A
        TenantContext::set(TenantContext::fromMembership($tenantA, $userA, $membershipA));
        $branchA1 = Branch::create(['name' => 'Alpha Main', 'slug' => 'main', 'status' => 'active']);
        $branchA2 = Branch::create(['name' => 'Alpha North', 'slug' => 'north', 'status' => 'active']);

        // Create branches under Tenant B
        TenantContext::set(TenantContext::fromMembership($tenantB, $userB, $membershipB));
        $branchB1 = Branch::create(['name' => 'Beta Central', 'slug' => 'central', 'status' => 'active']);

        // When queried as Tenant A, should ONLY see Tenant A's branches
        TenantContext::set(TenantContext::fromMembership($tenantA, $userA, $membershipA));
        $branchesSeenByA = Branch::all();

        $this->assertCount(2, $branchesSeenByA);
        $this->assertTrue($branchesSeenByA->contains('id', $branchA1->id));
        $this->assertTrue($branchesSeenByA->contains('id', $branchA2->id));
        $this->assertFalse($branchesSeenByA->contains('id', $branchB1->id));

        // When queried as Tenant B, should ONLY see Tenant B's branch
        TenantContext::set(TenantContext::fromMembership($tenantB, $userB, $membershipB));
        $branchesSeenByB = Branch::all();

        $this->assertCount(1, $branchesSeenByB);
        $this->assertTrue($branchesSeenByB->contains('id', $branchB1->id));
        $this->assertFalse($branchesSeenByB->contains('id', $branchA1->id));
    }

    public function test_tenant_scope_fails_closed_when_no_tenant_context_is_present(): void
    {
        TenantContext::clear();

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('TenantContext is required but has not been resolved. Operation denied (fail-closed).');

        // Attempting to query a tenant-scoped model without TenantContext MUST throw exception
        Branch::all();
    }

    public function test_belongs_to_tenant_blocks_cross_tenant_creation(): void
    {
        $tenantA = Tenant::create(['name' => 'Clinic A', 'slug' => 'clinic-a', 'status' => 'active']);
        $tenantB = Tenant::create(['name' => 'Clinic B', 'slug' => 'clinic-b', 'status' => 'active']);

        $userA = User::create(['first_name' => 'Alice', 'last_name' => 'Admin', 'role' => 'admin', 'status' => 'active']);
        $membershipA = TenantMembership::create([
            'tenant_id' => $tenantA->id,
            'user_id' => $userA->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        TenantContext::set(TenantContext::fromMembership($tenantA, $userA, $membershipA));

        // Attempting to create a branch with explicit tenant_id belonging to Tenant B while in Tenant A context
        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('Cross-tenant assignment detected');

        Branch::create([
            'tenant_id' => $tenantB->id,
            'name' => 'Malicious Cross-Tenant Branch',
            'slug' => 'malicious',
            'status' => 'active',
        ]);
    }

    public function test_middleware_ignores_client_provided_tenant_id_inputs(): void
    {
        $tenantA = Tenant::create(['name' => 'Clinic Alpha', 'slug' => 'alpha', 'status' => 'active']);
        $tenantB = Tenant::create(['name' => 'Clinic Beta', 'slug' => 'beta', 'status' => 'active']);

        $userA = User::create(['first_name' => 'Alice', 'last_name' => 'Admin', 'role' => 'admin', 'status' => 'active']);
        TenantMembership::create([
            'tenant_id' => $tenantA->id,
            'user_id' => $userA->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $request = Request::create('/api/tenant?tenant_id='.$tenantB->id, 'GET', ['tenant_id' => $tenantB->id]);
        $request->headers->set('X-Tenant-Id', (string) $tenantB->id);
        $request->setUserResolver(fn () => $userA);

        $middleware = new ResolveTenantContext;
        $response = $middleware->handle($request, function ($req) {
            $ctx = TenantContext::require();

            return response()->json(['resolved_tenant_id' => $ctx->getTenantId()]);
        });

        // The resolved tenant MUST be Tenant A (from user's DB membership), NEVER Tenant B!
        $data = json_decode($response->getContent(), true);
        $this->assertEquals($tenantA->id, $data['resolved_tenant_id']);
    }
}
