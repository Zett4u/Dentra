<?php

namespace Tests\Feature\Security;

use App\Models\Tenant;
use App\Models\User;
use App\Services\Audit\SecurityAuditService;
use App\Services\Support\SupportAccessService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use RuntimeException;
use Tests\TestCase;

class SupportAccessBoundaryTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;
    private User $supportUser;
    private User $granterUser;
    private SupportAccessService $service;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenant = Tenant::create([
            'name' => 'Support Access Test Clinic',
            'slug' => 'support-clinic',
            'status' => 'active',
        ]);

        $this->supportUser = User::create([
            'first_name' => 'Super',
            'last_name' => 'Admin',
            'email' => 'support@xoftware.com',
            'password' => bcrypt('secret'),
            'status' => 'active',
        ]);

        $this->granterUser = User::create([
            'first_name' => 'Clinic',
            'last_name' => 'Owner',
            'email' => 'owner@clinic.com',
            'password' => bcrypt('secret'),
            'status' => 'active',
        ]);

        $this->service = app(SupportAccessService::class);
    }

    public function test_super_admin_cannot_access_tenant_without_explicit_grant(): void
    {
        $this->assertFalse($this->service->hasActiveSupportGrant($this->tenant->id, $this->supportUser->id));

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage("Unauthorized support access attempt for tenant {$this->tenant->id} (fail-closed).");

        $this->service->executeWithSupportAccess(
            $this->tenant->id,
            $this->supportUser->id,
            'inspect_tenant_billing',
            fn () => 'data'
        );
    }

    public function test_explicit_support_grant_permits_time_bounded_audited_access(): void
    {
        $grant = $this->service->grantSupportAccess(
            tenantId: $this->tenant->id,
            supportUserId: $this->supportUser->id,
            grantedByUserId: $this->granterUser->id,
            reason: 'Investigating billing calculation ticket #4921',
            durationMinutes: 30
        );

        $this->assertNotNull($grant->id);
        $this->assertTrue($this->service->hasActiveSupportGrant($this->tenant->id, $this->supportUser->id));

        // Execution succeeds
        $result = $this->service->executeWithSupportAccess(
            $this->tenant->id,
            $this->supportUser->id,
            'inspect_tenant_billing',
            fn () => 'billing_records_inspected'
        );

        $this->assertEquals('billing_records_inspected', $result);
    }

    public function test_revoked_support_grant_immediately_fails_closed(): void
    {
        $grant = $this->service->grantSupportAccess(
            tenantId: $this->tenant->id,
            supportUserId: $this->supportUser->id,
            grantedByUserId: $this->granterUser->id,
            reason: 'Maintenance',
            durationMinutes: 60
        );

        $this->assertTrue($this->service->hasActiveSupportGrant($this->tenant->id, $this->supportUser->id));

        // Revoke the grant
        $this->service->revokeSupportAccess($grant->id, $this->granterUser->id);

        $this->assertFalse($this->service->hasActiveSupportGrant($this->tenant->id, $this->supportUser->id));

        $this->expectException(RuntimeException::class);
        $this->service->executeWithSupportAccess(
            $this->tenant->id,
            $this->supportUser->id,
            'attempt_after_revocation',
            fn () => 'should_fail'
        );
    }

    public function test_expired_support_grant_fails_closed(): void
    {
        $grant = $this->service->grantSupportAccess(
            tenantId: $this->tenant->id,
            supportUserId: $this->supportUser->id,
            grantedByUserId: $this->granterUser->id,
            reason: 'Short audit window',
            durationMinutes: 10
        );

        // Fast-forward past expiration
        $this->travel(15)->minutes();

        $this->assertFalse($this->service->hasActiveSupportGrant($this->tenant->id, $this->supportUser->id));

        $this->expectException(RuntimeException::class);
        $this->service->executeWithSupportAccess(
            $this->tenant->id,
            $this->supportUser->id,
            'attempt_after_expiry',
            fn () => 'should_fail'
        );
    }
}
