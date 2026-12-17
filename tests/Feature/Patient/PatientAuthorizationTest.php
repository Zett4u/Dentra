<?php

namespace Tests\Feature\Patient;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Domains\Subscription\Services\CapabilityResolverService;
use App\Models\Branch;
use App\Models\Patient;
use App\Models\PatientPortalDelegation;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class PatientAuthorizationTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private CapabilityResolverService $resolver;
    private Tenant $tenantA;
    private Tenant $tenantB;
    private Branch $branchA1;
    private Branch $branchA2;
    private Branch $branchB;
    private User $doctorA;
    private User $staffA;
    private User $patientUserA;
    private User $patientUserB;
    private User $guardianUserA;
    private Patient $patientA;
    private Patient $dependentA;
    private Patient $patientB;

    protected function setUp(): void
    {
        parent::setUp();
        MockSubscriptionProvider::clearOverrides();

        $this->resolver = app(CapabilityResolverService::class);

        $this->tenantA = Tenant::create(['name' => 'Clinic Alpha', 'slug' => 'clinic-alpha', 'status' => 'active']);
        $this->tenantB = Tenant::create(['name' => 'Clinic Beta', 'slug' => 'clinic-beta', 'status' => 'active']);

        $this->branchA1 = Branch::create(['tenant_id' => $this->tenantA->id, 'name' => 'Alpha Main', 'slug' => 'alpha-main', 'status' => 'active']);
        $this->branchA2 = Branch::create(['tenant_id' => $this->tenantA->id, 'name' => 'Alpha South', 'slug' => 'alpha-south', 'status' => 'active']);
        $this->branchB = Branch::create(['tenant_id' => $this->tenantB->id, 'name' => 'Beta Main', 'slug' => 'beta-main', 'status' => 'active']);

        $this->doctorA = User::create([
            'first_name' => 'Doctor',
            'last_name' => 'Alpha',
            'email' => 'doctor@alpha.com',
            'password' => bcrypt('password'),
            'status' => 'active',
        ]);

        $this->staffA = User::create([
            'first_name' => 'Staff',
            'last_name' => 'Alpha',
            'email' => 'staff@alpha.com',
            'password' => bcrypt('password'),
            'status' => 'active',
        ]);

        $this->patientUserA = User::create([
            'first_name' => 'PatientUser',
            'last_name' => 'Alpha',
            'email' => 'patient@alpha.com',
            'password' => bcrypt('password'),
            'status' => 'active',
        ]);

        $this->patientUserB = User::create([
            'first_name' => 'PatientUser',
            'last_name' => 'Beta',
            'email' => 'patient@beta.com',
            'password' => bcrypt('password'),
            'status' => 'active',
        ]);

        $this->guardianUserA = User::create([
            'first_name' => 'Guardian',
            'last_name' => 'Alpha',
            'email' => 'guardian@alpha.com',
            'password' => bcrypt('password'),
            'status' => 'active',
        ]);

        $this->patientA = Patient::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->patientUserA->id,
            'chart_number' => '2026-00001',
            'first_name' => 'Juan',
            'last_name' => 'Alpha',
            'status' => 'active',
        ]);

        $this->dependentA = Patient::create([
            'tenant_id' => $this->tenantA->id,
            'chart_number' => '2026-00002',
            'first_name' => 'Baby',
            'last_name' => 'Alpha',
            'status' => 'active',
        ]);

        $this->patientB = Patient::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->patientUserB->id,
            'chart_number' => '2026-00001',
            'first_name' => 'Pedro',
            'last_name' => 'Beta',
            'status' => 'active',
        ]);
    }

    public function test_tenant_a_user_cannot_access_tenant_b_patient(): void
    {
        $tenantCtxA = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->doctorA->id, 'doctor');

        // Attempting to access Tenant B patient with Tenant A context
        $canView = $this->resolver->can($this->doctorA, 'patients.view', $tenantCtxA, null, $this->patientB);
        $this->assertFalse($canView, 'Doctor in Tenant A must never be authorized to view Tenant B patient.');

        $canEdit = $this->resolver->can($this->doctorA, 'patients.edit', $tenantCtxA, null, $this->patientB);
        $this->assertFalse($canEdit, 'Doctor in Tenant A must never be authorized to edit Tenant B patient.');
    }

    public function test_patient_portal_user_cannot_view_or_edit_another_patients_record(): void
    {
        $patientCtxA = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->patientUserA->id, 'patient');

        // Own record -> allowed
        $this->assertTrue($this->resolver->can($this->patientUserA, 'patients.view', $patientCtxA, null, $this->patientA));
        $this->assertTrue($this->resolver->can($this->patientUserA, 'patients.edit', $patientCtxA, null, $this->patientA));

        // Another patient's record -> strictly blocked
        $this->assertFalse($this->resolver->can($this->patientUserA, 'patients.view', $patientCtxA, null, $this->dependentA));
        $this->assertFalse($this->resolver->can($this->patientUserA, 'patients.edit', $patientCtxA, null, $this->dependentA));

        // Cross-tenant patient record -> strictly blocked
        $this->assertFalse($this->resolver->can($this->patientUserA, 'patients.view', $patientCtxA, null, $this->patientB));
    }

    public function test_guardian_access_is_strictly_bounded_by_active_delegation(): void
    {
        $tenantCtxA = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->guardianUserA->id, 'patient');
        TenantContext::set($tenantCtxA);

        // Prior to delegation: guardian has NO delegated view
        $this->assertFalse(
            $this->resolver->can($this->guardianUserA, 'patient_portal.delegated_view', $tenantCtxA, null, $this->dependentA)
        );

        // Create active delegation for dependentA
        PatientPortalDelegation::create([
            'tenant_id' => $this->tenantA->id,
            'guardian_user_id' => $this->guardianUserA->id,
            'dependent_patient_id' => $this->dependentA->id,
            'scope' => 'read_profile',
            'status' => 'active',
            'granted_at' => now(),
            'granted_by_user_id' => $this->doctorA->id,
        ]);

        // After delegation: guardian can view dependentA
        $this->assertTrue(
            $this->resolver->can($this->guardianUserA, 'patient_portal.delegated_view', $tenantCtxA, null, $this->dependentA)
        );

        // But guardian CANNOT view patientA (unrelated patient)
        $this->assertFalse(
            $this->resolver->can($this->guardianUserA, 'patient_portal.delegated_view', $tenantCtxA, null, $this->patientA)
        );

        // And guardian CANNOT view cross-tenant patientB
        $this->assertFalse(
            $this->resolver->can($this->guardianUserA, 'patient_portal.delegated_view', $tenantCtxA, null, $this->patientB)
        );
    }

    public function test_staff_cannot_access_unauthorized_branch(): void
    {
        $tenantCtxA = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->staffA->id, 'staff');

        // Valid branch in same tenant
        $validBranchCtx = new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->staffA->id, 'staff', false);
        $this->assertTrue($this->resolver->can($this->staffA, 'patients.view', $tenantCtxA, $validBranchCtx, $this->patientA));

        // Mismatched cross-tenant branch
        $crossBranchCtx = new BranchContext($this->branchB->id, $this->tenantB->id, $this->branchB->name, 'active', $this->staffA->id, 'staff', false);
        $this->assertFalse($this->resolver->can($this->staffA, 'patients.view', $tenantCtxA, $crossBranchCtx, $this->patientA));

        // Inactive branch without org admin bypass
        $inactiveBranchCtx = new BranchContext($this->branchA2->id, $this->tenantA->id, $this->branchA2->name, 'inactive', $this->staffA->id, 'staff', false);
        $this->assertFalse($this->resolver->can($this->staffA, 'patients.view', $tenantCtxA, $inactiveBranchCtx, $this->patientA));
    }

    public function test_expired_tenant_blocks_mutations_and_patient_list_but_permits_individual_patient_view(): void
    {
        $tenantCtxA = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->doctorA->id, 'doctor');

        // Set subscription to EXPIRED (read-only mode)
        MockSubscriptionProvider::setMockOverride(
            $this->tenantA->id,
            new TenantEffectiveAccess(
                state: SubscriptionState::EXPIRED,
                planCode: 'pro',
                entitlements: ['patient_management' => true, 'data_export' => true]
            )
        );

        // 1. Write operations are strictly BLOCKED
        $this->assertFalse($this->resolver->can($this->doctorA, 'patients.create', $tenantCtxA));
        $this->assertFalse($this->resolver->can($this->doctorA, 'patients.edit', $tenantCtxA, null, $this->patientA));
        $this->assertFalse($this->resolver->can($this->doctorA, 'clinical_records.write', $tenantCtxA));

        // 2. patients.list is explicitly BLOCKED in expired state
        $this->assertFalse($this->resolver->can($this->doctorA, 'patients.list', $tenantCtxA));

        // 3. Authorized individual patient view is PERMITTED in read-only mode
        $this->assertTrue($this->resolver->can($this->doctorA, 'patients.view', $tenantCtxA, null, $this->patientA));

        // 4. Data export remains available for admin/org_owner in expired state
        $adminCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->doctorA->id, 'admin');
        $this->assertTrue($this->resolver->can($this->doctorA, 'data.export', $adminCtx));
    }

    public function test_unauthorized_roles_cannot_export_data(): void
    {
        $tenantCtxA = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->staffA->id, 'staff');
        $this->assertFalse($this->resolver->can($this->staffA, 'data.export', $tenantCtxA));

        $patientCtxA = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->patientUserA->id, 'patient');
        $this->assertFalse($this->resolver->can($this->patientUserA, 'data.export', $patientCtxA));
    }
}
