<?php

namespace Tests\Feature\Security;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Workforce\Services\CustomRoleService;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class RbacSettingsAndDentistEligibilityMatrixTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private function createClinicFixture(string $slug): array
    {
        $tenant = Tenant::create([
            'name' => "Clinic {$slug}",
            'slug' => $slug,
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'operations_mode' => 'team_based',
            'subscription_status' => 'active',
        ]);

        $branchA = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Branch Alpha',
            'slug' => "{$slug}-alpha",
            'status' => 'active',
            'operations_mode' => 'inherited',
            'operating_hours' => Branch::getDefaultOperatingHours(),
            'max_appointments_per_hour' => 2,
            'default_appointment_duration_minutes' => 60,
            'booking_interval_minutes' => 60,
        ]);

        $branchB = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Branch Beta',
            'slug' => "{$slug}-beta",
            'status' => 'active',
            'timezone' => 'Asia/Tokyo',
            'operations_mode' => 'solo_practice',
            'operating_hours' => Branch::getDefaultOperatingHours(),
            'max_appointments_per_hour' => 3,
        ]);

        $owner = User::create(['first_name' => 'Owner', 'last_name' => $slug, 'email' => "owner.{$slug}.".uniqid().'@dentra.local', 'password' => bcrypt('Secret123!'), 'role' => 'admin', 'status' => 'active']);
        TenantMembership::create(['tenant_id' => $tenant->id, 'user_id' => $owner->id, 'role' => 'org_owner', 'status' => 'active', 'joined_at' => now()]);
        BranchMembership::create(['tenant_id' => $tenant->id, 'branch_id' => $branchA->id, 'user_id' => $owner->id, 'role' => 'staff', 'status' => 'active']);

        return compact('tenant', 'branchA', 'branchB', 'owner');
    }

    public function test_rbac_precedence_explicit_deny_beats_branch_allow_and_cache_invalidates_on_revocation(): void
    {
        $f = $this->createClinicFixture('rbac-matrix');
        /** @var CapabilityResolver $resolver */
        $resolver = app(CapabilityResolver::class);
        /** @var CustomRoleService $roleService */
        $roleService = app(CustomRoleService::class);

        $staff = User::factory()->create(['first_name' => 'Staff', 'last_name' => 'One', 'role' => 'staff']);
        $tm = TenantMembership::create([
            'tenant_id' => $f['tenant']->id,
            'user_id' => $staff->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
            'capability_overrides' => [
                'billing.write' => true,      // Tenant explicit ALLOW
                'patients.create' => false,  // Tenant explicit DENY
            ],
        ]);
        $bmA = BranchMembership::create([
            'tenant_id' => $f['tenant']->id,
            'branch_id' => $f['branchA']->id,
            'user_id' => $staff->id,
            'role' => 'staff',
            'status' => 'active',
            'capability_overrides' => [
                'patients.create' => true,   // Branch ALLOW must NOT bypass Tenant DENY
                'reports.view' => true,      // Branch ALLOW on delegable cap
            ],
        ]);
        $bmB = BranchMembership::create([
            'tenant_id' => $f['tenant']->id,
            'branch_id' => $f['branchB']->id,
            'user_id' => $staff->id,
            'role' => 'staff',
            'status' => 'active',
            'capability_overrides' => [
                'billing.write' => false,    // Branch DENY overrides Tenant ALLOW
            ],
        ]);

        // Attach active Custom Role granting visits.open
        $customRole = $roleService->create($f['owner'], $f['tenant']->id, [
            'name' => 'Clinical Prep Assistant',
            'permissions' => ['visits.open', 'patients.view'],
        ]);
        $tm->update(['custom_role_id' => $customRole->id]);

        $tCtx = new TenantContext($f['tenant']->id, $f['tenant']->slug, $f['tenant']->name, 'active', $staff->id, 'staff', 'Asia/Manila', 'PHP', $f['tenant']);
        $bCtxA = new BranchContext($f['branchA']->id, $f['tenant']->id, $f['branchA']->name, 'active', $staff->id, 'staff', false, $f['branchA']);
        $bCtxB = new BranchContext($f['branchB']->id, $f['tenant']->id, $f['branchB']->name, 'active', $staff->id, 'staff', false, $f['branchB']);

        // Branch A checks
        $this->assertFalse($resolver->can($staff, 'patients.create', $tCtx, $bCtxA)); // Tenant DENY beats Branch ALLOW
        $this->assertTrue($resolver->can($staff, 'billing.write', $tCtx, $bCtxA));    // Tenant ALLOW
        $this->assertTrue($resolver->can($staff, 'reports.view', $tCtx, $bCtxA));     // Branch ALLOW
        $this->assertTrue($resolver->can($staff, 'visits.open', $tCtx, $bCtxA));      // Custom Role
        $this->assertFalse($resolver->can($staff, 'clinical_records.sign', $tCtx, $bCtxA)); // Never delegable
        $this->assertFalse($resolver->can($staff, 'users.manage', $tCtx, $bCtxA));          // Never delegable

        // Origin auditability check
        $sourcesA = $resolver->resolveCapabilitySources($staff, $tCtx, $bCtxA);
        $this->assertSame('tenant_override_deny', $sourcesA['patients.create']['source']);
        $this->assertSame('branch_override_allow', $sourcesA['reports.view']['source']);
        $this->assertSame('custom_role', $sourcesA['visits.open']['source']);

        // Branch B checks: Branch DENY beats Tenant ALLOW
        $this->assertFalse($resolver->can($staff, 'billing.write', $tCtx, $bCtxB));
        $sourcesB = $resolver->resolveCapabilitySources($staff, $tCtx, $bCtxB);
        $this->assertSame('branch_override_deny', $sourcesB['billing.write']['source']);

        // Revoke permission while active -> cache invalidates immediately
        $bmA->update(['capability_overrides' => ['patients.create' => true, 'reports.view' => false]]);
        $this->assertFalse($resolver->can($staff, 'reports.view', $tCtx, $bCtxA));

        // Cross-tenant escalation attempt fails closed
        $otherTenant = Tenant::create(['name' => 'Other', 'slug' => 'other-rbac', 'status' => 'active', 'timezone' => 'Asia/Manila', 'subscription_status' => 'active']);
        $otherCtx = new TenantContext($otherTenant->id, $otherTenant->slug, $otherTenant->name, 'active', $staff->id, 'org_owner', 'Asia/Manila', 'PHP', $otherTenant);
        $this->assertFalse($resolver->can($staff, 'patients.view', $otherCtx));
    }

    public function test_clinic_settings_inheritance_and_reset_to_inherited(): void
    {
        $f = $this->createClinicFixture('settings-inherit');

        $summaryA = $f['branchA']->getEffectiveSettingsSummary();
        $this->assertSame('Asia/Manila', $summaryA['timezone']['value']);
        $this->assertSame('tenant_default', $summaryA['timezone']['origin']);
        $this->assertSame('team_based', $summaryA['operations_mode']['value']);
        $this->assertSame('tenant_default', $summaryA['operations_mode']['origin']);

        $summaryB = $f['branchB']->getEffectiveSettingsSummary();
        $this->assertSame('Asia/Tokyo', $summaryB['timezone']['value']);
        $this->assertSame('branch_override', $summaryB['timezone']['origin']);
        $this->assertSame('solo_practice', $summaryB['operations_mode']['value']);
        $this->assertSame('branch_override', $summaryB['operations_mode']['origin']);

        // Reset Branch B back to inherited
        $f['branchB']->update(['timezone' => null, 'operations_mode' => 'inherited']);
        $resetSummaryB = $f['branchB']->fresh()->getEffectiveSettingsSummary();
        $this->assertSame('Asia/Manila', $resetSummaryB['timezone']['value']);
        $this->assertSame('tenant_default', $resetSummaryB['timezone']['origin']);
        $this->assertSame('team_based', $resetSummaryB['operations_mode']['value']);
        $this->assertSame('tenant_default', $resetSummaryB['operations_mode']['origin']);
    }

    public function test_verified_dentist_hard_gate_hides_unverified_expired_revoked_and_blocks_direct_api_booking(): void
    {
        $f = $this->createClinicFixture('dentist-gate');
        $mon = CarbonImmutable::now('Asia/Manila')->next(CarbonImmutable::MONDAY);

        $patient = Patient::create([
            'tenant_id' => $f['tenant']->id,
            'branch_id' => $f['branchA']->id,
            'chart_number' => 'CHT-DG-1',
            'first_name' => 'Ana',
            'last_name' => 'Cruz',
            'status' => 'active',
        ]);

        $mkDoc = function (string $suffix, int $branchId, string $state) use ($f): User {
            $u = User::create(['first_name' => 'Dr', 'last_name' => $suffix, 'email' => "dr.{$suffix}.".uniqid().'@dentra.local', 'password' => bcrypt('Secret123!'), 'role' => 'doctor', 'status' => 'active']);
            TenantMembership::create(['tenant_id' => $f['tenant']->id, 'user_id' => $u->id, 'role' => 'doctor', 'status' => 'active', 'joined_at' => now()]);
            BranchMembership::create(['tenant_id' => $f['tenant']->id, 'branch_id' => $branchId, 'user_id' => $u->id, 'role' => 'doctor', 'status' => 'active']);
            $p = DentistProfile::create(['tenant_id' => $f['tenant']->id, 'user_id' => $u->id, 'license_number' => "PRC-{$suffix}", 'specialization' => 'General']);
            if ($state === 'verified') {
                $p->verify($f['owner']);
            } elseif ($state === 'expired') {
                $p->verify($f['owner'], now()->addDay());
                DentistProfile::withoutGlobalScopes()->where('id', $p->id)->update(['expires_at' => now()->subDay()]);
            } elseif ($state === 'revoked') {
                $p->verify($f['owner']);
                $p->revoke($f['owner'], 'Credential revoked');
            } elseif ($state === 'rejected') {
                $p->reject($f['owner'], 'Invalid license');
            } elseif ($state === 'suspended') {
                $p->verify($f['owner']);
                $p->suspend($f['owner'], 'Suspended pending audit');
            }
            return $u;
        };

        $verifiedDoc = $mkDoc('Verified', $f['branchA']->id, 'verified');
        $unverifiedDoc = $mkDoc('Unverified', $f['branchA']->id, 'unverified');
        $expiredDoc = $mkDoc('Expired', $f['branchA']->id, 'expired');
        $revokedDoc = $mkDoc('Revoked', $f['branchA']->id, 'revoked');
        $rejectedDoc = $mkDoc('Rejected', $f['branchA']->id, 'rejected');
        $suspendedDoc = $mkDoc('Suspended', $f['branchA']->id, 'suspended');
        $otherBranchDoc = $mkDoc('OtherBranch', $f['branchB']->id, 'verified');

        $session = ['active_tenant_id' => $f['tenant']->id, 'active_branch_id' => $f['branchA']->id];

        // 1. Calendar UI only exposes verified, unexpired, unrevoked, branch-assigned dentist
        $calRes = $this->actingAs($f['owner'])->withSession($session)->get('/app/calendar');
        $calRes->assertStatus(200);
        $props = $calRes->original->getData()['page']['props'];
        $dentistIds = collect($props['dentists'] ?? [])->pluck('id')->all();

        $this->assertContains($verifiedDoc->id, $dentistIds);
        $this->assertNotContains($unverifiedDoc->id, $dentistIds);
        $this->assertNotContains($expiredDoc->id, $dentistIds);
        $this->assertNotContains($revokedDoc->id, $dentistIds);
        $this->assertNotContains($rejectedDoc->id, $dentistIds);
        $this->assertNotContains($suspendedDoc->id, $dentistIds);
        $this->assertNotContains($otherBranchDoc->id, $dentistIds);

        // 2. Direct API booking against unverified, expired, revoked, rejected, or suspended dentist is rejected
        foreach ([$unverifiedDoc->id, $expiredDoc->id, $revokedDoc->id, $rejectedDoc->id, $suspendedDoc->id] as $badDocId) {
            $res = $this->actingAs($f['owner'])->withSession($session)->postJson('/app/appointments', [
                'patient_id' => $patient->id,
                'dentist_user_id' => $badDocId,
                'appointment_day' => $mon->format('Y-m-d'),
                'selected_slot' => '10:00:00',
                'duration_minutes' => 60,
                'purpose' => 'Checkup',
            ]);
            $this->assertContains($res->getStatusCode(), [403, 422]);
        }

        // 3. Direct API booking against verified dentist succeeds, and later revocation preserves history
        $okRes = $this->actingAs($f['owner'])->withSession($session)->postJson('/app/appointments', [
            'patient_id' => $patient->id,
            'dentist_user_id' => $verifiedDoc->id,
            'appointment_day' => $mon->format('Y-m-d'),
            'selected_slot' => '10:00:00',
            'duration_minutes' => 60,
            'purpose' => 'Checkup',
        ]);
        $okRes->assertStatus(201);

        $verifiedProfile = DentistProfile::withoutGlobalScopes()->where('tenant_id', $f['tenant']->id)->where('user_id', $verifiedDoc->id)->firstOrFail();
        $verifiedProfile->revoke($f['owner'], 'Suspended pending review');

        // Existing appointment preserved
        $this->assertSame(1, Appointment::withoutGlobalScopes()->where('tenant_id', $f['tenant']->id)->where('dentist_user_id', $verifiedDoc->id)->count());

        // Subsequent booking & calendar visibility immediately blocked
        $afterCal = $this->actingAs($f['owner'])->withSession($session)->get('/app/calendar');
        $afterIds = collect($afterCal->original->getData()['page']['props']['dentists'] ?? [])->pluck('id')->all();
        $this->assertNotContains($verifiedDoc->id, $afterIds);
    }
}
