<?php

namespace Tests\Feature;

use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\DentistProfile;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class CapabilityResolverTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    public function test_doctor_can_write_clinical_records_but_staff_cannot(): void
    {
        $resolver = app(CapabilityResolver::class);

        $tenant = Tenant::create(['name' => 'Metro Clinic', 'slug' => 'metro', 'status' => 'active']);

        $admin = User::create(['first_name' => 'Clinic', 'last_name' => 'Owner', 'role' => 'admin', 'status' => 'active']);
        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $admin->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $doctor = User::create(['first_name' => 'Doc', 'last_name' => 'Watson', 'role' => 'doctor', 'status' => 'active']);
        $doctorMembership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $doctor->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $profile = DentistProfile::create([
            'tenant_id' => $tenant->id,
            'user_id' => $doctor->id,
            'license_number' => 'DENT-12345',
        ]);
        $profile->verify($admin);

        $staff = User::create(['first_name' => 'Sam', 'last_name' => 'Staff', 'role' => 'staff', 'status' => 'active']);
        $staffMembership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $staff->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        // When Doctor is active
        $doctorCtx = TenantContext::fromMembership($tenant, $doctor, $doctorMembership);
        $this->assertTrue($resolver->can($doctor, 'clinical_records.write', $doctorCtx));
        $this->assertTrue($resolver->can($doctor, 'visits.open', $doctorCtx));

        // When Staff is active
        $staffCtx = TenantContext::fromMembership($tenant, $staff, $staffMembership);
        $this->assertFalse($resolver->can($staff, 'clinical_records.write', $staffCtx));
        $this->assertFalse($resolver->can($staff, 'visits.open', $staffCtx));
    }

    public function test_expired_subscription_resolves_read_capabilities_but_denies_write_capabilities(): void
    {
        $resolver = app(CapabilityResolver::class);

        $tenant = Tenant::create(['name' => 'Expired Clinic', 'slug' => 'exp', 'status' => 'active']);
        $admin = User::create(['first_name' => 'Adam', 'last_name' => 'Admin', 'role' => 'admin', 'status' => 'active']);
        $membership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $admin->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $ctx = TenantContext::fromMembership($tenant, $admin, $membership);

        // Configure Pro subscription as EXPIRED (historical Pro billing reads + export remain permitted; writes denied)
        MockSubscriptionProvider::setMockOverride((int) $tenant->id, new TenantEffectiveAccess(
            state: SubscriptionState::EXPIRED,
            planCode: 'clinic-pro',
            entitlements: ['clinic_billing' => true, 'data_export' => true]
        ));

        // Read is TRUE
        $this->assertTrue($resolver->can($admin, 'patients.view', $ctx));
        $this->assertTrue($resolver->can($admin, 'billing.view', $ctx));
        $this->assertTrue($resolver->can($admin, 'reports.view', $ctx));

        // Export is guaranteed TRUE even when expired
        $this->assertTrue($resolver->can($admin, 'data.export', $ctx));

        // Write is FALSE
        $this->assertFalse($resolver->can($admin, 'patients.create', $ctx));
        $this->assertFalse($resolver->can($admin, 'patients.edit', $ctx));
        $this->assertFalse($resolver->can($admin, 'appointments.create', $ctx));
        $this->assertFalse($resolver->can($admin, 'billing.write', $ctx));
    }

    public function test_inactive_user_is_denied_all_capabilities(): void
    {
        $resolver = app(CapabilityResolver::class);

        $tenant = Tenant::create(['name' => 'Active Clinic', 'slug' => 'act', 'status' => 'active']);
        $suspendedUser = User::create(['first_name' => 'Bad', 'last_name' => 'Actor', 'role' => 'admin', 'status' => 'suspended']);
        $membership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $suspendedUser->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $ctx = TenantContext::fromMembership($tenant, $suspendedUser, $membership);

        $this->assertFalse($resolver->can($suspendedUser, 'patients.view', $ctx));
        $this->assertFalse($resolver->can($suspendedUser, 'data.export', $ctx));
    }
}
