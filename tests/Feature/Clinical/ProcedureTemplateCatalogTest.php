<?php

namespace Tests\Feature\Clinical;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ProcedureTemplate;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class ProcedureTemplateCatalogTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenantA;
    private Tenant $tenantB;
    private Branch $branchA;
    private Branch $branchB;
    private User $dentistA;
    private User $dentistB;

    protected function setUp(): void
    {
        parent::setUp();

        // 1. Setup Tenant A
        $this->tenantA = Tenant::create([
            'name' => 'Dominguez Dental A',
            'slug' => 'dominguez-a-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchA = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Branch A',
            'slug' => 'branch-a-' . uniqid(),
            'status' => 'active',
        ]);

        $this->dentistA = User::create([
            'first_name' => 'Chebed',
            'last_name' => 'Dominguez',
            'email' => 'chebed.' . uniqid() . '@example.com',
            'password' => bcrypt('password'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'user_id' => $this->dentistA->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        // 2. Setup Tenant B
        $this->tenantB = Tenant::create([
            'name' => 'Metro Dental B',
            'slug' => 'metro-b-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Branch B',
            'slug' => 'branch-b-' . uniqid(),
            'status' => 'active',
        ]);

        $this->dentistB = User::create([
            'first_name' => 'Elena',
            'last_name' => 'Rostova',
            'email' => 'elena.' . uniqid() . '@example.com',
            'password' => bcrypt('password'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->dentistB->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'user_id' => $this->dentistB->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
    }

    private function setTenantContext(Tenant $tenant, Branch $branch, User $user): void
    {
        TenantContext::set(new TenantContext(
            tenantId: (int) $tenant->id,
            tenantSlug: (string) $tenant->slug,
            tenantName: (string) $tenant->name,
            status: (string) $tenant->status,
            userId: (int) $user->id,
            role: (string) $user->role,
            timezone: 'Asia/Manila',
            currency: 'PHP',
            tenant: $tenant
        ));

        BranchContext::set(new BranchContext(
            branchId: (int) $branch->id,
            tenantId: (int) $tenant->id,
            branchName: (string) $branch->name,
            status: (string) $branch->status,
            userId: (int) $user->id,
            role: (string) $user->role,
            isOrgAdminBypass: false,
            branch: $branch
        ));
    }

    public function test_doctor_can_retrieve_procedure_templates_for_their_tenant(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);

        ProcedureTemplate::create([
            'tenant_id' => $this->tenantA->id,
            'trigger_keyword' => 'ext',
            'finding_text' => 'Tooth extraction performed successfully.',
            'default_fee' => 1500.00,
            'sort_order' => 1,
            'is_active' => true,
        ]);

        ProcedureTemplate::create([
            'tenant_id' => $this->tenantA->id,
            'trigger_keyword' => 'clean',
            'finding_text' => 'Oral prophylaxis performed.',
            'default_fee' => 1000.00,
            'sort_order' => 2,
            'is_active' => true,
        ]);

        $response = $this->actingAs($this->dentistA)->getJson('/app/clinical/procedure-templates');

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonCount(2, 'templates')
            ->assertJsonFragment(['keyword' => 'ext', 'default_fee' => 1500])
            ->assertJsonFragment(['keyword' => 'clean', 'default_fee' => 1000]);
    }

    public function test_keyword_prefix_search_filters_templates(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);

        ProcedureTemplate::create([
            'tenant_id' => $this->tenantA->id,
            'trigger_keyword' => 'ext',
            'finding_text' => 'Tooth extraction performed.',
            'default_fee' => 1500.00,
            'is_active' => true,
        ]);

        ProcedureTemplate::create([
            'tenant_id' => $this->tenantA->id,
            'trigger_keyword' => 'rct',
            'finding_text' => 'Root canal treatment.',
            'default_fee' => 6000.00,
            'is_active' => true,
        ]);

        // Search for :ex or ex
        $response = $this->actingAs($this->dentistA)->getJson('/app/clinical/procedure-templates?q=:ex');

        $response->assertOk()
            ->assertJsonCount(1, 'templates')
            ->assertJsonPath('templates.0.keyword', 'ext');
    }

    public function test_doctor_personal_templates_are_prioritized_over_clinic_wide_templates(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);

        // Global clinic template
        ProcedureTemplate::create([
            'tenant_id' => $this->tenantA->id,
            'doctor_id' => null,
            'trigger_keyword' => 'consult',
            'finding_text' => 'General clinic consultation.',
            'default_fee' => 500.00,
            'sort_order' => 1,
            'is_active' => true,
        ]);

        // Doctor personal macro
        ProcedureTemplate::create([
            'tenant_id' => $this->tenantA->id,
            'doctor_id' => $this->dentistA->id,
            'trigger_keyword' => 'consult_vip',
            'finding_text' => 'Dr. Dominguez VIP Aesthetic Consultation.',
            'default_fee' => 1500.00,
            'sort_order' => 1,
            'is_active' => true,
        ]);

        $response = $this->actingAs($this->dentistA)->getJson('/app/clinical/procedure-templates');

        $response->assertOk()
            ->assertJsonCount(2, 'templates')
            ->assertJsonPath('templates.0.keyword', 'consult_vip')
            ->assertJsonPath('templates.0.is_personal', true)
            ->assertJsonPath('templates.1.keyword', 'consult')
            ->assertJsonPath('templates.1.is_personal', false);
    }

    public function test_strict_multi_tenant_isolation_tenant_b_cannot_see_tenant_a_templates(): void
    {
        // Create template in Tenant A
        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);
        ProcedureTemplate::create([
            'tenant_id' => $this->tenantA->id,
            'trigger_keyword' => 'exclusive_a',
            'finding_text' => 'Tenant A Proprietary Procedure',
            'default_fee' => 9999.00,
            'is_active' => true,
        ]);

        // Switch context to Tenant B
        $this->setTenantContext($this->tenantB, $this->branchB, $this->dentistB);
        ProcedureTemplate::create([
            'tenant_id' => $this->tenantB->id,
            'trigger_keyword' => 'service_b',
            'finding_text' => 'Tenant B Standard Service',
            'default_fee' => 800.00,
            'is_active' => true,
        ]);

        $response = $this->actingAs($this->dentistB)->getJson('/app/clinical/procedure-templates');

        $response->assertOk()
            ->assertJsonCount(1, 'templates')
            ->assertJsonPath('templates.0.keyword', 'service_b');

        // Confirm Tenant A's keyword is not returned to Tenant B
        $searchResponse = $this->actingAs($this->dentistB)->getJson('/app/clinical/procedure-templates?q=exclusive_a');
        $searchResponse->assertOk()
            ->assertJsonCount(0, 'templates');
    }
}

