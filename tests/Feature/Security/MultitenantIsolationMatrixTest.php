<?php

namespace Tests\Feature\Security;

use App\Domains\Appointment\Actions\ReviewPatientRescheduleRequestAction;
use App\Models\Appointment;
use App\Models\AppointmentRescheduleRequest;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DataExport;
use App\Models\Patient;
use App\Models\PushSubscription;
use App\Models\SseEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\VisitAttachment;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Redis;
use Tests\TestCase;

class MultitenantIsolationMatrixTest extends TestCase
{
    use RefreshDatabase;

    private function createTenantWithOwner(string $slug, string $name, string $email): array
    {
        $tenant = Tenant::create([
            'name' => $name,
            'slug' => $slug,
            'status' => 'active',
            'operations_mode' => 'team_based',
        ]);

        TenantSubscription::create([
            'tenant_id' => $tenant->id,
            'plan_code' => 'clinic-pro',
            'status' => 'active',
            'effective_from' => now()->subDay(),
            'expires_at' => now()->addDays(30),
        ]);

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => "{$name} Main",
            'slug' => "{$slug}-main",
            'status' => 'active',
        ]);

        $user = User::factory()->create([
            'email' => $email,
            'status' => 'active',
            'role' => 'admin',
        ]);

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
            'role' => 'org_owner',
            'status' => 'active',
        ]);

        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $user->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        return [$tenant, $branch, $user];
    }

    public function test_three_tenant_isolation_matrix_enforces_boundaries_and_preserves_db(): void
    {
        [$tenantA, $branchA, $userA] = $this->createTenantWithOwner('clinic-a', 'Clinic A', 'owner-a@example.test');
        [$tenantB, $branchB, $userB] = $this->createTenantWithOwner('clinic-b', 'Clinic B', 'owner-b@example.test');
        [$tenantC, $branchC, $userC] = $this->createTenantWithOwner('clinic-c', 'Clinic C', 'owner-c@example.test');

        $patientA = Patient::withoutGlobalScopes()->create([
            'tenant_id' => $tenantA->id,
            'branch_id' => $branchA->id,
            'chart_number' => 'CH-A-001',
            'first_name' => 'Alice',
            'last_name' => 'Alpha',
        ]);
        $patientB = Patient::withoutGlobalScopes()->create([
            'tenant_id' => $tenantB->id,
            'branch_id' => $branchB->id,
            'chart_number' => 'CH-B-001',
            'first_name' => 'Bob',
            'last_name' => 'Beta',
        ]);

        $day = now()->addDays(2);
        while ($day->isSunday()) {
            $day->addDay();
        }
        $apptB = Appointment::withoutGlobalScopes()->create([
            'tenant_id' => $tenantB->id,
            'branch_id' => $branchB->id,
            'patient_id' => $patientB->id,
            'dentist_user_id' => $userB->id,
            'purpose' => 'Checkup',
            'appointment_day' => $day->toDateString(),
            'scheduled_start_at' => $day->copy()->setTime(10, 0),
            'scheduled_end_at' => $day->copy()->setTime(10, 30),
            'duration_minutes' => 30,
            'status' => 'confirmed',
            'booked_by_user_id' => $userB->id,
        ]);

        $apptA = Appointment::withoutGlobalScopes()->create([
            'tenant_id' => $tenantA->id,
            'branch_id' => $branchA->id,
            'patient_id' => $patientA->id,
            'dentist_user_id' => $userA->id,
            'purpose' => 'Cleaning',
            'appointment_day' => $day->toDateString(),
            'scheduled_start_at' => $day->copy()->setTime(11, 0),
            'scheduled_end_at' => $day->copy()->setTime(11, 30),
            'duration_minutes' => 30,
            'status' => 'confirmed',
            'booked_by_user_id' => $userA->id,
        ]);

        $reqA = AppointmentRescheduleRequest::withoutGlobalScopes()->create([
            'tenant_id' => $tenantA->id,
            'branch_id' => $branchA->id,
            'appointment_id' => $apptA->id,
            'patient_id' => $patientA->id,
            'original_day' => $day->toDateString(),
            'original_start_at' => $day->copy()->setTime(11, 0),
            'original_end_at' => $day->copy()->setTime(11, 30),
            'original_duration_minutes' => 30,
            'original_status' => 'confirmed',
            'expected_revision' => 1,
            'requested_day' => $day->copy()->addDay()->toDateString(),
            'status' => 'pending',
        ]);

        $docB = VisitAttachment::withoutGlobalScopes()->create([
            'tenant_id' => $tenantB->id,
            'branch_id' => $branchB->id,
            'patient_id' => $patientB->id,
            'uploaded_by_user_id' => $userB->id,
            'attachment_type' => 'document',
            'file_name' => 'secret-b.pdf',
            'mime_type' => 'application/pdf',
            'file_size' => 128,
            'file_path' => "tenants/{$tenantB->id}/patients/{$patientB->id}/secret-b.pdf",
        ]);

        $exportB = DataExport::withoutGlobalScopes()->create([
            'tenant_id' => $tenantB->id,
            'requested_by_user_id' => $userB->id,
            'type' => 'patients',
            'format' => 'csv',
            'status' => 'completed',
            'file_path' => "tenants/{$tenantB->id}/exports/patients.csv",
        ]);

        $sessionA = ['active_tenant_id' => $tenantA->id, 'active_branch_id' => $branchA->id];

        // 1. Tenant A reads own patient -> 200
        $this->actingAs($userA)->withSession($sessionA)
            ->get("/app/patients/{$patientA->id}")
            ->assertStatus(200);

        // 2. Tenant A reads Tenant B patient -> 404
        $this->actingAs($userA)->withSession($sessionA)
            ->get("/app/patients/{$patientB->id}")
            ->assertStatus(404);

        // 3. Tenant A attempts to reschedule Tenant B appointment -> blocked & DB unchanged
        $this->actingAs($userA)->withSession($sessionA)
            ->patchJson("/app/appointments/{$apptB->id}/reschedule", [
                'appointment_day' => $day->copy()->addDay()->toDateString(),
                'start_time' => '14:00',
                'expected_revision' => 1,
            ])
            ->assertStatus(404);
        $this->assertSame($day->toDateString(), $apptB->fresh()->appointment_day->toDateString());

        // 4. Tenant B attempts to approve Tenant A reschedule request -> blocked & DB unchanged
        $this->actingAs($userB)->withSession(['active_tenant_id' => $tenantB->id, 'active_branch_id' => $branchB->id])
            ->postJson("/app/appointments/reschedule-requests/{$reqA->id}/approve")
            ->assertStatus(404);
        $this->assertSame('pending', $reqA->fresh()->status);

        // 5. Tenant C attempts to access Tenant B document -> blocked
        $this->actingAs($userC)->withSession(['active_tenant_id' => $tenantC->id, 'active_branch_id' => $branchC->id])
            ->get("/app/patients/{$patientB->id}/documents/{$docB->id}")
            ->assertStatus(404);

        // 6. Tenant A attempts to download Tenant B export -> blocked
        $this->actingAs($userA)->withSession($sessionA)
            ->get("/app/exports/{$exportB->id}/download")
            ->assertStatus(404);

        // 7. Unauthorized tenant switch -> 403 & session stays on Tenant A
        $resSwitch = $this->actingAs($userA)->withSession($sessionA)
            ->postJson('/app/context/switch-tenant', ['tenant_id' => $tenantB->id]);
        $resSwitch->assertStatus(403);
        $this->assertSame($tenantA->id, session('active_tenant_id'));

        // 8. Missing tenant context fails closed
        $userNoTenant = User::factory()->create(['status' => 'active', 'role' => 'staff']);
        $this->actingAs($userNoTenant)->get('/app/patients')->assertStatus(403);

        // 9. Authorized platform operator allowed on /app/platform
        $platformOp = User::factory()->create([
            'email' => 'platform-op@example.test',
            'status' => 'active',
            'role' => 'system',
            'is_platform_operator' => true,
        ]);
        $this->actingAs($platformOp)->get('/app/platform')->assertStatus(200);
    }

    public function test_sse_stream_blocks_cross_tenant_events_and_rejects_foreign_branch_for_org_owner(): void
    {
        [$tenantA, $branchA, $userA] = $this->createTenantWithOwner('sse-a', 'SSE A', 'sse-a@example.test');
        [$tenantB, $branchB] = $this->createTenantWithOwner('sse-b', 'SSE B', 'sse-b@example.test');

        $eventB = SseEvent::create([
            'tenant_id' => $tenantB->id,
            'branch_id' => $branchB->id,
            'event_type' => 'notification.created',
            'payload' => ['secret' => 'tenant-b-only'],
            'created_at' => now(),
        ]);

        // Cross-tenant branch_id query rejected even for org_owner
        $this->actingAs($userA)
            ->withSession(['active_tenant_id' => $tenantA->id, 'active_branch_id' => 0])
            ->get("/api/v1/sse?branch_id={$branchB->id}")
            ->assertStatus(403);

        // Tenant A SSE stream never receives Tenant B event
        $response = $this->actingAs($userA)
            ->withSession(['active_tenant_id' => $tenantA->id, 'active_branch_id' => $branchA->id])
            ->get("/api/v1/sse?last_event_id=" . ($eventB->id - 1), ['X-SSE-Test-Mode' => 'true']);
        $response->assertStatus(200);
        $content = $response->streamedContent();
        $this->assertStringNotContainsString('tenant-b-only', $content);
    }

    public function test_inactive_branch_override_multi_tenant_reset_and_logout_push_cleanup(): void
    {
        [$tenantA, $branchA, $ownerA] = $this->createTenantWithOwner('guard-a', 'Guard A', 'guard-a@example.test');
        [$tenantB, $branchB] = $this->createTenantWithOwner('guard-b', 'Guard B', 'guard-b@example.test');

        $inactiveBranchA = Branch::create([
            'tenant_id' => $tenantA->id,
            'name' => 'Inactive A',
            'slug' => 'inactive-a',
            'status' => 'inactive',
        ]);

        // 1. ResolveBranchContext blocks inactive branch via X-Branch-Id even for org_owner
        $this->actingAs($ownerA)
            ->withSession(['active_tenant_id' => $tenantA->id, 'active_branch_id' => $branchA->id])
            ->getJson('/app/patients', ['X-Branch-Id' => (string) $inactiveBranchA->id])
            ->assertStatus(403);

        // 2. Multi-tenant invited_local password reset blocked from Clinic A admin
        $sharedUser = User::factory()->create(['email' => 'shared@example.test', 'status' => 'active', 'role' => 'staff']);
        TenantMembership::create(['tenant_id' => $tenantA->id, 'user_id' => $sharedUser->id, 'role' => 'staff', 'status' => 'active']);
        TenantMembership::create(['tenant_id' => $tenantB->id, 'user_id' => $sharedUser->id, 'role' => 'staff', 'status' => 'active']);

        $resReset = $this->actingAs($ownerA)
            ->withSession(['active_tenant_id' => $tenantA->id, 'active_branch_id' => $branchA->id])
            ->postJson("/app/foundation/members/{$sharedUser->id}/reset-password");
        $this->assertSame(422, $resReset->status(), $resReset->getContent());
        $resReset->assertJsonPath('is_multi_tenant_protected', true);

        // 3. Logout revokes PushSubscription across ALL tenants matching endpoint
        $endpoint = 'https://push.example.test/sub/multi-tenant-123';
        $subA = PushSubscription::create([
            'tenant_id' => $tenantA->id,
            'user_id' => $sharedUser->id,
            'endpoint' => $endpoint,
            'endpoint_hash' => hash('sha256', $endpoint),
            'public_key' => 'key-a',
            'auth_token' => 'auth-a',
            'status' => 'active',
            'last_seen_at' => now(),
        ]);
        $subB = PushSubscription::create([
            'tenant_id' => $tenantB->id,
            'user_id' => $sharedUser->id,
            'endpoint' => $endpoint,
            'endpoint_hash' => hash('sha256', $endpoint),
            'public_key' => 'key-b',
            'auth_token' => 'auth-b',
            'status' => 'active',
            'last_seen_at' => now(),
        ]);

        $this->actingAs($sharedUser)
            ->withSession(['active_tenant_id' => $tenantB->id, 'active_branch_id' => $branchB->id])
            ->post('/logout', ['push_endpoint' => $endpoint])
            ->assertRedirect('/login');

        $this->assertSame('revoked', $subA->fresh()->status);
        $this->assertSame('revoked', $subB->fresh()->status);

        // 4. Context switch publishes dentra:sse:revoke
        $mockClient = new class {
            public array $calls = [];
            public function rawCommand(string $cmd, string $ch, string $msg): int
            {
                $this->calls[] = [$cmd, $ch, $msg];
                return 1;
            }
        };
        $mockConn = \Mockery::mock();
        $mockConn->shouldReceive('client')->andReturn($mockClient);
        Redis::shouldReceive('connection')->andReturn($mockConn);

        $this->actingAs($ownerA)
            ->withSession(['active_tenant_id' => $tenantA->id, 'active_branch_id' => $branchA->id])
            ->postJson('/app/context/switch-branch', ['branch_id' => $branchA->id])
            ->assertStatus(200);

        $this->assertNotEmpty($mockClient->calls);
        $this->assertSame('PUBLISH', $mockClient->calls[0][0]);
        $this->assertSame('dentra:sse:revoke', $mockClient->calls[0][1]);
    }
}
