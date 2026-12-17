<?php

namespace Tests\Feature\AsyncOperations;

use App\Jobs\SendStaffPasswordResetEmailJob;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Queue;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class AsyncPasswordResetAndQueueReconciliationTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    public function test_clinic_staff_password_reset_dispatches_async_job(): void
    {
        Queue::fake([SendStaffPasswordResetEmailJob::class]);

        $tenant = Tenant::create([
            'name' => 'Async Test Clinic',
            'slug' => 'async-test-clinic',
            'status' => 'active',
        ]);

        $admin = User::create([
            'first_name' => 'Admin',
            'last_name' => 'User',
            'role' => 'admin',
            'status' => 'active',
            'password' => bcrypt('AdminPassword123!'),
        ]);
        $admin->setEmailAddress('admin@asynctest.com');
        $admin->save();

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $admin->id,
            'role' => 'admin',
            'status' => 'active',
        ]);

        $staff = User::create([
            'first_name' => 'Staff',
            'last_name' => 'Member',
            'role' => 'staff',
            'status' => 'active',
            'password' => bcrypt('StaffPassword123!'),
        ]);
        $staff->setEmailAddress('staff@asynctest.com');
        $staff->save();

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $staff->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $response = $this->actingAs($admin)
            ->withSession([
                'active_tenant_id' => $tenant->id,
                'active_tenant_slug' => $tenant->slug,
            ])
            ->postJson("/app/foundation/members/{$staff->id}/reset-password");

        $response->assertOk()
            ->assertJson([
                'success' => true,
                'is_oidc_only' => false,
            ]);

        Queue::assertPushed(SendStaffPasswordResetEmailJob::class, function ($job) use ($staff, $tenant) {
            return $job->recipientEmail === $staff->email
                && $job->tenantId === $tenant->id;
        });
    }

    public function test_queue_reconciliation_command_runs_safely_in_report_only_mode(): void
    {
        $exitCode = Artisan::call('clinic:reconcile-queue', [
            '--report-only' => true,
        ]);

        $this->assertEquals(0, $exitCode);

        $this->assertDatabaseHas('security_audit_events', [
            'action' => 'queue.reconciliation_audit',
            'resource_type' => 'queue_reconciliation',
        ]);
    }
}
