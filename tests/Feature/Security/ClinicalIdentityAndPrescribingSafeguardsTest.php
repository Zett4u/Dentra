<?php

namespace Tests\Feature\Security;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Clinical\Actions\InitializeClinicalEncounterAction;
use App\Domains\Queue\Actions\AssignAlternateDentistAction;
use App\Domains\Queue\Actions\ClaimNextQueuePatientAction;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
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
use DomainException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ClinicalIdentityAndPrescribingSafeguardsTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenantA;

    private Tenant $tenantB;

    private Branch $branchA;

    private Branch $branchB;

    private User $ownerA;

    private User $ownerB;

    private User $verifiedDoctorA;

    private User $unverifiedDoctorA;

    private User $staffA;

    private Patient $patientA;

    protected function setUp(): void
    {
        parent::setUp();

        MockSubscriptionProvider::clearOverrides();

        $this->tenantA = Tenant::create([
            'name' => 'Clinic Alpha',
            'slug' => 'clinic-alpha-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'operations_mode' => 'team_based',
        ]);
        $this->tenantB = Tenant::create([
            'name' => 'Clinic Beta',
            'slug' => 'clinic-beta-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'operations_mode' => 'team_based',
        ]);

        foreach ([$this->tenantA, $this->tenantB] as $tenant) {
            TenantSubscription::create([
                'tenant_id' => $tenant->id,
                'plan_code' => 'clinic-pro',
                'status' => SubscriptionState::ACTIVE,
                'effective_from' => now()->subDays(5),
                'expires_at' => now()->addDays(30),
            ]);
            MockSubscriptionProvider::setMockOverride(
                $tenant->id,
                new TenantEffectiveAccess(
                    SubscriptionState::ACTIVE,
                    'clinic-pro',
                    ['emr', 'queue', 'clinic_billing', 'billing', 'patient_management', 'appointments', 'multi_branch']
                )
            );
        }

        $this->branchA = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Alpha Main',
            'slug' => 'alpha-main-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);
        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Beta Main',
            'slug' => 'beta-main-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->ownerA = User::create([
            'first_name' => 'Owner',
            'last_name' => 'Alpha',
            'email' => 'owner.alpha.'.uniqid().'@dentra.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->ownerA->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'user_id' => $this->ownerA->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        $this->ownerB = User::create([
            'first_name' => 'Owner',
            'last_name' => 'Beta',
            'email' => 'owner.beta.'.uniqid().'@dentra.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->ownerB->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'user_id' => $this->ownerB->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        $this->verifiedDoctorA = User::create([
            'first_name' => 'Verified',
            'last_name' => 'Dentist',
            'email' => 'verified.alpha.'.uniqid().'@dentra.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->verifiedDoctorA->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'user_id' => $this->verifiedDoctorA->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $verifiedProfile = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->verifiedDoctorA->id,
            'license_number' => 'PRC-ALPHA-001',
            'specialization' => 'General Dentistry',
            'can_prescribe' => true,
            'can_supervise' => true,
            'status' => 'active',
        ]);
        $verifiedProfile->verify($this->ownerA);

        $this->unverifiedDoctorA = User::create([
            'first_name' => 'Pending',
            'last_name' => 'Dentist',
            'email' => 'pending.alpha.'.uniqid().'@dentra.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->unverifiedDoctorA->id,
            'role' => 'doctor',
            'operational_preset' => 'all_in_one',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'user_id' => $this->unverifiedDoctorA->id,
            'role' => 'doctor',
            'operational_preset' => 'all_in_one',
            'status' => 'active',
        ]);
        DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->unverifiedDoctorA->id,
            'license_number' => 'PRC-UNVER-002',
            'specialization' => 'General Dentistry',
            'can_prescribe' => false,
            'status' => 'active',
        ]);

        $this->staffA = User::create([
            'first_name' => 'Front',
            'last_name' => 'Desk',
            'email' => 'staff.alpha.'.uniqid().'@dentra.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA->id,
            'role' => 'staff',
            'staff_category' => 'receptionist',
            'capability_overrides' => [
                'clinical_records.write' => true,
                'visits.complete' => true,
            ],
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'user_id' => $this->staffA->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $this->patientA = Patient::create([
            'tenant_id' => $this->tenantA->id,
            'chart_number' => 'ALPHA-001',
            'first_name' => 'Patient',
            'last_name' => 'Zero',
            'gender' => 'female',
            'status' => 'active',
        ]);
        PatientBranchAssignment::create([
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $this->patientA->id,
            'branch_id' => $this->branchA->id,
            'is_primary' => true,
            'assigned_at' => now(),
        ]);
    }

    protected function tearDown(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        MockSubscriptionProvider::clearOverrides();
        parent::tearDown();
    }

    private function actInTenant(Tenant $tenant, Branch $branch, User $user): self
    {
        return $this->actingAs($user)->withSession([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch->id,
        ]);
    }

    private function createOpenVisit(User $treatingDoctor): PatientVisit
    {
        $visit = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $treatingDoctor->id,
            'treating_doctor_id' => $treatingDoctor->id,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => now(),
            'chief_complaint' => 'Routine evaluation',
        ]);

        ClinicalNote::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'visit_id' => $visit->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $treatingDoctor->id,
            'subjective' => 'Initial complaint',
            'objective' => '',
            'assessment' => '',
            'plan' => '',
            'is_locked' => false,
            'version' => 1,
        ]);

        return $visit;
    }

    public function test_solo_license_markers_cannot_bypass_verification_or_credential_guards_in_team_based_clinic(): void
    {
        // Admin cannot enter reserved internal markers as PRC registration numbers
        $this->actInTenant($this->tenantA, $this->branchA, $this->ownerA)
            ->postJson("/app/foundation/dentists/{$this->unverifiedDoctorA->id}/credentials", [
                'license_number' => 'SOLO-PRACTICE',
                'can_prescribe' => true,
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['license_number']);

        // Task 3.1 Option A: Synthetic SOLO-PRACTICE / SOLO-ADMIN markers are retired in ALL modes
        try {
            DentistProfile::withoutGlobalScopes()->create([
                'tenant_id' => $this->tenantA->id,
                'user_id' => $this->staffA->id,
                'license_number' => 'SOLO-PRACTICE',
                'verification_status' => 'verified',
                'status' => 'active',
            ]);
            $this->fail('Synthetic SOLO-PRACTICE marker must throw DomainException on create.');
        } catch (DomainException $e) {
            $this->assertStringContainsString('SYNTHETIC_SOLO_LICENSE_FORBIDDEN', $e->getMessage());
        }

        // Mass assignment drops verification_status even when submitted directly -> stays unverified
        $massAssigned = DentistProfile::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA->id,
            'license_number' => 'PRC-MASS-901',
            'verification_status' => 'verified',
            'status' => 'active',
        ]);
        $this->assertFalse($massAssigned->isVerified());
        $massAssigned->delete();

        // Direct forced credential mutation without domain authorization must fail closed with UNAUTHORIZED_CREDENTIAL_MUTATION
        $this->expectException(DomainException::class);
        $this->expectExceptionMessage('UNAUTHORIZED_CREDENTIAL_MUTATION');

        $forced = new DentistProfile;
        $forced->forceFill([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA->id,
            'license_number' => 'PRC-FORCED-902',
            'verification_status' => 'verified',
            'status' => 'active',
        ])->save();
    }

    public function test_unverified_all_in_one_doctor_and_staff_cannot_sign_complete_or_claim_prescribing_even_in_solo_mode(): void
    {
        $visit = $this->createOpenVisit($this->verifiedDoctorA);

        // Even with operational_preset=all_in_one, unverified doctor lacks clinical signing/completing and prescribing
        $this->actInTenant($this->tenantA, $this->branchA, $this->unverifiedDoctorA)
            ->postJson("/app/clinical/encounters/{$visit->id}/notes", [
                'subjective' => 'Attempted SOAP sign',
                'sign' => true,
                'version' => 1,
            ])
            ->assertStatus(403);

        // Staff with clinical capability_overrides in DB still fails closed on clinical signing and credential management
        $this->actInTenant($this->tenantA, $this->branchA, $this->staffA)
            ->postJson("/app/clinical/encounters/{$visit->id}/notes", [
                'subjective' => 'Staff sign attempt',
                'sign' => true,
                'version' => 1,
            ])
            ->assertStatus(403);

        $this->actInTenant($this->tenantA, $this->branchA, $this->staffA)
            ->postJson("/app/foundation/dentists/{$this->unverifiedDoctorA->id}/verify")
            ->assertStatus(403);

        // Team-based owner without DentistProfile cannot sign notes or complete encounters
        $this->actInTenant($this->tenantA, $this->branchA, $this->ownerA)
            ->postJson("/app/clinical/encounters/{$visit->id}/notes", [
                'subjective' => 'Owner sign attempt',
                'sign' => true,
                'version' => 1,
            ])
            ->assertStatus(403);

        // Switch clinic to solo_practice: an unverified doctor must STILL remain blocked (solo override never auto-verifies doctor accounts)
        $this->tenantA->update(['operations_mode' => 'solo_practice']);
        app(CapabilityResolver::class)->invalidateTenant($this->tenantA->id);

        $this->actInTenant($this->tenantA, $this->branchA, $this->unverifiedDoctorA)
            ->postJson("/app/clinical/encounters/{$visit->id}/complete", [
                'follow_up_decision' => 'none',
            ])
            ->assertStatus(403);

        // Option A: Unverified All-in-One doctor CAN advance queue workflow operationally, while NEVER signing or completing encounters
        $this->actInTenant($this->tenantA, $this->branchA, $this->unverifiedDoctorA)
            ->postJson('/app/queue/call-next')
            ->assertOk();

        // In contrast, a regular unverified doctor_only user WITHOUT All-in-One remains blocked from queue call-next
        $doctorOnlyUser = User::create([
            'first_name' => 'DoctorOnly',
            'last_name' => 'Unverified',
            'email' => 'doconly.'.uniqid().'@dentra.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $doctorOnlyUser->id,
            'role' => 'doctor',
            'operational_preset' => 'doctor_only',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'user_id' => $doctorOnlyUser->id,
            'role' => 'doctor',
            'operational_preset' => 'doctor_only',
            'status' => 'active',
        ]);
        DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $doctorOnlyUser->id,
            'license_number' => 'PRC-DOCONLY-003',
            'specialization' => 'General Dentistry',
            'can_prescribe' => false,
            'status' => 'active',
        ]);

        $this->actInTenant($this->tenantA, $this->branchA, $doctorOnlyUser)
            ->postJson('/app/queue/call-next')
            ->assertStatus(403);

        // Task 3.1 Option A: Solo-practice owner chair workflow operates cleanly WITHOUT fabricating any DentistProfile or prescribing authority
        $this->assertTrue(DentistProfile::canOperateClinicalWorkflow($this->tenantA->id, $this->ownerA->id, $this->branchA->id));
        $this->assertFalse($this->ownerA->isVerifiedDentist($this->tenantA->id));
        $this->assertNull(DentistProfile::where('tenant_id', $this->tenantA->id)->where('user_id', $this->ownerA->id)->first());

        // Ticket claiming / alternate dentist assignment must not invent can_prescribe=true or allow staff assignment
        $ticket = QueueTicket::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'dentist_user_id' => null,
            'queue_number' => 1,
            'queue_code' => 'W-001',
            'queue_date' => now('Asia/Manila')->toDateString(),
            'status' => 'waiting',
            'queue_type' => 'open_time',
            'is_walk_in' => true,
            'checked_in_by_user_id' => $this->staffA->id,
            'check_in_time' => now(),
            'revision' => 1,
        ]);

        TenantContext::set(new TenantContext(
            $this->tenantA->id,
            $this->tenantA->slug,
            $this->tenantA->name,
            'active',
            $this->ownerA->id,
            'org_owner',
            tenant: $this->tenantA
        ));
        BranchContext::set(new BranchContext(
            $this->branchA->id,
            $this->tenantA->id,
            $this->branchA->name,
            'active',
            $this->ownerA->id,
            'org_owner',
            isOrgAdminBypass: true,
            branch: $this->branchA
        ));

        try {
            app(AssignAlternateDentistAction::class)->execute($ticket, $this->staffA->id, $this->ownerA, 'Invalid staff test');
            $this->fail('Staff user must not be assigned as alternate dentist even in solo_practice.');
        } catch (DomainException $e) {
            $this->assertStringContainsString('practitioner role', $e->getMessage());
        }

        $claimed = app(ClaimNextQueuePatientAction::class)->execute($this->ownerA->id, $this->tenantA->id, $this->branchA->id, $this->ownerA);
        $this->assertSame($ticket->id, $claimed['ticket']->id);
        $this->assertFalse((bool) DentistProfile::where('tenant_id', $this->tenantA->id)->where('user_id', $this->ownerA->id)->value('can_prescribe'));
    }

    public function test_verification_without_explicit_grant_does_not_auto_enable_prescribing_and_mutations_clear_standing(): void
    {
        // 1. Verify without can_prescribe flag preserves false
        $this->actInTenant($this->tenantA, $this->branchA, $this->ownerA)
            ->postJson("/app/foundation/dentists/{$this->unverifiedDoctorA->id}/verify")
            ->assertOk();

        $profile = DentistProfile::where('tenant_id', $this->tenantA->id)
            ->where('user_id', $this->unverifiedDoctorA->id)
            ->firstOrFail();

        $this->assertTrue($profile->isVerified());
        $this->assertFalse((bool) $profile->can_prescribe);
        $this->assertFalse($profile->canPrescribe());

        // 2. Grant can_prescribe explicitly, then mutate license_number directly on verified model -> auto-resets verification & prescribing
        $this->actInTenant($this->tenantA, $this->branchA, $this->ownerA)
            ->postJson("/app/foundation/dentists/{$this->unverifiedDoctorA->id}/verify", [
                'can_prescribe' => true,
            ])
            ->assertOk();
        $profile->refresh();
        $this->assertTrue($profile->canPrescribe());

        $profile->update(['license_number' => 'PRC-CHANGED-999']);
        $profile->refresh();
        $this->assertSame(DentistProfile::STATUS_UNVERIFIED, $profile->verification_status);
        $this->assertFalse($profile->isVerified());
        $this->assertNull($profile->verified_by_user_id);
        $this->assertFalse((bool) $profile->can_prescribe);
        $this->assertFalse($profile->canPrescribe());

        // 3. Updating credentials with a past expires_at cannot preserve can_prescribe=true
        $this->actInTenant($this->tenantA, $this->branchA, $this->ownerA)
            ->postJson("/app/foundation/dentists/{$this->verifiedDoctorA->id}/credentials", [
                'license_number' => 'PRC-ALPHA-001',
                'expires_at' => now()->subDay()->toDateString(),
                'can_prescribe' => true,
            ])
            ->assertOk();

        $verifiedProfile = DentistProfile::where('tenant_id', $this->tenantA->id)
            ->where('user_id', $this->verifiedDoctorA->id)
            ->firstOrFail();
        $this->assertFalse($verifiedProfile->isVerified());
        $this->assertFalse((bool) $verifiedProfile->can_prescribe);
        $this->assertFalse($verifiedProfile->canPrescribe());

        // Encounter projection reflects effective canPrescribe()=false when expired or revoked
        $visit = $this->createOpenVisit($this->verifiedDoctorA);
        $this->actInTenant($this->tenantA, $this->branchA, $this->ownerA);
        TenantContext::set(new TenantContext(
            $this->tenantA->id,
            $this->tenantA->slug,
            $this->tenantA->name,
            'active',
            $this->ownerA->id,
            'org_owner',
            tenant: $this->tenantA
        ));
        BranchContext::set(new BranchContext(
            $this->branchA->id,
            $this->tenantA->id,
            $this->branchA->name,
            'active',
            $this->ownerA->id,
            'org_owner',
            isOrgAdminBypass: true,
            branch: $this->branchA
        ));

        // Temporarily switch to solo_practice solely to allow ownerA to initialize encounter view cleanly
        $this->tenantA->update(['operations_mode' => 'solo_practice']);
        $encounter = app(InitializeClinicalEncounterAction::class)->execute($visit->id, $this->ownerA);
        $this->assertFalse($encounter['treating_doctor']['can_prescribe']);
        $this->assertFalse($encounter['treating_doctor']['is_verified']);
    }

    public function test_revoked_doctor_loses_supervisory_lookup_prescribing_and_cross_tenant_verification_is_blocked(): void
    {
        // Verified supervising doctor revoking clears can_prescribe + can_supervise and blocks horizontal DCC lookup
        $verifiedProfile = DentistProfile::where('tenant_id', $this->tenantA->id)
            ->where('user_id', $this->verifiedDoctorA->id)
            ->firstOrFail();

        $this->actInTenant($this->tenantA, $this->branchA, $this->ownerA)
            ->postJson("/app/foundation/dentists/{$this->verifiedDoctorA->id}/revoke")
            ->assertOk();

        $verifiedProfile->refresh();
        $this->assertSame(DentistProfile::STATUS_REVOKED, $verifiedProfile->verification_status);
        $this->assertFalse((bool) $verifiedProfile->can_prescribe);
        $this->assertFalse((bool) $verifiedProfile->can_supervise);
        $this->assertFalse($verifiedProfile->canPrescribe());

        $this->actInTenant($this->tenantA, $this->branchA, $this->verifiedDoctorA)
            ->getJson("/app/dcc/summary?doctor_id={$this->unverifiedDoctorA->id}")
            ->assertStatus(403);

        // Cross-tenant isolation: Tenant B owner cannot inspect, modify, verify, reject, or revoke Tenant A doctor credentials
        $this->actInTenant($this->tenantB, $this->branchB, $this->ownerB)
            ->postJson("/app/foundation/dentists/{$this->unverifiedDoctorA->id}/credentials", [
                'license_number' => 'PRC-CROSS-TENANT',
            ])
            ->assertStatus(403);

        $this->actInTenant($this->tenantB, $this->branchB, $this->ownerB)
            ->postJson("/app/foundation/dentists/{$this->unverifiedDoctorA->id}/verify")
            ->assertStatus(403);

        $this->actInTenant($this->tenantB, $this->branchB, $this->ownerB)
            ->postJson("/app/foundation/dentists/{$this->unverifiedDoctorA->id}/reject", [
                'reason' => 'Cross-tenant rejection attempt',
            ])
            ->assertNotFound();

        $this->actInTenant($this->tenantB, $this->branchB, $this->ownerB)
            ->postJson("/app/foundation/dentists/{$this->verifiedDoctorA->id}/revoke")
            ->assertStatus(403);
    }
}
