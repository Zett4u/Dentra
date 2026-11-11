<?php

namespace Tests\Feature\Staging;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Http\Controllers\Auth\XoftwareOAuthController;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\DentistProfile;
use App\Models\ExternalIdentity;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantSubscription;
use App\Models\User;
use DomainException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Tests\TestCase;

class ThreeClinicAuthoritativeIntegrationTest extends TestCase
{
    use RefreshDatabase;

    public function test_seed_three_clinics_dry_run_does_not_mutate_database(): void
    {
        $exit = Artisan::call('dentra:seed-three-clinics', ['--dry-run' => true]);
        $this->assertSame(0, $exit);

        $this->assertSame(0, Tenant::count());
        $this->assertSame(0, User::count());
        $this->assertSame(0, Patient::withoutGlobalScopes()->count());
    }

    public function test_seed_three_clinics_populates_all_three_authoritative_scenarios(): void
    {
        $exit = Artisan::call('dentra:seed-three-clinics', ['--apply' => true]);
        $this->assertSame(0, $exit);

        // 1. Clinic A (Active Pro)
        $clinicA = Tenant::where('xoftware_org_id', 'f71680b9-fa6a-4781-8261-25961b332203')->first();
        $this->assertNotNull($clinicA);
        $this->assertSame('DENTRA QA Clinic A', $clinicA->name);
        $this->assertSame('dentra-qa-clinic-a', $clinicA->slug);

        $subA = TenantSubscription::withoutGlobalScopes()->where('tenant_id', $clinicA->id)->first();
        $this->assertNotNull($subA);
        $this->assertSame('clinic-pro', $subA->plan_code);
        $this->assertSame(SubscriptionState::ACTIVE, $subA->status);
        $this->assertContains('emr', $subA->entitlements);
        $this->assertContains('clinic_billing', $subA->entitlements);

        $branchA = Branch::withoutGlobalScopes()->where('tenant_id', $clinicA->id)->first();
        $this->assertNotNull($branchA);

        $patientsA = Patient::withoutGlobalScopes()->where('tenant_id', $clinicA->id)->get();
        $this->assertCount(25, $patientsA);

        $appsA = Appointment::withoutGlobalScopes()->where('tenant_id', $clinicA->id)->get();
        $this->assertCount(8, $appsA);

        $queueA = QueueTicket::withoutGlobalScopes()->where('tenant_id', $clinicA->id)->get();
        $this->assertCount(6, $queueA);

        $doctorA = User::findByEmail('qa.doctor.clinica@qa.staging.xoftwarex.com');
        $this->assertNotNull($doctorA);
        $this->assertTrue($doctorA->isVerifiedDentist($clinicA->id), 'Seeded Clinic A doctor must hold verified PRC credential standing for DCC/EMR access.');

        // 2. Clinic B (Expired Pro)
        $clinicB = Tenant::where('xoftware_org_id', '15fba33b-edc5-4112-b139-944f19005790')->first();
        $this->assertNotNull($clinicB);
        $this->assertSame('DENTRA QA Clinic B', $clinicB->name);

        $subB = TenantSubscription::withoutGlobalScopes()->where('tenant_id', $clinicB->id)->first();
        $this->assertNotNull($subB);
        $this->assertSame('clinic-pro', $subB->plan_code);
        $this->assertSame(SubscriptionState::EXPIRED, $subB->status);
        $this->assertEmpty($subB->entitlements);

        $patientsB = Patient::withoutGlobalScopes()->where('tenant_id', $clinicB->id)->get();
        $this->assertCount(25, $patientsB);

        // Pre-booked appointments exist
        $appsB = Appointment::withoutGlobalScopes()->where('tenant_id', $clinicB->id)->get();
        $this->assertGreaterThanOrEqual(4, $appsB->count());

        // ZERO active queue post-expiry
        $liveQueueB = QueueTicket::withoutGlobalScopes()
            ->where('tenant_id', $clinicB->id)
            ->whereIn('status', ['waiting', 'called', 'in_consultation'])
            ->count();
        $this->assertSame(0, $liveQueueB);

        // 3. Clinic C (Starter Plan)
        $clinicC = Tenant::where('xoftware_org_id', '04d2d345-7ac6-42da-acc5-07ab2a599f4a')->first();
        $this->assertNotNull($clinicC);
        $this->assertSame('DENTRA QA Clinic C', $clinicC->name);

        $subC = TenantSubscription::withoutGlobalScopes()->where('tenant_id', $clinicC->id)->first();
        $this->assertNotNull($subC);
        $this->assertSame('clinic-starter', $subC->plan_code);
        $this->assertSame(SubscriptionState::ACTIVE, $subC->status);
        $this->assertEqualsCanonicalizing(['patients', 'appointments'], $subC->entitlements);

        // Gated: ZERO clinical encounters and ZERO invoices in Clinic C
        $this->assertSame(0, Invoice::withoutGlobalScopes()->where('tenant_id', $clinicC->id)->count());

        // 4. Test Idempotency (run seeder again produces zero duplicates)
        $exitRepeat = Artisan::call('dentra:seed-three-clinics', ['--apply' => true]);
        $this->assertSame(0, $exitRepeat);
        $this->assertSame(3, Tenant::count());
        $this->assertSame(75, Patient::withoutGlobalScopes()->count());
    }

