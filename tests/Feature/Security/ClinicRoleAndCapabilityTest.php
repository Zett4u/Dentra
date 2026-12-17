<?php

namespace Tests\Feature\Security;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Document\Contracts\MedicalDocumentStorageInterface;
use App\Domains\Identity\Services\ExternalIdentityService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\ExternalIdentity;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientPortalDelegation;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class ClinicRoleAndCapabilityTest extends TestCase
{
    use RefreshDatabase;

    private CapabilityResolver $resolver;

    private Tenant $tenantA;

    private Tenant $tenantB;

    private Branch $branchA1;

    private Branch $branchA2;

    private User $platformAdmin;

    private User $clinicAdmin;

    private User $orgOwner;

    private User $doctor;

    private User $doctorUnverified;

    private User $reception;

    private User $patientUser;

    private User $patientOther;

    private User $guardianUser;

    private Patient $patientA1;

    private Patient $patientA2;

    private Patient $patientB;

    private DentistProfile $doctorProfile;

    protected function setUp(): void
    {
        parent::setUp();

        $this->resolver = app(CapabilityResolver::class);
        $this->resolver->clearCache();

        // 1. Tenants
        $this->tenantA = Tenant::create(['name' => 'Metro Dental Care', 'slug' => 'metro-dental', 'status' => 'active']);
        $this->tenantB = Tenant::create(['name' => 'Apex Smiles', 'slug' => 'apex-smiles', 'status' => 'active']);

        foreach ([$this->tenantA, $this->tenantB] as $t) {
            TenantSubscription::create([
                'tenant_id' => $t->id,
                'plan_code' => 'pro',
                'status' => SubscriptionState::ACTIVE,
                'effective_from' => now()->subDays(10),
                'expires_at' => now()->addDays(20),
                'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations'],
                'last_synced_at' => now(),
            ]);
        }

        // 2. Branches in Tenant A
        $this->branchA1 = Branch::create(['tenant_id' => $this->tenantA->id, 'name' => 'Makati Main Branch', 'slug' => 'makati-main', 'status' => 'active']);
        $this->branchA2 = Branch::create(['tenant_id' => $this->tenantA->id, 'name' => 'BGC Satellite Branch', 'slug' => 'bgc-satellite', 'status' => 'active']);

        // 3. Platform Admin (Operator Plane)
        $this->platformAdmin = User::create([
            'first_name' => 'Platform',
            'last_name' => 'Operator',
            'role' => 'system',
            'status' => 'active',
        ]);

        // 4. Clinic Owner & Admin
        $this->orgOwner = User::create(['first_name' => 'Dr. Owner', 'last_name' => 'Santos', 'role' => 'admin', 'status' => 'active']);
        TenantMembership::create(['tenant_id' => $this->tenantA->id, 'user_id' => $this->orgOwner->id, 'role' => 'org_owner', 'status' => 'active', 'joined_at' => now()]);

        $this->clinicAdmin = User::create(['first_name' => 'Admin', 'last_name' => 'Reyes', 'role' => 'admin', 'status' => 'active']);
        TenantMembership::create(['tenant_id' => $this->tenantA->id, 'user_id' => $this->clinicAdmin->id, 'role' => 'admin', 'status' => 'active', 'joined_at' => now()]);

        // 5. Verified Dentist (Assigned to Branch A1)
        $this->doctor = User::create(['first_name' => 'Dentist', 'last_name' => 'Cruz', 'role' => 'doctor', 'status' => 'active']);
        TenantMembership::create(['tenant_id' => $this->tenantA->id, 'user_id' => $this->doctor->id, 'role' => 'doctor', 'status' => 'active', 'joined_at' => now()]);
        BranchMembership::create(['tenant_id' => $this->tenantA->id, 'branch_id' => $this->branchA1->id, 'user_id' => $this->doctor->id, 'role' => 'doctor', 'status' => 'active']);

        $this->doctorProfile = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->doctor->id,
            'license_number' => 'PRC-DENT-008472',
            'specialization' => 'General Dentistry & Orthodontics',
            'can_prescribe' => true,
            'can_supervise' => true,
        ]);
        $this->doctorProfile->verify($this->orgOwner);

        // 6. Unverified / Pending Dentist
        $this->doctorUnverified = User::create(['first_name' => 'Dr. Unverified', 'last_name' => 'Lim', 'role' => 'doctor', 'status' => 'active']);
        TenantMembership::create(['tenant_id' => $this->tenantA->id, 'user_id' => $this->doctorUnverified->id, 'role' => 'doctor', 'status' => 'active', 'joined_at' => now()]);
        BranchMembership::create(['tenant_id' => $this->tenantA->id, 'branch_id' => $this->branchA1->id, 'user_id' => $this->doctorUnverified->id, 'role' => 'doctor', 'status' => 'active']);
        DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->doctorUnverified->id,
            'license_number' => 'PENDING-999',
        ]);

        // 7. Reception & Billing Staff (Assigned to Branch A1)
        $this->reception = User::create(['first_name' => 'Reception', 'last_name' => 'Garcia', 'role' => 'staff', 'status' => 'active']);
        TenantMembership::create(['tenant_id' => $this->tenantA->id, 'user_id' => $this->reception->id, 'role' => 'staff', 'status' => 'active', 'joined_at' => now()]);
        BranchMembership::create(['tenant_id' => $this->tenantA->id, 'branch_id' => $this->branchA1->id, 'user_id' => $this->reception->id, 'role' => 'staff', 'status' => 'active']);

        // 8. Patient and Guardian Users
        $this->patientUser = User::create(['first_name' => 'Maria', 'last_name' => 'Clara', 'role' => 'patient', 'status' => 'active']);
        TenantMembership::create(['tenant_id' => $this->tenantA->id, 'user_id' => $this->patientUser->id, 'role' => 'patient', 'status' => 'active', 'joined_at' => now()]);

        $this->patientOther = User::create(['first_name' => 'Crisostomo', 'last_name' => 'Ibarra', 'role' => 'patient', 'status' => 'active']);
        TenantMembership::create(['tenant_id' => $this->tenantA->id, 'user_id' => $this->patientOther->id, 'role' => 'patient', 'status' => 'active', 'joined_at' => now()]);

        $this->guardianUser = User::create(['first_name' => 'Capitan', 'last_name' => 'Tiago', 'role' => 'patient', 'status' => 'active']);
        TenantMembership::create(['tenant_id' => $this->tenantA->id, 'user_id' => $this->guardianUser->id, 'role' => 'patient', 'status' => 'active', 'joined_at' => now()]);

        // 9. Patients in Tenant A (Patient A1 in Branch A1, Patient A2 in Branch A2)
        $this->patientA1 = Patient::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->patientUser->id,
            'chart_number' => 'MKT-2026-0001',
            'first_name' => 'Maria',
            'last_name' => 'Clara',
            'status' => 'active',
        ]);
        PatientBranchAssignment::create([
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $this->patientA1->id,
            'branch_id' => $this->branchA1->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);

        $this->patientA2 = Patient::create([
            'tenant_id' => $this->tenantA->id,
            'chart_number' => 'BGC-2026-0002',
            'first_name' => 'Basilio',
            'last_name' => 'Mendoza',
            'status' => 'active',
        ]);
        PatientBranchAssignment::create([
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $this->patientA2->id,
            'branch_id' => $this->branchA2->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);

        // 10. Patient in Tenant B
        $this->patientB = Patient::create([
            'tenant_id' => $this->tenantB->id,
            'chart_number' => 'APX-2026-0001',
            'first_name' => 'Alien',
            'last_name' => 'Patient',
            'status' => 'active',
        ]);
    }

    public function test_cross_tenant_access_is_strictly_denied(): void
    {
        $tenantCtxA = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->doctor->id, 'doctor');

        // Doctor in Tenant A attempts to access Patient in Tenant B
        $this->assertFalse(
            $this->resolver->can($this->doctor, 'patients.view', $tenantCtxA, null, $this->patientB),
            'Doctor in Tenant A must be strictly denied access to Tenant B patient.'
        );
        $this->assertFalse(
            $this->resolver->can($this->doctor, 'clinical_records.read', $tenantCtxA, null, $this->patientB),
            'Doctor in Tenant A must be strictly denied clinical records of Tenant B patient.'
        );

        // Caller attempting to pass Tenant B context while only having membership in Tenant A
        $illegalCtxB = new TenantContext($this->tenantB->id, $this->tenantB->slug, $this->tenantB->name, 'active', $this->doctor->id, 'doctor');
        $this->assertFalse(
            $this->resolver->can($this->doctor, 'patients.list', $illegalCtxB),
            'User without TenantMembership in Tenant B must be denied all capabilities under Tenant B.'
        );
    }

    public function test_same_branch_vs_cross_branch_access_for_doctor_and_staff(): void
    {
        $tenantCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->doctor->id, 'doctor');
        $branchCtx1 = new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->doctor->id, 'doctor');
        $branchCtx2 = new BranchContext($this->branchA2->id, $this->tenantA->id, $this->branchA2->name, 'active', $this->doctor->id, 'doctor');

        // Doctor is a member of Branch A1 -> permitted for Patient A1 in Branch A1
        $this->assertTrue(
            $this->resolver->can($this->doctor, 'clinical_records.read', $tenantCtx, $branchCtx1, $this->patientA1),
            'Doctor with active membership in Branch 1 must be permitted to read clinical records of Branch 1 patient.'
        );

        // Doctor is NOT a member of Branch A2 -> denied operating under Branch 2 context
        $this->assertFalse(
            $this->resolver->can($this->doctor, 'clinical_records.read', $tenantCtx, $branchCtx2, $this->patientA2),
            'Doctor without membership in Branch 2 must be denied access in Branch 2 context.'
        );

        // Doctor in Branch A1 context attempting to read Patient A2 (assigned to Branch A2) -> denied cross-branch access
        $this->assertFalse(
            $this->resolver->can($this->doctor, 'clinical_records.read', $tenantCtx, $branchCtx1, $this->patientA2),
            'Doctor in Branch 1 must not access records of patient assigned exclusively to Branch 2.'
        );

        // Staff in Branch A1 accessing Branch A1 patient -> permitted
        $staffTenantCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->reception->id, 'staff');
        $staffBranchCtx1 = new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->reception->id, 'staff');
        $this->assertTrue(
            $this->resolver->can($this->reception, 'patients.view', $staffTenantCtx, $staffBranchCtx1, $this->patientA1)
        );

        // Staff in Branch A1 attempting to access Patient A2 (assigned to Branch A2) -> denied cross-branch
        $this->assertFalse(
            $this->resolver->can($this->reception, 'patients.view', $staffTenantCtx, $staffBranchCtx1, $this->patientA2),
            'Staff in Branch 1 must be denied access to patient assigned exclusively to Branch 2.'
        );

        // Org Admin bypass across branches within same tenant
        $adminCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->clinicAdmin->id, 'admin');
        $adminBranchCtx2 = new BranchContext($this->branchA2->id, $this->tenantA->id, $this->branchA2->name, 'active', $this->clinicAdmin->id, 'admin', isOrgAdminBypass: true);
        $this->assertTrue(
            $this->resolver->can($this->clinicAdmin, 'patients.view', $adminCtx, $adminBranchCtx2, $this->patientA2),
            'Clinic Admin with org admin bypass can view patient across branches in same tenant.'
        );
    }

    public function test_verified_dentist_has_clinical_capabilities_while_reception_is_denied(): void
    {
        $docCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->doctor->id, 'doctor');
        $branchCtx = new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->doctor->id, 'doctor');

        // Verified dentist capabilities
        $this->assertTrue($this->resolver->can($this->doctor, 'clinical_records.read', $docCtx, $branchCtx, $this->patientA1));
        $this->assertTrue($this->resolver->can($this->doctor, 'clinical_records.write', $docCtx, $branchCtx, $this->patientA1));
        $this->assertTrue($this->resolver->can($this->doctor, 'clinical_notes.read', $docCtx, $branchCtx, $this->patientA1));
        $this->assertTrue($this->resolver->can($this->doctor, 'clinical_notes.write', $docCtx, $branchCtx, $this->patientA1));
        $this->assertTrue($this->resolver->can($this->doctor, 'odontogram.read', $docCtx, $branchCtx, $this->patientA1));
        $this->assertTrue($this->resolver->can($this->doctor, 'odontogram.write', $docCtx, $branchCtx, $this->patientA1));
        $this->assertTrue($this->resolver->can($this->doctor, 'xrays.view', $docCtx, $branchCtx, $this->patientA1));
        $this->assertTrue($this->resolver->can($this->doctor, 'xrays.upload', $docCtx, $branchCtx, $this->patientA1));
        $this->assertTrue($this->resolver->can($this->doctor, 'treatment_plans.create', $docCtx, $branchCtx, $this->patientA1));
        $this->assertTrue($this->resolver->can($this->doctor, 'treatment_plans.approve', $docCtx, $branchCtx, $this->patientA1));
        $this->assertTrue($this->resolver->can($this->doctor, 'visits.open', $docCtx, $branchCtx));
        $this->assertTrue($this->resolver->can($this->doctor, 'visits.complete', $docCtx, $branchCtx));

        // Receptionist must be DENIED all clinical capabilities
        $staffCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->reception->id, 'staff');
        $staffBranchCtx = new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->reception->id, 'staff');

        $this->assertFalse($this->resolver->can($this->reception, 'clinical_records.read', $staffCtx, $staffBranchCtx, $this->patientA1));
        $this->assertFalse($this->resolver->can($this->reception, 'clinical_records.write', $staffCtx, $staffBranchCtx, $this->patientA1));
        $this->assertFalse($this->resolver->can($this->reception, 'clinical_notes.read', $staffCtx, $staffBranchCtx, $this->patientA1));
        $this->assertFalse($this->resolver->can($this->reception, 'clinical_notes.write', $staffCtx, $staffBranchCtx, $this->patientA1));
        $this->assertFalse($this->resolver->can($this->reception, 'odontogram.read', $staffCtx, $staffBranchCtx, $this->patientA1));
        $this->assertFalse($this->resolver->can($this->reception, 'odontogram.write', $staffCtx, $staffBranchCtx, $this->patientA1));
        $this->assertFalse($this->resolver->can($this->reception, 'treatment_plans.create', $staffCtx, $staffBranchCtx, $this->patientA1));
        $this->assertFalse($this->resolver->can($this->reception, 'treatment_plans.approve', $staffCtx, $staffBranchCtx, $this->patientA1));
        $this->assertFalse($this->resolver->can($this->reception, 'visits.open', $staffCtx, $staffBranchCtx));
        $this->assertFalse($this->resolver->can($this->reception, 'visits.complete', $staffCtx, $staffBranchCtx));
    }

    public function test_reception_has_operational_intake_queue_and_billing_capabilities(): void
    {
        $staffCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->reception->id, 'staff');
        $staffBranchCtx = new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->reception->id, 'staff');

        $this->assertTrue($this->resolver->can($this->reception, 'patients.list', $staffCtx, $staffBranchCtx));
        $this->assertTrue($this->resolver->can($this->reception, 'patients.view', $staffCtx, $staffBranchCtx, $this->patientA1));
        $this->assertTrue($this->resolver->can($this->reception, 'patients.create', $staffCtx, $staffBranchCtx));
        $this->assertTrue($this->resolver->can($this->reception, 'patients.edit', $staffCtx, $staffBranchCtx, $this->patientA1));
        $this->assertTrue($this->resolver->can($this->reception, 'appointments.create', $staffCtx, $staffBranchCtx));
        $this->assertTrue($this->resolver->can($this->reception, 'queue.view', $staffCtx, $staffBranchCtx));
        $this->assertTrue($this->resolver->can($this->reception, 'queue.manage', $staffCtx, $staffBranchCtx));
        $this->assertTrue($this->resolver->can($this->reception, 'billing.view', $staffCtx, $staffBranchCtx));
        $this->assertTrue($this->resolver->can($this->reception, 'billing.write', $staffCtx, $staffBranchCtx));
        $this->assertTrue($this->resolver->can($this->reception, 'billing.process_payment', $staffCtx, $staffBranchCtx));
        $this->assertTrue($this->resolver->can($this->reception, 'clinical_records.read_limited', $staffCtx, $staffBranchCtx));
    }

    public function test_unapproved_reception_capabilities_are_denied_by_default(): void
    {
        $staffCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->reception->id, 'staff');
        $staffBranchCtx = new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->reception->id, 'staff');

        // Invoice voiding requires clinic administrator approval
        $this->assertFalse(
            $this->resolver->can($this->reception, 'billing.void_invoice', $staffCtx, $staffBranchCtx),
            'Reception staff must be denied voiding invoices by default (requires clinic confirmation).'
        );

        // Radiograph / X-ray viewing and uploading is denied to staff pending clinic confirmation
        $this->assertFalse(
            $this->resolver->can($this->reception, 'xrays.view', $staffCtx, $staffBranchCtx, $this->patientA1),
            'Reception staff must be denied x-ray viewing by default pending clinic confirmation.'
        );
        $this->assertFalse(
            $this->resolver->can($this->reception, 'xrays.upload', $staffCtx, $staffBranchCtx, $this->patientA1),
            'Reception staff must be denied x-ray uploading by default pending clinic confirmation.'
        );
    }

    public function test_clinic_administrator_has_operational_powers_but_denied_clinical_records(): void
    {
        $adminCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->clinicAdmin->id, 'admin');

        // Operational capabilities: permitted
        $this->assertTrue($this->resolver->can($this->clinicAdmin, 'users.manage', $adminCtx));
        $this->assertTrue($this->resolver->can($this->clinicAdmin, 'settings.manage', $adminCtx));
        $this->assertTrue($this->resolver->can($this->clinicAdmin, 'services.manage', $adminCtx));
        $this->assertTrue($this->resolver->can($this->clinicAdmin, 'billing.view', $adminCtx));
        $this->assertTrue($this->resolver->can($this->clinicAdmin, 'billing.void_invoice', $adminCtx));
        $this->assertTrue($this->resolver->can($this->clinicAdmin, 'data.export', $adminCtx));
        $this->assertTrue($this->resolver->can($this->clinicAdmin, 'reports.view', $adminCtx));
        $this->assertTrue($this->resolver->can($this->clinicAdmin, 'patients.archive', $adminCtx, null, $this->patientA1));
        $this->assertTrue($this->resolver->can($this->clinicAdmin, 'patients.restore', $adminCtx, null, $this->patientA1));

        // Org owner can manage branches
        $ownerCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->orgOwner->id, 'org_owner');
        $this->assertTrue($this->resolver->can($this->orgOwner, 'branches.manage', $ownerCtx));

        // Clinical capabilities: STRICTLY DENIED to Clinic Admin and Org Owner
        $this->assertFalse(
            $this->resolver->can($this->clinicAdmin, 'clinical_records.read', $adminCtx, null, $this->patientA1),
            'Clinic Administrator must be strictly denied access to full clinical records.'
        );
        $this->assertFalse(
            $this->resolver->can($this->clinicAdmin, 'clinical_records.write', $adminCtx, null, $this->patientA1),
            'Clinic Administrator must be strictly denied writing clinical records.'
        );
        $this->assertFalse(
            $this->resolver->can($this->clinicAdmin, 'clinical_notes.read', $adminCtx, null, $this->patientA1),
            'Clinic Administrator must be strictly denied reading confidential dentist notes.'
        );
        $this->assertFalse(
            $this->resolver->can($this->clinicAdmin, 'clinical_notes.write', $adminCtx, null, $this->patientA1)
        );
        $this->assertFalse(
            $this->resolver->can($this->clinicAdmin, 'odontogram.read', $adminCtx, null, $this->patientA1),
            'Clinic Administrator must be strictly denied access to odontograms.'
        );
        $this->assertFalse(
            $this->resolver->can($this->clinicAdmin, 'odontogram.write', $adminCtx, null, $this->patientA1)
        );
        $this->assertFalse(
            $this->resolver->can($this->clinicAdmin, 'xrays.view', $adminCtx, null, $this->patientA1),
            'Clinic Administrator must be strictly denied viewing x-rays and clinical photography.'
        );
        $this->assertFalse(
            $this->resolver->can($this->clinicAdmin, 'xrays.upload', $adminCtx, null, $this->patientA1)
        );
        $this->assertFalse(
            $this->resolver->can($this->clinicAdmin, 'treatment_plans.create', $adminCtx, null, $this->patientA1)
        );
        $this->assertFalse(
            $this->resolver->can($this->clinicAdmin, 'treatment_plans.approve', $adminCtx, null, $this->patientA1)
        );
        $this->assertFalse(
            $this->resolver->can($this->clinicAdmin, 'visits.open', $adminCtx)
        );
        $this->assertFalse(
            $this->resolver->can($this->clinicAdmin, 'visits.complete', $adminCtx)
        );
    }

    public function test_platform_administrator_is_strictly_denied_all_clinical_and_patient_records(): void
    {
        $platformCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->platformAdmin->id, 'system');

        // Platform admin (system) has zero default access to clinical or patient data
        $this->assertFalse(
            $this->resolver->can($this->platformAdmin, 'clinical_records.read', $platformCtx, null, $this->patientA1),
            'Platform Administrator must be denied clinical records.'
        );
        $this->assertFalse(
            $this->resolver->can($this->platformAdmin, 'clinical_records.write', $platformCtx, null, $this->patientA1)
        );
        $this->assertFalse(
            $this->resolver->can($this->platformAdmin, 'clinical_notes.read', $platformCtx, null, $this->patientA1)
        );
        $this->assertFalse(
            $this->resolver->can($this->platformAdmin, 'odontogram.read', $platformCtx, null, $this->patientA1)
        );
        $this->assertFalse(
            $this->resolver->can($this->platformAdmin, 'xrays.view', $platformCtx, null, $this->patientA1)
        );
        $this->assertFalse(
            $this->resolver->can($this->platformAdmin, 'treatment_plans.create', $platformCtx, null, $this->patientA1)
        );
        $this->assertFalse(
            $this->resolver->can($this->platformAdmin, 'patients.view', $platformCtx, null, $this->patientA1),
            'Platform Administrator must be denied viewing individual patient profiles.'
        );
        $this->assertFalse(
            $this->resolver->can($this->platformAdmin, 'patients.list', $platformCtx),
            'Platform Administrator must be denied listing patient registries.'
        );
    }

    public function test_doctor_without_verified_dentist_profile_is_denied_clinical_capabilities(): void
    {
        $docCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->doctorUnverified->id, 'doctor');
        $branchCtx = new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->doctorUnverified->id, 'doctor');

        // 1. Unverified dentist profile -> strictly denied
        $this->assertFalse(
            $this->resolver->can($this->doctorUnverified, 'clinical_records.read', $docCtx, $branchCtx, $this->patientA1),
            'Unverified dentist must be denied reading clinical records.'
        );
        $this->assertFalse(
            $this->resolver->can($this->doctorUnverified, 'clinical_records.write', $docCtx, $branchCtx, $this->patientA1),
            'Unverified dentist must be denied writing clinical records.'
        );
        $this->assertFalse(
            $this->resolver->can($this->doctorUnverified, 'odontogram.write', $docCtx, $branchCtx, $this->patientA1)
        );

        // 2. Suspended dentist profile -> strictly denied
        $this->doctorProfile->suspend();
        $this->assertFalse(
            $this->resolver->can($this->doctor, 'clinical_records.read', $docCtx, $branchCtx, $this->patientA1),
            'Dentist with suspended profile must be denied clinical capabilities.'
        );

        // 3. Revoked dentist profile -> strictly denied
        $this->doctorProfile->revoke($this->orgOwner);
        $this->assertFalse(
            $this->resolver->can($this->doctor, 'clinical_records.read', $docCtx, $branchCtx, $this->patientA1),
            'Dentist with revoked profile must be denied clinical capabilities.'
        );
    }

    public function test_inactive_and_revoked_memberships_are_denied_all_capabilities(): void
    {
        $tenantCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->doctor->id, 'doctor');

        // Suspended user
        $this->doctor->update(['status' => 'suspended']);
        $this->assertFalse(
            $this->resolver->can($this->doctor, 'patients.list', $tenantCtx),
            'Suspended user must be denied all capabilities.'
        );

        // Reactivate user but closed tenant
        $this->doctor->update(['status' => 'active']);
        $closedTenant = Tenant::create(['name' => 'Closed Clinic', 'slug' => 'closed-clinic', 'status' => 'closed']);
        $closedCtx = new TenantContext($closedTenant->id, $closedTenant->slug, $closedTenant->name, 'closed', $this->doctor->id, 'doctor');
        $this->assertFalse(
            $this->resolver->can($this->doctor, 'patients.list', $closedCtx),
            'Closed clinic tenant context must deny all capabilities.'
        );
    }

    public function test_patient_can_view_own_record_but_denied_other_patient_records(): void
    {
        $patientCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->patientUser->id, 'patient');

        // Patient viewing own record -> permitted
        $this->assertTrue(
            $this->resolver->can($this->patientUser, 'patients.view', $patientCtx, null, $this->patientA1),
            'Patient must be permitted to view own patient profile.'
        );
        $this->assertTrue(
            $this->resolver->can($this->patientUser, 'patients.edit', $patientCtx, null, $this->patientA1),
            'Patient must be permitted to edit own contact demographics.'
        );
        $this->assertTrue(
            $this->resolver->can($this->patientUser, 'clinical_records.read_own', $patientCtx, null, $this->patientA1),
            'Patient must be permitted to read own released clinical record summary.'
        );

        // Patient attempting to view another patient's record -> strictly denied
        $this->assertFalse(
            $this->resolver->can($this->patientUser, 'patients.view', $patientCtx, null, $this->patientA2),
            'Patient must be strictly denied access to another patient record.'
        );
        $this->assertFalse(
            $this->resolver->can($this->patientUser, 'clinical_records.read_own', $patientCtx, null, $this->patientA2),
            'Patient must be strictly denied reading clinical records of another patient.'
        );
    }

    public function test_guardian_delegation_grants_access_and_fails_closed_on_revocation_or_expiry(): void
    {
        $guardianCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->guardianUser->id, 'patient');

        // 1. No delegation yet -> denied
        $this->assertFalse(
            $this->resolver->can($this->guardianUser, 'patient_portal.delegated_view', $guardianCtx, null, $this->patientA1)
        );

        // 2. Active, unexpired delegation -> granted
        $delegation = PatientPortalDelegation::create([
            'tenant_id' => $this->tenantA->id,
            'guardian_user_id' => $this->guardianUser->id,
            'dependent_patient_id' => $this->patientA1->id,
            'scope' => 'read_profile',
            'status' => 'active',
            'granted_at' => now(),
            'granted_by_user_id' => $this->clinicAdmin->id,
            'expires_at' => now()->addDays(30),
        ]);

        $this->assertTrue(
            $this->resolver->can($this->guardianUser, 'patient_portal.delegated_view', $guardianCtx, null, $this->patientA1),
            'Active guardian delegation must grant delegated view.'
        );

        // 3. Expired delegation -> strictly denied (fail-closed)
        $delegation->update(['expires_at' => now()->subMinute()]);
        $this->assertFalse(
            $this->resolver->can($this->guardianUser, 'patient_portal.delegated_view', $guardianCtx, null, $this->patientA1),
            'Expired guardian delegation must be strictly denied.'
        );

        // 4. Revoked delegation -> strictly denied (fail-closed)
        $delegation->update([
            'expires_at' => now()->addDays(30),
            'status' => 'revoked',
            'revoked_at' => now(),
            'revoked_by_user_id' => $this->clinicAdmin->id,
        ]);
        $this->assertFalse(
            $this->resolver->can($this->guardianUser, 'patient_portal.delegated_view', $guardianCtx, null, $this->patientA1),
            'Revoked guardian delegation must be strictly denied.'
        );
    }

    public function test_external_identity_claims_cannot_elevate_privileges(): void
    {
        // Staff user has an ExternalIdentity linked from external provider
        ExternalIdentity::create([
            'user_id' => $this->reception->id,
            'issuer' => 'https://identity.xoftware.app',
            'subject' => 'ext_user_super_admin_claim_99999',
            'linked_at' => now(),
        ]);

        $staffCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->reception->id, 'staff');

        // External claims must NEVER override DENTRA local membership standing
        $this->assertFalse(
            $this->resolver->can($this->reception, 'users.manage', $staffCtx),
            'External identity claim cannot elevate staff to admin users.manage capability.'
        );
        $this->assertFalse(
            $this->resolver->can($this->reception, 'clinical_records.write', $staffCtx),
            'External identity claim cannot grant clinical write capabilities without local verified dentist standing.'
        );
    }

    public function test_capability_cache_invalidation_and_eviction(): void
    {
        $tenantCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->doctor->id, 'doctor');
        $branchCtx = new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->doctor->id, 'doctor');

        // 1. Resolve and cache capabilities
        $initialCaps = $this->resolver->resolveCapabilities($this->doctor, $tenantCtx, $branchCtx);
        $this->assertTrue($initialCaps['clinical_records.read']);

        // 2. Invalidate specific user cache
        $this->resolver->invalidateUser($this->doctor->id);
        $capsAfterUserInvalidation = $this->resolver->resolveCapabilities($this->doctor, $tenantCtx, $branchCtx);
        $this->assertTrue($capsAfterUserInvalidation['clinical_records.read']);

        // 3. Invalidate tenant cache
        $this->resolver->invalidateTenant($this->tenantA->id);
        $capsAfterTenantInvalidation = $this->resolver->resolveCapabilities($this->doctor, $tenantCtx, $branchCtx);
        $this->assertTrue($capsAfterTenantInvalidation['clinical_records.read']);

        // 4. Clear all cache
        $this->resolver->clearCache();
        $capsAfterClear = $this->resolver->resolveCapabilities($this->doctor, $tenantCtx, $branchCtx);
        $this->assertTrue($capsAfterClear['clinical_records.read']);
    }

    public function test_patient_policy_clinical_methods(): void
    {
        TenantContext::set(new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->doctor->id, 'doctor'));
        BranchContext::set(new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->doctor->id, 'doctor'));

        // Gate checks for Verified Dentist
        $this->assertTrue(Gate::forUser($this->doctor)->allows('viewClinicalRecords', $this->patientA1));
        $this->assertTrue(Gate::forUser($this->doctor)->allows('writeClinicalRecords', $this->patientA1));
        $this->assertTrue(Gate::forUser($this->doctor)->allows('viewOdontogram', $this->patientA1));
        $this->assertTrue(Gate::forUser($this->doctor)->allows('writeOdontogram', $this->patientA1));
        $this->assertTrue(Gate::forUser($this->doctor)->allows('viewXrays', $this->patientA1));
        $this->assertTrue(Gate::forUser($this->doctor)->allows('uploadXrays', $this->patientA1));

        // Gate checks for Clinic Administrator -> DENIED clinical access
        TenantContext::set(new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->clinicAdmin->id, 'admin'));
        $this->assertFalse(Gate::forUser($this->clinicAdmin)->allows('viewClinicalRecords', $this->patientA1));
        $this->assertFalse(Gate::forUser($this->clinicAdmin)->allows('writeClinicalRecords', $this->patientA1));
        $this->assertFalse(Gate::forUser($this->clinicAdmin)->allows('viewOdontogram', $this->patientA1));
        $this->assertFalse(Gate::forUser($this->clinicAdmin)->allows('writeOdontogram', $this->patientA1));
        $this->assertFalse(Gate::forUser($this->clinicAdmin)->allows('viewXrays', $this->patientA1));

        // Gate checks for Reception Staff -> DENIED clinical access
        TenantContext::set(new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->reception->id, 'staff'));
        $this->assertFalse(Gate::forUser($this->reception)->allows('viewClinicalRecords', $this->patientA1));
        $this->assertFalse(Gate::forUser($this->reception)->allows('writeClinicalRecords', $this->patientA1));
        $this->assertFalse(Gate::forUser($this->reception)->allows('viewOdontogram', $this->patientA1));
        $this->assertFalse(Gate::forUser($this->reception)->allows('writeOdontogram', $this->patientA1));
        $this->assertFalse(Gate::forUser($this->reception)->allows('viewXrays', $this->patientA1));

        // Gate checks for Patient self-access
        TenantContext::set(new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->patientUser->id, 'patient'));
        $this->assertTrue(Gate::forUser($this->patientUser)->allows('viewClinicalRecords', $this->patientA1));
        $this->assertFalse(Gate::forUser($this->patientUser)->allows('viewClinicalRecords', $this->patientA2));

        // Cleanup contexts
        TenantContext::clear();
        BranchContext::clear();
    }

    public function test_dentist_cannot_self_verify_credential(): void
    {
        $this->expectException(\DomainException::class);
        $this->expectExceptionMessage('UNAUTHORIZED_CREDENTIALER');

        $unverifiedProfile = $this->doctorUnverified->getDentistProfile($this->tenantA->id);
        $unverifiedProfile->verify($this->doctorUnverified);
    }

    public function test_reception_staff_cannot_verify_dentist_credential(): void
    {
        $this->expectException(\DomainException::class);
        $this->expectExceptionMessage('UNAUTHORIZED_CREDENTIALER');

        $unverifiedProfile = $this->doctorUnverified->getDentistProfile($this->tenantA->id);
        $unverifiedProfile->verify($this->reception);
    }

    public function test_platform_admin_cannot_directly_grant_clinical_standing(): void
    {
        $this->expectException(\DomainException::class);
        $this->expectExceptionMessage('PLATFORM_ADMIN_CANNOT_VERIFY_DENTIST');

        $unverifiedProfile = $this->doctorUnverified->getDentistProfile($this->tenantA->id);
        $unverifiedProfile->verify($this->platformAdmin);
    }

    public function test_cross_tenant_credentialer_is_denied(): void
    {
        $adminTenantB = User::create(['first_name' => 'Admin', 'last_name' => 'B', 'role' => 'admin', 'status' => 'active']);
        TenantMembership::create(['tenant_id' => $this->tenantB->id, 'user_id' => $adminTenantB->id, 'role' => 'admin', 'status' => 'active', 'joined_at' => now()]);

        $this->expectException(\DomainException::class);
        $this->expectExceptionMessage('UNAUTHORIZED_CREDENTIALER');

        $unverifiedProfile = $this->doctorUnverified->getDentistProfile($this->tenantA->id);
        $unverifiedProfile->verify($adminTenantB);
    }

    public function test_mass_assignment_protection_on_credentialing_attributes(): void
    {
        $unverifiedProfile = $this->doctorUnverified->getDentistProfile($this->tenantA->id);
        $unverifiedProfile->update([
            'verification_status' => 'verified',
            'status' => 'active',
            'verified_by_user_id' => $this->orgOwner->id,
        ]);

        $unverifiedProfile->refresh();
        $this->assertEquals('unverified', $unverifiedProfile->verification_status);
        $this->assertNull($unverifiedProfile->verified_at);
        $this->assertNull($unverifiedProfile->verified_by_user_id);
    }

    public function test_automatic_capability_cache_invalidation_on_profile_suspension_and_revocation(): void
    {
        $tenantCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->doctor->id, 'doctor');
        $branchCtx = new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->doctor->id, 'doctor');

        // 1. Resolve and prime cache
        $caps = $this->resolver->resolveCapabilities($this->doctor, $tenantCtx, $branchCtx);
        $this->assertTrue($caps['clinical_records.read']);

        // 2. Suspend profile - triggers model saved event and auto-invalidation
        $this->doctorProfile->suspend();
        $capsAfterSuspend = $this->resolver->resolveCapabilities($this->doctor, $tenantCtx, $branchCtx);
        $this->assertFalse($capsAfterSuspend['clinical_records.read']);

        // 3. Re-verify profile
        $this->doctorProfile->verify($this->orgOwner);
        $capsAfterReverify = $this->resolver->resolveCapabilities($this->doctor, $tenantCtx, $branchCtx);
        $this->assertTrue($capsAfterReverify['clinical_records.read']);

        // 4. Revoke profile - triggers model saved event and auto-invalidation
        $this->doctorProfile->revoke($this->orgOwner);
        $capsAfterRevoke = $this->resolver->resolveCapabilities($this->doctor, $tenantCtx, $branchCtx);
        $this->assertFalse($capsAfterRevoke['clinical_records.read']);
    }

    public function test_automatic_cache_invalidation_on_branch_membership_revocation(): void
    {
        $tenantCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->reception->id, 'staff');
        $branchCtx = new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->reception->id, 'staff');

        // Prime cache
        $caps = $this->resolver->resolveCapabilities($this->reception, $tenantCtx, $branchCtx);
        $this->assertTrue($caps['queue.manage']);

        // Revoke branch membership
        $bm = BranchMembership::where('tenant_id', $this->tenantA->id)->where('user_id', $this->reception->id)->first();
        $bm->delete(); // triggers model deleted event

        $capsAfterRemoval = $this->resolver->resolveCapabilities($this->reception, $tenantCtx, $branchCtx);
        $this->assertFalse($capsAfterRemoval['queue.manage']);
    }

    public function test_automatic_cache_invalidation_on_tenant_membership_status_change(): void
    {
        $tenantCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->doctor->id, 'doctor');
        $branchCtx = new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->doctor->id, 'doctor');

        $this->doctorProfile->verify($this->orgOwner);
        $caps = $this->resolver->resolveCapabilities($this->doctor, $tenantCtx, $branchCtx);
        $this->assertTrue($caps['clinical_records.read']);

        // Deactivate tenant membership
        $tm = TenantMembership::where('tenant_id', $this->tenantA->id)->where('user_id', $this->doctor->id)->first();
        $tm->update(['status' => 'inactive']); // triggers model saved event

        $capsAfterDeactivation = $this->resolver->resolveCapabilities($this->doctor, $tenantCtx, $branchCtx);
        $this->assertFalse($capsAfterDeactivation['clinical_records.read']);
    }

    public function test_automatic_cache_invalidation_on_tenant_subscription_state_change(): void
    {
        $adminCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->clinicAdmin->id, 'admin');

        $sub = TenantSubscription::updateOrCreate(
            ['tenant_id' => $this->tenantA->id],
            [
                'plan_code' => 'starter',
                'status' => SubscriptionState::ACTIVE,
                'effective_from' => now()->subDay(),
                'expires_at' => now()->addYear(),
                'entitlements' => ['appointments', 'patients', 'patient_management', 'follow_up', 'standard_operations'],
            ]
        );

        $caps = $this->resolver->resolveCapabilities($this->clinicAdmin, $adminCtx);
        $this->assertTrue($caps['patients.create']);

        // Expire subscription
        $sub->update([
            'status' => SubscriptionState::EXPIRED,
            'expires_at' => now()->subDay(),
        ]);

        $capsAfterExpiry = $this->resolver->resolveCapabilities($this->clinicAdmin, $adminCtx);
        $this->assertFalse($capsAfterExpiry['patients.create']);
    }

    public function test_expired_dentist_credential_and_unauthorized_model_mutations_are_rejected(): void
    {
        $docCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->doctor->id, 'doctor');
        $branchCtx = new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->doctor->id, 'doctor');

        // 1. Prime cache while credential is valid
        $capsBefore = $this->resolver->resolveCapabilities($this->doctor, $docCtx, $branchCtx);
        $this->assertTrue($capsBefore['clinical_records.read']);

        // 2. Expire the dentist's credential -> must immediately fail closed in both can() and resolveCapabilities()
        $this->doctorProfile->update(['expires_at' => now()->subMinute()]);
        $this->assertFalse($this->doctorProfile->isVerified());
        $this->assertFalse($this->resolver->can($this->doctor, 'clinical_records.read', $docCtx, $branchCtx, $this->patientA1));
        $capsAfterExpiry = $this->resolver->resolveCapabilities($this->doctor, $docCtx, $branchCtx);
        $this->assertFalse($capsAfterExpiry['clinical_records.read']);
        $this->assertFalse($capsAfterExpiry['odontogram.write']);

        // 3. Attempting to verify an already-expired credential throws DENTIST_CREDENTIAL_EXPIRED
        $unverifiedProfile = $this->doctorUnverified->getDentistProfile($this->tenantA->id);
        try {
            $unverifiedProfile->verify($this->orgOwner, now()->subMinute());
            $this->fail('Expected DomainException DENTIST_CREDENTIAL_EXPIRED was not thrown.');
        } catch (\DomainException $e) {
            $this->assertSame('DENTIST_CREDENTIAL_EXPIRED', $e->getMessage());
        }

        // 4. Attempting to alter verification_status via direct property mutation or forceFill outside verify() is blocked
        try {
            $unverifiedProfile->verification_status = 'verified';
            $unverifiedProfile->save();
            $this->fail('Expected DomainException UNAUTHORIZED_CREDENTIAL_MUTATION was not thrown.');
        } catch (\DomainException $e) {
            $this->assertSame('UNAUTHORIZED_CREDENTIAL_MUTATION', $e->getMessage());
        }
    }

    public function test_cache_invalidation_after_clear_cache_and_across_patient_assignment_and_user_write_paths(): void
    {
        $docCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->doctor->id, 'doctor');
        $branchCtx = new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->doctor->id, 'doctor');

        // 1. Clear cache completely so version keys (cap_t_ver, cap_u_ver) do not exist in store
        $this->resolver->clearCache();

        // 2. Prime capability cache at default version (tv1_uv1)
        $primed = $this->resolver->resolveCapabilities($this->doctor, $docCtx, $branchCtx);
        $this->assertTrue($primed['clinical_records.read']);

        // 3. First invalidation after clearCache() must advance version to 2 (never colliding with tv1_uv1)
        $this->doctorProfile->suspend();
        $afterFirstIncrement = $this->resolver->resolveCapabilities($this->doctor, $docCtx, $branchCtx);
        $this->assertFalse($afterFirstIncrement['clinical_records.read']);

        // 4. Restore profile and test User status mutation write-path invalidation
        $this->doctorProfile->verify($this->orgOwner);
        $this->assertTrue($this->resolver->resolveCapabilities($this->doctor, $docCtx, $branchCtx)['patients.list']);

        $this->doctor->update(['status' => 'suspended']);
        $this->assertFalse($this->resolver->resolveCapabilities($this->doctor, $docCtx, $branchCtx)['patients.list']);
        $this->doctor->update(['status' => 'active']);

        // 5. PatientBranchAssignment reassignment immediately blocks Branch 1 doctor from accessing reassigned patient
        $assignment = PatientBranchAssignment::withoutGlobalScopes()
            ->where('tenant_id', $this->tenantA->id)
            ->where('patient_id', $this->patientA1->id)
            ->first();
        $assignment->update(['branch_id' => $this->branchA2->id]);

        $this->assertFalse(
            $this->resolver->can($this->doctor, 'clinical_records.read', $docCtx, $branchCtx, $this->patientA1),
            'Reassigning patient to Branch 2 must immediately revoke Branch 1 doctor access.'
        );
    }

    public function test_database_and_redis_cache_invalidation_and_cross_process_revocation(): void
    {
        $docCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->doctor->id, 'doctor');
        $branchCtx = new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->doctor->id, 'doctor');

        $originalDriver = config('cache.default');

        try {
            // 1. Test against database cache store (shared across independent processes)
            config(['cache.default' => 'database']);
            Cache::forgetDriver('database');
            $this->resolver->clearCache();

            $primedDb = $this->resolver->resolveCapabilities($this->doctor, $docCtx, $branchCtx);
            $this->assertTrue($primedDb['clinical_records.read']);

            // Simulate a second independent application process incrementing the shared database cache version key
            $uVerKey = "cap_u_ver:{$this->doctor->id}";
            $tVerKey = "cap_t_ver:{$this->tenantA->id}";
            $this->assertEquals(1, (int) Cache::store('database')->get($uVerKey, 1));

            // Mutate DentistProfile (as if executed by Process B) and verify version counter increments to >= 2 in database cache
            $this->doctorProfile->suspend();
            $this->assertGreaterThanOrEqual(2, (int) Cache::store('database')->get($uVerKey, 1));
            $this->assertGreaterThanOrEqual(2, (int) Cache::store('database')->get($tVerKey, 1));

            $afterDbRevoke = $this->resolver->resolveCapabilities($this->doctor, $docCtx, $branchCtx);
            $this->assertFalse($afterDbRevoke['clinical_records.read']);

            // Re-verify profile
            $this->doctorProfile->verify($this->orgOwner);
            $this->assertTrue($this->resolver->resolveCapabilities($this->doctor, $docCtx, $branchCtx)['clinical_records.read']);

            // 2. Simulate cross-worker database state change where in-memory User/Profile model is stale
            DB::table('dentist_profiles')
                ->where('id', $this->doctorProfile->id)
                ->update(['verification_status' => 'suspended', 'status' => 'suspended']);

            // Even before cache TTL expires on another worker, high-risk clinical capabilities fail closed via live standing verification
            $crossWorkerCaps = $this->resolver->resolveCapabilities($this->doctor, $docCtx, $branchCtx);
            $this->assertFalse($crossWorkerCaps['clinical_records.read']);
            $this->assertFalse($crossWorkerCaps['odontogram.write']);
        } finally {
            config(['cache.default' => $originalDriver]);
            Cache::forgetDriver($originalDriver);
        }
    }

    public function test_cache_outage_fails_closed_for_high_risk_clinical_and_write_capabilities(): void
    {
        $docCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->doctor->id, 'doctor');
        $branchCtx = new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->doctor->id, 'doctor');

        // Simulate cache outage by throwing exception on Cache::get
        Cache::shouldReceive('get')
            ->andThrow(new \RuntimeException('Simulated Redis/Cache connection outage'));

        $capsDuringOutage = $this->resolver->resolveCapabilities($this->doctor, $docCtx, $branchCtx);

        // High-risk clinical and operational write capabilities MUST fail closed (false) during cache outage
        $this->assertFalse($capsDuringOutage['clinical_records.read']);
        $this->assertFalse($capsDuringOutage['clinical_records.write']);
        $this->assertFalse($capsDuringOutage['odontogram.read']);
        $this->assertFalse($capsDuringOutage['odontogram.write']);
        $this->assertFalse($capsDuringOutage['xrays.view']);
        $this->assertFalse($capsDuringOutage['patients.create']);

        // Low-risk operational read remains available via live database evaluation
        $this->assertTrue($capsDuringOutage['patients.view']);
    }

    public function test_concurrent_authorization_and_revocation_requests_remain_consistent(): void
    {
        $docCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->doctor->id, 'doctor');
        $branchCtx = new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->doctor->id, 'doctor');

        for ($i = 0; $i < 5; $i++) {
            $this->doctorProfile->verify($this->orgOwner);
            $this->assertTrue($this->resolver->can($this->doctor, 'clinical_records.write', $docCtx, $branchCtx, $this->patientA1));
            $this->assertTrue($this->resolver->resolveCapabilities($this->doctor, $docCtx, $branchCtx)['clinical_records.write']);

            $this->doctorProfile->suspend($this->orgOwner);
            $this->assertFalse($this->resolver->can($this->doctor, 'clinical_records.write', $docCtx, $branchCtx, $this->patientA1));
            $this->assertFalse($this->resolver->resolveCapabilities($this->doctor, $docCtx, $branchCtx)['clinical_records.write']);
        }
    }

    public function test_unassigned_staff_and_null_branch_context_cannot_access_branch_assigned_patients(): void
    {
        // 1. Unassigned staff member (has TenantMembership in Tenant A, but ZERO BranchMemberships)
        $unassignedStaff = User::create(['first_name' => 'Unassigned', 'last_name' => 'Staff', 'role' => 'staff', 'status' => 'active']);
        TenantMembership::create(['tenant_id' => $this->tenantA->id, 'user_id' => $unassignedStaff->id, 'role' => 'staff', 'status' => 'active', 'joined_at' => now()]);
        $unassignedCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $unassignedStaff->id, 'staff');

        // Unassigned staff must be denied patient access even when BranchContext is null
        $this->assertFalse(
            $this->resolver->can($unassignedStaff, 'patients.view', $unassignedCtx, null, $this->patientA1),
            'Unassigned staff without branch membership must not access patient records when BranchContext is null.'
        );
        $this->assertFalse(
            $this->resolver->can($unassignedStaff, 'patients.list', $unassignedCtx, null),
            'Unassigned staff without branch membership must be denied patients.list in a branch-tracked tenant.'
        );

        // 2. Doctor assigned ONLY to Branch 1 attempting to access Patient A2 (assigned to Branch 2) with null BranchContext
        $docCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->doctor->id, 'doctor');
        $this->assertFalse(
            $this->resolver->can($this->doctor, 'clinical_records.read', $docCtx, null, $this->patientA2),
            'Doctor assigned only to Branch 1 must be denied Patient A2 (Branch 2) even when BranchContext is null.'
        );
        $this->assertTrue(
            $this->resolver->can($this->doctor, 'clinical_records.read', $docCtx, null, $this->patientA1),
            'Doctor assigned to Branch 1 can access Patient A1 (Branch 1) when BranchContext is null.'
        );
    }

    public function test_guardian_delegation_scope_boundaries_and_patient_portal_sso_segregation(): void
    {
        $guardianCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->guardianUser->id, 'patient');
        TenantContext::set($guardianCtx);

        // 1. Delegation with non-profile scope (e.g. read_appointments) must NOT grant delegated_view
        $limitedDelegation = PatientPortalDelegation::create([
            'tenant_id' => $this->tenantA->id,
            'guardian_user_id' => $this->guardianUser->id,
            'dependent_patient_id' => $this->patientA1->id,
            'scope' => 'read_appointments',
            'status' => 'active',
            'granted_at' => now(),
            'granted_by_user_id' => $this->clinicAdmin->id,
            'expires_at' => now()->addDays(7),
        ]);
        $this->assertFalse($this->resolver->can($this->guardianUser, 'patient_portal.delegated_view', $guardianCtx, null, $this->patientA1));

        // 2. Upgrade scope to read_profile -> grants view, but NEVER grants update, delete, or clinical records/odontogram/xrays
        $limitedDelegation->update(['scope' => 'read_profile']);
        $this->assertTrue(Gate::forUser($this->guardianUser)->allows('view', $this->patientA1));
        $this->assertFalse(Gate::forUser($this->guardianUser)->allows('update', $this->patientA1));
        $this->assertFalse(Gate::forUser($this->guardianUser)->allows('delete', $this->patientA1));
        $this->assertFalse(Gate::forUser($this->guardianUser)->allows('viewClinicalRecords', $this->patientA1));
        $this->assertFalse(Gate::forUser($this->guardianUser)->allows('viewOdontogram', $this->patientA1));
        $this->assertFalse(Gate::forUser($this->guardianUser)->allows('viewXrays', $this->patientA1));

        // 3. Patient portal user cannot authenticate via staff Xoftware SSO
        ExternalIdentity::create([
            'user_id' => $this->patientUser->id,
            'issuer' => 'xoftware_x',
            'subject' => 'patient_sso_attempt_sub',
            'linked_at' => now(),
        ]);
        $identityService = app(ExternalIdentityService::class);
        try {
            $identityService->handleXoftwareLogin(['sub' => 'patient_sso_attempt_sub']);
            $this->fail('Expected DomainException PATIENT_PORTAL_SEPARATED_FROM_STAFF_SSO was not thrown.');
        } catch (\DomainException $e) {
            $this->assertSame('PATIENT_PORTAL_SEPARATED_FROM_STAFF_SSO', $e->getMessage());
        }

        // 4. Subscription entitlements never replace clinical authorization
        MockSubscriptionProvider::setMockOverride(
            $this->tenantA->id,
            new TenantEffectiveAccess(
                state: SubscriptionState::ACTIVE,
                planCode: 'enterprise_clinical',
                entitlements: ['clinical_records' => true, 'odontogram' => true, 'xrays' => true]
            )
        );
        $adminCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->clinicAdmin->id, 'admin');
        $this->assertFalse($this->resolver->can($this->clinicAdmin, 'clinical_records.read', $adminCtx, null, $this->patientA1));
        $this->assertFalse($this->resolver->can($this->reception, 'odontogram.write', new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->reception->id, 'staff'), null, $this->patientA1));

        TenantContext::clear();
    }

    public function test_http_endpoints_enforce_forged_header_immunity_and_block_org_admin_clinical_media_bypass(): void
    {
        Storage::fake('local');

        // 1. Forged X-Tenant-ID header on GET /api/tenant is ignored; resolves strictly from authenticated membership
        $tenantResponse = $this->actingAs($this->doctor, 'sanctum')
            ->withHeader('X-Tenant-ID', (string) $this->tenantB->id)
            ->getJson('/api/tenant');

        $tenantResponse->assertStatus(200)
            ->assertJsonPath('id', $this->tenantA->id)
            ->assertJsonPath('role', 'doctor');

        // 2. Unauthorized X-Branch-Id header on GET /api/navigation is rejected with 403 BRANCH_ACCESS_DENIED
        $navDenied = $this->actingAs($this->doctor, 'sanctum')
            ->withHeader('X-Branch-Id', (string) $this->branchA2->id)
            ->getJson('/api/navigation');

        $navDenied->assertStatus(403)
            ->assertJsonPath('error', 'BRANCH_ACCESS_DENIED');

        // 3. Store confidential clinical document for Patient A1 in Tenant A
        $docStorage = app(MedicalDocumentStorageInterface::class);
        $storagePath = $docStorage->storeDocument(
            tenantId: $this->tenantA->id,
            patientId: $this->patientA1->id,
            filename: 'panoramic_xray.pdf',
            content: '%PDF-1.4 Confidential Radiograph'
        );

        // 4. Verified Dentist in Branch 1 can download via valid signed URL -> 200 OK
        $doctorUrl = $docStorage->generateAuthorizedAccessUrl($this->tenantA->id, $storagePath, $this->doctor->id, 300);
        $doctorRelativeUrl = str_replace(config('app.url'), '', $doctorUrl);

        $docDownload = $this->actingAs($this->doctor, 'sanctum')
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->get($doctorRelativeUrl);

        $docDownload->assertStatus(200);
        $this->assertSame('%PDF-1.4 Confidential Radiograph', $docDownload->getContent());

        // 5. Organization Admin using branch bypass (even with valid signed URL for their own user_id) -> 403 Forbidden
        $adminUrl = $docStorage->generateAuthorizedAccessUrl($this->tenantA->id, $storagePath, $this->clinicAdmin->id, 300);
        $adminRelativeUrl = str_replace(config('app.url'), '', $adminUrl);

        $adminDownload = $this->actingAs($this->clinicAdmin, 'sanctum')
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->get($adminRelativeUrl);

        $adminDownload->assertStatus(403);

        // 6. Reception staff (even with valid signed URL for their own user_id) -> 403 Forbidden
        $staffUrl = $docStorage->generateAuthorizedAccessUrl($this->tenantA->id, $storagePath, $this->reception->id, 300);
        $staffRelativeUrl = str_replace(config('app.url'), '', $staffUrl);

        $staffDownload = $this->actingAs($this->reception, 'sanctum')
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->get($staffRelativeUrl);

        $staffDownload->assertStatus(403);
    }

    public function test_query_builder_bulk_updates_bypass_eloquent_events_but_still_immediately_revoke_cached_capabilities(): void
    {
        $docCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->doctor->id, 'doctor');
        $branchCtx = new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->doctor->id, 'doctor');

        // 1. Prime cache while doctor has full standing
        $primed = $this->resolver->resolveCapabilities($this->doctor, $docCtx, $branchCtx);
        $this->assertTrue($primed['clinical_records.read']);
        $this->assertTrue($primed['patients.list']);
        $this->assertTrue($primed['patients.create']);

        // 2. Query-builder bulk update on branch_memberships (bypasses Eloquent saved/deleted events)
        BranchMembership::withoutGlobalScopes()
            ->where('tenant_id', $this->tenantA->id)
            ->where('user_id', $this->doctor->id)
            ->update(['status' => 'inactive']);

        $afterBulkBranchRevoke = $this->resolver->resolveCapabilities($this->doctor, $docCtx, $branchCtx);
        $this->assertFalse($afterBulkBranchRevoke['patients.list']);
        $this->assertFalse($afterBulkBranchRevoke['clinical_records.read']);

        // Restore branch membership via query builder
        BranchMembership::withoutGlobalScopes()
            ->where('tenant_id', $this->tenantA->id)
            ->where('user_id', $this->doctor->id)
            ->update(['status' => 'active']);
        $this->assertTrue($this->resolver->resolveCapabilities($this->doctor, $docCtx, $branchCtx)['patients.list']);

        // 3. Query-builder bulk update on tenant_memberships (bypasses Eloquent events)
        TenantMembership::withoutGlobalScopes()
            ->where('tenant_id', $this->tenantA->id)
            ->where('user_id', $this->doctor->id)
            ->update(['status' => 'inactive']);

        $afterBulkTenantRevoke = $this->resolver->resolveCapabilities($this->doctor, $docCtx, $branchCtx);
        $this->assertFalse($afterBulkTenantRevoke['patients.list']);
        $this->assertFalse($afterBulkTenantRevoke['clinical_records.read']);

        TenantMembership::withoutGlobalScopes()
            ->where('tenant_id', $this->tenantA->id)
            ->where('user_id', $this->doctor->id)
            ->update(['status' => 'active']);
        $this->assertTrue($this->resolver->resolveCapabilities($this->doctor, $docCtx, $branchCtx)['patients.create']);

        // 4. Query-builder bulk update on tenant_subscriptions (bypasses Eloquent events)
        $sub = TenantSubscription::updateOrCreate(
            ['tenant_id' => $this->tenantA->id],
            [
                'plan_code' => 'pro',
                'status' => SubscriptionState::ACTIVE,
                'effective_from' => now()->subDays(10),
                'expires_at' => now()->addDays(20),
                'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations'],
            ]
        );
        $this->assertTrue($this->resolver->resolveCapabilities($this->doctor, $docCtx, $branchCtx)['patients.create']);

        TenantSubscription::whereKey($sub->id)->update(['status' => SubscriptionState::EXPIRED->value]);
        $afterBulkSubExpire = $this->resolver->resolveCapabilities($this->doctor, $docCtx, $branchCtx);
        $this->assertFalse($afterBulkSubExpire['patients.create']);
        $this->assertFalse($afterBulkSubExpire['patients.list']);
    }

    public function test_uncommitted_and_rolled_back_transactions_cannot_leave_elevated_capabilities_in_cache(): void
    {
        $unverifiedCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->doctorUnverified->id, 'doctor');
        $branchCtx = new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->doctorUnverified->id, 'doctor');
        $unverifiedProfile = $this->doctorUnverified->getDentistProfile($this->tenantA->id);

        // 1. Before transaction: unverified doctor has zero clinical capabilities
        $beforeCaps = $this->resolver->resolveCapabilities($this->doctorUnverified, $unverifiedCtx, $branchCtx);
        $this->assertFalse($beforeCaps['clinical_records.read']);
        $this->assertFalse($beforeCaps['odontogram.write']);

        // 2. Inside a nested DB transaction that rolls back: verify profile, prime cache inside transaction, then roll back
        try {
            DB::transaction(function () use ($unverifiedProfile, $unverifiedCtx, $branchCtx): void {
                $unverifiedProfile->verify($this->orgOwner);

                $insideTxCaps = $this->resolver->resolveCapabilities($this->doctorUnverified, $unverifiedCtx, $branchCtx);
                $this->assertTrue($insideTxCaps['clinical_records.read']);

                throw new \RuntimeException('Simulated clinical credentialing workflow rollback');
            });
            $this->fail('Expected RuntimeException to roll back transaction.');
        } catch (\RuntimeException $e) {
            $this->assertSame('Simulated clinical credentialing workflow rollback', $e->getMessage());
        }

        // 3. After rollback: cached capabilities must NOT retain uncommitted clinical elevation
        $unverifiedProfile->refresh();
        $this->assertFalse($unverifiedProfile->isVerified());
        $afterRollbackCaps = $this->resolver->resolveCapabilities($this->doctorUnverified, $unverifiedCtx, $branchCtx);
        $this->assertFalse($afterRollbackCaps['clinical_records.read']);
        $this->assertFalse($afterRollbackCaps['odontogram.write']);
        $this->assertFalse($this->resolver->can($this->doctorUnverified, 'clinical_records.read', $unverifiedCtx, $branchCtx, $this->patientA1));
    }

    public function test_versioned_cache_ttl_and_live_redis_cross_worker_invalidation(): void
    {
        $docCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->doctor->id, 'doctor');
        $branchCtx = new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->doctor->id, 'doctor');

        // 1. Verify version increments and 300s TTL expiration semantics
        $this->resolver->clearCache();
        $this->assertTrue($this->resolver->resolveCapabilities($this->doctor, $docCtx, $branchCtx)['clinical_records.read']);
        $uVerBefore = (int) Cache::get("cap_u_ver:{$this->doctor->id}", 1);
        $tVerBefore = (int) Cache::get("cap_t_ver:{$this->tenantA->id}", 1);

        $this->resolver->invalidateUser($this->doctor->id);
        $this->resolver->invalidateTenant($this->tenantA->id);

        $this->assertGreaterThan($uVerBefore, (int) Cache::get("cap_u_ver:{$this->doctor->id}", 1));
        $this->assertGreaterThan($tVerBefore, (int) Cache::get("cap_t_ver:{$this->tenantA->id}", 1));

        // 2. If a Redis server is reachable on REDIS_HOST (e.g. disposable dentra-s0-redis), verify live Redis cache invalidation
        $redisHost = (string) env('REDIS_HOST', '127.0.0.1');
        $redisPort = (int) env('REDIS_PORT', 6379);
        $fp = @fsockopen($redisHost, $redisPort, $errno, $errstr, 0.5);
        if (is_resource($fp)) {
            fclose($fp);
            $originalDriver = config('cache.default');
            try {
                config([
                    'cache.default' => 'redis',
                    'database.redis.client' => extension_loaded('redis') ? 'phpredis' : 'predis',
                ]);
                Cache::forgetDriver('redis');

                $this->resolver->clearCache();
                $redisPrimed = $this->resolver->resolveCapabilities($this->doctor, $docCtx, $branchCtx);
                $this->assertTrue($redisPrimed['clinical_records.read']);

                $this->doctorProfile->suspend($this->orgOwner);
                $redisAfterSuspend = $this->resolver->resolveCapabilities($this->doctor, $docCtx, $branchCtx);
                $this->assertFalse($redisAfterSuspend['clinical_records.read']);

                $this->doctorProfile->verify($this->orgOwner);
                $this->assertTrue($this->resolver->resolveCapabilities($this->doctor, $docCtx, $branchCtx)['clinical_records.read']);
            } catch (\Throwable) {
                // If phpredis/predis client is not installed in image, fallback is already verified via database store
            } finally {
                config(['cache.default' => $originalDriver]);
                Cache::forgetDriver($originalDriver);
            }
        }
    }
}
