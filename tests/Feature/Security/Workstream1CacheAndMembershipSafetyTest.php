<?php

namespace Tests\Feature\Security;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Services\XoftwarePricingClient;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class Workstream1CacheAndMembershipSafetyTest extends TestCase
{
    use RefreshDatabase;

    private CapabilityResolver $resolver;

    private Tenant $tenantA;

    private Tenant $tenantB;

    private Branch $branchA1;

    private Branch $branchA2;

    private Branch $branchB1;

    private User $ownerA;

    private User $doctorA;

    private User $ownerB;

    protected function setUp(): void
    {
        parent::setUp();

        $this->resolver = app(CapabilityResolver::class);
        $this->resolver->clearCache();

        $this->tenantA = Tenant::create(['name' => 'Clinic Alpha', 'slug' => 'clinic-alpha', 'status' => 'active']);
        $this->tenantB = Tenant::create(['name' => 'Clinic Beta', 'slug' => 'clinic-beta', 'status' => 'active']);

        $this->branchA1 = Branch::create(['tenant_id' => $this->tenantA->id, 'name' => 'Alpha Main', 'slug' => 'alpha-main', 'status' => 'active']);
        $this->branchA2 = Branch::create(['tenant_id' => $this->tenantA->id, 'name' => 'Alpha Annex', 'slug' => 'alpha-annex', 'status' => 'active']);
        $this->branchB1 = Branch::create(['tenant_id' => $this->tenantB->id, 'name' => 'Beta Main', 'slug' => 'beta-main', 'status' => 'active']);

        $this->ownerA = User::create(['first_name' => 'Owner', 'last_name' => 'Alpha', 'role' => 'admin', 'status' => 'active']);
        TenantMembership::create(['tenant_id' => $this->tenantA->id, 'user_id' => $this->ownerA->id, 'role' => 'org_owner', 'status' => 'active', 'joined_at' => now()]);
        BranchMembership::create(['tenant_id' => $this->tenantA->id, 'branch_id' => $this->branchA1->id, 'user_id' => $this->ownerA->id, 'role' => 'branch_admin', 'status' => 'active']);

        $this->doctorA = User::create(['first_name' => 'Doc', 'last_name' => 'Alpha', 'role' => 'doctor', 'status' => 'active']);
        TenantMembership::create(['tenant_id' => $this->tenantA->id, 'user_id' => $this->doctorA->id, 'role' => 'doctor', 'status' => 'active', 'joined_at' => now()]);
        BranchMembership::create(['tenant_id' => $this->tenantA->id, 'branch_id' => $this->branchA1->id, 'user_id' => $this->doctorA->id, 'role' => 'doctor', 'status' => 'active']);

        $this->ownerB = User::create(['first_name' => 'Owner', 'last_name' => 'Beta', 'role' => 'admin', 'status' => 'active']);
        TenantMembership::create(['tenant_id' => $this->tenantB->id, 'user_id' => $this->ownerB->id, 'role' => 'org_owner', 'status' => 'active', 'joined_at' => now()]);
        BranchMembership::create(['tenant_id' => $this->tenantB->id, 'branch_id' => $this->branchB1->id, 'user_id' => $this->ownerB->id, 'role' => 'branch_admin', 'status' => 'active']);

        TenantSubscription::create([
            'tenant_id' => $this->tenantA->id,
            'plan_code' => 'clinic-pro',
            'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subDay(),
            'expires_at' => now()->addMonth(),
            'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations']
        ]);
        TenantSubscription::create([
            'tenant_id' => $this->tenantB->id,
            'plan_code' => 'clinic-pro',
            'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subDay(),
            'expires_at' => now()->addMonth(),
            'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations']
        ]);
    }

    public function test_tenant_invalidation_is_isolated_and_clear_cache_preserves_unrelated_entries(): void
    {
        Cache::put('unrelated:webhook:dedupe', 'keep-me', 600);
        Cache::put(XoftwarePricingClient::CACHE_KEY, ['plans' => [['code' => 'clinic-pro']], 'is_live' => true], 600);

        $ctxA = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->ownerA->id, 'org_owner');
        $brA = new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->ownerA->id, 'org_owner');
        $ctxB = new TenantContext($this->tenantB->id, $this->tenantB->slug, $this->tenantB->name, 'active', $this->ownerB->id, 'org_owner');
        $brB = new BranchContext($this->branchB1->id, $this->tenantB->id, $this->branchB1->name, 'active', $this->ownerB->id, 'org_owner');

        $this->assertTrue($this->resolver->resolveCapabilities($this->ownerA, $ctxA, $brA)['billing.view']);
        $this->assertTrue($this->resolver->resolveCapabilities($this->ownerB, $ctxB, $brB)['billing.view']);

        $tVerBBefore = (int) Cache::get("cap_t_ver:{$this->tenantB->id}", 1);
        $this->resolver->invalidateTenant($this->tenantA->id);
        $tVerBAfter = (int) Cache::get("cap_t_ver:{$this->tenantB->id}", 1);
        $this->assertSame($tVerBBefore, $tVerBAfter, 'Tenant A invalidation must not bump Tenant B version key.');

        $tVerABefore = (int) Cache::get("cap_t_ver:{$this->tenantA->id}", 1);
        $this->resolver->invalidateTenant($this->tenantB->id);
        $this->assertSame($tVerABefore, (int) Cache::get("cap_t_ver:{$this->tenantA->id}", 1), 'Tenant B invalidation must not bump Tenant A version key.');

        // Subscription capability downgrade on Tenant A immediately affects Tenant A while Tenant B stays active.
        TenantSubscription::where('tenant_id', $this->tenantA->id)->update(['plan_code' => 'clinic-starter']);
        $this->resolver->invalidateTenant($this->tenantA->id);

        $this->assertFalse($this->resolver->resolveCapabilities($this->ownerA, $ctxA, $brA)['billing.view']);
        $this->assertTrue($this->resolver->resolveCapabilities($this->ownerB, $ctxB, $brB)['billing.view']);

        // Global clearCache() must bump capability version without flushing unrelated cache entries.
        $this->resolver->clearCache();
        $this->assertSame('keep-me', Cache::get('unrelated:webhook:dedupe'));
        $this->assertSame('clinic-pro', Cache::get(XoftwarePricingClient::CACHE_KEY)['plans'][0]['code'] ?? null);
    }

    public function test_membership_queries_are_memoized_per_request_and_never_shared_across_users_or_requests(): void
    {
        DB::enableQueryLog();
        DB::flushQueryLog();

        $responseA = $this->actingAs($this->ownerA)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA1->id,
            ])
            ->get('/app/patients');
        $responseA->assertStatus(200);

        $queries = DB::getQueryLog();
        $tmForOwnerA = collect($queries)->filter(
            fn (array $q) => str_contains($q['query'], 'from `tenant_memberships`')
                && str_contains($q['query'], '`user_id`')
                && in_array($this->ownerA->id, $q['bindings'] ?? [], true)
        )->count();
        $bmForOwnerA = collect($queries)->filter(
            fn (array $q) => str_contains($q['query'], 'from `branch_memberships`') && in_array($this->ownerA->id, $q['bindings'] ?? [], true)
        )->count();

        $this->assertLessThanOrEqual(1, $tmForOwnerA, 'Expected tenant_memberships lookup for acting user to run at most once per HTTP GET request.');
        $this->assertLessThanOrEqual(1, $bmForOwnerA, 'Expected branch_memberships lookup for acting user to run at most once per HTTP GET request.');

        // Separate user (doctorA) on a separate request must NOT inherit ownerA memberships and remains branch-restricted.
        $deniedCrossBranch = $this->actingAs($this->doctorA)
            ->withHeaders(['X-Branch-Id' => (string) $this->branchA2->id])
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->get('/app/patients');
        $deniedCrossBranch->assertStatus(403);

        // Suspending membership between requests must take effect immediately on the next HTTP request.
        TenantMembership::where('tenant_id', $this->tenantA->id)
            ->where('user_id', $this->ownerA->id)
            ->update(['status' => 'suspended']);

        $revokedResponse = $this->actingAs($this->ownerA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->get('/app/patients');
        $revokedResponse->assertStatus(403);
    }

    public function test_billing_hub_uses_non_blocking_cached_or_baseline_pricing_without_outbound_http(): void
    {
        Http::fake();

        $response = $this->actingAs($this->ownerA)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA1->id,
            ])
            ->getJson('/app/billing');

        $response->assertStatus(200)
            ->assertJsonPath('subscriptionDetails.plan_code', 'clinic-pro');

        Http::assertNothingSent();
    }
}
