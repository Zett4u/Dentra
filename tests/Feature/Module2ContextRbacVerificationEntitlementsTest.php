<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Providers\DatabaseEntitlementResolver;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientVisit;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class Module2ContextRbacVerificationEntitlementsTest extends TestCase
{
    use RefreshDatabase;

    private function createTenant(
        string $planCode = 'clinic-pro',
        SubscriptionState $subState = SubscriptionState::ACTIVE,
        array $entitlements = ['appointments', 'clinic_billing', 'emr', 'patients', 'queue', 'follow_up'],
        string $operationsMode = 'team_based'
    ): Tenant {
        $tenant = Tenant::create([
            'name' => 'Test Clinic ' . uniqid(),
            'slug' => 'test-clinic-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'operations_mode' => $operationsMode,
            'xoftware_org_id' => 'org-' . uniqid(),
        ]);

        TenantSubscription::create([
            'tenant_id' => $tenant->id,
            'status' => $subState,
            'plan_code' => $planCode,
            'subscription_version' => 1,
            'effective_from' => now()->subDay(),
            'expires_at' => $subState === SubscriptionState::EXPIRED ? now()->subHour() : now()->addDays(30),
            'entitlements' => $entitlements,
            'last_synced_at' => now(),
        ]);

        return $tenant;
    }

    private function createBranch(Tenant $tenant, string $name = 'Main Branch'): Branch
    {
        return Branch::create([
            'tenant_id' => $tenant->id,
            'name' => $name,
            'slug' => strtolower(str_replace(' ', '-', $name)) . '-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'operations_mode' => 'inherited',
        ]);
    }

    private function createWorkforceUser(
        Tenant $tenant,
        ?Branch $branch,
        string $tenantRole = 'staff',
        string $userTableRole = 'staff',
        bool $verifiedDoctor = false,
        ?User $verifier = null
    ): User {
        $user = User::create([
            'first_name' => ucfirst($tenantRole),
            'last_name' => 'User ' . uniqid(),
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

        if ($branch) {
            BranchMembership::create([
                'tenant_id' => $tenant->id,
                'branch_id' => $branch->id,
                'user_id' => $user->id,
                'role' => in_array($tenantRole, ['org_owner', 'admin', 'branch_admin'], true) ? 'branch_admin' : $tenantRole,
                'status' => 'active',
            ]);
        }

        if ($tenantRole === 'doctor') {
            $profile = DentistProfile::create([
                'tenant_id' => $tenant->id,
                'user_id' => $user->id,
                'license_number' => 'PRC-' . random_int(100000, 999999),
                'specialization' => 'General Dentistry',
                'primary_branch_id' => $branch?->id,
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

    private function createPatient(Tenant $tenant, Branch $branch): Patient
    {
        $patient = Patient::create([
            'tenant_id' => $tenant->id,
            'chart_number' => 'PT-' . random_int(10000, 99999),
            'first_name' => 'Test',
            'last_name' => 'Patient ' . uniqid(),
            'gender' => 'male',
            'status' => 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'patient_id' => $patient->id,
            'is_primary' => true,
            'assigned_at' => now(),
        ]);

        return $patient;
    }

    private function createVisit(Tenant $tenant, Branch $branch, Patient $patient, User $doctor): PatientVisit
    {
        return PatientVisit::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'patient_id' => $patient->id,
            'doctor_id' => $doctor->id,
            'treating_doctor_id' => $doctor->id,
            'status' => 'open',
            'visit_type' => 'walk_in',
            'started_at' => now(),
        ]);
    }

    /**
     * TC-MOD02-01: Multi-Branch Context Switching & Branch Membership Isolation
     */
    public function test_tc_mod02_01_branch_context_switching_and_cross_branch_security(): void
    {
        $tenantA = $this->createTenant();
        $branchA1 = $this->createBranch($tenantA, 'Downtown Branch');
        $branchA2 = $this->createBranch($tenantA, 'Uptown Branch');

        $tenantB = $this->createTenant();
        $branchB1 = $this->createBranch($tenantB, 'Tenant B Branch');

        // Staff assigned to branch A1 only
        $staffUser = $this->createWorkforceUser($tenantA, $branchA1, 'staff', 'staff');

        // Admin assigned to tenant A (can access all branches in tenant A)
        $adminUser = $this->createWorkforceUser($tenantA, $branchA1, 'admin', 'admin');

        $staffSession = [
            'active_tenant_id' => $tenantA->id,
            'active_branch_id' => $branchA1->id,
        ];

        // 1. Staff switches to Branch A1 succeeds
        $resp1 = $this->actingAs($staffUser)
            ->withSession($staffSession)
            ->postJson(route('app.context.switch-branch'), ['branch_id' => $branchA1->id]);

        $resp1->assertStatus(200)
            ->assertJson([
                'success' => true,
                'active_branch_id' => $branchA1->id,
            ]);

        // Verify security audit log for branch switch
        $this->assertDatabaseHas('security_audit_events', [
            'tenant_id' => $tenantA->id,
            'actor_id' => $staffUser->id,
            'action' => 'context.branch_switched',
            'resource_id' => $branchA1->id,
        ]);

        // 2. Staff user attempting to switch to Branch A2 (where they have NO membership) returns 403
        $respForbidden = $this->actingAs($staffUser)
            ->withSession($staffSession)
            ->postJson(route('app.context.switch-branch'), ['branch_id' => $branchA2->id]);

        $respForbidden->assertStatus(403);

        // 3. User attempting to switch to Branch B1 (different tenant) is blocked with 403
        $respCrossTenant = $this->actingAs($staffUser)
            ->withSession($staffSession)
            ->postJson(route('app.context.switch-branch'), ['branch_id' => $branchB1->id]);

        $respCrossTenant->assertStatus(403);

        // 4. Admin user can switch to Branch A2 by virtue of admin standing
        $adminSession = [
            'active_tenant_id' => $tenantA->id,
            'active_branch_id' => $branchA1->id,
        ];
        $respAdmin = $this->actingAs($adminUser)
            ->withSession($adminSession)
            ->postJson(route('app.context.switch-branch'), ['branch_id' => $branchA2->id]);

        $respAdmin->assertStatus(200)
            ->assertJson([
                'success' => true,
                'active_branch_id' => $branchA2->id,
            ]);
    }

    /**
     * TC-MOD02-01: Multi-Tenant Context Switching & Cross-Tenant Data Isolation
     */
    public function test_tc_mod02_01_tenant_context_switching_and_cross_tenant_isolation(): void
    {
        $tenantA = $this->createTenant();
        $branchA = $this->createBranch($tenantA, 'Clinic A Branch');

        $tenantB = $this->createTenant();
        $branchB = $this->createBranch($tenantB, 'Clinic B Branch');

        $tenantC = $this->createTenant();
        $branchC = $this->createBranch($tenantC, 'Clinic C Branch');

        // Multi-tenant user belongs to Tenant A and Tenant B, but NOT Tenant C
        $multiUser = User::create([
            'first_name' => 'Multi',
            'last_name' => 'Doctor',
            'email' => 'multidoctor.' . uniqid() . '@dentra.test',
            'password' => 'Password123!',
            'role' => 'staff',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $tenantA->id,
            'user_id' => $multiUser->id,
            'role' => 'doctor',
            'status' => 'active',
            'primary_branch_id' => $branchA->id,
        ]);
        BranchMembership::create([
            'tenant_id' => $tenantA->id,
            'branch_id' => $branchA->id,
            'user_id' => $multiUser->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $tenantB->id,
            'user_id' => $multiUser->id,
            'role' => 'doctor',
            'status' => 'active',
            'primary_branch_id' => $branchB->id,
        ]);
        BranchMembership::create([
            'tenant_id' => $tenantB->id,
            'branch_id' => $branchB->id,
            'user_id' => $multiUser->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        // 1. Switch tenant from Tenant A to Tenant B succeeds
        $sessionA = [
            'active_tenant_id' => $tenantA->id,
            'active_branch_id' => $branchA->id,
        ];

        $respSwitch = $this->actingAs($multiUser)
            ->withSession($sessionA)
            ->postJson(route('app.context.switch-tenant'), ['tenant_id' => $tenantB->id]);

        $respSwitch->assertStatus(200)
            ->assertJson([
                'success' => true,
                'active_tenant_id' => $tenantB->id,
            ]);

        // Verify audit event for tenant switch
        $this->assertDatabaseHas('security_audit_events', [
            'tenant_id' => $tenantB->id,
            'actor_id' => $multiUser->id,
            'action' => 'context.tenant_switched',
            'resource_id' => $tenantB->id,
        ]);

        // 2. Switching to unauthorized Tenant C returns 403 UNAUTHORIZED_TENANT_SWITCH
        $respDenied = $this->actingAs($multiUser)
            ->withSession($sessionA)
            ->postJson(route('app.context.switch-tenant'), ['tenant_id' => $tenantC->id]);

        $respDenied->assertStatus(403);

        // 3. Cross-tenant resource isolation:
        // Patient and visit belong to Tenant B
        $patientB = $this->createPatient($tenantB, $branchB);
        $visitB = $this->createVisit($tenantB, $branchB, $patientB, $multiUser);

        // Querying Tenant B's patient while active in Tenant A session returns 404
        $this->actingAs($multiUser)
            ->withSession($sessionA)
            ->get("/app/patients/{$patientB->id}")
            ->assertStatus(404);

        // Querying Tenant B's clinical visit while active in Tenant A session returns 404
        $this->actingAs($multiUser)
            ->withSession($sessionA)
            ->get("/app/clinical/encounters/{$visitB->id}")
            ->assertStatus(404);
    }

    /**
     * TC-MOD02-02: Dentist Verification Gate in Team-Based Mode (INV-LEG-11 & INT-F02)
     */
    public function test_tc_mod02_02_dentist_verification_gate_in_team_based_mode(): void
    {
        $tenant = $this->createTenant('clinic-pro', SubscriptionState::ACTIVE, [
            'appointments', 'clinic_billing', 'emr', 'patients', 'queue', 'follow_up',
        ], 'team_based');
        $branch = $this->createBranch($tenant, 'Main Surgery');

        $admin = $this->createWorkforceUser($tenant, $branch, 'org_owner', 'admin');
        // Create an unverified doctor
        $doctor = $this->createWorkforceUser($tenant, $branch, 'doctor', 'staff', false, $admin);

        $patient = $this->createPatient($tenant, $branch);
        $visit = $this->createVisit($tenant, $branch, $patient, $doctor);

        $doctorSession = [
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch->id,
        ];
        $adminSession = [
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch->id,
        ];

        // 1. Unverified doctor is strictly blocked from DCC (/app/dcc) with 403
        $respDccUnverified = $this->actingAs($doctor)
            ->withSession($doctorSession)
            ->get('/app/dcc');
        $respDccUnverified->assertStatus(403);

        // 2. Unverified doctor is blocked from calling queue tickets (/app/queue/call-next) with 403
        $respQueueUnverified = $this->actingAs($doctor)
            ->withSession($doctorSession)
            ->postJson(route('app.queue.call-next'));
        $respQueueUnverified->assertStatus(403);

        // 3. Unverified doctor is blocked from saving clinical notes with 403
        $respNotesUnverified = $this->actingAs($doctor)
            ->withSession($doctorSession)
            ->postJson(route('app.clinical.encounters.save-notes', ['visit' => $visit->id]), [
                'subjective' => 'Patient feels tenderness on upper right molar.',
            ]);
        $respNotesUnverified->assertStatus(403);

        // 4. Unverified doctor is blocked from modifying odontogram with 403
        $respOdontoUnverified = $this->actingAs($doctor)
            ->withSession($doctorSession)
            ->postJson(route('app.clinical.odontogram.store', ['visit' => $visit->id]), [
                'tooth_numbers' => [18],
                'condition' => 'caries',
                'surfaces' => ['occlusal'],
            ]);
        $respOdontoUnverified->assertStatus(403);

        // 5. Unverified doctor is blocked from authoring ledger with 403
        $respLedgerUnverified = $this->actingAs($doctor)
            ->withSession($doctorSession)
            ->postJson(route('app.clinical.ledger.save', ['visit' => $visit->id]), [
                'rows' => [
                    [
                        'ledger_date' => now()->format('Y-m-d'),
                        'finding' => 'Dental Caries - Class I',
                        'fee' => 1500,
                    ],
                ],
            ]);
        $respLedgerUnverified->assertStatus(403);

        // 5b. Unverified doctor is blocked from completing clinical visit with 403
        $respCompleteUnverified = $this->actingAs($doctor)
            ->withSession($doctorSession)
            ->postJson(route('app.clinical.encounters.complete', ['visit' => $visit->id]), [
                'follow_up_decision' => 'none',
            ]);
        $respCompleteUnverified->assertStatus(403);

        // 6. Doctor cannot self-verify (returns 403)
        $respSelfVerify = $this->actingAs($doctor)
            ->withSession($doctorSession)
            ->postJson(route('app.foundation.dentists.verify', ['userId' => $doctor->id]));
        $respSelfVerify->assertStatus(403);

        // 7. Admin verifies doctor credentials via POST /app/foundation/dentists/{userId}/verify
        $respVerify = $this->actingAs($admin)
            ->withSession($adminSession)
            ->postJson(route('app.foundation.dentists.verify', ['userId' => $doctor->id]), [
                'can_prescribe' => true,
            ]);

        $respVerify->assertStatus(200)
            ->assertJson(['success' => true]);

        // Verify DB updates
        $profile = DentistProfile::where('tenant_id', $tenant->id)->where('user_id', $doctor->id)->first();
        $this->assertSame('verified', $profile->verification_status);
        $this->assertSame($admin->id, (int) $profile->verified_by_user_id);
        $this->assertTrue((bool) $profile->can_prescribe);

        $this->assertDatabaseHas('security_audit_events', [
            'tenant_id' => $tenant->id,
            'actor_id' => $admin->id,
            'action' => 'dentist_credentials.verified',
            'resource_id' => $profile->id,
        ]);

        // 8. Now verified doctor has clinical authoring access:
        // DCC opens cleanly
        $respDccVerified = $this->actingAs($doctor)
            ->withSession($doctorSession)
            ->get('/app/dcc');
        $respDccVerified->assertStatus(200);

        // Clinical notes save succeeds
        $respNotesVerified = $this->actingAs($doctor)
            ->withSession($doctorSession)
            ->postJson(route('app.clinical.encounters.save-notes', ['visit' => $visit->id]), [
                'subjective' => 'Patient feels tenderness on upper right molar.',
                'objective' => 'Visible enamel breakdown on tooth 18.',
                'assessment' => 'Class I Pit & Fissure Caries.',
                'plan' => 'Light-cured composite resin restoration.',
            ]);
        $respNotesVerified->assertStatus(200)
            ->assertJson(['success' => true]);

        // Odontogram condition save succeeds
        $respOdontoVerified = $this->actingAs($doctor)
            ->withSession($doctorSession)
            ->postJson(route('app.clinical.odontogram.store', ['visit' => $visit->id]), [
                'tooth_numbers' => [18],
                'condition' => 'caries',
                'surfaces' => ['occlusal'],
            ]);
        $respOdontoVerified->assertStatus(200)
            ->assertJson(['success' => true]);

        // Treatment ledger save succeeds
        $respLedgerVerified = $this->actingAs($doctor)
            ->withSession($doctorSession)
            ->postJson(route('app.clinical.ledger.save', ['visit' => $visit->id]), [
                'rows' => [
                    [
                        'ledger_date' => now()->format('Y-m-d'),
                        'tooth_number' => '18',
                        'finding' => 'Dental Caries - Class I Restoration',
                        'fee' => 1500,
                        'discount_amount' => 0,
                        'paid_amount' => 0,
                    ],
                ],
            ]);
        $respLedgerVerified->assertStatus(200)
            ->assertJson(['success' => true]);

        // 9. Admin revokes credentials via POST /app/foundation/dentists/{userId}/revoke
        $respRevoke = $this->actingAs($admin)
            ->withSession($adminSession)
            ->postJson(route('app.foundation.dentists.revoke', ['userId' => $doctor->id]));

        $respRevoke->assertStatus(200)
            ->assertJson(['success' => true]);

        $this->assertSame('revoked', $profile->fresh()->verification_status);

        $this->assertDatabaseHas('security_audit_events', [
            'tenant_id' => $tenant->id,
            'actor_id' => $admin->id,
            'action' => 'dentist_credentials.revoked',
            'resource_id' => $profile->id,
        ]);

        // 10. Immediately upon revocation, DCC is blocked again with 403
        $respDccRevoked = $this->actingAs($doctor)
            ->withSession($doctorSession)
            ->get('/app/dcc');
        $respDccRevoked->assertStatus(403);

        // 11. Revoked doctor is blocked from completing clinical visit with 403
        $respCompleteRevoked = $this->actingAs($doctor)
            ->withSession($doctorSession)
            ->postJson(route('app.clinical.encounters.complete', ['visit' => $visit->id]), [
                'follow_up_decision' => 'none',
            ]);
        $respCompleteRevoked->assertStatus(403);
    }

    /**
     * TC-MOD02-03: All-in-One Mode (solo_practice) and Team-Based Reversion (INT-F03)
     */
    public function test_tc_mod02_03_all_in_one_mode_solo_practice_and_team_based_reversion(): void
    {
        $tenant = $this->createTenant('dentra_pro', SubscriptionState::ACTIVE, [
            'appointments', 'clinic_billing', 'emr', 'patients', 'queue', 'follow_up',
        ], 'solo_practice');
        $branch = $this->createBranch($tenant, 'Solo Clinic Main');

        $soloOwner = $this->createWorkforceUser($tenant, $branch, 'org_owner', 'admin');
        $this->assertFalse($soloOwner->isVerifiedDentist($tenant->id));

        $sessionData = [
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch->id,
        ];

        // 1. All-in-One Owner accesses admin, reception, and DCC workflows without a DentistProfile
        $this->actingAs($soloOwner)->withSession($sessionData)->get('/app/admin')->assertStatus(200);
        $this->actingAs($soloOwner)->withSession($sessionData)->get('/app/staff/dashboard')->assertStatus(200);
        $this->actingAs($soloOwner)->withSession($sessionData)->get('/app/dcc')->assertStatus(200);

        // 2. All-in-One Owner can prepare patient clinical drafts without synthetic PRC verification
        $patient = $this->createPatient($tenant, $branch);
        $visit = $this->createVisit($tenant, $branch, $patient, $soloOwner);

        // Can access clinical encounter workspace
        $this->actingAs($soloOwner)
            ->withSession($sessionData)
            ->get("/app/clinical/encounters/{$visit->id}")
            ->assertStatus(200);

        // Can prepare draft SOAP notes
        $this->actingAs($soloOwner)
            ->withSession($sessionData)
            ->postJson(route('app.clinical.encounters.save-notes', ['visit' => $visit->id]), [
                'subjective' => 'Solo practitioner examination notes.',
                'objective' => 'Clean teeth, mild calculus.',
                'assessment' => 'Routine scaling recommended.',
                'plan' => 'Oral prophylaxis.',
            ])
            ->assertStatus(200);

        // Cannot execute professional signing without verified PRC credentials
        $this->actingAs($soloOwner)
            ->withSession($sessionData)
            ->postJson(route('app.clinical.encounters.save-notes', ['visit' => $visit->id]), [
                'subjective' => 'Attempted signature.',
                'sign' => true,
            ])
            ->assertStatus(403);

        // Can prepare unsigned treatment ledger rows
        $this->actingAs($soloOwner)
            ->withSession($sessionData)
            ->postJson(route('app.clinical.ledger.save', ['visit' => $visit->id]), [
                'rows' => [
                    [
                        'ledger_date' => now()->format('Y-m-d'),
                        'tooth_number' => '11',
                        'finding' => 'Oral Prophylaxis',
                        'fee' => 1200,
                        'discount_amount' => 0,
                        'paid_amount' => 0,
                    ],
                ],
            ])
            ->assertStatus(200);

        $this->assertDatabaseHas('visit_treatment_ledgers', [
            'visit_id' => $visit->id,
            'finding' => 'Oral Prophylaxis',
            'signed_by_user_id' => null,
        ]);

        // Cannot complete & sign clinical visit without verified PRC credentials
        $this->actingAs($soloOwner)
            ->withSession($sessionData)
            ->postJson(route('app.clinical.encounters.complete', ['visit' => $visit->id]), [
                'follow_up_decision' => 'none',
            ])
            ->assertStatus(403);

        // When independently verified with PRC credentials, clinical signing/completion succeeds
        $verifier = $this->createWorkforceUser($tenant, $branch, 'admin', 'admin');
        $ownerProfile = DentistProfile::create([
            'tenant_id' => $tenant->id,
            'user_id' => $soloOwner->id,
            'license_number' => 'PRC-SOLO-8801',
            'verification_status' => 'unverified',
        ]);
        $ownerProfile->verify($verifier);

        $this->actingAs($soloOwner)
            ->withSession($sessionData)
            ->postJson(route('app.clinical.encounters.complete', ['visit' => $visit->id]), [
                'follow_up_decision' => 'none',
            ])
            ->assertStatus(200);

        $this->assertSame('completed', $visit->fresh()->status);
        $this->assertSame($soloOwner->id, (int) $visit->fresh()->treating_doctor_id);

        $this->assertDatabaseHas('security_audit_events', [
            'tenant_id' => $tenant->id,
            'actor_id' => $soloOwner->id,
            'action' => 'clinical_encounter.completed',
            'resource_id' => $visit->id,
        ]);

        // 3. When clinic switches back to team_based, an unverified administrator is blocked from DCC
        $tenant->update(['operations_mode' => 'team_based']);
        app(CapabilityResolver::class)->invalidateTenant($tenant->id);

        $pureAdmin = $this->createWorkforceUser($tenant, $branch, 'admin', 'admin');
        $pureAdminSession = [
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch->id,
        ];

        $respAdminDcc = $this->actingAs($pureAdmin)
            ->withSession($pureAdminSession)
            ->get('/app/dcc');
        $respAdminDcc->assertStatus(403);
    }

    /**
     * TC-MOD02-04: Subscription Plan Entitlements: Starter vs. Active Pro vs. Expired Pro (INT-F04)
     */
    public function test_tc_mod02_04_subscription_plan_entitlements_starter_active_pro_expired(): void
    {
        // 1. Starter Plan (clinic-starter): Billing and Packages return 403 PLAN_UPGRADE_REQUIRED
        $starterTenant = $this->createTenant('clinic-starter', SubscriptionState::ACTIVE, [
            'appointments', 'patients',
        ]);
        $starterBranch = $this->createBranch($starterTenant, 'Starter Branch');
        $starterOwner = $this->createWorkforceUser($starterTenant, $starterBranch, 'org_owner', 'admin');
        $starterSession = [
            'active_tenant_id' => $starterTenant->id,
            'active_branch_id' => $starterBranch->id,
        ];

        $starterBillingResp = $this->actingAs($starterOwner)
            ->withSession($starterSession)
            ->get('/app/billing');
        $starterBillingResp->assertStatus(403);

        $starterPackagesResp = $this->actingAs($starterOwner)
            ->withSession($starterSession)
            ->get('/app/billing/packages');
        $starterPackagesResp->assertStatus(403);

        // Starter Plan also hides & blocks Packages & Services, Reports, Clinic Data Exports, and solo-mode DCC
        $starterTenant->update(['operations_mode' => 'solo_practice']);
        $this->actingAs($starterOwner)->withSession($starterSession)->get('/app/admin/packages-services')->assertStatus(403);
        $this->actingAs($starterOwner)->withSession($starterSession)->get('/app/admin/reports')->assertStatus(403);
        $this->actingAs($starterOwner)->withSession($starterSession)->get('/app/admin/exports')->assertStatus(403);
        $this->actingAs($starterOwner)->withSession($starterSession)->get('/app/dcc')->assertStatus(403);

        $starterDash = $this->actingAs($starterOwner)->withSession($starterSession)->get('/app/admin');
        $starterDash->assertOk();
        $starterModules = $starterDash->viewData('page')['props']['effectiveAccess']['modules'];
        $this->assertFalse($starterModules['dcc']);
        $this->assertFalse($starterModules['reception']);
        $this->assertFalse($starterModules['billing']);
        $this->assertFalse($starterModules['packages']);
        $this->assertFalse($starterModules['package_management']);
        $this->assertFalse($starterModules['reports']);
        $this->assertFalse($starterModules['exports']);
        $this->assertTrue($starterModules['calendar']);
        $this->assertTrue($starterModules['patients']);
        $this->assertTrue($starterModules['follow_up']);

        // 2. Expired Pro Plan: Read-only mode allows reads & whitelisted routes, blocks writes with 403
        $expiredTenant = $this->createTenant('clinic-pro', SubscriptionState::EXPIRED, [
            'appointments', 'clinic_billing', 'emr', 'patients', 'queue', 'follow_up',
        ]);
        $expiredBranch = $this->createBranch($expiredTenant, 'Expired Branch');
        $expiredOwner = $this->createWorkforceUser($expiredTenant, $expiredBranch, 'org_owner', 'admin');
        $expiredSession = [
            'active_tenant_id' => $expiredTenant->id,
            'active_branch_id' => $expiredBranch->id,
        ];

        // Read routes succeed
        $this->actingAs($expiredOwner)->withSession($expiredSession)->get('/app/patients')->assertStatus(200);
        $this->actingAs($expiredOwner)->withSession($expiredSession)->get('/app/calendar')->assertStatus(200);

        // Whitelisted write (branch switch) is permitted even when expired
        $this->actingAs($expiredOwner)
            ->withSession($expiredSession)
            ->postJson(route('app.context.switch-branch'), ['branch_id' => $expiredBranch->id])
            ->assertStatus(200);

        // Operational write (e.g. creating patient) is blocked with 403 SUBSCRIPTION_EXPIRED_READ_ONLY
        $writeResp = $this->actingAs($expiredOwner)
            ->withSession($expiredSession)
            ->postJson('/app/patients', [
                'first_name' => 'Should',
                'last_name' => 'Block',
                'dob' => '1990-01-01',
                'gender' => 'male',
            ]);
        $writeResp->assertStatus(403)
            ->assertJson([
                'error' => 'SUBSCRIPTION_EXPIRED_READ_ONLY',
            ]);

        // 3. Active Pro Plan: Full operational access (Billing, Packages, Operational Writes)
        $proTenant = $this->createTenant('clinic-pro', SubscriptionState::ACTIVE, [
            'appointments', 'clinic_billing', 'emr', 'patients', 'queue', 'follow_up',
        ]);
        $proBranch = $this->createBranch($proTenant, 'Pro Branch');
        $proOwner = $this->createWorkforceUser($proTenant, $proBranch, 'org_owner', 'admin');
        $proSession = [
            'active_tenant_id' => $proTenant->id,
            'active_branch_id' => $proBranch->id,
        ];

        // Billing and Packages accessible
        $this->actingAs($proOwner)->withSession($proSession)->get('/app/billing')->assertStatus(200);
        $this->actingAs($proOwner)->withSession($proSession)->getJson('/app/billing/packages')->assertStatus(200);

        // Operational write succeeds
        $patientCreateResp = $this->actingAs($proOwner)
            ->withSession($proSession)
            ->postJson('/app/patients', [
                'first_name' => 'Carlos',
                'last_name' => 'Santos',
                'dob' => '1992-05-15',
                'gender' => 'male',
                'phone' => '+639171234567',
                'email' => 'carlos.santos.' . uniqid() . '@example.test',
            ]);
        // Patient registration redirects or returns JSON 200/201/302
        $this->assertTrue(in_array($patientCreateResp->status(), [200, 201, 302], true), 'Operational write must succeed on Active Pro');
    }

    /**
     * REM-MOD02-02: Verify dentist domain validation failures return structured HTTP 422 (never HTTP 500)
     */
    public function test_rem_mod02_02_verify_dentist_handles_missing_and_expired_license_with_422(): void
    {
        $tenant = $this->createTenant('clinic-pro', SubscriptionState::ACTIVE);
        $branch = $this->createBranch($tenant, 'Main Surgery');
        $owner = $this->createWorkforceUser($tenant, $branch, 'org_owner', 'admin');

        $noLicenseDoc = $this->createWorkforceUser($tenant, $branch, 'doctor', 'staff', false, $owner);
        DentistProfile::where('tenant_id', $tenant->id)
            ->where('user_id', $noLicenseDoc->id)
            ->update(['license_number' => null]);

        $expiredDoc = $this->createWorkforceUser($tenant, $branch, 'doctor', 'staff', false, $owner);
        DentistProfile::where('tenant_id', $tenant->id)
            ->where('user_id', $expiredDoc->id)
            ->update(['expires_at' => now()->subDay()]);

        $session = ['active_tenant_id' => $tenant->id, 'active_branch_id' => $branch->id];

        $this->actingAs($owner)
            ->withSession($session)
            ->postJson(route('app.foundation.dentists.verify', ['userId' => $noLicenseDoc->id]))
            ->assertStatus(422)
            ->assertJson([
                'success' => false,
                'error' => 'DENTIST_LICENSE_NUMBER_REQUIRED',
            ]);

        $this->actingAs($owner)
            ->withSession($session)
            ->postJson(route('app.foundation.dentists.verify', ['userId' => $expiredDoc->id]))
            ->assertStatus(422)
            ->assertJson([
                'success' => false,
                'error' => 'DENTIST_CREDENTIAL_EXPIRED',
            ]);
    }

    /**
     * REM-MOD02-05: Development login fixture transitions reset stale role presets & capability overrides
     */
    public function test_rem_mod02_05_dev_session_login_resets_stale_presets_across_role_transitions(): void
    {
        // Ensure test runs safely under local/testing guard
        $this->assertTrue(app()->environment(['local', 'testing']));

        // 1. Apply explicit doctor_only preset on dev staff user
        $this->post('/dev/session-login', [
            'role' => 'staff',
            'plan_code' => 'clinic-pro',
            'subscription_status' => 'active',
            'operations_mode' => 'team_based',
            'staff_category' => 'dentist',
            'operational_preset' => 'doctor_only',
            'capability_overrides' => ['queue.manage' => false, 'billing.write' => false],
        ])->assertRedirect();

        $staffUser = User::findByEmail('dev.staff@dentra.local');
        $this->assertNotNull($staffUser);
        $tenant = Tenant::where('slug', 'dentra-dev-clinic')->firstOrFail();
        $membership = TenantMembership::where('tenant_id', $tenant->id)->where('user_id', $staffUser->id)->firstOrFail();
        $this->assertSame('doctor_only', $membership->operational_preset);
        $this->assertFalse($membership->capability_overrides['queue.manage'] ?? true);

        // 2. Doctor session -> Staff session without preset clears stale doctor_only overrides
        $this->post('/dev/session-login', [
            'role' => 'doctor',
            'plan_code' => 'clinic-pro',
            'subscription_status' => 'active',
            'operations_mode' => 'team_based',
            'dentist_verification_status' => 'revoked',
        ])->assertRedirect();

        $this->post('/dev/session-login', [
            'role' => 'staff',
            'plan_code' => 'clinic-pro',
            'subscription_status' => 'active',
            'operations_mode' => 'team_based',
        ])->assertRedirect();

        $membership->refresh();
        $this->assertSame('staff', $membership->role);
        $this->assertSame('receptionist', $membership->staff_category);
        $this->assertNull($membership->operational_preset);
        $this->assertNull($membership->capability_overrides);
        $this->assertNull(DentistProfile::where('tenant_id', $tenant->id)->where('user_id', $staffUser->id)->first());

        // Reception & Billing accessible, DCC denied
        $this->get('/app/staff/dashboard')->assertStatus(200);
        $this->get('/app/dcc')->assertStatus(403);

        // 3. Re-login as Doctor without explicit status restores baseline verified standing
        $this->post('/dev/session-login', [
            'role' => 'doctor',
            'plan_code' => 'clinic-pro',
            'subscription_status' => 'active',
            'operations_mode' => 'team_based',
        ])->assertRedirect();
        $this->get('/app/dcc')->assertStatus(200);

        // 4. Admin session -> Staff session repeatedly stays deterministic
        $this->post('/dev/session-login', ['role' => 'admin'])->assertRedirect();
        $this->get('/app/admin/workforce')->assertStatus(200);

        $this->post('/dev/session-login', ['role' => 'staff'])->assertRedirect();
        $this->get('/app/staff/dashboard')->assertStatus(200);
        $this->get('/app/admin/workforce')->assertStatus(403);
    }
}
