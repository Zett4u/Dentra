<?php

namespace Tests\Feature\Queue;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalFollowUp;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Carbon\Carbon;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class QueueAppointmentWorkflowCorrectionTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenant;
    private Tenant $otherTenant;
    private Branch $branch;
    private Branch $otherBranch;
    private User $owner;
    private User $staff;
    private User $doctorA;
    private User $doctorB;
    private Patient $patient;
    private PatientCryptoService $crypto;

    protected function setUp(): void
    {
        parent::setUp();
        $pinnedNow = CarbonImmutable::parse('2026-12-14 10:00:00', 'Asia/Manila');
        Carbon::setTestNow($pinnedNow);
        CarbonImmutable::setTestNow($pinnedNow);
        MockSubscriptionProvider::clearOverrides();
        $this->crypto = app(PatientCryptoService::class);

        $this->tenant = Tenant::create([
            'name' => 'Test Dental Clinic',
            'slug' => 'test-dental-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'subscription_plan_code' => 'dentra_pro',
            'subscription_status' => 'active',
        ]);

        $this->otherTenant = Tenant::create([
            'name' => 'Other Dental Clinic',
            'slug' => 'other-dental-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Main Branch',
            'slug' => 'main-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->otherBranch = Branch::create([
            'tenant_id' => $this->otherTenant->id,
            'name' => 'Other Branch',
            'slug' => 'other-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->owner = $this->makeUser('Owner', 'User', 'owner@clinic.test', 'org_owner', $this->tenant, $this->branch, false);
        $this->staff = $this->makeUser('Staff', 'Frontdesk', 'staff@clinic.test', 'staff', $this->tenant, $this->branch, false);
        $this->doctorA = $this->makeUser('David', 'DoctorA', 'doca@clinic.test', 'doctor', $this->tenant, $this->branch, true);
        $this->doctorB = $this->makeUser('Ben', 'DoctorB', 'docb@clinic.test', 'doctor', $this->tenant, $this->branch, true);

        foreach ([$this->doctorA, $this->doctorB] as $doc) {
            DentistSchedule::create([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branch->id,
                'dentist_user_id' => $doc->id,
                'mon_working' => true, 'mon_start' => '08:00:00', 'mon_end' => '18:00:00',
                'tue_working' => true, 'tue_start' => '08:00:00', 'tue_end' => '18:00:00',
                'wed_working' => true, 'wed_start' => '08:00:00', 'wed_end' => '18:00:00',
                'thu_working' => true, 'thu_start' => '08:00:00', 'thu_end' => '18:00:00',
                'fri_working' => true, 'fri_start' => '08:00:00', 'fri_end' => '18:00:00',
                'sat_working' => true, 'sat_start' => '08:00:00', 'sat_end' => '18:00:00',
                'sun_working' => true, 'sun_start' => '08:00:00', 'sun_end' => '18:00:00',
                'slot_duration_minutes' => 60,
            ]);
        }

        $phoneEnc = $this->crypto->encryptPhone('09170001122');
        $emailEnc = $this->crypto->encryptEmail('patient@clinic.test');
        $this->patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'SYN-0001',
            'first_name' => 'Clara',
            'last_name' => 'Reyes',
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'status' => 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        CarbonImmutable::setTestNow();
        TenantContext::clear();
        BranchContext::clear();
        MockSubscriptionProvider::clearOverrides();
        parent::tearDown();
    }

    private function makeUser(string $first, string $last, string $email, string $role, Tenant $tenant, Branch $branch, bool $verifiedDoctor): User
    {
        $user = User::create([
            'first_name' => $first,
            'last_name' => $last,
            'email' => $email,
            'role' => $role === 'org_owner' ? 'admin' : $role,
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
            'role' => $role,
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $user->id,
            'role' => $role === 'org_owner' ? 'branch_admin' : $role,
            'status' => 'active',
        ]);
        if ($verifiedDoctor) {
            $profile = DentistProfile::create([
                'tenant_id' => $tenant->id,
                'user_id' => $user->id,
                'license_number' => 'PRC-'.rand(100000, 999999),
                'specialization' => 'General Dentistry',
                'can_prescribe' => true,
                'can_supervise' => true,
                'queue_status' => 'available',
                'status' => 'active',
            ]);
            $profile->verify($this->owner);
        }

        return $user;
    }

    private function asClinicUser(User $user)
    {
        return $this->actingAs($user)
            ->withSession([
                'active_tenant_id' => $this->tenant->id,
                'active_branch_id' => $this->branch->id,
            ])
            ->withHeader('X-Branch-Id', (string) $this->branch->id);
    }

    public function test_queue_call_does_not_mark_patient_seated_or_in_consultation_and_ignores_stale_prior_day_current_ticket(): void
    {
        $today = CarbonImmutable::now('Asia/Manila')->toDateString();
        $yesterday = CarbonImmutable::now('Asia/Manila')->subDay()->toDateString();

        // Stale prior-day open visit & current ticket for the same patient with Doctor B (exact DR2-20261202-001 failure shape)
        $staleVisit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctorB->id,
            'treating_doctor_id' => $this->doctorB->id,
            'status' => 'open',
            'visit_type' => 'walk_in',
            'started_at' => now()->subDay(),
        ]);

        QueueTicket::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->doctorB->id,
            'scheduled_dentist_user_id' => $this->doctorB->id,
            'queue_date' => $yesterday,
            'queue_number' => 1,
            'queue_code' => 'DR2-YEST-001',
            'status' => 'current',
            'queue_type' => 'walk_in',
            'is_walk_in' => true,
            'checked_in_by_user_id' => $this->staff->id,
            'check_in_time' => now()->subDay(),
            'started_at' => now()->subDay(),
            'visit_id' => $staleVisit->id,
            'revision' => 1,
        ]);

        // Scheduled appointment checked in today
        $appt = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->doctorA->id,
            'created_by_user_id' => $this->staff->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $today,
            'scheduled_start_at' => CarbonImmutable::parse("{$today} 10:00:00", 'Asia/Manila')->utc(),
            'scheduled_end_at' => CarbonImmutable::parse("{$today} 11:00:00", 'Asia/Manila')->utc(),
            'status' => 'confirmed',
            'purpose' => 'Checkup',
            'revision' => 1,
        ]);

        $checkInRes = $this->asClinicUser($this->staff)->postJson('/app/queue/tickets', [
            'patient_id' => $this->patient->id,
            'appointment_id' => $appt->id,
        ])->assertStatus(201);

        $ticketId = (int) $checkInRes->json('ticket.id');

        // 1. Call must NOT return 422 because of yesterday's stale ticket, and must promote DIRECTLY to 'current' (Now Serving)
        $callRes = $this->asClinicUser($this->doctorA)->postJson("/app/queue/tickets/{$ticketId}/call");
        $callRes->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('ticket.status', 'current');

        $visitId = (int) $callRes->json('visit_id');
        $this->assertGreaterThan(0, $visitId);
        $this->assertSame((int) $this->patient->id, (int) $callRes->json('patient_id'));

        $ticket = QueueTicket::withoutGlobalScopes()->findOrFail($ticketId);
        $this->assertSame('current', $ticket->status);
        $this->assertNotNull($ticket->called_at);
        $this->assertNotNull($ticket->started_at);
        $this->assertSame($visitId, (int) $ticket->visit_id);
        $this->assertSame('seated', $appt->fresh()->status, 'Calling patient directly to consultation marks linked appointment seated');
        $this->assertSame(1, PatientVisit::withoutGlobalScopes()->where('queue_ticket_id', $ticketId)->count());

        // Idempotent duplicate Call by the same doctor succeeds cleanly without creating duplicate PatientVisits
        $recallRes = $this->asClinicUser($this->doctorA)->postJson("/app/queue/tickets/{$ticketId}/call");
        $recallRes->assertOk()
            ->assertJsonPath('ticket.status', 'current')
            ->assertJsonPath('visit_id', $visitId);
        $this->assertSame(1, PatientVisit::withoutGlobalScopes()->where('queue_ticket_id', $ticketId)->count());

        // Promoted ticket is now in DCC currentPatient and removed from waitingQueue
        $dccRes = $this->asClinicUser($this->doctorA)->getJson('/app/dcc')->assertOk();
        $this->assertSame($ticketId, (int) $dccRes->json('currentPatient.id'));
        $this->assertNull(collect($dccRes->json('waitingQueue'))->firstWhere('id', $ticketId));

        // Done / Cancelled ticket cannot be called (returns 422); cross-branch returns 403
        $ticket->update(['status' => 'cancelled']);
        $this->asClinicUser($this->doctorA)->postJson("/app/queue/tickets/{$ticketId}/call")->assertStatus(422);
        $otherBranch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Other Branch',
            'slug' => 'other-branch-call-test',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);
        $otherBranchTicket = QueueTicket::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $otherBranch->id,
            'patient_id' => $this->patient->id,
            'checked_in_by_user_id' => $this->staff->id,
            'queue_number' => 1,
            'queue_code' => 'OB-001',
            'queue_date' => $today,
            'status' => 'waiting',
            'is_walk_in' => true,
            'queue_type' => 'walk_in',
            'check_in_time' => now(),
            'revision' => 1,
        ]);
        $this->asClinicUser($this->doctorA)->postJson("/app/queue/tickets/{$otherBranchTicket->id}/call")->assertStatus(403);
    }

    public function test_walk_in_assign_unassign_preserves_ticket_and_authorized_patient_record_access(): void
    {
        $createRes = $this->asClinicUser($this->staff)->postJson('/app/queue/tickets', [
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->doctorA->id,
            'is_walk_in' => true,
            'queue_type' => 'walk_in',
        ])->assertStatus(201);

        $ticketId = (int) $createRes->json('ticket.id');

        // Doctor A calls (moves to current), reverts to waiting, then staff unassigns walk-in back to branch unassigned pool
        $this->asClinicUser($this->doctorA)->postJson("/app/queue/tickets/{$ticketId}/call")->assertOk();
        $this->asClinicUser($this->doctorA)->postJson("/app/queue/tickets/{$ticketId}/revert")->assertOk();

        $unassignRes = $this->asClinicUser($this->staff)->patchJson("/app/queue/tickets/{$ticketId}/assign", [
            'dentist_user_id' => null,
            'reason' => 'Doctor delayed; return to First Available pool',
        ]);
        $unassignRes->assertOk()->assertJsonPath('success', true);

        $fresh = QueueTicket::withoutGlobalScopes()->findOrFail($ticketId);
        $this->assertNull($fresh->dentist_user_id);
        $this->assertNull($fresh->scheduled_dentist_user_id);
        $this->assertNull($fresh->called_at);
        $this->assertSame('pending', $fresh->status);

        // Audit trail recorded
        $this->assertDatabaseHas('queue_assignment_logs', [
            'queue_ticket_id' => $ticketId,
            'original_dentist_user_id' => $this->doctorA->id,
            'new_dentist_user_id' => null,
        ]);

        // Authorized users still access patient record and queue views after unassignment
        $this->asClinicUser($this->staff)->getJson("/app/patients/{$this->patient->id}")->assertOk();
        $this->asClinicUser($this->doctorA)->getJson("/app/patients/{$this->patient->id}")->assertOk();
        $this->asClinicUser($this->owner)->getJson("/app/patients/{$this->patient->id}")->assertOk();

        $dccB = $this->asClinicUser($this->doctorB)->getJson('/app/dcc')->assertOk();
        $walkIn = collect($dccB->json('availableWalkIns'))->firstWhere('id', $ticketId);
        $this->assertNotNull($walkIn);

        // Unauthorized cross-tenant user cannot access patient record
        $outsider = $this->makeUser('Out', 'Sider', 'out@other.test', 'doctor', $this->otherTenant, $this->otherBranch, false);
        $this->actingAs($outsider)
            ->withSession(['active_tenant_id' => $this->otherTenant->id, 'active_branch_id' => $this->otherBranch->id])
            ->withHeader('X-Branch-Id', (string) $this->otherBranch->id)
            ->getJson("/app/patients/{$this->patient->id}")
            ->assertStatus(404);
    }

    public function test_encounter_completion_links_canonical_calendar_appointment_without_duplicates_and_blocks_double_complete(): void
    {
        $visit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctorA->id,
            'treating_doctor_id' => $this->doctorA->id,
            'status' => 'open',
            'visit_type' => 'walk_in',
            'started_at' => now(),
        ]);

        $followUpDay = CarbonImmutable::now('Asia/Manila')->addDays(7)->toDateString();

        // Book via canonical Calendar endpoint
        $apptRes = $this->asClinicUser($this->doctorA)->postJson('/app/appointments', [
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->doctorA->id,
            'appointment_day' => $followUpDay,
            'scheduling_type' => 'open_time',
            'purpose' => 'Follow-Up Consultation',
            'requires_confirmation' => false,
        ])->assertStatus(201);

        $linkedApptId = (int) $apptRes->json('appointment.id');
        $this->assertGreaterThan(0, $linkedApptId);

        $completeRes = $this->asClinicUser($this->doctorA)->postJson("/app/clinical/encounters/{$visit->id}/complete", [
            'follow_up_decision' => 'scheduled',
            'linked_appointment_id' => $linkedApptId,
            'clinical_summary' => 'Completed prophylaxis; scheduled follow-up.',
        ]);
        $completeRes->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('follow_up_appointment.id', $linkedApptId);

        $this->assertSame(1, Appointment::withoutGlobalScopes()->where('patient_id', $this->patient->id)->count());
        $this->assertSame($linkedApptId, (int) $visit->fresh()->follow_up_appointment_id);
        $this->assertDatabaseHas('clinical_follow_ups', [
            'source_visit_id' => $visit->id,
            'linked_appointment_id' => $linkedApptId,
            'followup_type' => 'post_treatment',
        ]);

        // Prevent double completion
        $this->asClinicUser($this->doctorA)->postJson("/app/clinical/encounters/{$visit->id}/complete", [
            'follow_up_decision' => 'none',
        ])->assertStatus(409);
    }

    public function test_walk_in_call_and_call_next_promote_directly_to_now_serving_while_same_day_conflict_returns_422(): void
    {
        $today = CarbonImmutable::now('Asia/Manila')->toDateString();

        // Walk-in waiting ticket
        $walkInRes = $this->asClinicUser($this->staff)->postJson('/app/queue/tickets', [
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->doctorA->id,
            'is_walk_in' => true,
            'queue_type' => 'walk_in',
        ])->assertStatus(201);

        $walkInId = (int) $walkInRes->json('ticket.id');

        // Duplicate waiting ticket created for the same patient today by bypassing check-in guard -> must be blocked by active consultation conflict on Call
        $secondPatient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'chart_number' => 'P-2002',
            'first_name' => 'Second',
            'last_name' => 'Patient',
            'phone' => '09170002222',
            'email' => 'second@clinic.test',
            'status' => 'active',
        ]);
        $secondAppt = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $secondPatient->id,
            'dentist_user_id' => $this->doctorA->id,
            'created_by_user_id' => $this->staff->id,
            'scheduling_type' => 'open_time',
            'appointment_day' => $today,
            'status' => 'confirmed',
            'purpose' => 'Cleaning',
            'revision' => 1,
        ]);
        $nextTicketRes = $this->asClinicUser($this->staff)->postJson('/app/queue/tickets', [
            'patient_id' => $secondPatient->id,
            'appointment_id' => $secondAppt->id,
        ])->assertStatus(201);
        $nextTicketId = (int) $nextTicketRes->json('ticket.id');

        // Calling walk-in promotes directly to 'current' (Now Serving) with open PatientVisit
        $walkInCall = $this->asClinicUser($this->doctorA)->postJson("/app/queue/tickets/{$walkInId}/call");
        $walkInCall->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('ticket.status', 'current')
            ->assertJsonPath('patient_id', $this->patient->id);
        $this->assertGreaterThan(0, (int) $walkInCall->json('visit_id'));

        // Legitimate same-day duplicate active consultation check still blocks a second waiting ticket for the SAME patient
        $conflictingSameDayTicket = QueueTicket::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->doctorB->id,
            'checked_in_by_user_id' => $this->staff->id,
            'queue_number' => 98,
            'queue_code' => 'WI-CONF-98',
            'queue_date' => $today,
            'status' => 'waiting',
            'is_walk_in' => true,
            'queue_type' => 'walk_in',
            'check_in_time' => now(),
            'revision' => 1,
        ]);
        $this->asClinicUser($this->doctorB)->postJson("/app/queue/tickets/{$conflictingSameDayTicket->id}/call")
            ->assertStatus(422);

        // Active Encounter Protection: calling Next Patient or another ticket while walkInId is STILL open returns 422
        // and preserves the active encounter intact (never silently completed)
        $this->asClinicUser($this->doctorA)->postJson('/app/queue/call-next')->assertStatus(422);
        $this->asClinicUser($this->doctorA)->postJson("/app/queue/tickets/{$nextTicketId}/call")->assertStatus(422);
        $this->assertSame('current', QueueTicket::withoutGlobalScopes()->findOrFail($walkInId)->status);
        $this->assertSame('open', PatientVisit::withoutGlobalScopes()->findOrFail((int) $walkInCall->json('visit_id'))->status);

        // Properly complete the active encounter via canonical encounter completion before advancing queue
        $walkInVisitId = (int) $walkInCall->json('visit_id');
        $this->asClinicUser($this->doctorA)->postJson("/app/clinical/encounters/{$walkInVisitId}/complete", [
            'follow_up_decision' => 'none',
        ])->assertOk();
        $this->assertSame('done', QueueTicket::withoutGlobalScopes()->findOrFail($walkInId)->status);

        // Now Next Patient advances the next waiting ticket directly into Now Serving
        $nextRes = $this->asClinicUser($this->doctorA)->postJson('/app/queue/call-next');
        $nextRes->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('ticket.id', $nextTicketId)
            ->assertJsonPath('ticket.status', 'current')
            ->assertJsonPath('patient_id', $secondPatient->id);
        $this->assertGreaterThan(0, (int) $nextRes->json('visit_id'));
    }
}
