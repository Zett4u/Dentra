<?php

namespace Tests\Feature\Patient;

use App\Context\TenantContext;
use App\Domains\Patient\Services\PatientProfileService;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\Patient;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PatientFamilyContactsBirthYearOccupationTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private Tenant $otherTenant;

    private Branch $branch;

    private User $receptionist;

    private User $otherTenantStaff;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenant = Tenant::create([
            'name' => 'Dela Cruz Family Dental', 'slug' => 'delacruz-'.uniqid(), 'xoftware_org_id' => 'org-'.uniqid(),
            'status' => 'active', 'timezone' => 'Asia/Manila', 'currency' => 'PHP',
        ]);
        TenantSubscription::create([
            'tenant_id' => $this->tenant->id, 'plan_code' => 'clinic-pro', 'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subDay(), 'expires_at' => now()->addDays(30),
            'entitlements' => ['standard_operations' => true, 'patient_management' => true], 'subscription_version' => 1,
        ]);
        $this->branch = Branch::create(['tenant_id' => $this->tenant->id, 'name' => 'Main Branch', 'slug' => 'main', 'status' => 'active']);

        $this->receptionist = new User(['first_name' => 'Ana', 'last_name' => 'Desk', 'role' => 'staff', 'status' => 'active', 'password' => 'Pass123!']);
        $this->receptionist->setEmailAddress('ana.desk@clinic.local');
        $this->receptionist->save();
        TenantMembership::create(['tenant_id' => $this->tenant->id, 'user_id' => $this->receptionist->id, 'role' => 'staff', 'staff_category' => 'receptionist', 'status' => 'active', 'joined_at' => now()]);
        BranchMembership::create(['tenant_id' => $this->tenant->id, 'branch_id' => $this->branch->id, 'user_id' => $this->receptionist->id, 'role' => 'staff', 'status' => 'active']);

        $this->otherTenant = Tenant::create([
            'name' => 'Other Dental', 'slug' => 'other-'.uniqid(), 'xoftware_org_id' => 'org-'.uniqid(),
            'status' => 'active', 'timezone' => 'Asia/Manila', 'currency' => 'PHP',
        ]);
        TenantSubscription::create([
            'tenant_id' => $this->otherTenant->id, 'plan_code' => 'clinic-pro', 'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subDay(), 'expires_at' => now()->addDays(30),
            'entitlements' => ['appointments', 'patients', 'patient_management', 'standard_operations'], 'subscription_version' => 1,
        ]);
        $otherBranch = Branch::create(['tenant_id' => $this->otherTenant->id, 'name' => 'Other Branch', 'slug' => 'other', 'status' => 'active']);
        $this->otherTenantStaff = new User(['first_name' => 'Ben', 'last_name' => 'Other', 'role' => 'staff', 'status' => 'active', 'password' => 'Pass123!']);
        $this->otherTenantStaff->setEmailAddress('ben.other@other.local');
        $this->otherTenantStaff->save();
        TenantMembership::create(['tenant_id' => $this->otherTenant->id, 'user_id' => $this->otherTenantStaff->id, 'role' => 'staff', 'staff_category' => 'receptionist', 'status' => 'active', 'joined_at' => now()]);
        BranchMembership::create(['tenant_id' => $this->otherTenant->id, 'branch_id' => $otherBranch->id, 'user_id' => $this->otherTenantStaff->id, 'role' => 'staff', 'status' => 'active']);
    }

    private function actAsReception(): self
    {
        return $this->actingAs($this->receptionist)
            ->withSession(['active_tenant_id' => $this->tenant->id, 'active_branch_id' => $this->branch->id]);
    }

    public function test_family_members_can_share_email_and_phone_and_stay_independent(): void
    {
        foreach ([['Juan', 1990], ['Maria', 1992], ['Pedro', 2015]] as [$first, $year]) {
            $this->actAsReception()->postJson('/app/patients', [
                'first_name' => $first,
                'last_name' => 'Dela Cruz',
                'birth_year' => $year,
                'gender' => $first === 'Maria' ? 'female' : 'male',
                'email' => 'family@gmail.com',
                'phone' => '09171234567',
                'occupation' => $first === 'Juan' ? 'Civil engineer' : null,
            ])->assertStatus(201);
        }

        $patients = Patient::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->orderBy('id')->get();
        $this->assertCount(3, $patients);
        $this->assertCount(3, $patients->pluck('id')->unique());
        $this->assertCount(3, $patients->pluck('chart_number')->unique());
        foreach ($patients as $p) {
            $this->assertNull($p->dob, 'birth_year-only intake must never invent a full dob');
        }
    }

    public function test_email_and_phone_are_optional_while_staff_auth_email_stays_reserved(): void
    {
        $this->actAsReception()->postJson('/app/patients', [
            'first_name' => 'NoContact',
            'last_name' => 'Patient',
            'birth_year' => 1985,
            'gender' => 'other',
        ])->assertStatus(201);

        $this->actAsReception()->postJson('/app/patients', [
            'first_name' => 'StaffCollision',
            'last_name' => 'Patient',
            'birth_year' => 1988,
            'gender' => 'female',
            'email' => 'ana.desk@clinic.local',
        ])->assertStatus(422)->assertJsonValidationErrors(['email']);
    }

    public function test_birth_year_validation_and_dynamic_estimated_age(): void
    {
        $futureYear = (int) date('Y') + 1;
        $this->actAsReception()->postJson('/app/patients', [
            'first_name' => 'Future',
            'last_name' => 'Person',
            'birth_year' => $futureYear,
            'gender' => 'male',
        ])->assertStatus(422)->assertJsonValidationErrors(['birth_year']);

        $res = $this->actAsReception()->postJson('/app/patients', [
            'first_name' => 'Liza',
            'last_name' => 'Reyes',
            'birth_year' => 1990,
            'gender' => 'female',
            'occupation' => '  Public school teacher (DepEd)  ',
        ])->assertStatus(201);

        $patient = Patient::withoutGlobalScopes()->findOrFail($res->json('patient.id'));
        $this->assertSame('Public school teacher (DepEd)', $patient->occupation);
        $this->assertSame((int) date('Y') - 1990, $patient->estimatedAge());

        try {
            Carbon::setTestNow(Carbon::create(2030, 6, 1));
            $this->assertSame(40, $patient->estimatedAge());
        } finally {
            Carbon::setTestNow();
        }
    }

    public function test_edit_preserves_birth_year_occupation_and_tenant_isolation(): void
    {
        $res = $this->actAsReception()->postJson('/app/patients', [
            'first_name' => 'Mario',
            'last_name' => 'Santos',
            'birth_year' => 1980,
            'gender' => 'male',
            'occupation' => 'Tricycle driver',
            'email' => 'shared.santos@gmail.com',
        ])->assertStatus(201);

        $patientId = (int) $res->json('patient.id');

        $this->actAsReception()->patchJson("/app/patients/{$patientId}", [
            'birth_year' => 1981,
            'occupation' => 'Freelance graphic designer',
        ])->assertOk();

        $patient = Patient::withoutGlobalScopes()->findOrFail($patientId);
        $this->assertSame(1981, $patient->birth_year);
        $this->assertSame('Freelance graphic designer', $patient->occupation);

        $tenantCtx = new TenantContext($this->tenant->id, $this->tenant->slug, $this->tenant->name, 'active', $this->receptionist->id, 'staff');
        TenantContext::set($tenantCtx);
        $profile = app(PatientProfileService::class)->getProfile(
            $patient,
            $this->receptionist,
            $tenantCtx
        );
        $this->assertSame(1981, $profile['birth_year']);
        $this->assertSame((int) date('Y') - 1981, $profile['estimated_age']);
        $this->assertSame('Freelance graphic designer', $profile['occupation']);

        // Cross-tenant isolation: another tenant cannot view or edit this patient
        $this->flushSession();
        $this->actingAs($this->otherTenantStaff)
            ->withSession(['active_tenant_id' => $this->otherTenant->id])
            ->patchJson("/app/patients/{$patientId}", ['occupation' => 'Tampered'])
            ->assertStatus(404);
    }
}
