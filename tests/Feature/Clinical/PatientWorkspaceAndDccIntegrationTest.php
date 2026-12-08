<?php

namespace Tests\Feature\Clinical;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Billing\Actions\CreateInvoiceFromVisitAction;
use App\Domains\Billing\Actions\RecordPaymentTransactionAction;
use App\Domains\Billing\Services\PatientFinancialSummaryService;
use App\Domains\Clinical\Actions\CompleteClinicalEncounterAction;
use App\Domains\Queue\Actions\CallQueuePatientAction;
use App\Domains\Queue\Actions\CheckInQueueTicketAction;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalFollowUp;
use App\Models\ClinicalNote;
use App\Models\DentistProfile;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class PatientWorkspaceAndDccIntegrationTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private Branch $branchA;

    private Branch $branchB;

    private User $admin;

    private User $doctor;

    private User $staff;

    private Patient $patient;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenant = Tenant::create([
            'name' => 'Phase 9.5 Clinical Accounting Clinic',
            'slug' => 'p95-clinic-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'clinic-pro',
            'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addDays(25),
            'entitlements' => ['emr', 'clinic_billing', 'appointments', 'patients', 'queue', 'follow_up'],
        ]);

        $this->branchA = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Branch Alpha',
            'slug' => 'alpha-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Branch Beta',
            'slug' => 'beta-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->admin = User::create([
            'first_name' => 'Vic',
            'last_name' => 'Admin',
            'email' => 'admin.'.uniqid().'@dentra.local',
            'password' => bcrypt('Secret123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        $this->doctor = User::create([
            'first_name' => 'Doc',
            'last_name' => 'Cruz',
            'email' => 'doc.'.uniqid().'@dentra.local',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $this->staff = User::create([
            'first_name' => 'Rec',
            'last_name' => 'Reyes',
            'email' => 'staff.'.uniqid().'@dentra.local',
            'password' => bcrypt('Secret123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);

        foreach ([[$this->admin, 'org_owner'], [$this->doctor, 'doctor'], [$this->staff, 'staff']] as [$u, $r]) {
            TenantMembership::create([
                'tenant_id' => $this->tenant->id,
                'user_id' => $u->id,
                'role' => $r,
                'status' => 'active',
                'joined_at' => now(),
            ]);
            BranchMembership::create([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branchA->id,
                'user_id' => $u->id,
                'role' => $r === 'org_owner' ? 'branch_admin' : $r,
                'status' => 'active',
            ]);
        }

        $doctorProfile = DentistProfile::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctor->id,
            'license_number' => 'PRC-95001',
            'specialization' => 'General Dentistry',
        ]);
        $doctorProfile->verify($this->admin);

        $crypto = app(\App\Domains\Patient\Services\PatientCryptoService::class);
        $phoneEnc = $crypto->encryptPhone('09171234567');
        $emailEnc = $crypto->encryptEmail('p95.pat@example.local');
        $this->patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'P95-'.uniqid(),
            'first_name' => 'Mateo',
            'last_name' => 'Santos',
            'dob' => '1994-05-15',
            'gender' => 'male',
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
            'status' => 'active',
        ]);
        PatientBranchAssignment::create([
            'tenant_id' => $this->tenant->id,
            'patient_id' => $this->patient->id,
            'branch_id' => $this->branchA->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);

        TenantContext::set(new TenantContext($this->tenant->id, $this->tenant->slug, $this->tenant->name, 'active', $this->doctor->id, 'doctor'));
        BranchContext::set(new BranchContext($this->branchA->id, $this->tenant->id, $this->branchA->name, 'active', $this->doctor->id, 'doctor'));
    }

    protected function tearDown(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        parent::tearDown();
    }

    public function test_running_four_day_balance_cancelled_exclusion_and_payment_reversal(): void
    {
        $summaryService = app(PatientFinancialSummaryService::class);
        $completeAction = app(CompleteClinicalEncounterAction::class);
        $paymentAction = app(RecordPaymentTransactionAction::class);

        // Day 1: 1500 charge, 1000 partial payment -> 500 outstanding
        $v1 = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'treating_doctor_id' => $this->doctor->id,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => now()->subDays(3),
        ]);
        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'visit_id' => $v1->id,
            'ledger_date' => now()->subDays(3)->toDateString(),
            'finding' => 'Day 1 Procedure',
            'fee' => 1500,
            'discount_amount' => 0,
            'paid_amount' => 0,
            'status' => 'completed',
        ]);
        // Cancelled row must NEVER count toward outstanding balance
        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'visit_id' => $v1->id,
            'ledger_date' => now()->subDays(3)->toDateString(),
            'finding' => 'Cancelled Implant',
            'fee' => 8000,
            'discount_amount' => 0,
            'paid_amount' => 0,
            'status' => 'cancelled',
        ]);
        $completeAction->execute($v1, $this->doctor, [
            'follow_up_decision' => 'none',
            'payment_amount' => 1000,
            'payment_method' => 'cash',
        ]);

        $s1 = $summaryService->forPatient($this->tenant->id, $this->patient->id);
        $this->assertEquals(500.00, $s1['total_outstanding']);
        $this->assertEquals('PARTIALLY PAID', $s1['financial_status']);

        // Day 2: +1500 charge, +1000 payment -> 1000 cumulative outstanding
        $v2 = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'treating_doctor_id' => $this->doctor->id,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => now()->subDays(2),
        ]);
        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'visit_id' => $v2->id,
            'ledger_date' => now()->subDays(2)->toDateString(),
            'finding' => 'Day 2 Procedure',
            'fee' => 1500,
            'discount_amount' => 0,
            'paid_amount' => 0,
            'status' => 'pending',
        ]);
        $completeAction->execute($v2, $this->doctor, [
            'follow_up_decision' => 'none',
            'payment_amount' => 1000,
            'payment_method' => 'gcash',
        ]);

        $s2 = $summaryService->forPatient($this->tenant->id, $this->patient->id);
        $this->assertEquals(1000.00, $s2['total_outstanding']);

        // Day 3: +1000 charge, 0 payment -> 2000 cumulative outstanding
        $v3 = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'treating_doctor_id' => $this->doctor->id,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => now()->subDay(),
        ]);
        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'visit_id' => $v3->id,
            'ledger_date' => now()->subDay()->toDateString(),
            'finding' => 'Day 3 Procedure',
            'fee' => 1000,
            'discount_amount' => 0,
            'paid_amount' => 0,
            'status' => 'completed',
        ]);
        $completeAction->execute($v3, $this->doctor, ['follow_up_decision' => 'none']);
        $this->assertEquals(2000.00, $summaryService->forPatient($this->tenant->id, $this->patient->id)['total_outstanding']);

        // Settle all three open invoices (500 + 500 + 1000 = 2000), then reverse v1 payment to verify reversal recalculation
        $inv1 = Invoice::where('visit_id', $v1->id)->firstOrFail();
        $inv2 = Invoice::where('visit_id', $v2->id)->firstOrFail();
        $inv3 = Invoice::where('visit_id', $v3->id)->firstOrFail();

        $paymentAction->execute($inv1, $this->staff, ['amount' => 500, 'payment_method' => 'cash', 'idempotency_key' => 'day4-inv1']);
        $paymentAction->execute($inv2, $this->staff, ['amount' => 500, 'payment_method' => 'cash', 'idempotency_key' => 'day4-inv2']);
        $paymentAction->execute($inv3, $this->staff, ['amount' => 1000, 'payment_method' => 'cash', 'idempotency_key' => 'day4-inv3']);

        $s4 = $summaryService->forPatient($this->tenant->id, $this->patient->id);
        $this->assertEquals(0.00, $s4['total_outstanding']);
        $this->assertEquals('PAID', $s4['financial_status']);

        $txToReverse = PaymentTransaction::where('invoice_id', $inv1->id)->where('action', 'payment')->latest('id')->firstOrFail();
        $paymentAction->reverseTransaction($inv1, $txToReverse, $this->admin, 'Reversed incorrect cash tender');

        $inv1->refresh();
        $this->assertSame('partial', $inv1->payment_status);
        $this->assertEquals(500.00, (float) $inv1->balance_due);
        $this->assertEquals(500.00, $summaryService->forPatient($this->tenant->id, $this->patient->id)['total_outstanding']);
    }

    public function test_followup_checkin_queue_singularity_and_authorized_reopen(): void
    {
        $monday = now('Asia/Manila')->next(\Carbon\CarbonInterface::MONDAY)->toDateString();
        $appt = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->doctor->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $monday,
            'scheduled_start_at' => "{$monday} 10:00:00",
            'scheduled_end_at' => "{$monday} 11:00:00",
            'status' => 'confirmed',
            'booked_by_user_id' => $this->staff->id,
        ]);

        // No queue ticket before check-in
        $this->assertSame(0, QueueTicket::where('appointment_id', $appt->id)->count());

        $checkIn = app(CheckInQueueTicketAction::class);
        $r1 = $checkIn->execute([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patient->id,
            'appointment_id' => $appt->id,
            'queue_type' => 'fixed_one_hour',
        ], $this->staff);
        $r2 = $checkIn->execute([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patient->id,
            'appointment_id' => $appt->id,
            'queue_type' => 'fixed_one_hour',
        ], $this->staff);

        $this->assertFalse($r1['already_queued']);
        $this->assertTrue($r2['already_queued']);
        $this->assertSame(1, QueueTicket::where('appointment_id', $appt->id)->count());

        // Doctor calls ticket -> Clinical completion closes linked recall & creates no duplicate ticket
        $ticket = QueueTicket::findOrFail($r1['ticket']->id);
        $calledTicket = app(CallQueuePatientAction::class)->execute($ticket, $this->doctor->id, $this->doctor);
        $visit = PatientVisit::findOrFail($calledTicket->visit_id);

        $cfu = ClinicalFollowUp::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patient->id,
            'linked_appointment_id' => $appt->id,
            'responsible_user_id' => $this->doctor->id,
            'created_by_user_id' => $this->doctor->id,
            'followup_type' => 'recall',
            'recommended_due_date' => $monday,
            'status' => 'confirmed',
        ]);

        app(CompleteClinicalEncounterAction::class)->execute($visit, $this->doctor, ['follow_up_decision' => 'recall']);
        $this->assertSame('completed', $cfu->fresh()->status);
        $this->assertSame(1, QueueTicket::where('patient_id', $this->patient->id)->count());

        // Non-admin doctor cannot reopen finalized visit; Admin CAN reopen with audit reason
        $this->actingAs($this->doctor)
            ->withSession(['active_tenant_id' => $this->tenant->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA->id)
            ->postJson("/app/clinical/encounters/{$visit->id}/reopen", ['reason' => 'Doctor attempt'])
            ->assertStatus(403);

        $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $this->tenant->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA->id)
            ->postJson("/app/clinical/encounters/{$visit->id}/reopen", ['reason' => 'Admin correction to add clinical note'])
            ->assertOk()
            ->assertJsonPath('success', true);

        TenantContext::set(new TenantContext($this->tenant->id, $this->tenant->slug, $this->tenant->name, 'active', $this->admin->id, 'org_owner'));
        $this->assertSame('open', $visit->fresh()->status);
        $this->assertFalse((bool) ClinicalNote::where('visit_id', $visit->id)->value('is_locked'));
    }
}
