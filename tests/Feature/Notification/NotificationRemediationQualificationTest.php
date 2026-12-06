<?php

declare(strict_types=1);

namespace Tests\Feature\Notification;

use App\Domains\Notification\Services\ActionItemService;
use App\Domains\Notification\Services\NotificationOrchestratorService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Realtime\Contracts\RedisStreamServiceInterface;
use App\Domains\Realtime\Services\OutboxRelayService;
use App\Domains\Realtime\Services\RedisStreamService;
use App\Models\ActionItem;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalFollowUp;
use App\Models\Notification;
use App\Models\Patient;
use App\Models\PatientAvailabilityInvitation;
use App\Models\SseEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Redis;
use Illuminate\Support\Str;
use Mockery;
use Tests\TestCase;

class NotificationRemediationQualificationTest extends TestCase
{
    use DatabaseTransactions;

    private function createTenantWorkspace(): array
    {
        $tenant = Tenant::create([
            'name' => 'Qual Clinic '.Str::random(5),
            'slug' => 'qual-'.Str::random(6),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $branchA = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Branch A',
            'slug' => 'ba-'.Str::random(5),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $branchB = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Branch B',
            'slug' => 'bb-'.Str::random(5),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        return [$tenant, $branchA, $branchB];
    }

    private function makeUser(
        Tenant $tenant,
        ?Branch $branch,
        string $role = 'staff',
        string $membershipRole = 'staff',
        bool $verifiedDoctor = false
    ): User {
        $user = User::create([
            'first_name' => 'Qual',
            'last_name' => Str::random(5),
            'email' => 'qual.'.Str::random(6).'@example.test',
            'role' => $role,
            'status' => 'active',
            'password' => bcrypt('Secret1234!'),
        ]);

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
            'role' => $membershipRole,
            'status' => 'active',
        ]);

        if ($branch) {
            BranchMembership::create([
                'tenant_id' => $tenant->id,
                'branch_id' => $branch->id,
                'user_id' => $user->id,
                'role' => $membershipRole === 'doctor' ? 'doctor' : 'staff',
                'status' => 'active',
            ]);
        }

        if ($verifiedDoctor) {
            \App\Models\DentistProfile::create([
                'tenant_id' => $tenant->id,
                'user_id' => $user->id,
                'prc_license_number' => 'PRC-'.random_int(100000, 999999),
                'verification_status' => 'verified',
                'is_active' => true,
            ]);
        }

        return $user;
    }

    public function test_batch1_outbox_never_marks_published_when_redis_fails_and_recovers_cleanly(): void
    {
        [$tenant, $branchA] = $this->createTenantWorkspace();
        $user = $this->makeUser($tenant, $branchA);

        $failingRedis = Mockery::mock(RedisStreamServiceInterface::class);
        $failingRedis->shouldReceive('publish')->andReturn(null);

        $realOutbox = new OutboxRelayService($failingRedis);
        $orchestrator = new NotificationOrchestratorService($realOutbox, $failingRedis);

        $notification = $orchestrator->dispatchInApp(
            tenantId: (int) $tenant->id,
            userId: (int) $user->id,
            type: 'appointment.confirmed',
            referenceType: 'appointment',
            referenceId: 501,
            data: [
                'branch_id' => (int) $branchA->id,
                'category' => 'appointments',
                'priority' => 'normal',
                'title' => 'Confirmed',
                'body' => 'Appointment confirmed.',
                'dedup_key' => 'b1-outbox-'.Str::random(8),
            ]
        );

        $event = SseEvent::where('tenant_id', $tenant->id)->latest('id')->firstOrFail();
        $this->assertNull($event->published_at);
        $this->assertNotNull($event->last_publish_error);
        $this->assertEquals(1, $event->publish_attempts);

        // Relay while Redis throws exception -> still unpublished and retryable
        $throwingRedis = Mockery::mock(RedisStreamServiceInterface::class);
        $throwingRedis->shouldReceive('publish')->andThrow(new \RuntimeException('Connection refused'));
        $failingRelay = new OutboxRelayService($throwingRedis);

        $this->assertSame(0, $failingRelay->relayBatch(batchSize: 50, leaseSeconds: 0));
        $event->refresh();
        $this->assertNull($event->published_at);
        $this->assertStringContainsString('Connection refused', (string) $event->last_publish_error);

        // Redis recovers -> relay marks published without duplicating Notification rows
        $event->update(['claim_expires_at' => now()->subSecond()]);
        $healthyRedis = Mockery::mock(RedisStreamServiceInterface::class);
        $healthyRedis->shouldReceive('publish')->once()->andReturn('1700000001-0');
        $recoveringRelay = new OutboxRelayService($healthyRedis);

        $this->assertSame(1, $recoveringRelay->relayBatch(batchSize: 50, leaseSeconds: 60));
        $event->refresh();
        $this->assertNotNull($event->published_at);
        $this->assertNull($event->last_publish_error);
        $this->assertSame(1, Notification::withoutGlobalScopes()->where('id', $notification->id)->count());

        // Subsequent relay run must not re-publish
        $this->assertSame(0, $recoveringRelay->relayBatch(batchSize: 50, leaseSeconds: 60));
    }