    public function test_clinic_a_owner_oidc_resolution_succeeds_without_access_denied(): void
    {
        // Apply seed
        Artisan::call('dentra:seed-three-clinics', ['--apply' => true]);

        $controller = app(XoftwareOAuthController::class);

        // Find or resolve user for Dr. Andres Santos
        $user = User::findByEmail('qa.owner.clinica@qa.staging.xoftwarex.com');
        $this->assertNotNull($user);

        // Simulated OIDC claims from Central for Clinic A Owner
        $claims = [
            'sub' => 'usr_6ba2ba93-3af9-4bc6-9f77-aa4753d5f1a0',
            'email' => 'qa.owner.clinica@qa.staging.xoftwarex.com',
            'name' => 'Dr. Andres Santos',
            'organizations' => [
                [
                    'id' => 'f71680b9-fa6a-4781-8261-25961b332203',
                    'uuid' => 'f71680b9-fa6a-4781-8261-25961b332203',
                    'name' => 'DENTRA QA Clinic A',
                    'slug' => 'dentra-qa-clinic-a',
                    'role' => 'owner',
                    'status' => 'active',
                ],
            ],
        ];

        $resolution = $controller->resolveTenantAndRole($user, $claims);

        $this->assertTrue($resolution['authorized'], 'Clinic A owner must be authorized.');
        $this->assertSame('DENTRA QA Clinic A', $resolution['tenant']->name);
        $this->assertSame('f71680b9-fa6a-4781-8261-25961b332203', $resolution['tenant']->xoftware_org_id);
        $this->assertContains($resolution['role'], ['admin', 'org_owner']);
    }

    public function test_clinic_b_historical_read_continuity_oidc_resolution(): void
    {
        Artisan::call('dentra:seed-three-clinics', ['--apply' => true]);

        $controller = app(XoftwareOAuthController::class);

        $user = User::findByEmail('qa.owner.clinicb@qa.staging.xoftwarex.com');
        $this->assertNotNull($user);

        // Central claims with historical_organizations
        $claims = [
            'sub' => 'usr_19b0e159-114f-443e-9ffe-9644f10de0ef',
            'email' => 'qa.owner.clinicb@qa.staging.xoftwarex.com',
            'name' => 'Dr. Victoria Reyes',
            'organizations' => [],
            'historical_organizations' => [
                [
                    'id' => '15fba33b-edc5-4112-b139-944f19005790',
                    'uuid' => '15fba33b-edc5-4112-b139-944f19005790',
                    'name' => 'DENTRA QA Clinic B',
                    'slug' => 'dentra-qa-clinic-b',
                    'role' => 'owner',
                    'subscription_status' => 'expired',
                    'historical_read_continuity' => true,
                    'continuity_mode' => 'historical_read_export_only',
                ],
            ],
        ];

        $resolution = $controller->resolveTenantAndRole($user, $claims);

        $this->assertTrue($resolution['authorized'], 'Clinic B owner must be authorized under historical read continuity.');
        $this->assertSame('15fba33b-edc5-4112-b139-944f19005790', $resolution['tenant']->xoftware_org_id);
    }

