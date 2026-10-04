<?php

namespace Tests\Feature;

use App\Context\TenantContext;
use App\Models\Branch;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Support\Facades\Gate;
use Tests\TestCase;

class AuthorizationPolicyTest extends TestCase
{
    public function test_policies_fail_closed_when_unauthenticated(): void
    {
        $tenant = Tenant::create(['name' => 'Clinic 1', 'slug' => 'c1', 'status' => 'active']);
        $guestUser = new User; // not persisted, status is not active

        $this->assertFalse(Gate::forUser($guestUser)->allows('view', $tenant));
        $this->assertFalse(Gate::forUser($guestUser)->allows('update', $tenant));
    }

    public function test_policies_fail_closed_when_cross_tenant_access_attempted(): void
    {
        $tenantA = Tenant::create(['name' => 'Clinic A', 'slug' => 'ca', 'status' => 'active']);
        $tenantB = Tenant::create(['name' => 'Clinic B', 'slug' => 'cb', 'status' => 'active']);

        $userA = User::create(['first_name' => 'Alice', 'last_name' => 'Owner', 'role' => 'admin', 'status' => 'active']);
        $membershipA = TenantMembership::create([
            'tenant_id' => $tenantA->id,
            'user_id' => $userA->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        TenantContext::set(TenantContext::fromMembership($tenantA, $userA, $membershipA));

        // Alice is org_owner of Tenant A. She should NOT be able to view or update Tenant B!
        $this->assertFalse(Gate::forUser($userA)->allows('view', $tenantB));
        $this->assertFalse(Gate::forUser($userA)->allows('update', $tenantB));

        // But Alice CAN view and update Tenant A
        $this->assertTrue(Gate::forUser($userA)->allows('view', $tenantA));
        $this->assertTrue(Gate::forUser($userA)->allows('update', $tenantA));
    }

    public function test_role_restrictions_on_branch_management(): void
    {
        $tenant = Tenant::create(['name' => 'Dental Group', 'slug' => 'dental', 'status' => 'active']);
        $branch = Branch::withoutGlobalScopes()->create(['tenant_id' => $tenant->id, 'name' => 'Main', 'slug' => 'main', 'status' => 'active']);

        $owner = User::create(['first_name' => 'Oliver', 'last_name' => 'Owner', 'role' => 'admin', 'status' => 'active']);
        $ownerMembership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $owner->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $doctor = User::create(['first_name' => 'Daniel', 'last_name' => 'Doctor', 'role' => 'doctor', 'status' => 'active']);
        $doctorMembership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $doctor->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        // When Owner is active
        TenantContext::set(TenantContext::fromMembership($tenant, $owner, $ownerMembership));
        $this->assertTrue(Gate::forUser($owner)->allows('manage', $branch));

        // When Doctor is active
        TenantContext::set(TenantContext::fromMembership($tenant, $doctor, $doctorMembership));
        $this->assertFalse(Gate::forUser($doctor)->allows('manage', $branch));
    }
}