    public function test_batch1_redis_stream_reads_beyond_211_entries_and_detects_gaps_for_mysql_fallback(): void
    {
        $service = new RedisStreamService();
        $tenantId = 9001;
        $streamKey = $service->getStreamKey($tenantId);

        // Stream head is id 10, latest tail has ids 220..222 -> requesting cursor 219 must succeed
        Redis::shouldReceive('command')
            ->once()
            ->with('exists', [$streamKey])
            ->andReturn(1);
        Redis::shouldReceive('command')
            ->once()
            ->with('xrange', [$streamKey, '-', '+', 'COUNT', 1])
            ->andReturn(['1-0' => ['id' => '10']]);
        Redis::shouldReceive('command')
            ->once()
            ->with('xrevrange', [$streamKey, '+', '-', 'COUNT', 201])
            ->andReturn([
                '222-0' => ['id' => '222', 'event_type' => 'notification.created', 'payload' => '{"notification_id":222}', 'branch_id' => '1', 'user_id' => '2'],
                '221-0' => ['id' => '221', 'event_type' => 'notification.created', 'payload' => '{"notification_id":221}', 'branch_id' => '1', 'user_id' => '2'],
                '219-0' => ['id' => '219', 'event_type' => 'notification.created', 'payload' => '{"notification_id":219}', 'branch_id' => '1', 'user_id' => '2'],
            ]);

        $events = $service->readEventsAfter($tenantId, 219, 200);
        $this->assertIsArray($events);
        $this->assertCount(2, $events);
        $this->assertSame([221, 222], array_column($events, 'id'));

        // Cursor older than oldest retained Redis entry triggers null (MySQL fallback)
        Redis::shouldReceive('command')->once()->with('exists', [$streamKey])->andReturn(1);
        Redis::shouldReceive('command')->once()->with('xrange', [$streamKey, '-', '+', 'COUNT', 1])->andReturn(['10-0' => ['id' => '50']]);
        $this->assertNull($service->readEventsAfter($tenantId, 40, 200));
    }

