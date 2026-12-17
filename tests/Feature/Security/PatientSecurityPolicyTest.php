<?php

namespace Tests\Feature\Security;

use App\Context\TenantContext;
use App\Models\Patient;
use App\Models\PatientPortalDelegation;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Gate;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class PatientSecurityPolicyTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenantA;
    private Tenant $tenantB;
    private User $doctorA;
    private User $staffA;
    private User $adminA;
    private User $patientUserA;
    private User $patientUserOther;
    private User $guardianUserA;
    private Patient $patientA;
    private Patient $dependentA;
    private Patient $patientOther;
    private Patient $patientB;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenantA = Tenant::create(['name' => 'Clinic A', 'slug' => 'clinic-a', 'status' => 'active']);
        $this->tenantB = Tenant::create(['name' => 'Clinic B', 'slug' => 'clinic-b', 'status' => 'active']);

        $this->doctorA = User::create(['first_name' => 'Doctor', 'last_name' => 'A', 'email' => 'doc@a.com', 'password' => bcrypt('pass'), 'status' => 'active']);
        $this->staffA = User::create(['first_name' => 'Staff', 'last_name' => 'A', 'email' => 'staff@a.com', 'password' => bcrypt('pass'), 'status' => 'active']);
        $this->adminA = User::create(['first_name' => 'Admin', 'last_name' => 'A', 'email' => 'admin@a.com', 'password' => bcrypt('pass'), 'status' => 'active']);
        $this->patientUserA = User::create(['first_name' => 'Patient', 'last_name' => 'A', 'email' => 'patient@a.com', 'password' => bcrypt('pass'), 'status' => 'active']);
        $this->patientUserOther = User::create(['first_name' => 'Other', 'last_name' => 'A', 'email' => 'other@a.com', 'password' => bcrypt('pass'), 'status' => 'active']);
        $this->guardianUserA = User::create(['first_name' => 'Guardian', 'last_name' => 'A', 'email' => 'guardian@a.com', 'password' => bcrypt('pass'), 'status' => 'active']);

        TenantMembership::create(['tenant_id' => $this->tenantA->id, 'user_id' => $this->doctorA->id, 'role' => 'doctor', 'status' => 'active', 'joined_at' => now()]);
        TenantMembership::create(['tenant_id' => $this->tenantA->id, 'user_id' => $this->staffA->id, 'role' => 'staff', 'status' => 'active', 'joined_at' => now()]);
        TenantMembership::create(['tenant_id' => $this->tenantA->id, 'user_id' => $this->adminA->id, 'role' => 'admin', 'status' => 'active', 'joined_at' => now()]);
        TenantMembership::create(['tenant_id' => $this->tenantA->id, 'user_id' => $this->patientUserA->id, 'role' => 'patient', 'status' => 'active', 'joined_at' => now()]);
        TenantMembership::create(['tenant_id' => $this->tenantA->id, 'user_id' => $this->patientUserOther->id, 'role' => 'patient', 'status' => 'active', 'joined_at' => now()]);
        TenantMembership::create(['tenant_id' => $this->tenantA->id, 'user_id' => $this->guardianUserA->id, 'role' => 'patient', 'status' => 'active', 'joined_at' => now()]);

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

        $this->patientOther = Patient::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->patientUserOther->id,
            'chart_number' => '2026-00003',
            'first_name' => 'Maria',
            'last_name' => 'Alpha',
            'status' => 'active',
        ]);

        $this->patientB = Patient::create([
            'tenant_id' => $this->tenantB->id,
            'chart_number' => '2026-00001',
            'first_name' => 'Pedro',
            'last_name' => 'Beta',
            'status' => 'active',
        ]);
    }

    public function test_doctor_in_tenant_a_can_view_tenant_a_patient(): void
    {
        $ctx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->doctorA->id, 'doctor');
        TenantContext::set($ctx);

        $this->assertTrue(Gate::forUser($this->doctorA)->allows('view', $this->patientA));
    }

    public function test_doctor_in_tenant_a_cannot_view_cross_tenant_patient_b_bola_protection(): void
    {
        $ctx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->doctorA->id, 'doctor');
        TenantContext::set($ctx);

        $this->assertFalse(
            Gate::forUser($this->doctorA)->allows('view', $this->patientB),
            'Cross-tenant patient access must fail closed (BOLA/IDOR protection).'
        );

        $this->assertFalse(
            Gate::forUser($this->doctorA)->allows('update', $this->patientB),
            'Cross-tenant patient update must fail closed.'
        );
    }

    public function test_patient_portal_user_can_view_own_record_but_not_others(): void
    {
        $ctx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->patientUserA->id, 'patient');
        TenantContext::set($ctx);

        // Own record -> allowed
        $this->assertTrue(Gate::forUser($this->patientUserA)->allows('view', $this->patientA));

        // Other patient record -> denied
        $this->assertFalse(Gate::forUser($this->patientUserA)->allows('view', $this->patientOther));

        // Cross-tenant patient record -> denied
        $this->assertFalse(Gate::forUser($this->patientUserA)->allows('view', $this->patientB));
    }

    public function test_guardian_with_active_delegation_can_view_dependent(): void
    {
        $ctx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->guardianUserA->id, 'patient');
        TenantContext::set($ctx);

        // No delegation yet -> denied
        $this->assertFalse(Gate::forUser($this->guardianUserA)->allows('view', $this->dependentA));

        // Create active delegation
        $delegation = PatientPortalDelegation::create([
            'tenant_id' => $this->tenantA->id,
            'guardian_user_id' => $this->guardianUserA->id,
            'dependent_patient_id' => $this->dependentA->id,
            'scope' => 'read_profile',
            'status' => 'active',
            'granted_at' => now(),
            'granted_by_user_id' => $this->doctorA->id,
        ]);

        $this->assertTrue(Gate::forUser($this->guardianUserA)->allows('view', $this->dependentA));
    }

    public function test_guardian_with_revoked_delegation_fails_closed_immediately(): void
    {
        $ctx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->guardianUserA->id, 'patient');
        TenantContext::set($ctx);

        $delegation = PatientPortalDelegation::create([
            'tenant_id' => $this->tenantA->id,
            'guardian_user_id' => $this->guardianUserA->id,
            'dependent_patient_id' => $this->dependentA->id,
            'scope' => 'read_profile',
            'status' => 'revoked',
            'granted_at' => now()->subDays(2),
            'granted_by_user_id' => $this->doctorA->id,
            'revoked_at' => now()->subMinute(),
            'revoked_by_user_id' => $this->doctorA->id,
        ]);

        $this->assertFalse(
            Gate::forUser($this->guardianUserA)->allows('view', $this->dependentA),
            'Revoked delegation must immediately block access.'
        );
    }

    public function test_guardian_with_expired_delegation_fails_closed(): void
    {
        $ctx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->guardianUserA->id, 'patient');
        TenantContext::set($ctx);

        $delegation = PatientPortalDelegation::create([
            'tenant_id' => $this->tenantA->id,
            'guardian_user_id' => $this->guardianUserA->id,
            'dependent_patient_id' => $this->dependentA->id,
            'scope' => 'read_profile',
            'status' => 'active',
            'granted_at' => now()->subDays(10),
            'expires_at' => now()->subDay(), // Expired yesterday
            'granted_by_user_id' => $this->doctorA->id,
        ]);

        $this->assertFalse(
            Gate::forUser($this->guardianUserA)->allows('view', $this->dependentA),
            'Expired delegation must fail closed.'
        );
    }

    public function test_staff_cannot_archive_patient_without_permission_least_privilege(): void
    {
        $ctx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->staffA->id, 'staff');
        TenantContext::set($ctx);

        // Staff cannot delete/archive
        $this->assertFalse(Gate::forUser($this->staffA)->allows('delete', $this->patientA));

        // Admin can delete/archive
        $adminCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->adminA->id, 'admin');
        TenantContext::set($adminCtx);

        $this->assertTrue(Gate::forUser($this->adminA)->allows('delete', $this->patientA));
    }
}
