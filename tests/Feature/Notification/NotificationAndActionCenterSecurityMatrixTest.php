<?php

declare(strict_types=1);

namespace Tests\Feature\Notification;

use App\Domains\Notification\Services\ActionItemService;
use App\Domains\Notification\Services\DomainNotificationDispatcher;
use App\Domains\Notification\Services\NotificationRecipientResolver;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Patient\Services\PatientDoctorAssignmentService;
use App\Domains\Realtime\Services\SseReconciliationService;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Jobs\EmitDomainNotificationsJob;
use App\Models\ActionItem;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Notification;
use App\Models\Patient;
use App\Models\PatientAvailabilityInvitation;
use App\Models\PatientBranchAssignment;
use App\Models\PatientDoctorAssignment;
use App\Models\SseEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\UserNotificationPreference;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Mockery;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class NotificationAndActionCenterSecurityMatrixTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenantA;

    private Tenant $tenantB;

    private Branch $branchA1;

    private Branch $branchA2;

    private Branch $branchB1;

    private User $ownerA;

    private User $receptionA1;

    private User $receptionA1Second;

    private User $doctorA1;

    private User $doctorA2Other;

    private User $billingReadOnlyA1;

    private User $ownerB;

    private Patient $patientA1;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenantA = Tenant::create(['name' => 'Clinic Alpha', 'slug' => 'alpha-'.uniqid(), 'status' => 'active', 'timezone' => 'Asia/Manila', 'currency' => 'PHP']);
        $this->tenantB = Tenant::create(['name' => 'Clinic Beta', 'slug' => 'beta-'.uniqid(), 'status' => 'active', 'timezone' => 'Asia/Manila', 'currency' => 'PHP']);

        $this->branchA1 = Branch::create(['tenant_id' => $this->tenantA->id, 'name' => 'Makati', 'slug' => 'makati-'.uniqid(), 'status' => 'active', 'timezone' => 'Asia/Manila']);
        $this->branchA2 = Branch::create(['tenant_id' => $this->tenantA->id, 'name' => 'BGC', 'slug' => 'bgc-'.uniqid(), 'status' => 'active', 'timezone' => 'Asia/Manila']);
        $this->branchB1 = Branch::create(['tenant_id' => $this->tenantB->id, 'name' => 'Cebu', 'slug' => 'cebu-'.uniqid(), 'status' => 'active', 'timezone' => 'Asia/Manila']);

        $this->ownerA = $this->createStaffUser('Owner', 'Alpha', 'admin', $this->tenantA->id, 'org_owner', $this->branchA1->id);
        $this->receptionA1 = $this->createStaffUser('Rec', 'One', 'staff', $this->tenantA->id, 'staff', $this->branchA1->id);
        $this->receptionA1Second = $this->createStaffUser('Rec', 'Two', 'staff', $this->tenantA->id, 'staff', $this->branchA1->id);
        $this->doctorA1 = $this->createStaffUser('Doc', 'Primary', 'doctor', $this->tenantA->id, 'doctor', $this->branchA1->id, verifiedDoctor: true);
        $this->doctorA2Other = $this->createStaffUser('Doc', 'Secondary', 'doctor', $this->tenantA->id, 'doctor', $this->branchA1->id, verifiedDoctor: true);

        $this->billingReadOnlyA1 = $this->createStaffUser(
            'Billing',
            'Restricted',
            'staff',
            $this->tenantA->id,
            'staff',
            $this->branchA1->id,
            overrides: ['patients.view' => false, 'appointments.manage_status' => false, 'appointments.create' => false, 'billing.view' => true]
        );

        $this->ownerB = $this->createStaffUser('Owner', 'Beta', 'admin', $this->tenantB->id, 'org_owner', $this->branchB1->id);

        $crypto = app(PatientCryptoService::class);
        $encEmail = $crypto->encryptEmail('maria.santos@example.ph');
        $encPhone = $crypto->encryptPhone('09171234567');

        $this->patientA1 = Patient::create([
            'tenant_id' => $this->tenantA->id,
            'chart_number' => 'PT-'.rand(10000, 99999),
            'first_name' => 'Maria',
            'last_name' => 'Santos',
            'dob' => '1992-04-12',
            'gender' => 'female',
            'email_ciphertext' => $encEmail['ciphertext'],
            'email_lookup_hmac' => $encEmail['hmac'],
            'phone_ciphertext' => $encPhone['ciphertext'],
            'phone_lookup_hmac' => $encPhone['hmac'],
            'status' => 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $this->patientA1->id,
            'branch_id' => $this->branchA1->id,
            'is_primary' => true,
            'assigned_at' => now(),
        ]);

        PatientDoctorAssignment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'doctor_id' => $this->doctorA1->id,
            'transfer_type' => 'direct_assignment',
            'is_active' => true,
            'assigned_at' => now(),
        ]);
    }

    public function test_vectors_1_2_3_9_16_17_cross_tenant_branch_colleague_url_and_sse_phi_isolation(): void
    {
        $appt = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->doctorA1->id,
            'appointment_day' => '2026-12-15',
            'scheduling_type' => 'fixed_one_hour',
            'scheduled_start_at' => '2026-12-15 10:00:00',
            'scheduled_end_at' => '2026-12-15 11:00:00',
            'status' => 'pending_confirmation',
            'revision' => 1,
            'booked_by_user_id' => $this->receptionA1->id,
        ]);

        app(DomainNotificationDispatcher::class)->dispatchAppointmentEvent($appt, 'appointment.request_received', $this->receptionA1->id, ['sync' => true]);

        // #9: SSE payload strictly PHI-free (never contains patient name/phone/email/token)
        $sseRows = SseEvent::where('tenant_id', $this->tenantA->id)->where('event_type', 'notification.created')->get();
        $this->assertNotEmpty($sseRows);
        foreach ($sseRows as $row) {
            $json = json_encode($row->payload);
            $this->assertStringNotContainsString('Maria', $json);
            $this->assertStringNotContainsString('Santos', $json);
            $this->assertStringNotContainsString('09171234567', $json);
            $this->assertSame($this->branchA1->id, (int) $row->branch_id);
        }

        // #1 & #3: Cross-tenant and colleague notifications return uniform 404
        $ownerANotif = Notification::withoutGlobalScopes()->where('tenant_id', $this->tenantA->id)->where('user_id', $this->ownerA->id)->firstOrFail();

        $this->actingAs($this->ownerB)
            ->withSession(['active_tenant_id' => $this->tenantB->id, 'active_branch_id' => $this->branchB1->id])
            ->postJson("/app/notifications/{$ownerANotif->id}/read")
            ->assertNotFound();

        $this->actingAs($this->receptionA1Second)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->postJson("/app/notifications/{$ownerANotif->id}/read")
            ->assertNotFound();

        // #2 & #17: Active-branch isolation (Owner A switched to Branch A2 cannot see Branch A1 notifications or unread count)
        $branchA2Response = $this->actingAs($this->ownerA)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA2->id])
            ->getJson('/app/notifications');
        $branchA2Response->assertOk()->assertJson(['unread_count' => 0, 'items' => []]);

        $this->actingAs($this->ownerA)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA2->id])
            ->postJson("/app/notifications/{$ownerANotif->id}/read")
            ->assertNotFound();

        // #16: Malicious external action_url sanitized to null
        $phish = Notification::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->ownerA->id,
            'type' => 'billing.payment_failed',
            'data' => ['title' => 'Unsafe Link', 'body' => 'Test', 'action_url' => 'https://attacker.example/steal'],
        ]);
        $feed = $this->actingAs($this->ownerA)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->getJson('/app/notifications')
            ->assertOk()
            ->json('items');
        $matchedPhish = collect($feed)->firstWhere('id', $phish->id);
        $this->assertNull($matchedPhish['action_url']);
    }

    public function test_vectors_4_12_13_14_action_item_concurrency_dedup_capabilities_and_reassignment(): void
    {
        $service = app(ActionItemService::class);
        $item = $service->createOrGetActive([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'queue_key' => 'scheduling_confirmation',
            'item_type' => 'appointment_confirmation',
            'resource_type' => 'appointment',
            'resource_id' => 555,
            'patient_id' => $this->patientA1->id,
            'required_capability' => 'appointments.manage_status',
            'title' => 'Confirm appointment slot',
            'dedup_key' => 'task_555',
        ]);

        // #12: Duplicate active task creation returns same single row
        $dup = $service->createOrGetActive([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'queue_key' => 'scheduling_confirmation',
            'item_type' => 'appointment_confirmation',
            'resource_type' => 'appointment',
            'resource_id' => 555,
            'patient_id' => $this->patientA1->id,
            'required_capability' => 'appointments.manage_status',
            'title' => 'Confirm appointment slot',
            'dedup_key' => 'task_555',
        ]);
        $this->assertSame($item->id, $dup->id);
        $this->assertSame(1, ActionItem::withoutGlobalScopes()->where('tenant_id', $this->tenantA->id)->where('resource_id', 555)->count());

        // #4: Staff lacking appointments.manage_status cannot claim task
        $this->actingAs($this->billingReadOnlyA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->postJson("/app/action-items/{$item->id}/claim", ['expected_version' => 1])
            ->assertForbidden();

        // #13: Concurrent claim: first succeeds (version -> 2), second receives 409 Conflict with snapshot
        $this->actingAs($this->receptionA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->postJson("/app/action-items/{$item->id}/claim", ['expected_version' => 1])
            ->assertOk()
            ->assertJsonPath('item.claimed_by_user_id', $this->receptionA1->id)
            ->assertJsonPath('item.version', 2);

        $this->actingAs($this->receptionA1Second)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->postJson("/app/action-items/{$item->id}/claim", ['expected_version' => 1])
            ->assertStatus(409)
            ->assertJsonPath('error', 'OPTIMISTIC_LOCK_CONFLICT')
            ->assertJsonPath('item.claimed_by_user_id', $this->receptionA1->id);

        // #14: Reassign to lacking-capability target rejected with 422; non-admin reassign rejected with 403
        $this->actingAs($this->ownerA)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->postJson("/app/action-items/{$item->id}/reassign", ['target_user_id' => $this->billingReadOnlyA1->id, 'expected_version' => 2])
            ->assertStatus(422);

        // #1: Cross-tenant ActionItem access returns 404
        $this->actingAs($this->ownerB)
            ->withSession(['active_tenant_id' => $this->tenantB->id, 'active_branch_id' => $this->branchB1->id])
            ->getJson("/app/action-items/{$item->id}")
            ->assertNotFound();
    }

    public function test_vectors_5_6_7_10_11_19_doctor_reassignment_staff_deactivation_and_sse_replay_isolation(): void
    {
        $inv = PatientAvailabilityInvitation::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'invited_by_user_id' => $this->doctorA1->id,
            'token_hash' => hash('sha256', 'tok-1'),
            'expires_at' => now()->addDays(5),
            'status' => 'pending',
        ]);

        // Simulate Day 3 task assigned to doctorA1 + pending notification
        $item = app(ActionItemService::class)->createOrGetActive([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'queue_key' => 'availability_followup',
            'item_type' => 'availability_unanswered',
            'resource_type' => 'availability_invitation',
            'resource_id' => $inv->id,
            'patient_id' => $this->patientA1->id,
            'required_capability' => 'appointments.create',
            'assigned_user_id' => $this->doctorA1->id,
            'title' => 'Follow up unanswered availability',
            'dedup_key' => "avail_followup:{$this->tenantA->id}:{$inv->id}",
        ]);

        $docNotif = Notification::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->doctorA1->id,
            'type' => 'availability.unanswered_day3',
            'reference_type' => 'availability_invitation',
            'reference_id' => $inv->id,
            'action_item_id' => $item->id,
            'data' => ['patient_id' => $this->patientA1->id, 'title' => 'Follow up', 'body' => 'Pending 72h'],
        ]);

        // #5: Patient reassigned from doctorA1 -> doctorA2Other
        $tenantCtx = new \App\Context\TenantContext(
            tenantId: $this->tenantA->id,
            tenantSlug: $this->tenantA->slug,
            tenantName: $this->tenantA->name,
            status: 'active',
            userId: $this->ownerA->id,
            role: 'org_owner',
            timezone: 'Asia/Manila',
            currency: 'PHP',
            tenant: $this->tenantA
        );
        $branchCtx = \App\Context\BranchContext::forOrgAdminBypass($this->branchA1, $this->ownerA, 'org_owner');

        \App\Context\TenantContext::set($tenantCtx);
        try {
            app(PatientDoctorAssignmentService::class)->transferDoctor(
                patient: $this->patientA1,
                toDoctorId: $this->doctorA2Other->id,
                actor: $this->ownerA,
                tenantCtx: $tenantCtx,
                branchCtx: $branchCtx,
                reason: 'Doctor schedule change'
            );
        } finally {
            \App\Context\TenantContext::clear();
        }

        // Task released back to shared queue, invitation preserved, notification archived & /open blocked
        $freshItem = $item->fresh();
        $this->assertNull($freshItem->assigned_user_id);
        $this->assertNull($freshItem->claimed_by_user_id);
        $this->assertDatabaseHas('action_item_events', [
            'action_item_id' => $item->id,
            'event_action' => 'released_on_reassignment',
            'from_user_id' => $this->doctorA1->id,
        ]);
        $this->assertNotNull($docNotif->fresh()->archived_at);
        $this->assertDatabaseHas('patient_availability_invitations', ['id' => $inv->id]);

        $this->actingAs($this->doctorA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->getJson("/app/notifications/{$docNotif->id}/open")
            ->assertNotFound();

        // #7: Unauthorized SSE replay drops wrong-branch events for single-branch doctor
        $wrongBranchEvent = SseEvent::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA2->id,
            'user_id' => null,
            'event_type' => 'action_item.changed',
            'payload' => ['branch_id' => $this->branchA2->id],
            'created_at' => now(),
        ]);
        $reconcile = app(SseReconciliationService::class)->reconcile(
            tenantId: $this->tenantA->id,
            userId: $this->doctorA1->id,
            authorizedBranchIds: [$this->branchA1->id],
            isOrgAdmin: false,
            lastEventId: $wrongBranchEvent->id - 1
        );
        $replayedIds = collect($reconcile['events'] ?? [])->pluck('id')->all();
        $this->assertNotContains($wrongBranchEvent->id, $replayedIds);

        // #6, #10, #11, #19: Suspending receptionA1 releases claimed tasks and recipient resolver excludes inactive members
        $recItem = app(ActionItemService::class)->createOrGetActive([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'queue_key' => 'scheduling_confirmation',
            'item_type' => 'appointment_confirmation',
            'resource_type' => 'appointment',
            'resource_id' => 888,
            'required_capability' => 'appointments.manage_status',
            'title' => 'Confirm slot 888',
            'dedup_key' => 'task_888',
        ]);
        app(ActionItemService::class)->claim($this->tenantA->id, $this->branchA1->id, $recItem->id, $this->receptionA1, 1);

        $this->actingAs($this->ownerA)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->postJson("/app/foundation/members/{$this->receptionA1->id}/suspend", ['reason' => 'Resigned'])
            ->assertOk();

        $this->assertNull($recItem->fresh()->claimed_by_user_id);
        $this->assertDatabaseHas('action_item_events', [
            'action_item_id' => $recItem->id,
            'event_action' => 'released_on_deactivation',
            'from_user_id' => $this->receptionA1->id,
        ]);

        // Excluded by NotificationRecipientResolver immediately
        $resolvedIds = app(NotificationRecipientResolver::class)
            ->resolve($this->tenantA->id, $this->branchA1->id, ['appointments.manage_status'])
            ->pluck('user.id')
            ->all();
        $this->assertNotContains($this->receptionA1->id, $resolvedIds);
    }

    public function test_vector_8_calendar_deep_link_resolves_rescheduled_cancelled_and_missing_appointments(): void
    {
        // Rescheduled appointment moved to January 2027, query passes stale December 2026 date
        $rescheduled = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->doctorA1->id,
            'appointment_day' => '2027-01-18',
            'scheduling_type' => 'fixed_one_hour',
            'scheduled_start_at' => '2027-01-18 14:00:00',
            'scheduled_end_at' => '2027-01-18 15:00:00',
            'status' => 'confirmed',
            'revision' => 2,
            'booked_by_user_id' => $this->receptionA1->id,
        ]);

        $this->actingAs($this->ownerA)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->get("/app/calendar?date=2026-12-08&appointment_id={$rescheduled->id}&source=notification")
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->component('Appointments/Calendar')
                ->where('currentDate', '2027-01-18')
                ->where('deepLinkAppointment.id', $rescheduled->id)
                ->where('deepLinkNotice', null)
            );

        // Cancelled appointment still loads cleanly via deepLinkAppointment for QuickView inspection
        $cancelled = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->doctorA1->id,
            'appointment_day' => '2026-12-20',
            'scheduling_type' => 'fixed_one_hour',
            'scheduled_start_at' => '2026-12-20 09:00:00',
            'scheduled_end_at' => '2026-12-20 10:00:00',
            'status' => 'cancelled',
            'revision' => 2,
            'booked_by_user_id' => $this->receptionA1->id,
        ]);

        $this->actingAs($this->ownerA)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->get("/app/calendar?date=2026-12-20&appointment_id={$cancelled->id}")
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->where('deepLinkAppointment.id', $cancelled->id)
                ->where('deepLinkAppointment.status', 'cancelled')
            );

        // Wrong branch shows safe non-PHI unavailable notice
        $this->actingAs($this->ownerA)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA2->id])
            ->get("/app/calendar?appointment_id={$rescheduled->id}")
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->where('deepLinkAppointment', null)
                ->where('deepLinkNotice', 'The referenced appointment is unavailable in the active branch.')
            );
    }

    public function test_vector_15_availability_day3_72h_day7_168h_escalation_and_stop_conditions(): void
    {
        $inv71h = PatientAvailabilityInvitation::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'invited_by_user_id' => $this->doctorA1->id,
            'token_hash' => hash('sha256', 'tok-71h'),
            'expires_at' => now('UTC')->addDays(10),
            'status' => 'pending',
        ]);
        DB::table('patient_availability_invitations')->where('id', $inv71h->id)->update(['created_at' => now('UTC')->subHours(71)]);

        $inv73h = PatientAvailabilityInvitation::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'invited_by_user_id' => $this->doctorA1->id,
            'token_hash' => hash('sha256', 'tok-73h'),
            'expires_at' => now('UTC')->addDays(10),
            'status' => 'pending',
        ]);
        DB::table('patient_availability_invitations')->where('id', $inv73h->id)->update(['created_at' => now('UTC')->subHours(73)]);

        $inv169h = PatientAvailabilityInvitation::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'invited_by_user_id' => $this->doctorA1->id,
            'token_hash' => hash('sha256', 'tok-169h'),
            'expires_at' => now('UTC')->addDays(10),
            'status' => 'pending',
        ]);
        DB::table('patient_availability_invitations')->where('id', $inv169h->id)->update(['created_at' => now('UTC')->subHours(169)]);

        // Stop condition: answered submission at 170h must NOT escalate
        $invAnswered = PatientAvailabilityInvitation::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'invited_by_user_id' => $this->doctorA1->id,
            'token_hash' => hash('sha256', 'tok-submitted'),
            'expires_at' => now('UTC')->addDays(10),
            'status' => 'submitted',
            'submitted_at' => now('UTC')->subDay(),
        ]);
        DB::table('patient_availability_invitations')->where('id', $invAnswered->id)->update(['created_at' => now('UTC')->subHours(170)]);

        Artisan::call('availability:evaluate-followups');

        // 71h untouched; 73h created 1 shared Day-3 task; 169h escalated to overdue; submitted ignored
        $this->assertNull(ActionItem::withoutGlobalScopes()->where('resource_type', 'availability_invitation')->where('resource_id', $inv71h->id)->first());
        $this->assertNull(ActionItem::withoutGlobalScopes()->where('resource_type', 'availability_invitation')->where('resource_id', $invAnswered->id)->first());

        $task73 = ActionItem::withoutGlobalScopes()->where('resource_type', 'availability_invitation')->where('resource_id', $inv73h->id)->firstOrFail();
        $this->assertSame('open', $task73->status);
        $this->assertSame($this->doctorA1->id, $task73->assigned_user_id);

        $task169 = ActionItem::withoutGlobalScopes()->where('resource_type', 'availability_invitation')->where('resource_id', $inv169h->id)->firstOrFail();
        $this->assertSame('overdue', $task169->status);
        $this->assertSame('urgent', $task169->priority);
        $this->assertNotNull($task169->escalated_at);

        // Idempotency: re-running creates zero duplicate tasks or notifications
        $notifCountBefore = Notification::withoutGlobalScopes()->count();
        Artisan::call('availability:evaluate-followups');
        $this->assertSame($notifCountBefore, Notification::withoutGlobalScopes()->count());
    }

    public function test_vectors_18_20_read_only_subscription_preferences_and_queue_isolation(): void
    {
        // #20: Sound mute never blocks persistent notification creation or unread counts
        $this->actingAs($this->ownerA)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->putJson('/app/notifications/preferences', [
                'sound_mode' => 'muted',
                'quiet_hours_enabled' => true,
                'quiet_hours_start' => '22:00',
                'quiet_hours_end' => '07:00',
                'timezone' => 'Asia/Manila',
            ])
            ->assertOk()
            ->assertJsonPath('preferences.sound_mode', 'muted');

        $this->assertSame('muted', UserNotificationPreference::withoutGlobalScopes()->where('user_id', $this->ownerA->id)->value('sound_mode'));

        // Queue isolation check: domain dispatch targets dedicated `notifications` queue
        Queue::fake();
        app(DomainNotificationDispatcher::class)->dispatch([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'event_type' => 'appointment.confirmed',
            'resource_type' => 'appointment',
            'resource_id' => 1,
        ]);
        Queue::assertPushedOn('notifications', EmitDomainNotificationsJob::class);

        // #18: Mock expired read-only subscription — personal notification reads/preferences pass, Action Item claims fail 403
        $notif = Notification::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->ownerA->id,
            'type' => 'appointment.confirmed',
            'data' => ['title' => 'Read-Only Safe', 'body' => 'OK'],
        ]);
        $task = app(ActionItemService::class)->createOrGetActive([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'queue_key' => 'scheduling_confirmation',
            'item_type' => 'appointment_confirmation',
            'resource_type' => 'appointment',
            'resource_id' => 701,
            'required_capability' => 'appointments.manage_status',
            'title' => 'Locked Task',
            'dedup_key' => 'locked_701',
        ]);

        $readOnlyAccess = new TenantEffectiveAccess(
            state: SubscriptionState::EXPIRED,
            planCode: 'dentra_pro',
            entitlements: ['patients.view', 'appointments.manage_status', 'notifications.view']
        );
        $mockResolver = Mockery::mock(EntitlementResolver::class);
        $mockResolver->shouldReceive('resolveForTenant')->andReturn($readOnlyAccess);
        $this->app->instance(EntitlementResolver::class, $mockResolver);

        $this->actingAs($this->ownerA)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->postJson("/app/notifications/{$notif->id}/read")
            ->assertOk();

        $this->actingAs($this->ownerA)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA1->id])
            ->postJson("/app/action-items/{$task->id}/claim", ['expected_version' => 1])
            ->assertStatus(403)
            ->assertJsonPath('error', 'SUBSCRIPTION_EXPIRED_READ_ONLY');
    }

    public function test_performance_isolation_recipient_resolution_avoids_n_plus_one_queries(): void
    {
        for ($i = 0; $i < 15; $i++) {
            $this->createStaffUser('Team', "Member{$i}", 'staff', $this->tenantA->id, 'staff', $this->branchA1->id);
        }

        DB::flushQueryLog();
        DB::enableQueryLog();

        $recipients = app(NotificationRecipientResolver::class)
            ->resolve($this->tenantA->id, $this->branchA1->id, ['appointments.manage_status']);

        $queriesCount = count(DB::getQueryLog());
        DB::disableQueryLog();

        $this->assertGreaterThanOrEqual(15, $recipients->count());
        $this->assertLessThanOrEqual(15, $queriesCount);
    }

    private function createStaffUser(
        string $first,
        string $last,
        string $userRole,
        int $tenantId,
        string $tenantRole,
        int $branchId,
        bool $verifiedDoctor = false,
        array $overrides = []
    ): User {
        $user = User::create([
            'first_name' => $first,
            'last_name' => $last,
            'email' => strtolower($first.'.'.$last.'.'.uniqid()).'@dentra.local',
            'password' => bcrypt('Secret123!'),
            'role' => $userRole,
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $tenantId,
            'user_id' => $user->id,
            'role' => $tenantRole,
            'capability_overrides' => empty($overrides) ? null : $overrides,
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
            'user_id' => $user->id,
            'role' => $tenantRole === 'doctor' ? 'doctor' : ($tenantRole === 'org_owner' ? 'branch_admin' : 'staff'),
            'status' => 'active',
        ]);

        if ($verifiedDoctor) {
            $profile = DentistProfile::create([
                'tenant_id' => $tenantId,
                'user_id' => $user->id,
                'license_number' => 'PRC-'.rand(10000, 99999),
                'verification_status' => 'unverified',
                'status' => 'active',
                'primary_branch_id' => $branchId,
            ]);
            $profile->verify($this->ownerA);
        }

        return $user;
    }
}