    public function test_batch1_sse_authorize_enforces_active_branch_isolation_for_org_owner_and_validates_cursors(): void
    {
        [$tenant, $branchA, $branchB] = $this->createTenantWorkspace();
        $owner = $this->makeUser($tenant, $branchA, 'admin', 'org_owner');
        $patientUser = $this->makeUser($tenant, $branchA, 'patient', 'patient');

        $baseEvent = SseEvent::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branchA->id,
            'event_type' => 'notification.created',
            'payload' => ['notification_id' => 1, 'branch_id' => $branchA->id],
            'created_at' => now(),
            'published_at' => now(),
        ]);

        $branchAEvent = SseEvent::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branchA->id,
            'event_type' => 'notification.created',
            'payload' => ['notification_id' => 2, 'branch_id' => $branchA->id],
            'created_at' => now(),
            'published_at' => now(),
        ]);

        $branchBEvent = SseEvent::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branchB->id,
            'event_type' => 'notification.created',
            'payload' => ['notification_id' => 3, 'branch_id' => $branchB->id],
            'created_at' => now(),
            'published_at' => now(),
        ]);

        $headers = ['X-Sse-Gateway-Secret' => hash_hmac('sha256', 'dentra-sse-gateway', (string) config('app.key'))];
        $sessionA = [
            'active_tenant_id' => $tenant->id,
            'active_tenant_slug' => $tenant->slug,
            'active_branch_id' => $branchA->id,
        ];

        // Even org_owner active in Branch A must only receive Branch A replay (not Branch B)
        $res = $this->actingAs($owner)->withSession($sessionA)->withHeaders($headers)
            ->getJson("/internal/sse/authorize/runtime?last_event_id={$baseEvent->id}");

        $res->assertOk();
        $this->assertSame($branchA->id, $res->json('active_branch_id'));
        $replayedIds = array_column($res->json('initial_events') ?? [], 'id');
        $this->assertContains($branchAEvent->id, $replayedIds);
        $this->assertNotContains($branchBEvent->id, $replayedIds);

        // Invalid cursor -> 422
        $this->actingAs($owner)->withSession($sessionA)->withHeaders($headers)
            ->getJson('/internal/sse/authorize/runtime?last_event_id=abc')
            ->assertStatus(422);

        // Cursor beyond head -> reconciliation_required
        $aheadRes = $this->actingAs($owner)->withSession($sessionA)->withHeaders($headers)
            ->getJson('/internal/sse/authorize/runtime?last_event_id='.(($branchBEvent->id) + 500));
        $aheadRes->assertOk();
        $this->assertSame('reconciliation_required', $aheadRes->json('reconciliation_required.action'));

        // Patient account must not subscribe to staff SSE
        $this->actingAs($patientUser)->withSession($sessionA)->withHeaders($headers)
            ->getJson('/internal/sse/authorize/runtime')
            ->assertStatus(403);
    }

    private function makePatient(Tenant $tenant, ?Branch $branch = null): Patient
    {
        $crypto = app(PatientCryptoService::class);
        $encEmail = $crypto->encryptEmail('qual.'.Str::random(5).'@patient.test');
        $encPhone = $crypto->encryptPhone('0917'.random_int(1000000, 9999999));

        $patient = Patient::create([
            'tenant_id' => $tenant->id,
            'chart_number' => 'QUAL-'.random_int(10000, 99999),
            'first_name' => 'Test',
            'last_name' => 'Patient',
            'dob' => '1992-04-12',
            'gender' => 'female',
            'email_ciphertext' => $encEmail['ciphertext'],
            'email_lookup_hmac' => $encEmail['hmac'],
            'phone_ciphertext' => $encPhone['ciphertext'],
            'phone_lookup_hmac' => $encPhone['hmac'],
            'status' => 'active',
        ]);

        if ($branch) {
            \App\Models\PatientBranchAssignment::create([
                'tenant_id' => $tenant->id,
                'patient_id' => $patient->id,
                'branch_id' => $branch->id,
                'is_primary' => true,
                'assigned_at' => now(),
            ]);
        }

        return $patient;
    }

    public function test_batch2_standard_7day_invitation_reaches_day7_overdue_at_168h_and_expires_token_safely(): void
    {
        [$tenant, $branchA] = $this->createTenantWorkspace();
        $staff = $this->makeUser($tenant, $branchA);
        $patient = $this->makePatient($tenant);

        // Standard 7-day invitation (expires_at = created_at + 168h) tested at 72h, 167h, and exact 168h
        $inv168 = PatientAvailabilityInvitation::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branchA->id,
            'patient_id' => $patient->id,
            'invited_by_user_id' => $staff->id,
            'token_hash' => hash('sha256', 'std-168-'.Str::random(6)),
            'expires_at' => CarbonImmutable::now('UTC'),
            'status' => 'pending',
        ]);
        DB::table('patient_availability_invitations')->where('id', $inv168->id)->update([
            'created_at' => CarbonImmutable::now('UTC')->subHours(168),
            'expires_at' => CarbonImmutable::now('UTC')->subSecond(),
        ]);

        // Pre-168h invitation at 167h must stay open (Day 3 only, NOT Day 7)
        $inv167 = PatientAvailabilityInvitation::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branchA->id,
            'patient_id' => $patient->id,
            'invited_by_user_id' => $staff->id,
            'token_hash' => hash('sha256', 'std-167-'.Str::random(6)),
            'expires_at' => CarbonImmutable::now('UTC')->addHour(),
            'status' => 'pending',
        ]);
        DB::table('patient_availability_invitations')->where('id', $inv167->id)->update([
            'created_at' => CarbonImmutable::now('UTC')->subHours(167),
        ]);

        Artisan::call('availability:evaluate-followups');

        $task168 = ActionItem::withoutGlobalScopes()
            ->where('tenant_id', $tenant->id)
            ->where('resource_type', 'availability_invitation')
            ->where('resource_id', $inv168->id)
            ->firstOrFail();

        $this->assertSame('overdue', $task168->status);
        $this->assertSame('urgent', $task168->priority);
        $this->assertNotNull($task168->escalated_at);
        // Token must ALSO be expired so public link cannot be reused after 7 days
        $this->assertSame(PatientAvailabilityInvitation::STATUS_EXPIRED, $inv168->fresh()->status);

        $task167 = ActionItem::withoutGlobalScopes()
            ->where('tenant_id', $tenant->id)
            ->where('resource_type', 'availability_invitation')
            ->where('resource_id', $inv167->id)
            ->firstOrFail();
        $this->assertSame('open', $task167->status);
        $this->assertSame(PatientAvailabilityInvitation::STATUS_PENDING, $inv167->fresh()->status);
    }

    public function test_batch2_completed_action_items_never_resurrect_across_availability_and_clinical_schedulers(): void
    {
        [$tenant, $branchA] = $this->createTenantWorkspace();
        $staff = $this->makeUser($tenant, $branchA);
        $patient = $this->makePatient($tenant);
        $actionItemService = app(ActionItemService::class);

        $inv = PatientAvailabilityInvitation::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branchA->id,
            'patient_id' => $patient->id,
            'invited_by_user_id' => $staff->id,
            'token_hash' => hash('sha256', 'no-resurrect-'.Str::random(6)),
            'expires_at' => CarbonImmutable::now('UTC')->addDays(10),
            'status' => 'pending',
        ]);
        DB::table('patient_availability_invitations')->where('id', $inv->id)->update([
            'created_at' => CarbonImmutable::now('UTC')->subHours(80),
        ]);

        $followUp = ClinicalFollowUp::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branchA->id,
            'patient_id' => $patient->id,
            'responsible_user_id' => $staff->id,
            'created_by_user_id' => $staff->id,
            'followup_type' => ClinicalFollowUp::TYPE_RECALL,
            'recommended_due_date' => CarbonImmutable::now('Asia/Manila')->subDay()->toDateString(),
            'status' => ClinicalFollowUp::STATUS_AWAITING_RESPONSE,
        ]);

        Artisan::call('availability:evaluate-followups');
        Artisan::call('followups:evaluate-clinical');

        $availTask = ActionItem::withoutGlobalScopes()
            ->where('tenant_id', $tenant->id)
            ->where('resource_type', 'availability_invitation')
            ->where('resource_id', $inv->id)
            ->firstOrFail();

        $clinicalTask = ActionItem::withoutGlobalScopes()
            ->where('tenant_id', $tenant->id)
            ->where('resource_type', 'clinical_follow_up')
            ->where('resource_id', $followUp->id)
            ->firstOrFail();

        // First-run overdue clinical follow-up must start directly as 'overdue'
        $this->assertSame('overdue', $clinicalTask->status);

        // Staff completes both tasks while sources stay unchanged
        $actionItemService->complete((int) $tenant->id, (int) $branchA->id, (int) $availTask->id, $staff, (int) $availTask->version);
        $actionItemService->complete((int) $tenant->id, (int) $branchA->id, (int) $clinicalTask->id, $staff, (int) $clinicalTask->version);

        // Re-running both schedulers (even at 169h!) must NOT resurrect either completed task
        DB::table('patient_availability_invitations')->where('id', $inv->id)->update([
            'created_at' => CarbonImmutable::now('UTC')->subHours(169),
        ]);
        Artisan::call('availability:evaluate-followups');
        Artisan::call('followups:evaluate-clinical');

        $this->assertSame(
            0,
            ActionItem::withoutGlobalScopes()
                ->where('tenant_id', $tenant->id)
                ->whereIn('status', ActionItem::ACTIVE_STATUSES)
                ->where(function ($q) use ($inv, $followUp): void {
                    $q->where(fn ($sub) => $sub->where('resource_type', 'availability_invitation')->where('resource_id', $inv->id))
                        ->orWhere(fn ($sub) => $sub->where('resource_type', 'clinical_follow_up')->where('resource_id', $followUp->id));
                })
                ->count()
        );
    }

    public function test_batch3_action_item_reassign_doctor_assignment_and_queue_capability_guards(): void
    {
        [$tenant, $branchA, $branchB] = $this->createTenantWorkspace();
        [$otherTenant] = $this->createTenantWorkspace();

        $owner = $this->makeUser($tenant, $branchA, 'admin', 'org_owner');
        $reception = $this->makeUser($tenant, $branchA, 'staff', 'staff');
        $billingOnly = $this->makeUser($tenant, $branchA, 'staff', 'staff');
        $billingOverrides = ['patients.view' => false, 'appointments.manage_status' => false, 'appointments.create' => false, 'billing.view' => true];
        $billingOnly->tenantMemberships()->where('tenant_id', $tenant->id)->update(['capability_overrides' => json_encode($billingOverrides)]);
        $billingOnly->branchMemberships()->where('tenant_id', $tenant->id)->update(['capability_overrides' => json_encode($billingOverrides)]);

        $assignedDoc = $this->makeUser($tenant, $branchA, 'staff', 'doctor', verifiedDoctor: true);
        $unassignedDoc = $this->makeUser($tenant, $branchA, 'doctor', 'doctor', verifiedDoctor: true);
        $suspendedDoc = $this->makeUser($tenant, $branchA, 'doctor', 'doctor', verifiedDoctor: true);
        $suspendedDoc->update(['status' => 'suspended']);
        $otherBranchDoc = $this->makeUser($tenant, $branchB, 'doctor', 'doctor', verifiedDoctor: true);
        $foreignDoc = $this->makeUser($otherTenant, null, 'doctor', 'doctor', verifiedDoctor: true);

        $patient = $this->makePatient($tenant, $branchA);
        \App\Models\PatientDoctorAssignment::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branchA->id,
            'patient_id' => $patient->id,
            'doctor_id' => $assignedDoc->id,
            'transfer_type' => 'direct_assignment',
            'is_active' => true,
            'assigned_at' => now(),
        ]);

        $item = app(ActionItemService::class)->createOrGetActive([
            'tenant_id' => $tenant->id,
            'branch_id' => $branchA->id,
            'queue_key' => 'scheduling_confirmation',
            'item_type' => 'appointment_confirmation',
            'resource_type' => 'appointment',
            'resource_id' => 9101,
            'patient_id' => $patient->id,
            'required_capability' => 'appointments.manage_status',
            'title' => 'Confirm appointment 9101',
            'dedup_key' => 'b3-item-9101',
        ]);

        $sessionA = ['active_tenant_id' => $tenant->id, 'active_branch_id' => $branchA->id];

        // Finding 7: Billing user without appointments.manage_status cannot inspect show(), assignableStaff(), or mutate
        $this->actingAs($billingOnly)->withSession($sessionA)->getJson("/app/action-items/{$item->id}")->assertNotFound();
        $this->actingAs($billingOnly)->withSession($sessionA)->getJson("/app/action-items/{$item->id}/assignable-staff")->assertForbidden();
        $this->actingAs($billingOnly)->withSession($sessionA)->postJson("/app/action-items/{$item->id}/claim", ['expected_version' => 1])->assertForbidden();

        // expected_version is required on mutations
        $this->actingAs($reception)->withSession($sessionA)->postJson("/app/action-items/{$item->id}/claim", [])->assertStatus(422);

        // Reception claims -> another non-admin staff without ownership cannot release someone else's claim
        $this->actingAs($reception)->withSession($sessionA)->postJson("/app/action-items/{$item->id}/claim", ['expected_version' => 1])->assertOk();
        $this->actingAs($assignedDoc)->withSession($sessionA)->postJson("/app/action-items/{$item->id}/release", ['expected_version' => 2])->assertForbidden();

        // Finding 6: Reject unassigned doctor, suspended doctor, other-branch doctor, foreign-tenant doctor, billing staff
        foreach ([$unassignedDoc, $suspendedDoc, $otherBranchDoc, $foreignDoc, $billingOnly] as $invalidTarget) {
            $this->actingAs($owner)->withSession($sessionA)
                ->postJson("/app/action-items/{$item->id}/reassign", [
                    'target_user_id' => $invalidTarget->id,
                    'expected_version' => 2,
                ])
                ->assertStatus(422);
        }

        // Valid assigned doctor (even with global users.role = 'staff', tenant role = 'doctor') succeeds
        $this->actingAs($owner)->withSession($sessionA)
            ->postJson("/app/action-items/{$item->id}/reassign", [
                'target_user_id' => $assignedDoc->id,
                'expected_version' => 2,
            ])
            ->assertOk()
            ->assertJsonPath('item.assigned_user_id', $assignedDoc->id);

        // Read-Only expired subscription blocks Action Item mutations cleanly
        $mockEnt = Mockery::mock(\App\Domains\Subscription\Contracts\EntitlementResolver::class);
        $roAccess = new \App\Domains\Subscription\Models\TenantEffectiveAccess(
            state: \App\Domains\Subscription\Enums\SubscriptionState::EXPIRED,
            planCode: 'dentra_pro',
            entitlements: ['patients.view', 'appointments.manage_status', 'notifications.view']
        );
        $mockEnt->shouldReceive('resolveForTenant')->andReturn($roAccess);
        $this->app->instance(\App\Domains\Subscription\Contracts\EntitlementResolver::class, $mockEnt);

        $this->actingAs($owner)->withSession($sessionA)
            ->postJson("/app/action-items/{$item->id}/complete", ['expected_version' => 3])
            ->assertStatus(403)
            ->assertJsonPath('error', 'SUBSCRIPTION_EXPIRED_READ_ONLY');
    }

    public function test_batch3_branch_unassign_dentist_revoke_platform_suspend_and_patient_transfer_sse_scope(): void
    {
        [$tenant, $branchA] = $this->createTenantWorkspace();
        $owner = $this->makeUser($tenant, $branchA, 'admin', 'org_owner');
        $doc = $this->makeUser($tenant, $branchA, 'doctor', 'doctor', verifiedDoctor: true);
        $staff = $this->makeUser($tenant, $branchA, 'staff', 'staff');
        $superAdmin = User::create([
            'first_name' => 'Super',
            'last_name' => 'Admin',
            'email' => 'sa.'.Str::random(6).'@platform.test',
            'role' => 'system',
            'is_platform_operator' => true,
            'status' => 'active',
            'password' => bcrypt('Secret1234!'),
        ]);
        $patient = $this->makePatient($tenant, $branchA);

        $actionItemService = app(ActionItemService::class);

        // Single-patient doctor reassignment emits patient.access_revoked (NOT auth_revoked)
        $actionItemService->revokeDoctorPatientVisibility((int) $tenant->id, (int) $patient->id, (int) $doc->id, (int) $owner->id);
        $this->assertDatabaseHas('sse_events', [
            'tenant_id' => $tenant->id,
            'user_id' => $doc->id,
            'event_type' => 'patient.access_revoked',
        ]);
        $this->assertDatabaseMissing('sse_events', [
            'tenant_id' => $tenant->id,
            'user_id' => $doc->id,
            'event_type' => 'auth_revoked',
        ]);

        // Unassigning branch releases claimed task in that branch & denies SSE
        $staffTask = $actionItemService->createOrGetActive([
            'tenant_id' => $tenant->id,
            'branch_id' => $branchA->id,
            'queue_key' => 'scheduling_confirmation',
            'item_type' => 'appointment_confirmation',
            'resource_type' => 'appointment',
            'resource_id' => 9201,
            'required_capability' => 'appointments.manage_status',
            'title' => 'Confirm 9201',
            'dedup_key' => 'b3-9201',
        ]);
        $actionItemService->claim((int) $tenant->id, (int) $branchA->id, (int) $staffTask->id, $staff, 1);

        $sessionA = ['active_tenant_id' => $tenant->id, 'active_branch_id' => $branchA->id];
        $this->actingAs($owner)->withSession($sessionA)
            ->postJson('/app/foundation/staff/assign-branch', [
                'user_id' => $staff->id,
                'branch_id' => $branchA->id,
                'assigned' => false,
            ])
            ->assertOk();

        $this->assertNull($staffTask->fresh()->claimed_by_user_id);

        $headers = ['X-Sse-Gateway-Secret' => hash_hmac('sha256', 'dentra-sse-gateway', (string) config('app.key'))];
        $this->actingAs($staff)->withSession($sessionA)->withHeaders($headers)
            ->getJson("/internal/sse/authorize/runtime?branch_id={$branchA->id}")
            ->assertStatus(403);

        // Revoking dentist credentials releases doctor tasks
        $docTask = $actionItemService->createOrGetActive([
            'tenant_id' => $tenant->id,
            'branch_id' => $branchA->id,
            'queue_key' => 'scheduling_confirmation',
            'item_type' => 'appointment_confirmation',
            'resource_type' => 'appointment',
            'resource_id' => 9202,
            'required_capability' => 'appointments.manage_status',
            'assigned_user_id' => $doc->id,
            'title' => 'Doc task 9202',
            'dedup_key' => 'b3-9202',
        ]);
        $this->actingAs($owner)->withSession($sessionA)
            ->postJson("/app/foundation/dentists/{$doc->id}/revoke")
            ->assertOk();
        $this->assertNull($docTask->fresh()->assigned_user_id);

        // Platform suspension releases tasks and blocks SSE reconnect
        $ownerTask = $actionItemService->createOrGetActive([
            'tenant_id' => $tenant->id,
            'branch_id' => $branchA->id,
            'queue_key' => 'scheduling_confirmation',
            'item_type' => 'appointment_confirmation',
            'resource_type' => 'appointment',
            'resource_id' => 9203,
            'required_capability' => 'appointments.manage_status',
            'assigned_user_id' => $owner->id,
            'title' => 'Owner task 9203',
            'dedup_key' => 'b3-9203',
        ]);
        app(\App\Domains\Platform\Services\PlatformAccountManagementService::class)
            ->updateUserStatus((int) $owner->id, 'suspended', $superAdmin);
        $this->assertNull($ownerTask->fresh()->assigned_user_id);
        $this->actingAs($owner->fresh())->withSession($sessionA)->withHeaders($headers)
            ->getJson('/internal/sse/authorize/runtime')
            ->assertStatus(403);
    }

    public function test_batch4_worker_queue_isolation_mail_env_and_job_retry_contracts(): void
    {
        \Illuminate\Support\Facades\Queue::fake();

        $job = new \App\Jobs\EmitDomainNotificationsJob([
            'tenant_id' => 1,
            'branch_id' => 1,
            'event_type' => 'appointment.confirmed',
        ]);
        $this->assertSame((string) config('notifications.queue_name', 'notifications'), $job->queue);
        $this->assertSame([15, 60], $job->backoff());
        $this->assertTrue((bool) $job->afterCommit);

        $confirmJob = new \App\Jobs\SendAppointmentConfirmationEmailJob(1, 1, 'tok', 1);
        $this->assertSame(3, $confirmJob->tries);
        $this->assertSame(30, $confirmJob->timeout);

        $compose = file_get_contents(base_path('docker-compose.dokploy.yml'));
        $this->assertIsString($compose);
        $this->assertStringContainsString('notification_worker:', $compose);
        $this->assertStringContainsString('--queue=notifications', $compose);
        $this->assertStringContainsString('memory: 512M', $compose);
        $this->assertStringContainsString('MAIL_SCHEME:', $compose);
        $this->assertStringContainsString('MAIL_REPLY_TO_ADDRESS:', $compose);
        $this->assertStringContainsString('MAIL_EHLO_DOMAIN:', $compose);
    }

    public function test_batch5_deep_links_for_calendar_and_followups_preserve_invalid_notice_and_all_tab(): void
    {
        [$tenant, $branchA] = $this->createTenantWorkspace();
        \App\Models\TenantSubscription::create([
            'tenant_id' => $tenant->id,
            'plan_code' => 'clinic-pro',
            'status' => 'active',
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addYear(),
        ]);
        $owner = $this->makeUser($tenant, $branchA, 'admin', 'org_owner');
        $patient = $this->makePatient($tenant, $branchA);

        $inv = PatientAvailabilityInvitation::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branchA->id,
            'patient_id' => $patient->id,
            'invited_by_user_id' => $owner->id,
            'token_hash' => hash('sha256', 'deep-'.Str::random(8)),
            'expires_at' => now()->addDays(5),
            'status' => 'expired',
        ]);

        $session = ['active_tenant_id' => $tenant->id, 'active_branch_id' => $branchA->id];

        $this->actingAs($owner)->withSession($session)
            ->get('/app/calendar?appointment=not-a-number&date=bad-date')
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->component('Appointments/Calendar')
                ->where('deepLinkNotice', 'The referenced appointment is unavailable in the active branch.')
            );

        $this->actingAs($owner)->withSession($session)
            ->get("/app/follow-ups?section=legacy_tabs&tab=all&invitation_id={$inv->id}")
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->component('FollowUp/Index')
                ->where('initialSection', 'legacy_tabs')
                ->where('activeTab', 'all')
                ->where('deepLinkNotice', 'This availability invitation is no longer open for scheduling.')
            );
    }

    public function test_batch6_recipient_resolver_avoids_n_plus_one_queries_with_many_staff(): void
    {
        [$tenant, $branchA] = $this->createTenantWorkspace();
        $patient = $this->makePatient($tenant, $branchA);

        for ($i = 0; $i < 18; $i++) {
            $this->makeUser($tenant, $branchA, 'staff', 'staff');
        }

        $resolver = app(\App\Domains\Notification\Services\NotificationRecipientResolver::class);

        DB::flushQueryLog();
        DB::enableQueryLog();
        $ids = $resolver->resolve(
            (int) $tenant->id,
            (int) $branchA->id,
            ['appointments.manage_status'],
            'branch_team',
            (int) $patient->id
        );
        $queryCount = count(DB::getQueryLog());
        DB::disableQueryLog();

        $this->assertCount(18, $ids);
        $this->assertLessThanOrEqual(15, $queryCount, "Expected constant queries without N+1, got {$queryCount}");
    }

    public function test_batch6_out_of_order_request_received_skips_obsolete_confirmation_and_dedup_savepoint_preserves_siblings(): void
    {
        [$tenant, $branchA] = $this->createTenantWorkspace();
        $staff1 = $this->makeUser($tenant, $branchA);
        $staff2 = $this->makeUser($tenant, $branchA);
        $doc = $this->makeUser($tenant, $branchA, 'staff', 'doctor', true);
        $patient = $this->makePatient($tenant, $branchA);

        $appt = \App\Models\Appointment::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branchA->id,
            'patient_id' => $patient->id,
            'dentist_user_id' => $doc->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => now()->addDays(2)->toDateString(),
            'scheduled_start_at' => now()->addDays(2)->setTime(10, 0),
            'scheduled_end_at' => now()->addDays(2)->setTime(10, 30),
            'duration_minutes' => 30,
            'status' => 'confirmed',
            'revision' => 2,
            'booked_by_user_id' => $staff1->id,
        ]);

        // Out-of-order delayed request_received job must not recreate appointment_confirmation task when already confirmed
        (new \App\Jobs\EmitDomainNotificationsJob([
            'tenant_id' => $tenant->id,
            'branch_id' => $branchA->id,
            'event_type' => 'appointment.request_received',
            'appointment_id' => $appt->id,
            'patient_id' => $patient->id,
            'patient_name' => 'Maria Santos',
            'revision' => 1,
        ]))->handle(
            app(\App\Domains\Notification\Services\NotificationRecipientResolver::class),
            app(\App\Domains\Notification\Services\NotificationOrchestratorService::class),
            app(\App\Domains\Notification\Services\ActionItemService::class)
        );

        $this->assertDatabaseMissing('action_items', [
            'tenant_id' => $tenant->id,
            'resource_type' => 'appointment',
            'resource_id' => $appt->id,
            'item_type' => 'appointment_confirmation',
        ]);

        // Dedup collision inside an active DB::transaction must not abort sibling notification inserts
        $orchestrator = app(NotificationOrchestratorService::class);
        $dedupKey = 'b6-dedup-'.Str::random(8);

        DB::transaction(function () use ($orchestrator, $tenant, $branchA, $staff1, $staff2, $appt, $dedupKey): void {
            $first = $orchestrator->dispatchInApp(
                (int) $tenant->id,
                (int) $staff1->id,
                'appointment.confirmed',
                'appointment',
                (int) $appt->id,
                ['branch_id' => (int) $branchA->id, 'title' => 'T1', 'body' => 'B1', 'dedup_key' => $dedupKey]
            );
            $dup = $orchestrator->dispatchInApp(
                (int) $tenant->id,
                (int) $staff1->id,
                'appointment.confirmed',
                'appointment',
                (int) $appt->id,
                ['branch_id' => (int) $branchA->id, 'title' => 'T1 dup', 'body' => 'B1', 'dedup_key' => $dedupKey]
            );
            $sibling = $orchestrator->dispatchInApp(
                (int) $tenant->id,
                (int) $staff2->id,
                'appointment.confirmed',
                'appointment',
                (int) $appt->id,
                ['branch_id' => (int) $branchA->id, 'title' => 'T2', 'body' => 'B2', 'dedup_key' => $dedupKey]
            );

            $this->assertNotNull($first);
            $this->assertNotNull($dup);
            $this->assertSame($first->id, $dup->id);
            $this->assertNotNull($sibling);
        });

        $this->assertDatabaseHas('notifications', ['tenant_id' => $tenant->id, 'user_id' => $staff1->id]);
        $this->assertDatabaseHas('notifications', ['tenant_id' => $tenant->id, 'user_id' => $staff2->id]);
    }

    public function test_batch6_split_payments_reversed_followup_closure_and_availability_double_submit(): void
    {
        [$tenant, $branchA] = $this->createTenantWorkspace();
        \App\Models\TenantSubscription::create([
            'tenant_id' => $tenant->id,
            'plan_code' => 'clinic-pro',
            'status' => 'active',
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addYear(),
        ]);
        $owner = $this->makeUser($tenant, $branchA, 'admin', 'org_owner');
        $doc = $this->makeUser($tenant, $branchA, 'staff', 'doctor', true);
        $patient = $this->makePatient($tenant, $branchA);
        $dispatcher = app(\App\Domains\Notification\Services\DomainNotificationDispatcher::class);
        $actionItemService = app(ActionItemService::class);

        // 1. Split payments within same minute & payment reversal must all create distinct notifications
        $dispatcher->dispatchBillingEvent(
            (int) $tenant->id,
            (int) $branchA->id,
            701,
            (int) $patient->id,
            'Maria Santos',
            'billing.payment_received',
            'INV-701',
            500.0,
            null,
            paymentTransactionId: 9001
        );
        $dispatcher->dispatchBillingEvent(
            (int) $tenant->id,
            (int) $branchA->id,
            701,
            (int) $patient->id,
            'Maria Santos',
            'billing.payment_received',
            'INV-701',
            250.0,
            null,
            paymentTransactionId: 9002
        );
        $dispatcher->dispatchBillingEvent(
            (int) $tenant->id,
            (int) $branchA->id,
            701,
            (int) $patient->id,
            'Maria Santos',
            'billing.payment_reversed',
            'INV-701',
            250.0,
            null,
            paymentTransactionId: 9003
        );

        $this->assertEquals(
            3,
            Notification::withoutGlobalScopes()
                ->where('tenant_id', $tenant->id)
                ->where('user_id', $owner->id)
                ->where('reference_type', 'invoice')
                ->where('reference_id', 701)
                ->count()
        );

        // 2. no_show closes appointment_confirmation; rescheduled closes appointment_no_show_followup
        $appt = \App\Models\Appointment::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branchA->id,
            'patient_id' => $patient->id,
            'dentist_user_id' => $doc->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => now()->addDay()->toDateString(),
            'scheduled_start_at' => now()->addDay()->setTime(11, 0),
            'scheduled_end_at' => now()->addDay()->setTime(11, 30),
            'duration_minutes' => 30,
            'status' => 'no_show',
            'revision' => 2,
            'booked_by_user_id' => $owner->id,
        ]);
        $confirmTask = $actionItemService->createOrGetActive([
            'tenant_id' => $tenant->id,
            'branch_id' => $branchA->id,
            'queue_key' => 'scheduling_confirmation',
            'item_type' => 'appointment_confirmation',
            'resource_type' => 'appointment',
            'resource_id' => $appt->id,
            'patient_id' => $patient->id,
            'required_capability' => 'appointments.manage_status',
            'title' => 'Confirm',
            'dedup_key' => "b6-cf-{$appt->id}",
        ]);
        $dispatcher->dispatchAppointmentEvent($appt, 'appointment.no_show');
        $this->assertSame('cancelled', ActionItem::withoutGlobalScopes()->findOrFail($confirmTask->id)->status);

        $noShowTask = ActionItem::withoutGlobalScopes()
            ->where('tenant_id', $tenant->id)
            ->where('resource_type', 'appointment')
            ->where('resource_id', $appt->id)
            ->where('item_type', 'appointment_no_show_followup')
            ->firstOrFail();
        $this->assertSame('open', $noShowTask->status);

        $appt->update(['status' => 'confirmed', 'revision' => 3]);
        $dispatcher->dispatchAppointmentEvent($appt->fresh(), 'appointment.rescheduled');
        $this->assertSame('completed', ActionItem::withoutGlobalScopes()->findOrFail($noShowTask->id)->status);

        // 3. FollowUpCenterController::updateStatus closes clinical_followup_outreach Action Item
        $membership = TenantMembership::where('tenant_id', $tenant->id)->where('user_id', $owner->id)->firstOrFail();
        \App\Context\TenantContext::set(\App\Context\TenantContext::fromMembership($tenant, $owner, $membership));

        try {
            $followUp = ClinicalFollowUp::create([
                'tenant_id' => $tenant->id,
                'branch_id' => $branchA->id,
                'patient_id' => $patient->id,
                'responsible_user_id' => $owner->id,
                'created_by_user_id' => $owner->id,
                'followup_type' => ClinicalFollowUp::TYPE_POST_TREATMENT,
                'recommended_due_date' => now()->toDateString(),
                'status' => ClinicalFollowUp::STATUS_SCHEDULED,
            ]);
        } finally {
            \App\Context\TenantContext::clear();
        }
        $fuTask = $actionItemService->createOrGetActive([
            'tenant_id' => $tenant->id,
            'branch_id' => $branchA->id,
            'queue_key' => 'clinical_followups',
            'item_type' => 'clinical_followup_outreach',
            'resource_type' => 'clinical_follow_up',
            'resource_id' => $followUp->id,
            'patient_id' => $patient->id,
            'required_capability' => 'appointments.manage_status',
            'title' => 'Follow up',
            'dedup_key' => "b6-fu-{$followUp->id}",
        ]);
        $this->actingAs($owner)
            ->withSession(['active_tenant_id' => $tenant->id, 'active_branch_id' => $branchA->id])
            ->patchJson("/app/follow-ups/{$followUp->id}/status", ['status' => 'completed', 'outcome_notes' => 'Done'])
            ->assertOk();
        $this->assertSame('completed', ActionItem::withoutGlobalScopes()->findOrFail($fuTask->id)->status);

        // 4. Public availability double-submit idempotency
        $plainToken = 'avail-b6-'.Str::random(16);
        $inv = PatientAvailabilityInvitation::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branchA->id,
            'patient_id' => $patient->id,
            'invited_by_user_id' => $owner->id,
            'token_hash' => hash('sha256', $plainToken),
            'expires_at' => now()->addDays(5),
            'status' => 'pending',
        ]);
        $payload = ['preferred_dates' => [['date' => now()->addDays(3)->toDateString(), 'time_of_day' => 'morning']]];
        $this->postJson("/portal/availability/{$plainToken}", $payload)->assertOk();
        $second = $this->postJson("/portal/availability/{$plainToken}", $payload)->assertOk();
        $second->assertJsonPath('already_submitted', true);
        $this->assertSame(
            PatientAvailabilityInvitation::STATUS_SUBMITTED,
            PatientAvailabilityInvitation::withoutGlobalScopes()->findOrFail($inv->id)->status
        );
        $this->assertEquals(
            1,
            Notification::withoutGlobalScopes()
                ->where('tenant_id', $tenant->id)
                ->where('user_id', $owner->id)
                ->where('reference_type', 'availability_invitation')
                ->where('reference_id', $inv->id)
                ->count()
        );
    }
}
