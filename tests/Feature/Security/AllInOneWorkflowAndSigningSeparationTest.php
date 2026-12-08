<?php

namespace Tests\Feature\Security;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Navigation\Services\NavigationCapabilityModel;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalNote;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use DomainException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class AllInOneWorkflowAndSigningSeparationTest extends TestCase
{
    use RefreshDatabase;

    private function createTenantWithBranch(string $operationsMode = 'team_based'): array
    {
        $tenant = Tenant::create([
            'name' => 'Clinic '.uniqid(),
            'slug' => 'clinic-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'operations_mode' => $operationsMode,
            'xoftware_org_id' => 'org-'.uniqid(),
        ]);

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Main Branch',
            'slug' => 'main-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'operations_mode' => 'inherited',
        ]);

        TenantSubscription::create([
            'tenant_id' => $tenant->id,
            'status' => SubscriptionState::ACTIVE,
            'plan_code' => 'dentra_pro',
            'subscription_version' => 1,
            'effective_from' => now()->subDay(),
            'expires_at' => now()->addDays(30),
            'entitlements' => ['appointments', 'clinic_billing', 'emr', 'patients', 'queue', 'follow_up'],
            'last_synced_at' => now(),
        ]);

        return [$tenant, $branch];
    }

    private function createMember(
        Tenant $tenant,
        Branch $branch,
        string $role,
        ?string $operationalPreset = null,
        ?string $verificationState = null,
        ?User $verifier = null,
        bool $canPrescribe = false,
        string $licenseNumber = 'PRC-31001'
    ): User {
        $user = User::create([
            'first_name' => ucfirst($role),
            'last_name' => 'User'.random_int(10, 99),
            'email' => strtolower($role).'.'.uniqid().'@dentra.test',
            'password' => 'Password123!',
            'role' => $role === 'doctor' ? 'doctor' : 'admin',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
            'role' => $role,
            'staff_category' => $role === 'doctor' ? 'dentist' : 'clinic_owner',
            'operational_preset' => $operationalPreset,
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $user->id,
            'role' => in_array($role, ['org_owner', 'admin', 'branch_admin'], true) ? 'branch_admin' : $role,
            'operational_preset' => $operationalPreset,
            'status' => 'active',
        ]);

        if ($verificationState !== null) {
            $ownerMembershipForScope = TenantMembership::withoutGlobalScopes()
                ->where('tenant_id', $tenant->id)
                ->where('user_id', $verifier?->id ?? $user->id)
                ->firstOrFail();
            TenantContext::set(TenantContext::fromMembership($tenant, $verifier ?? $user, $ownerMembershipForScope));

            $profile = DentistProfile::create([
                'tenant_id' => $tenant->id,
                'user_id' => $user->id,
                'license_number' => $licenseNumber,
                'specialization' => 'General Dentistry',
                'primary_branch_id' => $branch->id,
                'verification_status' => DentistProfile::STATUS_UNVERIFIED,
                'can_prescribe' => false,
                'can_supervise' => false,
                'queue_status' => 'available',
            ]);

            if ($verificationState === 'verified' && $verifier !== null) {
                $profile->verify($verifier);
                if ($canPrescribe) {
                    $profile->update(['can_prescribe' => true]);
                }
            } elseif ($verificationState === 'expired' && $verifier !== null) {
                $profile->verify($verifier, now()->addDay());
                DB::table('dentist_profiles')
                    ->where('id', $profile->id)
                    ->update(['expires_at' => now()->subDay()]);
                app(CapabilityResolver::class)->invalidateUser($user->id);
            } elseif ($verificationState === 'revoked' && $verifier !== null) {
                $profile->verify($verifier);
                $profile->revoke($verifier, 'Test revocation');
            } elseif ($verificationState === 'suspended' && $verifier !== null) {
                $profile->verify($verifier);
                $profile->suspend($verifier);
            }
        }

        return $user;
    }

    private function createPatientAndVisit(Tenant $tenant, Branch $branch, User $treatingDoctor): array
    {
        $patient = Patient::create([
            'tenant_id' => $tenant->id,
            'chart_number' => 'PT-'.uniqid(),
            'first_name' => 'Ana',
            'last_name' => 'Reyes',
            'gender' => 'female',
            'status' => 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'patient_id' => $patient->id,
            'is_primary' => true,
            'assigned_at' => now(),
        ]);

        $visit = PatientVisit::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'patient_id' => $patient->id,
            'doctor_id' => $treatingDoctor->id,
            'treating_doctor_id' => $treatingDoctor->id,
            'status' => 'open',
            'started_at' => now(),
        ]);

        TenantContext::clear();

        return [$patient, $visit];
    }

    public function test_owner_only_all_in_one_in_team_based_mode_can_prepare_clinical_workflows_without_signing_or_prescribing(): void
    {
        Storage::fake('local');

        [$tenant, $branch] = $this->createTenantWithBranch('team_based');
        $ownerAllInOne = $this->createMember($tenant, $branch, 'org_owner', 'all_in_one');
        [$patient, $visit] = $this->createPatientAndVisit($tenant, $branch, $ownerAllInOne);

        $session = [
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch->id,
        ];

        $this->assertFalse($ownerAllInOne->isVerifiedDentist($tenant->id));

        $tenantCtx = TenantContext::fromMembership($tenant, $ownerAllInOne, $ownerAllInOne->getActiveTenantMembership($tenant->id));
        $branchCtx = BranchContext::fromMembership($branch, $ownerAllInOne, $ownerAllInOne->getActiveBranchMembership($tenant->id, $branch->id));
        $caps = app(CapabilityResolver::class)->resolveCapabilities($ownerAllInOne, $tenantCtx, $branchCtx);

        // Governance + workflow preparation present; professional signing withheld
        $this->assertTrue($caps['users.manage']);
        $this->assertTrue($caps['branches.manage']);
        $this->assertTrue($caps['clinical_records.read']);
        $this->assertTrue($caps['clinical_records.write']);
        $this->assertTrue($caps['odontogram.write']);
        $this->assertTrue($caps['visits.open']);
        $this->assertFalse($caps['clinical_records.sign']);
        $this->assertFalse($caps['visits.complete']);

        $effective = app(NavigationCapabilityModel::class)->buildEffectiveAccess($ownerAllInOne, $tenantCtx, $branchCtx, $caps);
        $this->assertTrue($effective['modules']['dcc']);
        $this->assertTrue($effective['modules']['reception']);
        $this->assertTrue($effective['modules']['admin']);
        $this->assertTrue($effective['actions']['clinical_write']);
        $this->assertFalse($effective['actions']['clinical_sign']);
        $this->assertFalse($effective['is_verified_dentist']);

        // Operational routes: Admin + Reception + DCC + Workspace + Booking + Queue Call Next all work
        $this->actingAs($ownerAllInOne)->withSession($session)->get('/app/admin')->assertOk();
        $this->actingAs($ownerAllInOne)->withSession($session)->get('/app/staff/dashboard')->assertOk();
        $this->actingAs($ownerAllInOne)->withSession($session)->get('/app/dcc')->assertOk();

        $ws = $this->actingAs($ownerAllInOne)
            ->withSession($session)
            ->get("/app/clinical/encounters/{$visit->id}");
        $ws->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('encounter.treating_doctor.is_verified', false)
                ->where('encounter.treating_doctor.can_prescribe', false)
                ->where('encounter.treating_doctor.license_number', null)
                ->where('effectiveAccess.actions.clinical_write', true)
                ->where('effectiveAccess.actions.clinical_sign', false)
            );

        // Clinical workflow preparation works (SOAP draft, odontogram, unsigned ledger, attachment)
        $this->actingAs($ownerAllInOne)
            ->withSession($session)
            ->postJson("/app/clinical/encounters/{$visit->id}/notes", [
                'subjective' => 'Prepared patient history and exam notes.',
                'sign' => false,
            ])
            ->assertOk();

        $this->actingAs($ownerAllInOne)
            ->withSession($session)
            ->postJson("/app/clinical/encounters/{$visit->id}/odontogram/conditions", [
                'tooth_numbers' => [11],
                'condition' => 'caries',
            ])
            ->assertOk();

        $this->actingAs($ownerAllInOne)
            ->withSession($session)
            ->postJson("/app/clinical/encounters/{$visit->id}/ledger", [
                'rows' => [
                    [
                        'ledger_date' => now('Asia/Manila')->toDateString(),
                        'tooth_number' => '11',
                        'finding' => 'Composite Filling Prep',
                        'fee' => 1500,
                        'discount_amount' => 0,
                        'paid_amount' => 0,
                    ],
                ],
            ])
            ->assertOk();

        $ledgerRows = VisitTreatmentLedger::withoutGlobalScopes()->where('visit_id', $visit->id)->get();
        $this->assertGreaterThanOrEqual(1, $ledgerRows->count());
        foreach ($ledgerRows as $ledgerRow) {
            $this->assertNull($ledgerRow->signed_by_user_id, 'Unverified workflow preparer must leave signed_by_user_id null.');
        }

        $this->actingAs($ownerAllInOne)
            ->withSession($session)
            ->postJson("/app/clinical/encounters/{$visit->id}/attachments", [
                'file' => UploadedFile::fake()->create('bitewing.jpg', 20, 'image/jpeg'),
                'attachment_type' => 'xray',
            ])
            ->assertCreated();

        // Queue call-next and start-visit work operationally
        $ticket = QueueTicket::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'patient_id' => $patient->id,
            'dentist_user_id' => $ownerAllInOne->id,
            'queue_number' => 1,
            'queue_code' => 'A-001',
            'queue_date' => now('Asia/Manila')->toDateString(),
            'status' => 'waiting',
            'queue_type' => 'open_time',
            'checked_in_by_user_id' => $ownerAllInOne->id,
            'check_in_time' => now(),
            'revision' => 1,
        ]);
        $this->actingAs($ownerAllInOne)->withSession($session)->postJson("/app/queue/tickets/{$ticket->id}/call")->assertOk();

        // Professional signing, amendments, and encounter completion MUST FAIL with 403
        $this->actingAs($ownerAllInOne)
            ->withSession($session)
            ->postJson("/app/clinical/encounters/{$visit->id}/notes", [
                'subjective' => 'Attempt signature without PRC.',
                'sign' => true,
            ])
            ->assertStatus(403);

        $this->actingAs($ownerAllInOne)
            ->withSession($session)
            ->postJson("/app/clinical/encounters/{$visit->id}/amendments", [
                'amendment_text' => 'Unauthorized amendment',
                'reason' => 'Testing guard',
            ])
            ->assertStatus(403);

        $this->actingAs($ownerAllInOne)
            ->withSession($session)
            ->postJson("/app/clinical/encounters/{$visit->id}/complete", [
                'follow_up_decision' => 'none',
            ])
            ->assertStatus(403);

        $note = ClinicalNote::withoutGlobalScopes()->where('visit_id', $visit->id)->firstOrFail();
        $this->assertFalse((bool) $note->is_locked);
        $this->assertSame('open', $visit->fresh()->status);
    }

    public function test_dentist_all_in_one_separates_owner_governance_and_gates_signing_on_prc_standing(): void
    {
        [$tenant, $branch] = $this->createTenantWithBranch('team_based');
        $owner = $this->createMember($tenant, $branch, 'org_owner', 'team_based');

        // 1. Verified All-in-One Dentist: clinical + signing + prescribing + reception/queue/billing, NO owner governance
        $verifiedDoc = $this->createMember($tenant, $branch, 'doctor', 'all_in_one', 'verified', $owner, true, 'PRC-VER-901');
        $docTenantCtx = TenantContext::fromMembership($tenant, $verifiedDoc, $verifiedDoc->getActiveTenantMembership($tenant->id));
        $docBranchCtx = BranchContext::fromMembership($branch, $verifiedDoc, $verifiedDoc->getActiveBranchMembership($tenant->id, $branch->id));
        $verifiedCaps = app(CapabilityResolver::class)->resolveCapabilities($verifiedDoc, $docTenantCtx, $docBranchCtx);

        $this->assertTrue($verifiedCaps['clinical_records.write']);
        $this->assertTrue($verifiedCaps['clinical_records.sign']);
        $this->assertTrue($verifiedCaps['visits.complete']);
        $this->assertTrue($verifiedCaps['queue.manage']);
        $this->assertTrue($verifiedCaps['billing.process_payment']);
        $this->assertFalse($verifiedCaps['users.manage']);
        $this->assertFalse($verifiedCaps['branches.manage']);
        $this->assertFalse($verifiedCaps['settings.manage']);
        $this->assertFalse($verifiedCaps['billing.void_invoice']);
        $this->assertFalse($verifiedCaps['data.export']);
        $this->assertTrue($verifiedDoc->getDentistProfile($tenant->id)->canPrescribe());

        $sessionVerified = ['active_tenant_id' => $tenant->id, 'active_branch_id' => $branch->id];
        [$patient, $visit] = $this->createPatientAndVisit($tenant, $branch, $verifiedDoc);

        $this->actingAs($verifiedDoc)
            ->withSession($sessionVerified)
            ->postJson("/app/clinical/encounters/{$visit->id}/notes", [
                'subjective' => 'Signed note by verified dentist.',
                'sign' => true,
            ])
            ->assertOk();
        $this->assertTrue((bool) ClinicalNote::withoutGlobalScopes()->where('visit_id', $visit->id)->firstOrFail()->is_locked);

        // Verified All-in-One Dentist cannot mutate workforce governance
        $this->actingAs($verifiedDoc)
            ->withSession($sessionVerified)
            ->postJson("/app/foundation/members/{$owner->id}", [
                'operational_preset' => 'all_in_one',
            ])
            ->assertStatus(403);

        // 2. Unverified All-in-One Dentist: retains clinical preparation, blocked from signing and prescribing
        $unverifiedDoc = $this->createMember($tenant, $branch, 'doctor', 'all_in_one', 'unverified', null, false, 'PRC-PEND-101');
        [, $visitUnverified] = $this->createPatientAndVisit($tenant, $branch, $unverifiedDoc);

        $unverifiedProfile = DentistProfile::withoutGlobalScopes()
            ->where('tenant_id', $tenant->id)
            ->where('user_id', $unverifiedDoc->id)
            ->firstOrFail();
        $this->assertFalse($unverifiedDoc->isVerifiedDentist($tenant->id));
        $this->assertFalse($unverifiedProfile->canPrescribe());

        $this->actingAs($unverifiedDoc)
            ->withSession($sessionVerified)
            ->postJson("/app/clinical/encounters/{$visitUnverified->id}/notes", [
                'subjective' => 'Prepared draft by unverified All-in-One dentist.',
                'sign' => false,
            ])
            ->assertOk();

        $this->actingAs($unverifiedDoc)
            ->withSession($sessionVerified)
            ->postJson("/app/clinical/encounters/{$visitUnverified->id}/notes", [
                'subjective' => 'Attempted signature while unverified.',
                'sign' => true,
            ])
            ->assertStatus(403);

        $this->actingAs($unverifiedDoc)
            ->withSession($sessionVerified)
            ->postJson("/app/clinical/encounters/{$visitUnverified->id}/complete", [
                'follow_up_decision' => 'none',
            ])
            ->assertStatus(403);

        // 3. Expired All-in-One Dentist: loses signing & prescribing
        $expiredDoc = $this->createMember($tenant, $branch, 'doctor', 'all_in_one', 'expired', $owner, true, 'PRC-EXP-202');
        [, $visitExpired] = $this->createPatientAndVisit($tenant, $branch, $expiredDoc);
        $expiredProfile = DentistProfile::withoutGlobalScopes()
            ->where('tenant_id', $tenant->id)
            ->where('user_id', $expiredDoc->id)
            ->firstOrFail();
        $this->assertFalse($expiredDoc->isVerifiedDentist($tenant->id));
        $this->assertFalse($expiredProfile->canPrescribe());

        $this->actingAs($expiredDoc)
            ->withSession($sessionVerified)
            ->postJson("/app/clinical/encounters/{$visitExpired->id}/notes", [
                'subjective' => 'Attempted signature with expired license.',
                'sign' => true,
            ])
            ->assertStatus(403);

        // 4. Revoked All-in-One Dentist: blocked from both workflow writes and signing
        $revokedDoc = $this->createMember($tenant, $branch, 'doctor', 'all_in_one', 'revoked', $owner, true, 'PRC-REV-303');
        [, $visitRevoked] = $this->createPatientAndVisit($tenant, $branch, $revokedDoc);
        $revokedProfile = DentistProfile::withoutGlobalScopes()
            ->where('tenant_id', $tenant->id)
            ->where('user_id', $revokedDoc->id)
            ->firstOrFail();
        $this->assertFalse($revokedDoc->isVerifiedDentist($tenant->id));
        $this->assertFalse($revokedProfile->canPrescribe());

        $this->actingAs($revokedDoc)
            ->withSession($sessionVerified)
            ->postJson("/app/clinical/encounters/{$visitRevoked->id}/notes", [
                'subjective' => 'Revoked doctor cannot write.',
                'sign' => false,
            ])
            ->assertStatus(403);
    }

    public function test_combined_verified_owner_dentist_has_governance_workflow_signing_and_prescribing(): void
    {
        [$tenant, $branch] = $this->createTenantWithBranch('team_based');
        $coAdmin = $this->createMember($tenant, $branch, 'admin', 'team_based');
        $ownerDentist = $this->createMember($tenant, $branch, 'org_owner', 'all_in_one', 'verified', $coAdmin, true, 'PRC-OWN-555');

        $tenantCtx = TenantContext::fromMembership($tenant, $ownerDentist, $ownerDentist->getActiveTenantMembership($tenant->id));
        $branchCtx = BranchContext::fromMembership($branch, $ownerDentist, $ownerDentist->getActiveBranchMembership($tenant->id, $branch->id));
        $caps = app(CapabilityResolver::class)->resolveCapabilities($ownerDentist, $tenantCtx, $branchCtx);

        $this->assertTrue($caps['users.manage']);
        $this->assertTrue($caps['branches.manage']);
        $this->assertTrue($caps['clinical_records.write']);
        $this->assertTrue($caps['clinical_records.sign']);
        $this->assertTrue($caps['visits.complete']);
        $this->assertTrue($ownerDentist->getDentistProfile($tenant->id)->canPrescribe());
    }

    public function test_synthetic_solo_markers_and_solo_self_verification_remain_blocked(): void
    {
        [$tenant, $branch] = $this->createTenantWithBranch('solo_practice');
        $soloOwner = $this->createMember($tenant, $branch, 'org_owner', null);

        $this->assertFalse(method_exists(DentistProfile::class, 'ensureSoloPracticeProfile'));

        $this->expectException(DomainException::class);
        $this->expectExceptionMessage('SYNTHETIC_SOLO_LICENSE_FORBIDDEN');
        DentistProfile::create([
            'tenant_id' => $tenant->id,
            'user_id' => $soloOwner->id,
            'license_number' => 'SOLO-PRACTICE',
            'verification_status' => 'unverified',
        ]);
    }

    public function test_solo_practice_owner_cannot_self_verify_prc_profile(): void
    {
        [$tenant, $branch] = $this->createTenantWithBranch('solo_practice');
        $soloOwner = $this->createMember($tenant, $branch, 'org_owner', null);

        $profile = DentistProfile::create([
            'tenant_id' => $tenant->id,
            'user_id' => $soloOwner->id,
            'license_number' => 'PRC-SELF-777',
            'verification_status' => DentistProfile::STATUS_UNVERIFIED,
        ]);

        $this->expectException(DomainException::class);
        $this->expectExceptionMessage('DENTIST_CANNOT_SELF_VERIFY');
        $profile->verify($soloOwner);
    }

    public function test_owner_can_assign_all_in_one_preset_to_admin_member_via_workforce_endpoint(): void
    {
        [$tenant, $branch] = $this->createTenantWithBranch('team_based');
        $owner = $this->createMember($tenant, $branch, 'org_owner', 'team_based');
        $targetAdmin = $this->createMember($tenant, $branch, 'admin', 'team_based');

        $this->actingAs($owner)
            ->withSession([
                'active_tenant_id' => $tenant->id,
                'active_branch_id' => $branch->id,
            ])
            ->postJson("/app/foundation/members/{$targetAdmin->id}", [
                'operational_preset' => 'all_in_one',
                'branch_ids' => [$branch->id],
            ])
            ->assertOk();

        // In custom operations mode as well, the assigned all_in_one admin retains workflow prep without clinical signing
        $tenant->update(['operations_mode' => 'custom']);
        app(CapabilityResolver::class)->invalidateTenant($tenant->id);
        $adminTenantMembership = TenantMembership::withoutGlobalScopes()
            ->where('tenant_id', $tenant->id)
            ->where('user_id', $targetAdmin->id)
            ->firstOrFail();
        $adminBranchMembership = BranchMembership::withoutGlobalScopes()
            ->where('tenant_id', $tenant->id)
            ->where('branch_id', $branch->id)
            ->where('user_id', $targetAdmin->id)
            ->firstOrFail();
        $adminTenantCtx = TenantContext::fromMembership($tenant, $targetAdmin, $adminTenantMembership);
        $adminBranchCtx = BranchContext::fromMembership($branch, $targetAdmin, $adminBranchMembership);
        $customCaps = app(CapabilityResolver::class)->resolveCapabilities($targetAdmin, $adminTenantCtx, $adminBranchCtx);
        $this->assertTrue($customCaps['clinical_records.write']);
        $this->assertFalse($customCaps['clinical_records.sign']);

        $this->assertSame(
            'all_in_one',
            TenantMembership::withoutGlobalScopes()->where('tenant_id', $tenant->id)->where('user_id', $targetAdmin->id)->value('operational_preset')
        );
    }
}
