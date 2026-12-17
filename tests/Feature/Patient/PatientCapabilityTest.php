<?php

namespace Tests\Feature\Patient;

use App\Context\TenantContext;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Domains\Subscription\Services\CapabilityResolverService;
use App\Models\Patient;
use App\Models\Tenant;
use App\Models\TenantSubscription;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PatientCapabilityTest extends TestCase
{
    use RefreshDatabase;

    private CapabilityResolverService $resolver;
    private Tenant $tenant;
    private User $doctor;
    private Patient $patient;

    protected function setUp(): void
    {
        parent::setUp();
        MockSubscriptionProvider::clearOverrides();

        $this->resolver = app(CapabilityResolverService::class);

        $this->tenant = Tenant::create(['name' => 'Subscription Test Clinic', 'slug' => 'sub-clinic', 'status' => 'active']);
        $this->doctor = User::create([
            'first_name' => 'Doctor',
            'last_name' => 'Test',
            'email' => 'doctor@subclinic.ph',
            'password' => bcrypt('password'),
            'status' => 'active',
        ]);

        $this->patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => '2026-00001',
            'first_name' => 'Test',
            'last_name' => 'Patient',
            'status' => 'active',
        ]);
    }

    public function test_active_subscription_has_full_operational_access(): void
    {
        $tenantCtx = new TenantContext($this->tenant->id, $this->tenant->slug, $this->tenant->name, 'active', $this->doctor->id, 'doctor');

        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'pro',
            'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subMonth(),
            'expires_at' => now()->addYear(),
            'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations']
        ]);

        $this->assertTrue($this->resolver->can($this->doctor, 'patients.list', $tenantCtx));
        $this->assertTrue($this->resolver->can($this->doctor, 'patients.create', $tenantCtx));
        $this->assertTrue($this->resolver->can($this->doctor, 'patients.edit', $tenantCtx, null, $this->patient));
        $this->assertTrue($this->resolver->can($this->doctor, 'patients.view', $tenantCtx, null, $this->patient));
    }

    public function test_scheduled_cancellation_while_still_active_retains_full_operational_access(): void
    {
        $tenantCtx = new TenantContext($this->tenant->id, $this->tenant->slug, $this->tenant->name, 'active', $this->doctor->id, 'doctor');

        // Status is CANCELLED, but expires_at is 16 days in the future (e.g. today: Dec 15, expires: Dec 31)
        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'pro',
            'status' => SubscriptionState::CANCELLED,
            'effective_from' => now()->subMonth(),
            'expires_at' => now()->addDays(16),
            'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations']
        ]);

        // MUST retain operational access until effective expiration date
        $this->assertTrue(
            $this->resolver->can($this->doctor, 'patients.list', $tenantCtx),
            'patients.list must NOT be blocked when cancellation is scheduled in the future.'
        );
        $this->assertTrue(
            $this->resolver->can($this->doctor, 'patients.create', $tenantCtx),
            'patients.create must remain permitted when cancellation is scheduled in the future.'
        );
        $this->assertTrue(
            $this->resolver->can($this->doctor, 'patients.edit', $tenantCtx, null, $this->patient),
            'patients.edit must remain permitted when cancellation is scheduled in the future.'
        );
    }

    public function test_scheduled_cancellation_blocks_writes_and_list_once_expiration_date_elapses(): void
    {
        $tenantCtx = new TenantContext($this->tenant->id, $this->tenant->slug, $this->tenant->name, 'active', $this->doctor->id, 'doctor');

        // Status is CANCELLED, and expires_at has passed (yesterday)
        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'pro',
            'status' => SubscriptionState::CANCELLED,
            'effective_from' => now()->subMonth(),
            'expires_at' => now()->subDay(),
            'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations']
        ]);

        // Effective cancellation has occurred -> write operations and list are blocked
        $this->assertFalse(
            $this->resolver->can($this->doctor, 'patients.list', $tenantCtx),
            'patients.list must be blocked once scheduled cancellation expiration date has passed.'
        );
        $this->assertFalse(
            $this->resolver->can($this->doctor, 'patients.create', $tenantCtx),
            'patients.create must be blocked once scheduled cancellation expiration date has passed.'
        );
        $this->assertFalse(
            $this->resolver->can($this->doctor, 'patients.edit', $tenantCtx, null, $this->patient)
        );
    }

    public function test_grace_period_retains_full_operational_access(): void
    {
        $tenantCtx = new TenantContext($this->tenant->id, $this->tenant->slug, $this->tenant->name, 'active', $this->doctor->id, 'doctor');

        // Subscription expired 2 days ago, but grace period ends in 5 days
        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'pro',
            'status' => SubscriptionState::EXPIRING,
            'effective_from' => now()->subMonth(),
            'expires_at' => now()->subDays(2),
            'grace_period_ends_at' => now()->addDays(5),
            'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations']
        ]);

        $this->assertTrue($this->resolver->can($this->doctor, 'patients.list', $tenantCtx));
        $this->assertTrue($this->resolver->can($this->doctor, 'patients.create', $tenantCtx));
        $this->assertTrue($this->resolver->can($this->doctor, 'patients.edit', $tenantCtx, null, $this->patient));
    }

    public function test_expired_subscription_blocks_mutations_and_patient_list(): void
    {
        $tenantCtx = new TenantContext($this->tenant->id, $this->tenant->slug, $this->tenant->name, 'active', $this->doctor->id, 'doctor');

        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'pro',
            'status' => SubscriptionState::EXPIRED,
            'effective_from' => now()->subMonths(2),
            'expires_at' => now()->subMonth(),
            'grace_period_ends_at' => now()->subWeeks(2),
            'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations']
        ]);

        $this->assertFalse($this->resolver->can($this->doctor, 'patients.list', $tenantCtx));
        $this->assertFalse($this->resolver->can($this->doctor, 'patients.create', $tenantCtx));
        $this->assertFalse($this->resolver->can($this->doctor, 'patients.edit', $tenantCtx, null, $this->patient));

        // Individual view is allowed
        $this->assertTrue($this->resolver->can($this->doctor, 'patients.view', $tenantCtx, null, $this->patient));
    }

    public function test_tenant_lifecycle_vs_subscription_lifecycle(): void
    {
        TenantSubscription::updateOrCreate(
            ['tenant_id' => $this->tenant->id],
            [
                'plan_code' => 'pro',
                'status' => SubscriptionState::ACTIVE,
                'effective_from' => now()->subMonth(),
                'expires_at' => now()->addYear(),
                'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations'],
                'last_synced_at' => now(),
            ]
        );

        // Tenant is suspended
        $suspendedCtx = new TenantContext($this->tenant->id, $this->tenant->slug, $this->tenant->name, 'suspended', $this->doctor->id, 'doctor');
        $this->assertFalse($this->resolver->can($this->doctor, 'patients.list', $suspendedCtx));
        $this->assertFalse($this->resolver->can($this->doctor, 'patients.create', $suspendedCtx));

        // Data export allowed for admin on suspended tenant per Gate 0 Part 8.2
        $adminSuspendedCtx = new TenantContext($this->tenant->id, $this->tenant->slug, $this->tenant->name, 'suspended', $this->doctor->id, 'admin');
        $this->assertTrue($this->resolver->can($this->doctor, 'data.export', $adminSuspendedCtx));

        // Tenant is closed
        $closedCtx = new TenantContext($this->tenant->id, $this->tenant->slug, $this->tenant->name, 'closed', $this->doctor->id, 'doctor');
        $this->assertFalse($this->resolver->can($this->doctor, 'patients.list', $closedCtx));
        $this->assertFalse($this->resolver->can($this->doctor, 'patients.view', $closedCtx, null, $this->patient));
        $this->assertFalse($this->resolver->can($this->doctor, 'patients.create', $closedCtx));
    }
}
