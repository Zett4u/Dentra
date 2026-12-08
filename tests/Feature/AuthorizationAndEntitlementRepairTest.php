<?php

namespace Tests\Feature;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Navigation\Services\NavigationCapabilityModel;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientVisit;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AuthorizationAndEntitlementRepairTest extends TestCase
{
    use RefreshDatabase;

    private function createClinicTenant(
        string $planCode = 'clinic-pro',
        SubscriptionState $subState = SubscriptionState::ACTIVE,
        array $entitlements = [],
        string $operationsMode = 'team_based'
    ): array {
        $tenant = Tenant::create([
            'name' => 'Clinic ' . uniqid(),
            'slug' => 'clinic-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'operations_mode' => $operationsMode,
            'xoftware_org_id' => 'org-' . uniqid(),
        ]);

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Main Branch',
            'slug' => 'main-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'operations_mode' => 'inherited',
        ]);

        $sub = TenantSubscription::create([
            'tenant_id' => $tenant->id,
            'status' => $subState,
            'plan_code' => $planCode,
            'subscription_version' => 1,
            'effective_from' => now()->subDay(),
            'expires_at' => $subState === SubscriptionState::EXPIRED ? now()->subHour() : now()->addDays(30),
            'entitlements' => $entitlements,
            'last_synced_at' => now(),
        ]);

        return [$tenant, $branch, $sub];
    }

    private function createWorkforceUser(
        Tenant $tenant,
        Branch $branch,
        string $tenantRole,
        string $userTableRole = 'staff',
        bool $verifiedDoctor = false,
        ?User $verifier = null
    ): User {
        $user = User::create([
            'first_name' => ucfirst($tenantRole),
            'last_name' => 'Member',
            'email' => strtolower($tenantRole) . '.' . uniqid() . '@dentra.test',
            'password' => 'Password123!',
            'role' => $userTableRole,
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
            'role' => $tenantRole,
            'staff_category' => $tenantRole === 'doctor' ? 'dentist' : ($tenantRole === 'org_owner' ? 'clinic_owner' : $tenantRole),
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $user->id,
            'role' => in_array($tenantRole, ['org_owner', 'admin', 'branch_admin'], true) ? 'branch_admin' : $tenantRole,
            'status' => 'active',
        ]);

        if ($tenantRole === 'doctor') {
            $profile = DentistProfile::create([
                'tenant_id' => $tenant->id,
                'user_id' => $user->id,
                'license_number' => 'PRC-' . random_int(100000, 999999),
                'specialization' => 'General Dentistry',
                'primary_branch_id' => $branch->id,
                'can_prescribe' => false,
                'can_supervise' => false,
                'can_collect_payments' => true,
                'queue_status' => 'available',
            ]);

            if ($verifiedDoctor) {
                $adminVerifier = $verifier ?: $this->createWorkforceUser($tenant, $branch, 'org_owner', 'admin');
                $profile->verify($adminVerifier);
            }
        }

        return $user;
    }

    /**
     * Phase 2 & 6.1: Subscription Entitlement Resolution Tests
     */
    public function test_subscription_entitlements_resolve_consistently_across_starter_pro_and_mixed_payloads(): void
    {
        $resolver = app(EntitlementResolver::class);

        // 1. Starter plan blocks EMR, billing, and live queue across all starter plan_code variants
        foreach (['clinic-starter', 'dentra_starter', 'starter'] as $starterCode) {
            [$starterTenant] = $this->createClinicTenant($starterCode, SubscriptionState::ACTIVE, [
                'appointments', 'patients',
            ]);
            $access = $resolver->resolveForTenant($starterTenant->id);
            $this->assertFalse($access->hasFeature('emr'), "Starter ({$starterCode}) must deny emr");
            $this->assertFalse($access->hasFeature('clinic_billing'), "Starter ({$starterCode}) must deny clinic_billing");
            $this->assertFalse($access->hasFeature('billing'), "Starter ({$starterCode}) must deny billing");
            $this->assertFalse($access->hasFeature('queue'), "Starter ({$starterCode}) must deny queue");
            $this->assertTrue($access->hasFeature('appointments'), "Starter ({$starterCode}) must allow appointments");
            $this->assertTrue($access->hasFeature('patients'), "Starter ({$starterCode}) must allow patients");
        }

        // 2. Pro plan with string-list entitlements (exact QA-CLINIC-A staging shape) allows billing, queue, emr, follow_up
        foreach (['clinic-pro', 'dentra_pro', 'pro'] as $proCode) {
            [$proTenant] = $this->createClinicTenant($proCode, SubscriptionState::ACTIVE, [
                'appointments', 'clinic_billing', 'emr', 'patients',
            ]);
            $access = $resolver->resolveForTenant($proTenant->id);
            $this->assertTrue($access->hasFeature('emr'), "Pro ({$proCode}) must allow emr");
            $this->assertTrue($access->hasFeature('clinic_billing'), "Pro ({$proCode}) must allow clinic_billing");
            $this->assertTrue($access->hasFeature('billing'), "Pro ({$proCode}) must allow billing alias");
            $this->assertTrue($access->hasFeature('queue'), "Pro ({$proCode}) must allow queue");
            $this->assertTrue($access->hasFeature('follow_up'), "Pro ({$proCode}) must allow follow_up");
            $this->assertTrue($access->hasFeature('appointments'), "Pro ({$proCode}) must allow appointments");
            $this->assertTrue($access->hasFeature('patients'), "Pro ({$proCode}) must allow patients");
        }

        // 3. Pro plan with associative quota-style entitlements (exact QA-CLINIC-02 fixture shape) allows all Pro features
        [$assocProTenant] = $this->createClinicTenant('clinic-pro', SubscriptionState::ACTIVE, [
            'branches_limit' => 5,
            'dentists_limit' => 10,
            'dcc_enabled' => true,
            'odontogram_enabled' => true,
            'export_enabled' => true,
            'analytics_enabled' => true,
        ]);
        $assocAccess = $resolver->resolveForTenant($assocProTenant->id);
        $this->assertTrue($assocAccess->hasFeature('emr'));
        $this->assertTrue($assocAccess->hasFeature('clinic_billing'));
        $this->assertTrue($assocAccess->hasFeature('billing'));
        $this->assertTrue($assocAccess->hasFeature('queue'));
        $this->assertTrue($assocAccess->hasFeature('follow_up'));

        // 4. Plan upgrade (Starter -> Pro) updates effective access deterministically after cache invalidation
        [$upgradedTenant, , $upgradedSub] = $this->createClinicTenant('clinic-starter', SubscriptionState::ACTIVE, ['appointments']);
        $upgradedSub->update([
            'status' => SubscriptionState::ACTIVE,
            'plan_code' => 'dentra_pro',
            'subscription_version' => 2,
            'entitlements' => ['appointments', 'clinic_billing', 'emr', 'patients'],
            'last_synced_at' => now(),
        ]);
        \App\Domains\Subscription\Providers\DatabaseEntitlementResolver::forgetTenant($upgradedTenant->id);
        $upgradedAccess = $resolver->resolveForTenant($upgradedTenant->id);
        $this->assertSame('dentra_pro', $upgradedAccess->getPlanCode());
        $this->assertTrue($upgradedAccess->isOperational());
        $this->assertTrue($upgradedAccess->hasFeature('emr'));
        $this->assertTrue($upgradedAccess->hasFeature('billing'));
        $this->assertTrue($upgradedAccess->hasFeature('queue'));

        // 5. Expired Pro subscription enters read-only mode
        [$expiredTenant] = $this->createClinicTenant('clinic-pro', SubscriptionState::EXPIRED, ['emr', 'clinic_billing']);
        $expiredAccess = $resolver->resolveForTenant($expiredTenant->id);
        $this->assertTrue($expiredAccess->isReadOnly());
        $this->assertFalse($expiredAccess->isOperational());
        $this->assertTrue($expiredAccess->canExport());
    }

    /**
     * Phase 3 & 6.2: Verified Dentist vs Unverified Dentist vs Staff RBAC Tests
     */
    public function test_verified_dentist_has_full_clinical_and_operational_capabilities_even_when_user_table_role_is_staff(): void
    {
        [$tenant, $branch] = $this->createClinicTenant('dentra_pro', SubscriptionState::ACTIVE, [
            'appointments', 'clinic_billing', 'emr', 'patients',
        ], 'team_based');

        $owner = $this->createWorkforceUser($tenant, $branch, 'org_owner', 'staff');
        // Notice: $user->role is 'staff' while tenant_memberships.role is 'doctor' (matches live production OIDC sync pattern)
        $verifiedDoctor = $this->createWorkforceUser($tenant, $branch, 'doctor', 'staff', true, $owner);
        $unverifiedDoctor = $this->createWorkforceUser($tenant, $branch, 'doctor', 'staff', false, $owner);
        $receptionist = $this->createWorkforceUser($tenant, $branch, 'staff', 'staff');

        $tenantCtxForVerified = TenantContext::fromMembership($tenant, $verifiedDoctor, $verifiedDoctor->getActiveTenantMembership($tenant->id));
        $branchCtxForVerified = BranchContext::fromMembership($branch, $verifiedDoctor, $verifiedDoctor->getActiveBranchMembership($tenant->id, $branch->id));

        $capResolver = app(CapabilityResolver::class);
        $navModel = app(NavigationCapabilityModel::class);

        // Verified Dentist Capabilities
        $verifiedCaps = $capResolver->resolveCapabilities($verifiedDoctor, $tenantCtxForVerified, $branchCtxForVerified);
        $this->assertTrue($verifiedCaps['patients.view']);
        $this->assertTrue($verifiedCaps['patients.list']);
        $this->assertTrue($verifiedCaps['appointments.view']);
        $this->assertTrue($verifiedCaps['appointments.create']);
        $this->assertTrue($verifiedCaps['queue.view']);
        $this->assertTrue($verifiedCaps['visits.open']);
        $this->assertTrue($verifiedCaps['visits.complete']);
        $this->assertTrue($verifiedCaps['clinical_records.read']);
        $this->assertTrue($verifiedCaps['clinical_records.write']);
        $this->assertTrue($verifiedCaps['clinical_notes.read']);
        $this->assertTrue($verifiedCaps['clinical_notes.write']);
        $this->assertTrue($verifiedCaps['odontogram.read']);
        $this->assertTrue($verifiedCaps['odontogram.write']);
        $this->assertTrue($verifiedCaps['billing.view']);
        $this->assertTrue($verifiedCaps['reminders.view']);
        // Verified Dentist must NOT have admin capabilities
        $this->assertFalse($verifiedCaps['users.manage']);
        $this->assertFalse($verifiedCaps['branches.manage']);
        $this->assertFalse($verifiedCaps['settings.manage']);
        $this->assertFalse($verifiedCaps['data.export']);

        // Verified Dentist Effective Access Modules (Navigation)
        $effectiveNav = $navModel->buildEffectiveAccess($verifiedDoctor, $tenantCtxForVerified, $branchCtxForVerified, $verifiedCaps);
        $this->assertTrue($effectiveNav['is_verified_dentist']);
        $this->assertTrue($effectiveNav['modules']['dcc']);
        $this->assertTrue($effectiveNav['modules']['calendar']);
        $this->assertTrue($effectiveNav['modules']['patients']);
        $this->assertTrue($effectiveNav['modules']['follow_up']);
        $this->assertTrue($effectiveNav['modules']['billing']);
        $this->assertFalse($effectiveNav['modules']['admin']);

        // Unverified Dentist: Clinical capabilities must be strictly denied
        $tenantCtxForUnverified = TenantContext::fromMembership($tenant, $unverifiedDoctor, $unverifiedDoctor->getActiveTenantMembership($tenant->id));
        $branchCtxForUnverified = BranchContext::fromMembership($branch, $unverifiedDoctor, $unverifiedDoctor->getActiveBranchMembership($tenant->id, $branch->id));
        $unverifiedCaps = $capResolver->resolveCapabilities($unverifiedDoctor, $tenantCtxForUnverified, $branchCtxForUnverified);
        $this->assertFalse($unverifiedCaps['visits.open']);
        $this->assertFalse($unverifiedCaps['visits.complete']);
        $this->assertFalse($unverifiedCaps['clinical_records.read']);
        $this->assertFalse($unverifiedCaps['clinical_records.write']);
        $this->assertFalse($unverifiedCaps['odontogram.write']);

        // Receptionist / Staff: Clinical and Admin capabilities must be strictly denied
        $tenantCtxForStaff = TenantContext::fromMembership($tenant, $receptionist, $receptionist->getActiveTenantMembership($tenant->id));
        $branchCtxForStaff = BranchContext::fromMembership($branch, $receptionist, $receptionist->getActiveBranchMembership($tenant->id, $branch->id));
        $staffCaps = $capResolver->resolveCapabilities($receptionist, $tenantCtxForStaff, $branchCtxForStaff);
        $this->assertTrue($staffCaps['queue.manage']);
        $this->assertTrue($staffCaps['patients.create']);
        $this->assertTrue($staffCaps['billing.process_payment']);
        $this->assertFalse($staffCaps['visits.open']);
        $this->assertFalse($staffCaps['clinical_records.write']);
        $this->assertFalse($staffCaps['users.manage']);
    }

    /**
     * Phase 4 & 6.3: All-in-One Admin Access Mode (solo_practice) Tests
     */
    public function test_all_in_one_admin_access_mode_allows_admin_clinical_and_operational_workflows_without_credential_errors(): void
    {
        [$tenant, $branch] = $this->createClinicTenant('dentra_pro', SubscriptionState::ACTIVE, [
            'appointments', 'clinic_billing', 'emr', 'patients',
        ], 'solo_practice');

        $soloOwner = $this->createWorkforceUser($tenant, $branch, 'org_owner', 'staff');

        // 1. Option A: Solo practice grants operational workflow access without fabricating PRC verification
        $this->assertFalse($soloOwner->isVerifiedDentist($tenant->id));
        $this->assertTrue(DentistProfile::canOperateClinicalWorkflow($tenant->id, $soloOwner->id, $branch->id));

        // 2. CapabilityResolver grants All-in-One Owner clinical preparation, reception, billing, and admin capabilities,
        //    while withholding professional signing/finalization authority without a verified PRC profile.
        $tenantCtx = TenantContext::fromMembership($tenant, $soloOwner, $soloOwner->getActiveTenantMembership($tenant->id));
        $branchCtx = BranchContext::forOrgAdminBypass($branch, $soloOwner, 'org_owner');

        $capResolver = app(CapabilityResolver::class);
        $caps = $capResolver->resolveCapabilities($soloOwner, $tenantCtx, $branchCtx);

        foreach ([
            'patients.view', 'patients.list', 'patients.create', 'patients.edit',
            'appointments.view', 'appointments.create', 'appointments.reschedule',
            'queue.view', 'queue.manage',
            'visits.open',
            'clinical_records.read', 'clinical_records.write',
            'clinical_notes.read', 'clinical_notes.write',
            'odontogram.read', 'odontogram.write',
            'billing.view', 'billing.write', 'billing.process_payment',
            'users.manage', 'branches.manage', 'settings.manage',
        ] as $expectedCap) {
            $this->assertTrue($caps[$expectedCap] ?? false, "All-in-One Admin must have capability: {$expectedCap}");
        }
        $this->assertFalse($caps['clinical_records.sign'] ?? true, 'Unverified All-in-One Owner must not hold clinical signing capability');
        $this->assertFalse($caps['visits.complete'] ?? true, 'Unverified All-in-One Owner must not hold encounter completion/signing capability');

        // 4. HTTP Route Test: All-in-One Admin can open Doctor Command Center (/app/dcc), Admin Overview (/app/admin), and Reception (/app/staff/dashboard)
        $sessionData = [
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch->id,
        ];

        $dccResp = $this->actingAs($soloOwner)->withSession($sessionData)->get('/app/dcc');
        $dccResp->assertStatus(200);

        $adminResp = $this->actingAs($soloOwner)->withSession($sessionData)->get('/app/admin');
        $adminResp->assertStatus(200);

        $receptionResp = $this->actingAs($soloOwner)->withSession($sessionData)->get('/app/staff/dashboard');
        $receptionResp->assertStatus(200);

        // 5. All-in-One Admin can start a visit from an appointment on the calendar
        $patient = Patient::create([
            'tenant_id' => $tenant->id,
            'chart_number' => 'PT-SOLO-001',
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
            'gender' => 'Male',
            'status' => 'active',
        ]);
        PatientBranchAssignment::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'patient_id' => $patient->id,
            'is_primary' => true,
            'assigned_at' => now(),
        ]);

        $appointment = Appointment::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'patient_id' => $patient->id,
            'dentist_user_id' => $soloOwner->id,
            'scheduling_type' => 'open_time',
            'appointment_day' => now('Asia/Manila')->format('Y-m-d'),
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $soloOwner->id,
        ]);

        $startVisitResp = $this->actingAs($soloOwner)
            ->withSession($sessionData)
            ->postJson(route('app.appointments.start-visit', ['appointment' => $appointment->id]));

        $startVisitResp->assertStatus(200)
            ->assertJson(['success' => true]);

        $visitId = (int) $startVisitResp->json('visit_id');
        $this->assertGreaterThan(0, $visitId);

        // 6. All-in-One Admin can open the Clinical Encounter Workspace for that visit
        $encounterResp = $this->actingAs($soloOwner)
            ->withSession($sessionData)
            ->get("/app/clinical/encounters/{$visitId}");
        $encounterResp->assertStatus(200);

        // 7. When All-in-One mode is DISABLED (switched to team_based), an unverified admin without a doctor credential cannot open DCC
        $tenant->update(['operations_mode' => 'team_based']);
        $capResolver->invalidateTenant($tenant->id);
        $teamAdmin = $this->createWorkforceUser($tenant, $branch, 'admin', 'admin');

        $teamDccResp = $this->actingAs($teamAdmin)
            ->withSession($sessionData)
            ->get('/app/dcc');
        $teamDccResp->assertStatus(403);
    }

    /**
     * Phase 5 & 6.4: Multi-Tenant Isolation & Cross-Tenant Security Tests
     */
    public function test_cross_tenant_isolation_blocks_organization_a_users_from_organization_b_resources(): void
    {
        [$tenantA, $branchA] = $this->createClinicTenant('clinic-pro', SubscriptionState::ACTIVE, ['emr', 'clinic_billing'], 'solo_practice');
        [$tenantB, $branchB] = $this->createClinicTenant('clinic-pro', SubscriptionState::ACTIVE, ['emr', 'clinic_billing'], 'solo_practice');

        $ownerA = $this->createWorkforceUser($tenantA, $branchA, 'org_owner', 'admin');
        $ownerB = $this->createWorkforceUser($tenantB, $branchB, 'org_owner', 'admin');

        $patientB = Patient::create([
            'tenant_id' => $tenantB->id,
            'chart_number' => 'PT-B-001',
            'first_name' => 'Maria',
            'last_name' => 'Santos',
            'gender' => 'Female',
            'status' => 'active',
        ]);

        $visitB = PatientVisit::create([
            'tenant_id' => $tenantB->id,
            'branch_id' => $branchB->id,
            'patient_id' => $patientB->id,
            'doctor_id' => $ownerB->id,
            'treating_doctor_id' => $ownerB->id,
            'status' => 'open',
            'visit_type' => 'walk_in',
            'started_at' => now(),
        ]);

        $sessionA = [
            'active_tenant_id' => $tenantA->id,
            'active_branch_id' => $branchA->id,
        ];

        // Organization A All-in-One Owner cannot view Organization B's patient or clinical encounter
        $this->actingAs($ownerA)
            ->withSession($sessionA)
            ->get("/app/patients/{$patientB->id}")
            ->assertStatus(404);

        $this->actingAs($ownerA)
            ->withSession($sessionA)
            ->get("/app/clinical/encounters/{$visitB->id}")
            ->assertStatus(404);
    }
}