    public function test_clinic_c_starter_plan_gates_emr_and_billing(): void
    {
        Artisan::call('dentra:seed-three-clinics', ['--apply' => true]);

        $clinicC = Tenant::where('xoftware_org_id', '04d2d345-7ac6-42da-acc5-07ab2a599f4a')->first();
        $branchC = Branch::withoutGlobalScopes()->where('tenant_id', $clinicC->id)->first();
        $doctorC = User::findByEmail('qa.doctor.clinicc@qa.staging.xoftwarex.com');

        $tCtx = new TenantContext((int) $clinicC->id, (string) $clinicC->slug, (string) $clinicC->name, 'active', (int) $doctorC->id, 'doctor', 'Asia/Manila', 'PHP', $clinicC);
        $bCtx = new BranchContext((int) $branchC->id, (int) $clinicC->id, (string) $branchC->name, 'active', (int) $doctorC->id, 'doctor', false, $branchC);

        $capabilityResolver = app(CapabilityResolver::class);

        // Patients & Appointments are permitted in Starter
        $this->assertTrue($capabilityResolver->can($doctorC, 'patients.view', $tCtx, $bCtx));
        $this->assertTrue($capabilityResolver->can($doctorC, 'appointments.view', $tCtx, $bCtx));

        // EMR & Billing are strictly GATED in Starter
        $this->assertFalse($capabilityResolver->can($doctorC, 'clinical_records.read', $tCtx, $bCtx), 'EMR must be gated on Starter');
        $this->assertFalse($capabilityResolver->can($doctorC, 'clinical_records.write', $tCtx, $bCtx), 'EMR write must be gated on Starter');
        $this->assertFalse($capabilityResolver->can($doctorC, 'billing.view', $tCtx, $bCtx), 'Billing must be gated on Starter');
        $this->assertFalse($capabilityResolver->can($doctorC, 'billing.write', $tCtx, $bCtx), 'Billing write must be gated on Starter');
    }

    public function test_seeded_qa_doctors_are_verified_via_domain_method_and_block_mass_assignment(): void
    {
        Artisan::call('dentra:seed-three-clinics', ['--apply' => true]);

        $clinics = [
            [
                'org_id' => 'f71680b9-fa6a-4781-8261-25961b332203',
                'owner_email' => 'qa.owner.clinica@qa.staging.xoftwarex.com',
                'doctor_email' => 'qa.doctor.clinica@qa.staging.xoftwarex.com',
            ],
            [
                'org_id' => '15fba33b-edc5-4112-b139-944f19005790',
                'owner_email' => 'qa.owner.clinicb@qa.staging.xoftwarex.com',
                'doctor_email' => 'qa.doctor.clinicb@qa.staging.xoftwarex.com',
            ],
            [
                'org_id' => '04d2d345-7ac6-42da-acc5-07ab2a599f4a',
                'owner_email' => 'qa.owner.clinicc@qa.staging.xoftwarex.com',
                'doctor_email' => 'qa.doctor.clinicc@qa.staging.xoftwarex.com',
            ],
        ];

        foreach ($clinics as $entry) {
            $tenant = Tenant::where('xoftware_org_id', $entry['org_id'])->firstOrFail();
            $owner = User::findByEmail($entry['owner_email']);
            $doctor = User::findByEmail($entry['doctor_email']);

            $this->assertNotNull($owner);
            $this->assertNotNull($doctor);

            $profile = DentistProfile::where('tenant_id', $tenant->id)
                ->where('user_id', $doctor->id)
                ->firstOrFail();

            $this->assertTrue($profile->isVerified(), "QA doctor {$entry['doctor_email']} must be verified");
            $this->assertSame('verified', $profile->verification_status);
            $this->assertNotNull($profile->verified_at);
            $this->assertSame((int) $owner->id, (int) $profile->verified_by_user_id);
        }

        // Direct credential mutation bypassing markVerifiedBy() must fail closed
        $tenantA = Tenant::where('xoftware_org_id', 'f71680b9-fa6a-4781-8261-25961b332203')->firstOrFail();
        $doctorA = User::findByEmail('qa.doctor.clinica@qa.staging.xoftwarex.com');
        $profileA = DentistProfile::where('tenant_id', $tenantA->id)
            ->where('user_id', $doctorA->id)
            ->firstOrFail();

        $this->expectException(DomainException::class);
        $this->expectExceptionMessage('UNAUTHORIZED_CREDENTIAL_MUTATION');

        $profileA->verification_status = 'revoked';
        $profileA->save();
    }
}
