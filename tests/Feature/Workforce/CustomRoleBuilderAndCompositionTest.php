<?php

namespace Tests\Feature\Workforce;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Navigation\Services\NavigationCapabilityModel;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Services\CapabilityResolverService;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\CustomRole;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientVisit;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use App\Models\WorkforceInvitation;
use DomainException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class CustomRoleBuilderAndCompositionTest extends TestCase
{
    use RefreshDatabase;

    private function createClinicFixture(string $suffix = 'A'): array
    {
        $tenant = Tenant::create([
            'name' => "Clinic {$suffix}",
            'slug' => "clinic-{$suffix}-".uniqid(),
            'xoftware_org_id' => 'org-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'default_clinical_chart' => 'split',
            'operations_mode' => 'team_based',
        ]);

        TenantSubscription::create([
            'tenant_id' => $tenant->id,
            'plan_code' => 'clinic-pro',
            'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addDays(25),
            'entitlements' => [
                'appointments',
                'patients',
                'emr',
                'clinic_billing',
                'queue',
                'reports',
                'data_export',
                'max_users' => 25,
                'max_doctors' => 10,
                'max_branches' => 5,
            ],
            'subscription_version' => 1,
        ]);

        $branch1 = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => "Branch {$suffix}-1",
            'slug' => "branch-{$suffix}-1-".uniqid(),
            'status' => 'active',
            'operations_mode' => 'inherited',
        ]);

        $branch2 = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => "Branch {$suffix}-2",
            'slug' => "branch-{$suffix}-2-".uniqid(),
            'status' => 'active',
            'operations_mode' => 'inherited',
        ]);

        $owner = User::create([
            'first_name' => 'Owner',
            'last_name' => $suffix,
            'email' => "owner-{$suffix}-".uniqid().'@clinic.test',
            'password' => bcrypt('secret123'),
            'role' => 'admin',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $owner->id,
            'role' => 'org_owner',
            'staff_category' => 'clinic_owner',
            'primary_branch_id' => $branch1->id,
            'status' => 'active',
        ]);

        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch1->id,
            'user_id' => $owner->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        return compact('tenant', 'branch1', 'branch2', 'owner');
    }

    private function createMember(Tenant $tenant, Branch $branch, string $role, ?string $staffCategory = null, ?string $preset = null): User
    {
        $user = User::create([
            'first_name' => ucfirst($role),
            'last_name' => 'User',
            'email' => "{$role}-".uniqid().'@clinic.test',
            'password' => bcrypt('secret123'),
            'role' => in_array($role, ['org_owner', 'admin', 'branch_admin'], true) ? 'admin' : $role,
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
            'role' => $role,
            'staff_category' => $staffCategory ?? match ($role) {
                'doctor' => 'dentist',
                'admin', 'branch_admin' => 'clinic_manager',
                default => 'receptionist',
            },
            'operational_preset' => $preset,
            'primary_branch_id' => $branch->id,
            'status' => 'active',
        ]);

        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $user->id,
            'role' => in_array($role, ['org_owner', 'admin', 'branch_admin'], true) ? 'branch_admin' : $role,
            'operational_preset' => $preset,
            'status' => 'active',
        ]);

        if ($role === 'doctor') {
            DentistProfile::create([
                'tenant_id' => $tenant->id,
                'user_id' => $user->id,
                'specialization' => 'General Dentistry',
                'primary_branch_id' => $branch->id,
            ]);
        }

        return $user;
    }

    private function bindContext(Tenant $tenant, User $user, ?Branch $branch = null, string $role = 'org_owner'): array
    {
        $tenantCtx = new TenantContext(
            tenantId: $tenant->id,
            tenantSlug: $tenant->slug,
            tenantName: $tenant->name,
            status: 'active',
            userId: $user->id,
            role: $role,
            tenant: $tenant,
        );
        TenantContext::set($tenantCtx);

        $branchCtx = null;
        if ($branch) {
            $branchCtx = new BranchContext(
                branchId: $branch->id,
                tenantId: $tenant->id,
                branchName: $branch->name,
                status: 'active',
                userId: $user->id,
                role: in_array($role, ['org_owner', 'admin', 'branch_admin'], true) ? 'branch_admin' : $role,
                isOrgAdminBypass: in_array($role, ['org_owner', 'admin'], true),
                branch: $branch,
            );
            BranchContext::set($branchCtx);
        } else {
            BranchContext::clear();
        }

        return [$tenantCtx, $branchCtx];
    }

    private function clinicSession(Tenant $tenant, Branch $branch): array
    {
        return [
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch->id,
        ];
    }

    public function test_custom_role_creation_edit_duplicate_archive_restore_and_owner_only_governance(): void
    {
        $fixture = $this->createClinicFixture('A');
        /** @var Tenant $tenant */
        $tenant = $fixture['tenant'];
        /** @var Branch $branch1 */
        $branch1 = $fixture['branch1'];
        /** @var User $owner */
        $owner = $fixture['owner'];

        $admin = $this->createMember($tenant, $branch1, 'admin', 'clinic_manager');
        $branchAdmin = $this->createMember($tenant, $branch1, 'branch_admin', 'clinic_manager');
        $receptionist = $this->createMember($tenant, $branch1, 'staff', 'receptionist');

        // Non-owners cannot create custom roles
        foreach ([$admin, $branchAdmin, $receptionist] as $nonOwner) {
            $this->actingAs($nonOwner)
                ->withSession($this->clinicSession($tenant, $branch1))
                ->postJson('/app/foundation/custom-roles', [
                    'name' => 'Unauthorized Role',
                    'permissions' => ['reports.view'],
                ])
                ->assertStatus(403);
        }

        // Owner creates custom role
        $createResp = $this->actingAs($owner)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->postJson('/app/foundation/custom-roles', [
                'name' => 'Head Receptionist',
                'description' => 'Senior front desk coordinator',
                'permissions' => ['queue.manage', 'reports.view', 'services.manage'],
            ]);

        $createResp->assertStatus(201);
        $roleId = (int) $createResp->json('custom_role.id');
        $this->assertDatabaseHas('custom_roles', [
            'id' => $roleId,
            'tenant_id' => $tenant->id,
            'name' => 'Head Receptionist',
            'status' => 'active',
        ]);

        // Duplicate name in same tenant rejected
        $this->actingAs($owner)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->postJson('/app/foundation/custom-roles', [
                'name' => 'head receptionist',
                'permissions' => ['reports.view'],
            ])
            ->assertStatus(422);

        // Owner edits role permissions
        $this->actingAs($owner)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->patchJson("/app/foundation/custom-roles/{$roleId}", [
                'name' => 'Head Receptionist',
                'permissions' => ['queue.manage', 'reports.view', 'services.manage', 'reminders.manage'],
            ])
            ->assertOk();

        // Owner duplicates role
        $dupResp = $this->actingAs($owner)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->postJson("/app/foundation/custom-roles/{$roleId}/duplicate");
        $dupResp->assertStatus(201);
        $this->assertSame('Head Receptionist Copy', $dupResp->json('custom_role.name'));

        // Assign to receptionist & verify live capability gain
        $this->actingAs($owner)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->patchJson("/app/foundation/members/{$receptionist->id}", [
                'custom_role_id' => $roleId,
            ])
            ->assertOk();

        $resolver = app(CapabilityResolver::class);
        $resolver->clearCache();
        [$tCtx, $bCtx] = $this->bindContext($tenant, $receptionist, $branch1, 'staff');
        $this->assertTrue($resolver->can($receptionist, 'services.manage', $tCtx, $bCtx));

        // Archive removes custom role permissions immediately from assigned member
        $this->actingAs($owner)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->postJson("/app/foundation/custom-roles/{$roleId}/archive")
            ->assertOk();

        $resolver->clearCache();
        [$tCtx, $bCtx] = $this->bindContext($tenant, $receptionist, $branch1, 'staff');
        $this->assertFalse($resolver->can($receptionist, 'services.manage', $tCtx, $bCtx));

        // Archived role cannot be assigned
        $this->actingAs($owner)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->patchJson("/app/foundation/members/{$receptionist->id}", [
                'custom_role_id' => $roleId,
            ])
            ->assertStatus(422);

        // Restore re-enables permissions
        $this->actingAs($owner)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->postJson("/app/foundation/custom-roles/{$roleId}/restore")
            ->assertOk();

        $resolver->clearCache();
        [$tCtx, $bCtx] = $this->bindContext($tenant, $receptionist, $branch1, 'staff');
        $this->assertTrue($resolver->can($receptionist, 'services.manage', $tCtx, $bCtx));

        // Verify security audit trail events were recorded
        foreach ([
            'custom_role.created',
            'custom_role.updated',
            'custom_role.duplicated',
            'custom_role.archived',
            'custom_role.restored',
            'workforce.custom_role.assigned',
        ] as $action) {
            $this->assertTrue(
                SecurityAuditEvent::where('tenant_id', $tenant->id)->where('action', $action)->exists(),
                "Expected SecurityAuditEvent {$action} to be logged"
            );
        }
    }

    public function test_assistant_custom_role_unlocks_clinical_prep_without_signing_or_doctor_booking(): void
    {
        $fixture = $this->createClinicFixture('Clin');
        /** @var Tenant $tenant */
        $tenant = $fixture['tenant'];
        /** @var Branch $branch1 */
        $branch1 = $fixture['branch1'];
        /** @var User $owner */
        $owner = $fixture['owner'];

        $assistant = $this->createMember($tenant, $branch1, 'staff', 'dental_assistant');
        $plainStaff = $this->createMember($tenant, $branch1, 'staff', 'receptionist');
        $unverifiedDoc = $this->createMember($tenant, $branch1, 'doctor', 'dentist', 'doctor_only');

        $patient = Patient::create([
            'tenant_id' => $tenant->id,
            'chart_number' => 'PT-CUSTOM-'.uniqid(),
            'first_name' => 'Ana',
            'last_name' => 'Santos',
            'dob' => '1994-05-10',
            'gender' => 'female',
            'status' => 'active',
        ]);
        PatientBranchAssignment::create([
            'tenant_id' => $tenant->id,
            'patient_id' => $patient->id,
            'branch_id' => $branch1->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);

        $visit = PatientVisit::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch1->id,
            'patient_id' => $patient->id,
            'doctor_id' => $unverifiedDoc->id,
            'treating_doctor_id' => $unverifiedDoc->id,
            'visit_type' => 'consultation',
            'chief_complaint' => 'Toothache',
            'status' => 'open',
            'started_at' => now(),
        ]);

        // Plain staff with raw capability_overrides STILL cannot access clinical prep
        TenantMembership::where('tenant_id', $tenant->id)
            ->where('user_id', $plainStaff->id)
            ->update(['capability_overrides' => ['clinical_records.write' => true, 'visits.open' => true]]);

        $resolver = app(CapabilityResolver::class);
        $resolver->clearCache();
        [$sCtx, $sBCtx] = $this->bindContext($tenant, $plainStaff, $branch1, 'staff');
        $this->assertFalse($resolver->can($plainStaff, 'clinical_records.write', $sCtx, $sBCtx));
        $this->assertFalse($resolver->can($plainStaff, 'visits.open', $sCtx, $sBCtx));

        // Create Custom Role with non-signing Clinical Workflow Preparation permissions
        $roleResp = $this->actingAs($owner)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->postJson('/app/foundation/custom-roles', [
                'name' => 'Senior Dental Assistant',
                'permissions' => [
                    'visits.open',
                    'clinical_records.read',
                    'clinical_records.write',
                    'clinical_notes.write',
                    'odontogram.read',
                    'odontogram.write',
                    'xrays.view',
                    'xrays.upload',
                    'treatment_plans.create',
                ],
            ]);
        $roleResp->assertStatus(201);
        $assistantRoleId = (int) $roleResp->json('custom_role.id');

        $this->actingAs($owner)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->patchJson("/app/foundation/members/{$assistant->id}", [
                'custom_role_id' => $assistantRoleId,
            ])
            ->assertOk();

        // Assistant has non-signing clinical prep capabilities, NEVER signing/completing/doctor scheduling
        $resolver->clearCache();
        [$aCtx, $aBCtx] = $this->bindContext($tenant, $assistant, $branch1, 'staff');
        $this->assertTrue($resolver->can($assistant, 'clinical_records.write', $aCtx, $aBCtx, $patient));
        $this->assertTrue($resolver->can($assistant, 'odontogram.write', $aCtx, $aBCtx, $patient));
        $this->assertFalse($resolver->can($assistant, 'clinical_records.sign', $aCtx, $aBCtx, $patient));
        $this->assertFalse($resolver->can($assistant, 'treatment_plans.approve', $aCtx, $aBCtx, $patient));
        $this->assertFalse($resolver->can($assistant, 'visits.complete', $aCtx, $aBCtx, $patient));
        $this->assertFalse(DentistProfile::canOperateClinicalWorkflow($tenant->id, $assistant->id, $branch1->id, false));
        $this->assertTrue(DentistProfile::canOperateClinicalWorkflow($tenant->id, $assistant->id, $branch1->id, true));

        // Navigation exposes DCC for this custom-role assistant, not for plain staff
        $navModel = app(NavigationCapabilityModel::class);
        $assistantNav = $navModel->buildNavigation($assistant, $aCtx, $aBCtx);
        $plainStaffNav = $navModel->buildNavigation($plainStaff, $sCtx, $sBCtx);
        $this->assertTrue($assistantNav['effective_access']['modules']['dcc'] ?? false);
        $this->assertFalse($plainStaffNav['effective_access']['modules']['dcc'] ?? true);

        // Assistant can access DCC, clinical workspace show, odontogram, and clinical attachments for prep
        Storage::fake('local');
        $this->actingAs($assistant)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->get('/app/dcc')
            ->assertOk();
        $this->actingAs($assistant)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->get("/app/clinical/encounters/{$visit->id}")
            ->assertOk();
        $this->actingAs($assistant)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->postJson("/app/clinical/encounters/{$visit->id}/odontogram/conditions", [
                'tooth_numbers' => [11],
                'condition' => 'caries',
            ])
            ->assertOk();
        $this->actingAs($assistant)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->postJson("/app/clinical/encounters/{$visit->id}/attachments", [
                'file' => UploadedFile::fake()->create('xray.jpg', 20, 'image/jpeg'),
                'attachment_type' => 'xray',
            ])
            ->assertCreated();

        // Plain staff without custom role is denied across those clinical prep endpoints
        $this->actingAs($plainStaff)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->get('/app/dcc')
            ->assertStatus(403);
        $this->actingAs($plainStaff)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->postJson("/app/clinical/encounters/{$visit->id}/odontogram/conditions", [
                'tooth_numbers' => [11],
                'condition' => 'caries',
            ])
            ->assertStatus(403);

        // Assistant can create unsigned treatment ledger row, blocked on signing & visit complete
        $ledgerResp = $this->actingAs($assistant)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->postJson("/app/clinical/encounters/{$visit->id}/ledger", [
                'rows' => [
                    [
                        'ledger_date' => now()->toDateString(),
                        'finding' => 'Oral Prophylaxis Prep',
                        'fee' => 1200,
                        'status' => 'planned',
                        'doctor_id' => $unverifiedDoc->id,
                    ],
                ],
            ]);
        $ledgerResp->assertOk();
        $row = VisitTreatmentLedger::withoutGlobalScopes()->where('visit_id', $visit->id)->first();
        $this->assertNotNull($row);
        $this->assertNull($row->signed_by_user_id);

        // Attempt to complete visit as assistant fails 403
        $this->actingAs($assistant)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->postJson("/app/clinical/encounters/{$visit->id}/complete", ['clinical_summary' => 'Attempt'])
            ->assertStatus(403);

        // Attempt to sign amendment as assistant fails 403
        $this->actingAs($assistant)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->postJson("/app/clinical/encounters/{$visit->id}/amendments", ['amendment_text' => 'Unauthorized sign'])
            ->assertStatus(403);

        // Unverified doctor with custom operational role STILL cannot sign or complete visits
        $opRoleResp = $this->actingAs($owner)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->postJson('/app/foundation/custom-roles', [
                'name' => 'Operational Helper Doc',
                'permissions' => ['queue.manage', 'reports.view', 'clinical_records.read'],
            ]);
        $opRoleId = (int) $opRoleResp->json('custom_role.id');
        $this->actingAs($owner)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->patchJson("/app/foundation/members/{$unverifiedDoc->id}", [
                'custom_role_id' => $opRoleId,
            ])
            ->assertOk();

        $resolver->clearCache();
        [$dCtx, $dBCtx] = $this->bindContext($tenant, $unverifiedDoc, $branch1, 'doctor');
        $this->assertTrue($resolver->can($unverifiedDoc, 'queue.manage', $dCtx, $dBCtx));
        $this->assertFalse($resolver->can($unverifiedDoc, 'clinical_records.sign', $dCtx, $dBCtx));
        $this->actingAs($unverifiedDoc)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->postJson("/app/clinical/encounters/{$visit->id}/complete", ['clinical_summary' => 'Unverified sign attempt'])
            ->assertStatus(403);
    }

    public function test_owner_named_role_and_direct_protected_permission_injection_remain_blocked(): void
    {
        $fixture = $this->createClinicFixture('Sec');
        /** @var Tenant $tenant */
        $tenant = $fixture['tenant'];
        /** @var Branch $branch1 */
        $branch1 = $fixture['branch1'];
        /** @var User $owner */
        $owner = $fixture['owner'];

        $staff = $this->createMember($tenant, $branch1, 'staff', 'administrative_staff');

        // 1. Protected capabilities rejected by API validation (including governance patient lifecycle archive/restore)
        foreach ([
            'clinical_records.sign',
            'treatment_plans.approve',
            'visits.complete',
            'can_prescribe',
            'users.manage',
            'branches.manage',
            'settings.manage',
            'data.export',
            'billing.void_invoice',
            'patients.link_user',
            'patients.archive',
            'patients.restore',
            'portal_delegations.grant',
        ] as $protectedKey) {
            $this->actingAs($owner)
                ->withSession($this->clinicSession($tenant, $branch1))
                ->postJson('/app/foundation/custom-roles', [
                    'name' => 'Forbidden Test '.uniqid(),
                    'permissions' => ['reports.view', $protectedKey],
                ])
                ->assertStatus(422);
        }

        // 2. Model invariant blocks ORM injection
        try {
            CustomRole::create([
                'tenant_id' => $tenant->id,
                'name' => 'ORM Forged',
                'slug' => 'orm-forged',
                'permissions' => ['clinical_records.sign'],
                'status' => CustomRole::STATUS_ACTIVE,
            ]);
            $this->fail('Expected DomainException on protected capability save.');
        } catch (DomainException $e) {
            $this->assertStringContainsString('PROTECTED_OR_INVALID_CAPABILITY', $e->getMessage());
        }

        // 3. Cosmetic "Owner" custom role grants zero governance or signing even if all delegable perms checked
        $fakeOwnerResp = $this->actingAs($owner)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->postJson('/app/foundation/custom-roles', [
                'name' => 'Owner',
                'permissions' => CapabilityResolverService::CUSTOM_ROLE_DELEGABLE_CAPABILITIES,
            ]);
        $fakeOwnerResp->assertStatus(201);
        $fakeOwnerId = (int) $fakeOwnerResp->json('custom_role.id');

        // Also force-inject protected keys directly via DB to test resolver defense-in-depth
        DB::table('custom_roles')->where('id', $fakeOwnerId)->update([
            'permissions' => json_encode([
                'reports.view',
                'branches.manage',
                'users.manage',
                'settings.manage',
                'data.export',
                'billing.void_invoice',
                'patients.archive',
                'patients.restore',
                'clinical_records.sign',
                'visits.complete',
            ]),
        ]);

        TenantMembership::where('tenant_id', $tenant->id)
            ->where('user_id', $staff->id)
            ->update(['custom_role_id' => $fakeOwnerId]);

        $resolver = app(CapabilityResolver::class);
        $resolver->clearCache();
        [$ctx, $bCtx] = $this->bindContext($tenant, $staff, $branch1, 'staff');

        $this->assertTrue($resolver->can($staff, 'reports.view', $ctx, $bCtx));
        foreach ([
            'branches.manage',
            'users.manage',
            'settings.manage',
            'data.export',
            'billing.void_invoice',
            'patients.archive',
            'patients.restore',
            'clinical_records.sign',
            'treatment_plans.approve',
            'visits.complete',
        ] as $deniedCap) {
            $this->assertFalse($resolver->can($staff, $deniedCap, $ctx, $bCtx), "Staff must never hold {$deniedCap}");
        }
    }

    public function test_individual_overrides_composition_persistence_and_invitations(): void
    {
        Notification::fake();

        $fixture = $this->createClinicFixture('Comp');
        /** @var Tenant $tenant */
        $tenant = $fixture['tenant'];
        /** @var Branch $branch1 */
        $branch1 = $fixture['branch1'];
        /** @var Branch $branch2 */
        $branch2 = $fixture['branch2'];
        /** @var User $owner */
        $owner = $fixture['owner'];

        $staff = $this->createMember($tenant, $branch1, 'staff', 'receptionist');

        $roleA = CustomRole::create([
            'tenant_id' => $tenant->id,
            'name' => 'Billing & Reports',
            'slug' => 'billing-reports',
            'permissions' => ['reports.view', 'services.manage', 'billing.write'],
            'status' => CustomRole::STATUS_ACTIVE,
        ]);
        $roleB = CustomRole::create([
            'tenant_id' => $tenant->id,
            'name' => 'Clinic Coordinator',
            'slug' => 'clinic-coordinator',
            'permissions' => ['reports.view', 'queue.manage'],
            'status' => CustomRole::STATUS_ACTIVE,
        ]);

        // Assign Role A + individual restriction on reports.view + individual addition on reminders.manage
        $this->actingAs($owner)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->patchJson("/app/foundation/members/{$staff->id}", [
                'custom_role_id' => $roleA->id,
                'capability_overrides' => [
                    'reports.view' => false,
                    'reminders.manage' => true,
                    'patients.archive' => true, // Blocked/stripped because patient archive is governance-only
                ],
            ])
            ->assertOk();

        $resolver = app(CapabilityResolver::class);
        $resolver->clearCache();
        [$ctx, $bCtx] = $this->bindContext($tenant, $staff, $branch1, 'staff');
        $this->assertTrue($resolver->can($staff, 'services.manage', $ctx, $bCtx));
        $this->assertTrue($resolver->can($staff, 'reminders.manage', $ctx, $bCtx));
        $this->assertFalse($resolver->can($staff, 'patients.archive', $ctx, $bCtx));
        $this->assertFalse($resolver->can($staff, 'reports.view', $ctx, $bCtx)); // Individual restriction wins

        // Switch Base Role, Custom Role -> Role B, Branch assignment, Clinic Mode, Suspend & Restore WITHOUT resending overrides
        $this->actingAs($owner)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->patchJson("/app/foundation/members/{$staff->id}", [
                'role' => 'doctor',
                'custom_role_id' => $roleB->id,
                'branch_ids' => [$branch1->id, $branch2->id],
            ])
            ->assertOk();

        $tenant->update(['operations_mode' => 'solo_practice']);

        $this->actingAs($owner)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->postJson("/app/foundation/members/{$staff->id}/suspend", ['reason' => 'Leave'])
            ->assertOk();

        $this->actingAs($owner)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->postJson("/app/foundation/members/{$staff->id}/restore")
            ->assertOk();

        $membership = TenantMembership::where('tenant_id', $tenant->id)->where('user_id', $staff->id)->first();
        $this->assertSame($roleB->id, (int) $membership->custom_role_id);
        $this->assertSame(['reports.view' => false, 'reminders.manage' => true], $membership->capability_overrides);

        $resolver->clearCache();
        [$ctx2, $bCtx2] = $this->bindContext($tenant, $staff, $branch2, 'doctor');
        $this->assertTrue($resolver->can($staff, 'queue.manage', $ctx2, $bCtx2));
        $this->assertTrue($resolver->can($staff, 'reminders.manage', $ctx2, $bCtx2));
        $this->assertFalse($resolver->can($staff, 'reports.view', $ctx2, $bCtx2)); // Still restricted!

        // Invitation preserves custom_role_id & capability_overrides across accept
        $email = 'invited.custom@clinic.test';
        $invResp = $this->actingAs($owner)
            ->withSession($this->clinicSession($tenant, $branch1))
            ->postJson('/app/foundation/invitations', [
                'email' => $email,
                'first_name' => 'Lara',
                'last_name' => 'Cruz',
                'role' => 'staff',
                'staff_category' => 'receptionist',
                'custom_role_id' => $roleA->id,
                'branch_ids' => [$branch1->id],
                'capability_overrides' => ['reports.view' => false],
            ]);
        $invResp->assertStatus(201);

        $invitation = WorkforceInvitation::where('tenant_id', $tenant->id)->orderByDesc('id')->first();
        $this->assertSame($roleA->id, (int) $invitation->custom_role_id);

        $rawToken = bin2hex(random_bytes(16));
        $invitation->update(['token_hash' => hash('sha256', $rawToken)]);

        $this->post('/invitations/workforce/setup', [
            'token' => $rawToken,
            'first_name' => 'Lara',
            'last_name' => 'Cruz',
            'password' => 'StrongPassword123!',
            'password_confirmation' => 'StrongPassword123!',
        ])->assertRedirect();

        $invitedUser = User::findByEmail($email);
        $this->assertNotNull($invitedUser);
        $invitedMembership = TenantMembership::where('tenant_id', $tenant->id)->where('user_id', $invitedUser->id)->first();
        $this->assertSame($roleA->id, (int) $invitedMembership->custom_role_id);
        $this->assertSame(['reports.view' => false], $invitedMembership->capability_overrides);
    }

    public function test_tenant_isolation_branch_delegation_ceiling_and_self_escalation_guards(): void
    {
        $clinicA = $this->createClinicFixture('IsoA');
        $clinicB = $this->createClinicFixture('IsoB');

        /** @var Tenant $tenantA */
        $tenantA = $clinicA['tenant'];
        /** @var Branch $branchA1 */
        $branchA1 = $clinicA['branch1'];
        /** @var Branch $branchA2 */
        $branchA2 = $clinicA['branch2'];
        /** @var User $ownerA */
        $ownerA = $clinicA['owner'];

        /** @var Tenant $tenantB */
        $tenantB = $clinicB['tenant'];
        /** @var Branch $branchB1 */
        $branchB1 = $clinicB['branch1'];

        $roleB = CustomRole::create([
            'tenant_id' => $tenantB->id,
            'name' => 'Clinic B Role',
            'slug' => 'clinic-b-role',
            'permissions' => ['reports.view'],
            'status' => CustomRole::STATUS_ACTIVE,
        ]);

        // Cross-tenant role mutation & assignment blocked
        $this->actingAs($ownerA)
            ->withSession($this->clinicSession($tenantA, $branchA1))
            ->patchJson("/app/foundation/custom-roles/{$roleB->id}", ['name' => 'Hijack'])
            ->assertStatus(404);

        $staffA = $this->createMember($tenantA, $branchA1, 'staff', 'receptionist');
        $this->actingAs($ownerA)
            ->withSession($this->clinicSession($tenantA, $branchA1))
            ->patchJson("/app/foundation/members/{$staffA->id}", ['custom_role_id' => $roleB->id])
            ->assertStatus(422);

        // Self-escalation blocked even for owner assigning a custom role to self
        $roleA = CustomRole::create([
            'tenant_id' => $tenantA->id,
            'name' => 'Clinical Prep Role',
            'slug' => 'clinical-prep-role',
            'permissions' => ['clinical_records.write', 'reports.view'],
            'status' => CustomRole::STATUS_ACTIVE,
        ]);
        $this->actingAs($ownerA)
            ->withSession($this->clinicSession($tenantA, $branchA1))
            ->patchJson("/app/foundation/members/{$ownerA->id}", ['custom_role_id' => $roleA->id])
            ->assertStatus(403);

        // Delegation ceiling: branch_admin without clinical_records.write cannot assign clinical_prep custom role or a perm they don't hold
        $branchAdminA = $this->createMember($tenantA, $branchA1, 'branch_admin', 'clinic_manager');
        $this->actingAs($branchAdminA)
            ->withSession($this->clinicSession($tenantA, $branchA1))
            ->patchJson("/app/foundation/members/{$staffA->id}", ['custom_role_id' => $roleA->id])
            ->assertStatus(403);

        // Branch isolation: branch_admin in Branch 1 cannot modify staff only assigned to Branch 2
        $staffBranch2 = $this->createMember($tenantA, $branchA2, 'staff', 'receptionist');
        $opsRoleA = CustomRole::create([
            'tenant_id' => $tenantA->id,
            'name' => 'Queue Only',
            'slug' => 'queue-only',
            'permissions' => ['queue.manage'],
            'status' => CustomRole::STATUS_ACTIVE,
        ]);
        $this->actingAs($branchAdminA)
            ->withSession($this->clinicSession($tenantA, $branchA1))
            ->patchJson("/app/foundation/members/{$staffBranch2->id}", ['custom_role_id' => $opsRoleA->id])
            ->assertStatus(403);
    }
}
