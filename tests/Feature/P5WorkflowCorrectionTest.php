<?php

namespace Tests\Feature;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Actions\CreateAppointmentAction;
use App\Domains\Billing\Services\TenantSequenceService;
use App\Domains\Patient\Services\ChartNumberService;
use App\Domains\Queue\Actions\CallQueuePatientAction;
use App\Domains\Queue\Actions\CancelQueueTicketAction;
use App\Domains\Queue\Actions\MarkQueueNoShowAction;
use App\Domains\Queue\Actions\RevertQueueTicketAction;
use App\Domains\Queue\Services\QueueNumberService;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistChairSession;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\WalkInIntake;
use Carbon\CarbonImmutable;
use DomainException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Exceptions\HttpResponseException;
use Tests\TestCase;

class P5WorkflowCorrectionTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private Branch $branch;

    private User $admin;

    private User $dentist1;

    private User $dentist2;

    private DentistProfile $profile1;

    private DentistProfile $profile2;

    private Patient $patient;

    protected function setUp(): void
    {
        parent::setUp();
        MockSubscriptionProvider::clearOverrides();

        $this->tenant = Tenant::create([
            'name' => 'P5 Test Clinic',
            'slug' => 'p5-clinic-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'operations_mode' => 'team_based',
        ]);

        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Main Branch',
            'slug' => 'main-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'operations_mode' => 'inherited',
        ]);

        $this->admin = User::create([
            'first_name' => 'Alice',
            'last_name' => 'Admin',
            'email' => 'p5.admin@example.com',
            'password' => bcrypt('password'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'user_id' => $this->admin->id,
            'tenant_id' => $this->tenant->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->admin->id,
            'branch_id' => $this->branch->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        $this->dentist1 = User::create([
            'first_name' => 'Dan',
            'last_name' => 'One',
            'email' => 'p5.doc1@example.com',
            'password' => bcrypt('password'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'user_id' => $this->dentist1->id,
            'tenant_id' => $this->tenant->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->dentist1->id,
            'branch_id' => $this->branch->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $this->profile1 = DentistProfile::create([
            'user_id' => $this->dentist1->id,
            'tenant_id' => $this->tenant->id,
            'primary_branch_id' => $this->branch->id,
            'license_number' => 'PRC-P5-1',
            'specialization' => 'General Dentistry',
            'queue_status' => 'available',
        ]);
        $this->profile1->verify($this->admin);

        $this->dentist2 = User::create([
            'first_name' => 'Diana',
            'last_name' => 'Two',
            'email' => 'p5.doc2@example.com',
            'password' => bcrypt('password'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'user_id' => $this->dentist2->id,
            'tenant_id' => $this->tenant->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->dentist2->id,
            'branch_id' => $this->branch->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $this->profile2 = DentistProfile::create([
            'user_id' => $this->dentist2->id,
            'tenant_id' => $this->tenant->id,
            'primary_branch_id' => $this->branch->id,
            'license_number' => 'PRC-P5-2',
            'specialization' => 'General Dentistry',
            'queue_status' => 'available',
        ]);
        $this->profile2->verify($this->admin);

        $this->patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'P5-2026-0001',
            'first_name' => 'Pat',
            'last_name' => 'Tester',
            'status' => 'active',
            'intake_source' => 'walk_in',
        ]);
        PatientBranchAssignment::create([
            'tenant_id' => $this->tenant->id,
            'patient_id' => $this->patient->id,
            'branch_id' => $this->branch->id,
            'is_primary' => true,
            'assigned_by_user_id' => $this->admin->id,
            'assigned_at' => now(),
        ]);

        DentistSchedule::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'dentist_user_id' => $this->dentist1->id,
            'mon_working' => true, 'mon_start' => '08:00', 'mon_end' => '18:00',
            'tue_working' => true, 'tue_start' => '08:00', 'tue_end' => '18:00',
            'wed_working' => true, 'wed_start' => '08:00', 'wed_end' => '18:00',
            'thu_working' => true, 'thu_start' => '08:00', 'thu_end' => '18:00',
            'fri_working' => true, 'fri_start' => '08:00', 'fri_end' => '18:00',
            'sat_working' => true, 'sat_start' => '08:00', 'sat_end' => '18:00',
            'sun_working' => true, 'sun_start' => '08:00', 'sun_end' => '18:00',
            'slot_duration_minutes' => 60,
        ]);

        MockSubscriptionProvider::setMockOverride(
            (int) $this->tenant->id,
            new TenantEffectiveAccess(
                state: SubscriptionState::ACTIVE,
                planCode: 'clinic-pro',
                entitlements: ['queue', 'emr', 'scheduling', 'billing', 'packages']
            )
        );

        TenantContext::set(new TenantContext($this->tenant->id, $this->tenant->slug, $this->tenant->name, 'active', $this->admin->id, 'admin', 'Asia/Manila', 'PHP', $this->tenant));
        BranchContext::set(new BranchContext($this->branch->id, $this->tenant->id, $this->branch->name, 'active', $this->admin->id, 'branch_admin', false, $this->branch));
    }

    public function test_open_or_in_flight_scope_allows_rebooking_after_terminal_and_blocks_active_duplicate(): void
    {
        $dayDate = CarbonImmutable::now('Asia/Manila')->addDays(2);
        if ($dayDate->isSunday()) {
            $dayDate = $dayDate->addDay();
        }
        $day = $dayDate->toDateString();

        Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist1->id,
            'created_by_user_id' => $this->admin->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => CarbonImmutable::parse("{$day} 09:00:00", 'Asia/Manila')->utc(),
            'scheduled_end_at' => CarbonImmutable::parse("{$day} 10:00:00", 'Asia/Manila')->utc(),
            'status' => 'cancelled',
            'purpose' => 'Cancelled prior',
            'revision' => 1,
        ]);

        $action = app(CreateAppointmentAction::class);
        $created = $action->execute([
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist1->id,
            'appointment_day' => $day,
            'selected_slot' => '10:00',
            'purpose' => 'Rebooked cleanings',
        ], $this->admin, TenantContext::require(), BranchContext::current());

        $this->assertSame('confirmed', $created->status);

        $this->expectException(HttpResponseException::class);
        $action->execute([
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist1->id,
            'appointment_day' => $day,
            'selected_slot' => '11:00',
            'purpose' => 'Duplicate same day',
        ], $this->admin, TenantContext::require(), BranchContext::current());
    }

    public function test_revert_and_no_show_enforce_state_machine_and_ownership(): void
    {
        $today = CarbonImmutable::now('Asia/Manila')->toDateString();
        $intake = WalkInIntake::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'preferred_dentist_user_id' => $this->dentist1->id,
            'arrival_day' => $today,
            'arrived_at' => now(),
            'intake_status' => 'queued',
            'registered_by_user_id' => $this->admin->id,
        ]);

        $ticket = QueueTicket::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist1->id,
            'scheduled_dentist_user_id' => null,
            'walk_in_intake_id' => $intake->id,
            'queue_date' => $today,
            'queue_number' => 1,
            'queue_code' => 'DR'.$this->dentist1->id.'-'.str_replace('-', '', $today).'-001',
            'queue_type' => 'walk_in',
            'is_walk_in' => true,
            'status' => 'waiting',
            'priority_tier' => 3,
            'check_in_time' => now(),
            'checked_in_by_user_id' => $this->admin->id,
        ]);

        // Dentist 1 cannot revert a waiting ticket
        $revertAction = app(RevertQueueTicketAction::class);
        try {
            $revertAction->execute($ticket, $this->dentist1);
            $this->fail('Expected DomainException when reverting a waiting ticket.');
        } catch (DomainException $e) {
            $this->assertStringContainsString('current', strtolower($e->getMessage()));
        }

        // Dentist 1 calls the ticket
        $callAction = app(CallQueuePatientAction::class);
        $called = $callAction->execute($ticket, $this->dentist1->id, $this->dentist1);
        $this->assertSame('current', $called->status);

        // Dentist 2 cannot call the same patient simultaneously
        $ticket2 = QueueTicket::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist2->id,
            'queue_date' => $today,
            'queue_number' => 1,
            'queue_code' => 'DR'.$this->dentist2->id.'-'.str_replace('-', '', $today).'-001',
            'queue_type' => 'walk_in',
            'is_walk_in' => true,
            'status' => 'waiting',
            'priority_tier' => 3,
            'check_in_time' => now(),
            'checked_in_by_user_id' => $this->admin->id,
        ]);

        try {
            $callAction->execute($ticket2, $this->dentist2->id, $this->dentist2);
            $this->fail('Expected DomainException preventing multi-chair double-call of same patient.');
        } catch (DomainException $e) {
            $this->assertStringContainsString('already', strtolower($e->getMessage()));
        }

        // Revert clears chair patient_id and sets ticket back to waiting
        $reverted = $revertAction->execute($ticket->fresh(), $this->dentist1);
        $this->assertSame('waiting', $reverted->status);
        $chair = DentistChairSession::where('tenant_id', $this->tenant->id)->where('dentist_user_id', $this->dentist1->id)->first();
        $this->assertNull($chair?->patient_id);

        // No-show cancels ticket (with no-show log) and cancels WalkInIntake
        $noShowAction = app(MarkQueueNoShowAction::class);
        $noShowed = $noShowAction->execute($ticket->fresh(), $this->dentist1, 'Left clinic');
        $this->assertSame('cancelled', $noShowed->status);
        $this->assertSame('cancelled', $intake->fresh()->intake_status);

        // Repeat no-show is rejected
        $this->expectException(DomainException::class);
        $noShowAction->execute($ticket->fresh(), $this->dentist1, 'Duplicate');
    }

    public function test_cancel_queue_ticket_reverts_checked_in_appointment_to_confirmed(): void
    {
        $today = CarbonImmutable::now('Asia/Manila')->toDateString();
        $appt = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist1->id,
            'created_by_user_id' => $this->admin->id,
            'scheduling_type' => 'open_time',
            'appointment_day' => $today,
            'status' => 'checked_in',
            'purpose' => 'Checkup',
            'revision' => 1,
        ]);

        $ticket = QueueTicket::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist1->id,
            'appointment_id' => $appt->id,
            'queue_date' => $today,
            'queue_number' => 1,
            'queue_code' => 'DR'.$this->dentist1->id.'-'.str_replace('-', '', $today).'-001',
            'queue_type' => 'open_time',
            'is_walk_in' => false,
            'status' => 'waiting',
            'priority_tier' => 2,
            'check_in_time' => now(),
            'checked_in_by_user_id' => $this->admin->id,
        ]);

        app(CancelQueueTicketAction::class)->execute($ticket, $this->admin, 'Changed mind');
        $this->assertSame('cancelled', $ticket->fresh()->status);
        $this->assertSame('confirmed', $appt->fresh()->status);
    }

    public function test_numbering_services_respect_timezone_and_atomic_queue_counters(): void
    {
        $seqService = app(TenantSequenceService::class);
        $nyDate = CarbonImmutable::now('America/New_York')->format('Ymd');
        $nyInvoice = $seqService->nextNumber($this->tenant->id, 'invoice', 'America/New_York');
        $this->assertSame("INV-{$nyDate}-0001", $nyInvoice);

        $chartService = app(ChartNumberService::class);
        $chart1 = $chartService->generate($this->tenant->id);
        $chart2 = $chartService->generate($this->tenant->id);
        $this->assertNotSame($chart1, $chart2);

        $queueNumberService = app(QueueNumberService::class);
        $q1 = $queueNumberService->generateNextNumber($this->tenant->id, $this->branch->id, $this->dentist1->id, '2026-11-25');
        $q2 = $queueNumberService->generateNextNumber($this->tenant->id, $this->branch->id, $this->dentist1->id, '2026-11-25');
        $this->assertSame(1, $q1['queue_number']);
        $this->assertSame(2, $q2['queue_number']);
    }

    public function test_dentist_profile_honors_branch_operations_mode_override(): void
    {
        $soloBranch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Solo Satellite',
            'slug' => 'solo-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'operations_mode' => 'solo_practice',
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $soloBranch->id,
            'user_id' => $this->admin->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        $adminProfile = DentistProfile::create([
            'user_id' => $this->admin->id,
            'tenant_id' => $this->tenant->id,
            'primary_branch_id' => $soloBranch->id,
            'license_number' => 'PRC-SOLO-999',
            'specialization' => 'General Dentistry',
        ]);

        $this->assertFalse($adminProfile->isSoloPracticeAdminClinician());
        $this->assertTrue(DentistProfile::canOperateClinicalWorkflow($this->tenant->id, $this->admin->id, $soloBranch->id));
        $this->assertFalse(DentistProfile::canOperateClinicalWorkflow($this->tenant->id, $this->admin->id, $this->branch->id));

        // Option A forbids self-verification; independent verification is required for PRC standing.
        try {
            $adminProfile->verify($this->admin);
            $this->fail('Self-verification must be rejected even in solo_practice override.');
        } catch (DomainException $e) {
            $this->assertSame('DENTIST_CANNOT_SELF_VERIFY', $e->getMessage());
        }

        $verifier = User::create([
            'first_name' => 'Peer',
            'last_name' => 'Verifier',
            'email' => 'p5.verifier.'.uniqid().'@example.com',
            'password' => bcrypt('password'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'user_id' => $verifier->id,
            'tenant_id' => $this->tenant->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        $adminProfile->verify($verifier);
        $this->assertSame('verified', $adminProfile->fresh()->verification_status);
    }

    public function test_rescheduling_no_show_appointment_transitions_status_to_needs_reschedule(): void
    {
        $yesterday = CarbonImmutable::now('Asia/Manila')->subDay()->toDateString();
        $future = CarbonImmutable::now('Asia/Manila')->addDays(3);
        if ($future->isSunday()) {
            $future = $future->addDay();
        }
        $futureDay = $future->toDateString();

        $appt = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist1->id,
            'created_by_user_id' => $this->admin->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $yesterday,
            'scheduled_start_at' => CarbonImmutable::parse("{$yesterday} 09:00:00", 'Asia/Manila')->utc(),
            'scheduled_end_at' => CarbonImmutable::parse("{$yesterday} 10:00:00", 'Asia/Manila')->utc(),
            'status' => 'no_show',
            'purpose' => 'Missed checkup',
            'revision' => 1,
        ]);

        $rescheduleAction = app(\App\Domains\Appointment\Actions\RescheduleAppointmentAction::class);
        $rescheduled = $rescheduleAction->execute($appt, [
            'appointment_day' => $futureDay,
            'selected_slot' => '11:00',
            'expected_revision' => 1,
            'scheduling_type' => 'fixed_one_hour',
            'notes' => 'Rescheduled from calendar',
        ], $this->admin, TenantContext::require(), BranchContext::current());

        $this->assertSame('needs_reschedule', $rescheduled->status);
        $this->assertSame($futureDay, $rescheduled->appointment_day->format('Y-m-d'));
    }

    public function test_rescheduling_to_closed_sunday_is_rejected_with_branch_closed(): void
    {
        $yesterday = CarbonImmutable::now('Asia/Manila')->subDay()->toDateString();
        $nextSunday = CarbonImmutable::now('Asia/Manila')->next(CarbonImmutable::SUNDAY)->toDateString();

        $appt = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist1->id,
            'created_by_user_id' => $this->admin->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $yesterday,
            'scheduled_start_at' => CarbonImmutable::parse("{$yesterday} 09:00:00", 'Asia/Manila')->utc(),
            'scheduled_end_at' => CarbonImmutable::parse("{$yesterday} 10:00:00", 'Asia/Manila')->utc(),
            'status' => 'no_show',
            'purpose' => 'Missed checkup',
            'revision' => 1,
        ]);

        $rescheduleAction = app(\App\Domains\Appointment\Actions\RescheduleAppointmentAction::class);

        try {
            $rescheduleAction->execute($appt, [
                'appointment_day' => $nextSunday,
                'selected_slot' => '11:00',
                'expected_revision' => 1,
                'scheduling_type' => 'fixed_one_hour',
                'notes' => 'Attempted Sunday reschedule',
            ], $this->admin, TenantContext::require(), BranchContext::current());
            $this->fail('Expected HttpResponseException for closed Sunday.');
        } catch (HttpResponseException $e) {
            $response = $e->getResponse();
            $this->assertSame(409, $response->getStatusCode());
            $payload = json_decode((string) $response->getContent(), true);
            $this->assertSame('BRANCH_CLOSED_ON_DAY', $payload['error'] ?? null);
        }
    }

    public function test_shared_dcc_shows_all_doctors_with_own_priority_and_preserves_original_assignment_on_cross_doctor_call(): void
    {
        $today = CarbonImmutable::now('Asia/Manila')->toDateString();

        $patient2 = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'P5-2026-0002',
            'first_name' => 'PatTwo',
            'last_name' => 'Shared',
            'status' => 'active',
            'intake_source' => 'walk_in',
        ]);
        PatientBranchAssignment::create([
            'tenant_id' => $this->tenant->id,
            'patient_id' => $patient2->id,
            'branch_id' => $this->branch->id,
            'is_primary' => true,
            'assigned_by_user_id' => $this->admin->id,
            'assigned_at' => now(),
        ]);

        // Appointment 1 assigned to Dentist 1
        $appt1 = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist1->id,
            'created_by_user_id' => $this->admin->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $today,
            'scheduled_start_at' => CarbonImmutable::parse("{$today} 10:00:00", 'Asia/Manila')->utc(),
            'scheduled_end_at' => CarbonImmutable::parse("{$today} 11:00:00", 'Asia/Manila')->utc(),
            'status' => 'confirmed',
            'purpose' => 'Dentist 1 Patient',
            'revision' => 1,
        ]);

        // Appointment 2 assigned to Dentist 2 (earlier slot, checked in)
        $appt2 = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $patient2->id,
            'dentist_user_id' => $this->dentist2->id,
            'created_by_user_id' => $this->admin->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $today,
            'scheduled_start_at' => CarbonImmutable::parse("{$today} 09:00:00", 'Asia/Manila')->utc(),
            'scheduled_end_at' => CarbonImmutable::parse("{$today} 10:00:00", 'Asia/Manila')->utc(),
            'status' => 'checked_in',
            'purpose' => 'Dentist 2 Patient',
            'revision' => 1,
        ]);

        $ticket2 = QueueTicket::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $patient2->id,
            'dentist_user_id' => $this->dentist2->id,
            'scheduled_dentist_user_id' => $this->dentist2->id,
            'appointment_id' => $appt2->id,
            'queue_date' => $today,
            'queue_number' => 1,
            'queue_code' => 'DR'.$this->dentist2->id.'-'.str_replace('-', '', $today).'-001',
            'queue_type' => 'fixed_one_hour',
            'is_walk_in' => false,
            'status' => 'waiting',
            'priority_tier' => 1,
            'check_in_time' => now(),
            'checked_in_by_user_id' => $this->admin->id,
        ]);

        // Doctor 1's DCC summary sees BOTH appointments, with own appointment prioritized first
        $dccRes = $this->actingAs($this->dentist1)
            ->withSession(['active_tenant_id' => $this->tenant->id])
            ->withHeader('X-Branch-Id', (string) $this->branch->id)
            ->getJson('/app/dcc');

        $dccRes->assertStatus(200);
        $appts = $dccRes->json('appointments');
        $this->assertCount(2, $appts);
        $this->assertSame($appt1->id, $appts[0]['id']);
        $this->assertTrue($appts[0]['is_assigned_to_me']);
        $this->assertSame($appt2->id, $appts[1]['id']);
        $this->assertFalse($appts[1]['is_assigned_to_me']);

        // Doctor 1 calls Doctor 2's patient: original appointment assignment is preserved, treating doctor is Doctor 1
        TenantContext::set(new TenantContext($this->tenant->id, $this->tenant->slug, $this->tenant->name, 'active', $this->dentist1->id, 'doctor', 'Asia/Manila', 'PHP', $this->tenant));
        BranchContext::set(new BranchContext($this->branch->id, $this->tenant->id, $this->branch->name, 'active', $this->dentist1->id, 'doctor', false, $this->branch));
        app(CallQueuePatientAction::class)->execute($ticket2->fresh(), $this->dentist1->id, $this->dentist1);

        $this->assertSame($this->dentist2->id, (int) $appt2->fresh()->dentist_user_id);
        $this->assertSame($this->dentist2->id, (int) $ticket2->fresh()->scheduled_dentist_user_id);
        $this->assertSame($this->dentist1->id, (int) $ticket2->fresh()->dentist_user_id);

        $visit = \App\Models\PatientVisit::findOrFail($ticket2->fresh()->visit_id);
        $this->assertSame($this->dentist2->id, (int) $visit->doctor_id);
        $this->assertSame($this->dentist1->id, (int) $visit->treating_doctor_id);
        $this->assertSame(1, \App\Models\PatientVisit::where('appointment_id', $appt2->id)->count());
    }
}
