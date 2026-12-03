<?php

namespace Tests\Feature\Queue;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class SharedDccWorkflowVerificationTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private Branch $branch1;

    private Branch $branch2;

    private User $staff;

    private User $doctorA;

    private User $doctorB;

    private DentistProfile $profileA;

    private DentistProfile $profileB;

    private Patient $patient1;

    private Patient $patient2;

    private Patient $patientBranch2;

    protected function setUp(): void
    {
        parent::setUp();
        MockSubscriptionProvider::clearOverrides();

        $this->tenant = Tenant::create([
            'name' => 'Shared DCC Verification Clinic',
            'slug' => 'shared-dcc-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'operations_mode' => 'team_based',
        ]);

        $this->branch1 = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Branch 1',
            'slug' => 'b1-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->branch2 = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Branch 2',
            'slug' => 'b2-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $admin = User::create([
            'first_name' => 'Admin',
            'last_name' => 'User',
            'email' => 'admin.shared@example.com',
            'password' => bcrypt('password'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'user_id' => $admin->id,
            'tenant_id' => $this->tenant->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $this->staff = User::create([
            'first_name' => 'Rita',
            'last_name' => 'Reception',
            'email' => 'staff.shared@example.com',
            'password' => bcrypt('password'),
            'role' => 'staff',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'user_id' => $this->staff->id,
            'tenant_id' => $this->tenant->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->staff->id,
            'branch_id' => $this->branch1->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $this->doctorA = User::create([
            'first_name' => 'Alice',
            'last_name' => 'DocA',
            'email' => 'doca.shared@example.com',
            'password' => bcrypt('password'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'user_id' => $this->doctorA->id,
            'tenant_id' => $this->tenant->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctorA->id,
            'branch_id' => $this->branch1->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $this->profileA = DentistProfile::create([
            'user_id' => $this->doctorA->id,
            'tenant_id' => $this->tenant->id,
            'primary_branch_id' => $this->branch1->id,
            'license_number' => 'PRC-DOCA-1',
            'specialization' => 'General Dentistry',
            'queue_status' => 'available',
        ]);
        $this->profileA->verify($admin);

        $this->doctorB = User::create([
            'first_name' => 'Bob',
            'last_name' => 'DocB',
            'email' => 'docb.shared@example.com',
            'password' => bcrypt('password'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'user_id' => $this->doctorB->id,
            'tenant_id' => $this->tenant->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctorB->id,
            'branch_id' => $this->branch1->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctorB->id,
            'branch_id' => $this->branch2->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $this->profileB = DentistProfile::create([
            'user_id' => $this->doctorB->id,
            'tenant_id' => $this->tenant->id,
            'primary_branch_id' => $this->branch1->id,
            'license_number' => 'PRC-DOCB-2',
            'specialization' => 'Orthodontics',
            'queue_status' => 'available',
        ]);
        $this->profileB->verify($admin);

        $this->patient1 = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'SD-2026-0001',
            'first_name' => 'One',
            'last_name' => 'Patient',
            'status' => 'active',
            'intake_source' => 'walk_in',
        ]);
        PatientBranchAssignment::create([
            'tenant_id' => $this->tenant->id,
            'patient_id' => $this->patient1->id,
            'branch_id' => $this->branch1->id,
            'is_primary' => true,
            'assigned_by_user_id' => $admin->id,
            'assigned_at' => now(),
        ]);

        $this->patient2 = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'SD-2026-0002',
            'first_name' => 'Two',
            'last_name' => 'Patient',
            'status' => 'active',
            'intake_source' => 'walk_in',
        ]);
        PatientBranchAssignment::create([
            'tenant_id' => $this->tenant->id,
            'patient_id' => $this->patient2->id,
            'branch_id' => $this->branch1->id,
            'is_primary' => true,
            'assigned_by_user_id' => $admin->id,
            'assigned_at' => now(),
        ]);

        $this->patientBranch2 = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'SD-2026-0003',
            'first_name' => 'BranchTwo',
            'last_name' => 'Patient',
            'status' => 'active',
            'intake_source' => 'walk_in',
        ]);
        PatientBranchAssignment::create([
            'tenant_id' => $this->tenant->id,
            'patient_id' => $this->patientBranch2->id,
            'branch_id' => $this->branch2->id,
            'is_primary' => true,
            'assigned_by_user_id' => $admin->id,
            'assigned_at' => now(),
        ]);

        MockSubscriptionProvider::setMockOverride(
            (int) $this->tenant->id,
            new TenantEffectiveAccess(
                state: SubscriptionState::ACTIVE,
                planCode: 'clinic-pro',
                entitlements: ['queue', 'emr', 'scheduling', 'billing', 'packages']
            )
        );
    }

    private function asUser(User $user, ?Branch $branch = null)
    {
        $b = $branch ?? $this->branch1;

        return $this->actingAs($user)
            ->withSession(['active_tenant_id' => $this->tenant->id])
            ->withHeader('X-Branch-Id', (string) $b->id);
    }

    public function test_branch_isolation_and_appointment_priority_ordering(): void
    {
        $today = CarbonImmutable::now('Asia/Manila')->toDateString();

        $apptA = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch1->id,
            'patient_id' => $this->patient1->id,
            'dentist_user_id' => $this->doctorA->id,
            'created_by_user_id' => $this->staff->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $today,
            'scheduled_start_at' => CarbonImmutable::parse("{$today} 11:00:00", 'Asia/Manila')->utc(),
            'scheduled_end_at' => CarbonImmutable::parse("{$today} 12:00:00", 'Asia/Manila')->utc(),
            'status' => 'confirmed',
            'purpose' => 'DocA Appt',
            'revision' => 1,
        ]);

        $apptB = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch1->id,
            'patient_id' => $this->patient2->id,
            'dentist_user_id' => $this->doctorB->id,
            'created_by_user_id' => $this->staff->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $today,
            'scheduled_start_at' => CarbonImmutable::parse("{$today} 09:00:00", 'Asia/Manila')->utc(),
            'scheduled_end_at' => CarbonImmutable::parse("{$today} 10:00:00", 'Asia/Manila')->utc(),
            'status' => 'confirmed',
            'purpose' => 'DocB Appt',
            'revision' => 1,
        ]);

        $apptOtherBranch = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch2->id,
            'patient_id' => $this->patientBranch2->id,
            'dentist_user_id' => $this->doctorB->id,
            'created_by_user_id' => $this->staff->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $today,
            'scheduled_start_at' => CarbonImmutable::parse("{$today} 08:00:00", 'Asia/Manila')->utc(),
            'scheduled_end_at' => CarbonImmutable::parse("{$today} 09:00:00", 'Asia/Manila')->utc(),
            'status' => 'confirmed',
            'purpose' => 'Branch2 Appt',
            'revision' => 1,
        ]);

        $res = $this->asUser($this->doctorA, $this->branch1)->getJson('/app/dcc');
        $res->assertOk();

        $appts = $res->json('appointments');
        $this->assertCount(2, $appts);
        $this->assertSame($apptA->id, $appts[0]['id']);
        $this->assertTrue($appts[0]['is_assigned_to_me']);
        $this->assertSame($apptB->id, $appts[1]['id']);
        $this->assertFalse($appts[1]['is_assigned_to_me']);
        $this->assertNotContains($apptOtherBranch->id, array_column($appts, 'id'));

        // Doctor A cannot switch to Branch 2 (unauthorized branch)
        $crossBranch = $this->asUser($this->doctorA, $this->branch2)->getJson('/app/dcc');
        $crossBranch->assertStatus(403);
    }

    public function test_queue_concurrency_and_active_consultation_protection(): void
    {
        $today = CarbonImmutable::now('Asia/Manila')->toDateString();

        $apptB = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch1->id,
            'patient_id' => $this->patient2->id,
            'dentist_user_id' => $this->doctorB->id,
            'created_by_user_id' => $this->staff->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $today,
            'scheduled_start_at' => CarbonImmutable::parse("{$today} 09:00:00", 'Asia/Manila')->utc(),
            'scheduled_end_at' => CarbonImmutable::parse("{$today} 10:00:00", 'Asia/Manila')->utc(),
            'status' => 'confirmed',
            'purpose' => 'Extraction',
            'revision' => 1,
        ]);

        // Reception checks in Doctor B's patient
        $checkIn = $this->asUser($this->staff)->postJson('/app/queue/tickets', [
            'appointment_id' => $apptB->id,
            'patient_id' => $this->patient2->id,
        ]);
        $checkIn->assertStatus(201);
        $ticketId = (int) $checkIn->json('ticket.id');

        // Doctor A calls Doctor B's waiting patient first -> directly promotes to 'current' + PatientVisit opened + Appointment seated
        $callA = $this->asUser($this->doctorA)->postJson("/app/queue/tickets/{$ticketId}/call");
        $callA->assertOk()->assertJsonPath('ticket.status', 'current');
        $this->assertSame('seated', $apptB->fresh()->status);

        // Doctor B attempts to claim/call the exact same ticket simultaneously -> must fail cleanly
        $callB = $this->asUser($this->doctorB)->postJson("/app/queue/tickets/{$ticketId}/call");
        $this->assertContains($callB->getStatusCode(), [409, 422]);

        // Doctor B cannot revert or no-show Doctor A's active consultation
        $revertB = $this->asUser($this->doctorB)->postJson("/app/queue/tickets/{$ticketId}/revert");
        $revertB->assertStatus(403);
        $noShowB = $this->asUser($this->doctorB)->postJson("/app/queue/tickets/{$ticketId}/no-show");
        $noShowB->assertStatus(403);
        // Doctor B cannot complete Doctor A's active consultation
        $visitIdA = (int) $callA->json('ticket.visit_id');
        $completeB = $this->asUser($this->doctorB)->postJson("/app/clinical/encounters/{$visitIdA}/complete", [
            'follow_up_decision' => 'none',
        ]);
        $completeB->assertStatus(403);

        // Verify DCC sees current_dentist_user_id = Doctor A while original assignment remains Doctor B
        $dccB = $this->asUser($this->doctorB)->getJson('/app/dcc');
        $dccB->assertOk();
        $row = collect($dccB->json('appointments'))->firstWhere('id', $apptB->id);
        $this->assertSame($this->doctorA->id, $row['current_dentist_user_id']);
        $this->assertSame('current', $row['queue_status']);

        TenantContext::set(new TenantContext($this->tenant->id, $this->tenant->slug, $this->tenant->name, 'active', $this->doctorA->id, 'doctor', 'Asia/Manila', 'PHP', $this->tenant));
        BranchContext::set(new BranchContext($this->branch1->id, $this->tenant->id, $this->branch1->name, 'active', $this->doctorA->id, 'doctor', false, $this->branch1));

        $this->assertSame($this->doctorB->id, (int) $apptB->fresh()->dentist_user_id);
        $ticket = QueueTicket::findOrFail($ticketId);
        $this->assertSame($this->doctorB->id, (int) $ticket->scheduled_dentist_user_id);
        $this->assertSame($this->doctorA->id, (int) $ticket->dentist_user_id);
        $this->assertSame(1, PatientVisit::where('appointment_id', $apptB->id)->count());

        $visit = PatientVisit::findOrFail($ticket->visit_id);
        $this->assertSame('open', $visit->status);
        $this->assertSame($this->doctorB->id, (int) $visit->doctor_id);
        $this->assertSame($this->doctorA->id, (int) $visit->treating_doctor_id);
    }

    public function test_reception_sync_and_complete_end_to_end_clinical_lifecycle(): void
    {
        $today = CarbonImmutable::now('Asia/Manila')->toDateString();

        $apptB = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch1->id,
            'patient_id' => $this->patient2->id,
            'dentist_user_id' => $this->doctorB->id,
            'created_by_user_id' => $this->staff->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $today,
            'scheduled_start_at' => CarbonImmutable::parse("{$today} 10:00:00", 'Asia/Manila')->utc(),
            'scheduled_end_at' => CarbonImmutable::parse("{$today} 11:00:00", 'Asia/Manila')->utc(),
            'status' => 'confirmed',
            'purpose' => 'Oral Prophylaxis',
            'revision' => 1,
        ]);

        // 1. Reception checks in patient -> visible in both Reception and DCC
        $checkIn = $this->asUser($this->staff)->postJson('/app/queue/tickets', [
            'appointment_id' => $apptB->id,
            'patient_id' => $this->patient2->id,
        ]);
        $checkIn->assertStatus(201);
        $ticketId = (int) $checkIn->json('ticket.id');

        $staffBefore = $this->asUser($this->staff)->getJson('/app/staff/dashboard');
        $staffBefore->assertOk();
        $this->assertSame('checked_in', collect($staffBefore->json('appointments'))->firstWhere('id', $apptB->id)['status']);

        // 2. Doctor A calls -> Reception sees current (Now Serving / In Consultation)
        $this->asUser($this->doctorA)->postJson("/app/queue/tickets/{$ticketId}/call")->assertOk();
        $staffCalled = $this->asUser($this->staff)->getJson('/app/staff/dashboard');
        $staffCalled->assertOk();
        $this->assertSame('current', collect($staffCalled->json('queueTickets'))->firstWhere('id', $ticketId)['status']);

        // 3. Doctor A reverts -> Reception sees waiting, original assignment preserved
        $this->asUser($this->doctorA)->postJson("/app/queue/tickets/{$ticketId}/revert")->assertOk();
        $staffReverted = $this->asUser($this->staff)->getJson('/app/staff/dashboard');
        $staffReverted->assertOk();
        $this->assertSame('waiting', collect($staffReverted->json('queueTickets'))->firstWhere('id', $ticketId)['status']);

        // 4. Doctor A recalls patient -> directly promotes to 'current' and opens Clinical Workspace
        $recall = $this->asUser($this->doctorA)->postJson("/app/queue/tickets/{$ticketId}/call");
        $recall->assertOk()->assertJsonPath('ticket.status', 'current');
        $visitId = (int) $recall->json('ticket.visit_id');
        $this->assertGreaterThan(0, $visitId);

        // 5. Save Treatment Ledger & Digital Index Card row
        $ledgerSave = $this->asUser($this->doctorA)->postJson("/app/clinical/encounters/{$visitId}/ledger", [
            'rows' => [
                [
                    'ledger_date' => $today,
                    'tdy' => true,
                    'tooth_number' => '11',
                    'finding' => 'Oral Prophylaxis',
                    'status' => 'completed',
                    'fee' => 1500,
                    'discount_amount' => 0,
                    'paid_amount' => 1500,
                    'doctor_id' => $this->doctorA->id,
                ],
            ],
        ]);
        $ledgerSave->assertOk();

        // 6. Complete encounter with billing/receipt
        $complete = $this->asUser($this->doctorA)->postJson("/app/clinical/encounters/{$visitId}/complete", [
            'follow_up_decision' => 'none',
            'show_receipt' => true,
        ]);
        $complete->assertOk();

        // 7. Verify Reception, DCC, and DB state are synchronized with zero duplicates
        $staffDone = $this->asUser($this->staff)->getJson('/app/staff/dashboard');
        $staffDone->assertOk();
        $this->assertSame('completed', collect($staffDone->json('appointments'))->firstWhere('id', $apptB->id)['status']);
        $this->assertSame('done', collect($staffDone->json('queueTickets'))->firstWhere('id', $ticketId)['status']);

        TenantContext::set(new TenantContext($this->tenant->id, $this->tenant->slug, $this->tenant->name, 'active', $this->doctorA->id, 'doctor', 'Asia/Manila', 'PHP', $this->tenant));
        BranchContext::set(new BranchContext($this->branch1->id, $this->tenant->id, $this->branch1->name, 'active', $this->doctorA->id, 'doctor', false, $this->branch1));

        $visit = PatientVisit::findOrFail($visitId);
        $this->assertSame('completed', $visit->status);
        $this->assertSame($this->doctorB->id, (int) $visit->doctor_id);
        $this->assertSame($this->doctorA->id, (int) $visit->treating_doctor_id);
        $this->assertSame($this->doctorB->id, (int) $apptB->fresh()->dentist_user_id);
        $this->assertSame(1, PatientVisit::where('appointment_id', $apptB->id)->where('status', 'completed')->count());
        $this->assertSame(0, PatientVisit::where('appointment_id', $apptB->id)->where('status', 'open')->count());
        $this->assertSame(1, VisitTreatmentLedger::where('visit_id', $visitId)->where('is_deleted', false)->count());
    }
}
