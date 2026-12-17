<?php

namespace Tests\Feature\Clinical;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistChairSession;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use Carbon\Carbon;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class VisitCompletionTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenantA;
    private Tenant $tenantB;
    private Branch $branchA;
    private Branch $branchB;
    private User $dentistA;
    private User $dentistB;
    private Patient $patientA;
    private PatientVisit $visitA;
    private QueueTicket $ticketA;
    private DentistChairSession $chairA;
    private PatientCryptoService $cryptoService;

    protected function setUp(): void
    {
        parent::setUp();
        $pinnedNow = Carbon::parse('2026-12-14 10:00:00', 'Asia/Manila');
        Carbon::setTestNow($pinnedNow);
        CarbonImmutable::setTestNow($pinnedNow);

        MockSubscriptionProvider::clearOverrides();
        $this->cryptoService = app(PatientCryptoService::class);

        // 1. Setup Tenant A
        $this->tenantA = Tenant::create([
            'name' => 'SmileCare Clinic A',
            'slug' => 'smilecare-a-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchA = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Main Branch A',
            'slug' => 'main-branch-a-' . uniqid(),
            'status' => 'active',
            'is_main' => true,
        ]);

        $this->dentistA = User::create([
            'first_name' => 'Robert',
            'last_name' => 'Santos',
            'email' => 'robert.santos.' . uniqid() . '@smilecare.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'user_id' => $this->dentistA->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $profileA = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA->id,
            'license_number' => 'DENT-10001',
            'specialization' => 'General Dentistry',
            'status' => 'active',
            'queue_status' => 'available',
        ]);

        $adminA = User::create([
            'first_name' => 'Owner',
            'last_name' => 'SmileCare',
            'email' => 'owner.a.' . uniqid() . '@smilecare.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $adminA->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        $profileA->verify($adminA);

        // Patient A
        $phoneEnc = $this->cryptoService->encryptPhone('+639171234567');
        $emailEnc = $this->cryptoService->encryptEmail('maria.clara@example.test');

        $this->patientA = Patient::create([
            'tenant_id' => $this->tenantA->id,
            'first_name' => 'Maria',
            'last_name' => 'Clara',
            'dob' => '1995-05-15',
            'gender' => 'female',
            'chart_number' => 'CH-1001',
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
            'status' => 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'assigned_by' => $this->dentistA->id,
            'assigned_at' => now(),
            'is_primary' => true,
        ]);

        // Queue Ticket A
        $this->ticketA = QueueTicket::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'dentist_user_id' => $this->dentistA->id,
            'queue_number' => 1,
            'queue_code' => 'T-001',
            'queue_date' => Carbon::today()->toDateString(),
            'status' => 'current',
            'checked_in_by_user_id' => $this->dentistA->id,
            'check_in_time' => now()->subMinutes(20),
            'started_at' => now()->subMinutes(15),
            'revision' => 1,
        ]);

        // Visit A (active encounter)
        $this->visitA = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->dentistA->id,
            'treating_doctor_id' => $this->dentistA->id,
            'queue_ticket_id' => $this->ticketA->id,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => now()->subMinutes(15),
            'chief_complaint' => 'Routine dental checkup',
        ]);

        $this->ticketA->visit_id = $this->visitA->id;
        $this->ticketA->save();

        // Chair Session A (Occupied)
        $this->chairA = DentistChairSession::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'dentist_user_id' => $this->dentistA->id,
            'chair_number' => 1,
            'status' => 'occupied',
            'queue_ticket_id' => $this->ticketA->id,
            'patient_id' => $this->patientA->id,
            'visit_id' => $this->visitA->id,
            'occupied_at' => now()->subMinutes(15),
        ]);

        // 2. Setup Tenant B (for multi-tenant isolation verification)
        $this->tenantB = Tenant::create([
            'name' => 'Pearl Dental Clinic B',
            'slug' => 'pearl-b-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Branch B',
            'slug' => 'branch-b-' . uniqid(),
            'status' => 'active',
            'is_main' => true,
        ]);

        $this->dentistB = User::create([
            'first_name' => 'Carlos',
            'last_name' => 'Reyes',
            'email' => 'carlos.reyes.' . uniqid() . '@pearl.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->dentistB->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'user_id' => $this->dentistB->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
    }

    private function setTenantContext(Tenant $tenant, Branch $branch, User $user): void
    {
        TenantContext::set(new TenantContext(
            $tenant->id,
            $tenant->slug,
            $tenant->name,
            'active',
            $user->id,
            $user->role
        ));

        BranchContext::set(new BranchContext(
            $branch->id,
            $tenant->id,
            $branch->name,
            'active',
            $user->id,
            $user->role
        ));
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        CarbonImmutable::setTestNow();
        TenantContext::clear();
        BranchContext::clear();
        parent::tearDown();
    }

    /**
     * Test 1: Complete visit with "No Follow-Up Needed" (Manual pp. 89–95)
     * Verifies visit marked completed, chair session released to available, and queue ticket set to done.
     */
    public function test_complete_visit_releases_chair_session_and_marks_ticket_done(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);

        $response = $this->actingAs($this->dentistA)
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/complete", [
                'follow_up_decision' => 'none',
                'clinical_summary' => 'Routine scaling completed. Oral hygiene instructions given.',
            ]);

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('payment_status', 'UNPAID')
            ->assertJsonPath('show_receipt', false);

        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);

        // 1. Visit updated
        $this->visitA->refresh();
        $this->assertEquals('completed', $this->visitA->status);
        $this->assertNotNull($this->visitA->completed_at);
        $this->assertEquals('none', $this->visitA->follow_up_decision);
        $this->assertEquals('Routine scaling completed. Oral hygiene instructions given.', $this->visitA->clinical_summary);

        // 2. Chair session released
        $this->chairA->refresh();
        $this->assertEquals('available', $this->chairA->status);
        $this->assertNull($this->chairA->queue_ticket_id);
        $this->assertNull($this->chairA->patient_id);
        $this->assertNull($this->chairA->visit_id);
        $this->assertNotNull($this->chairA->released_at);

        // 3. Queue ticket marked done
        $this->ticketA->refresh();
        $this->assertEquals('done', $this->ticketA->status);
        $this->assertNotNull($this->ticketA->completed_time);
    }

    /**
     * Test 2: Complete visit with "Schedule Follow-Up Appointment" (Manual pp. 89–95)
     * Verifies follow-up appointment is created in appointments table and linked to visit.
     */
    public function test_complete_visit_creates_linked_follow_up_appointment(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);

        $nextWeek = Carbon::today()->addDays(7)->toDateString();

        $response = $this->actingAs($this->dentistA)
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/complete", [
                'follow_up_decision' => 'scheduled',
                'follow_up_date' => $nextWeek,
                'follow_up_time' => '10:00',
                'follow_up_scheduling_type' => 'fixed_one_hour',
                'follow_up_notes' => 'Composite restoration for tooth #16',
                'clinical_summary' => 'Initial cleaning done. Scheduled for restoration.',
            ]);

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('follow_up_appointment.appointment_day', $nextWeek);

        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);

        $this->visitA->refresh();
        $this->assertEquals('completed', $this->visitA->status);
        $this->assertEquals('scheduled', $this->visitA->follow_up_decision);
        $this->assertEquals($nextWeek, $this->visitA->follow_up_date->toDateString());
        $this->assertNotNull($this->visitA->follow_up_appointment_id);

        // Verify appointment record in DB
        $appt = Appointment::find($this->visitA->follow_up_appointment_id);
        $this->assertNotNull($appt);
        $this->assertEquals($this->tenantA->id, $appt->tenant_id);
        $this->assertEquals($this->branchA->id, $appt->branch_id);
        $this->assertEquals($this->patientA->id, $appt->patient_id);
        $this->assertEquals($this->dentistA->id, $appt->dentist_user_id);
        $this->assertEquals($nextWeek, $appt->appointment_day->toDateString());
        $this->assertEquals('confirmed', $appt->status);
        $this->assertStringContainsString('Composite restoration for tooth #16', $appt->notes);
    }

    /**
     * Test 3: Gate C Domain Invariant — Full payment generates official receipt marked PAID IN FULL.
     */
    public function test_complete_visit_with_full_payment_issues_paid_in_full_receipt(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);

        // Add ledger row fully paid: Net 1500, Paid 1500, Balance 0
        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'visit_id' => $this->visitA->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->dentistA->id,
            'tooth_number' => '16',
            'finding' => 'Composite Restoration',
            'fee' => 1500.00,
            'discount_amount' => 0.00,
            'paid_amount' => 1500.00,
            'ledger_date' => Carbon::today()->toDateString(),
        ]);

        $response = $this->actingAs($this->dentistA)
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/complete", [
                'follow_up_decision' => 'none',
            ]);

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('show_receipt', true)
            ->assertJsonPath('payment_status', 'PAID IN FULL')
            ->assertJsonPath('receipt.total_billed', 1500)
            ->assertJsonPath('receipt.total_paid', 1500)
            ->assertJsonPath('receipt.balance_due', 0);

        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);

        $this->visitA->refresh();
        $this->assertNotNull($this->visitA->receipt_number);
        $this->assertMatchesRegularExpression('/^(INV|REC)-\d{8}-\d{4}$/', $this->visitA->receipt_number);
        $this->assertEquals(1500.00, (float) $this->visitA->total_billed);
        $this->assertEquals(1500.00, (float) $this->visitA->total_paid);
        $this->assertEquals(0.00, (float) $this->visitA->balance_due);
    }

    /**
     * Test 4: Gate C Domain Invariant — Partial payment does NOT generate a false "Paid in Full" receipt.
     */
    public function test_complete_visit_with_partial_payment_marks_partially_paid(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);

        // Add ledger row partially paid: Net 3000, Paid 1000, Balance 2000
        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'visit_id' => $this->visitA->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->dentistA->id,
            'tooth_number' => '48',
            'finding' => 'Surgical Extraction',
            'fee' => 3000.00,
            'discount_amount' => 0.00,
            'paid_amount' => 1000.00,
            'ledger_date' => Carbon::today()->toDateString(),
        ]);

        $followUpDate = Carbon::today('Asia/Manila')->addDays(5);
        if ($followUpDate->isSunday()) {
            $followUpDate->addDay();
        }

        $response = $this->actingAs($this->dentistA)
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/complete", [
                'follow_up_decision' => 'scheduled',
                'follow_up_date' => $followUpDate->toDateString(),
                'follow_up_notes' => 'Suture removal and healing check',
            ]);

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('show_receipt', true)
            ->assertJsonPath('payment_status', 'PARTIALLY PAID')
            ->assertJsonPath('receipt.payment_status', 'PARTIALLY PAID')
            ->assertJsonPath('receipt.total_billed', 3000)
            ->assertJsonPath('receipt.total_paid', 1000)
            ->assertJsonPath('receipt.balance_due', 2000);

        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);

        $this->visitA->refresh();
        $this->assertEquals(3000.00, (float) $this->visitA->total_billed);
        $this->assertEquals(1000.00, (float) $this->visitA->total_paid);
        $this->assertEquals(2000.00, (float) $this->visitA->balance_due);
    }

    /**
     * Test 5: Multi-Tenant Boundary Isolation — Tenant B cannot complete Tenant A's visit.
     */
    public function test_tenant_b_cannot_complete_tenant_a_visit(): void
    {
        $this->setTenantContext($this->tenantB, $this->branchB, $this->dentistB);

        $response = $this->actingAs($this->dentistB)
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/complete", [
                'follow_up_decision' => 'none',
            ]);

        // Fails closed: 404 (scoped query) or 403
        $this->assertTrue(in_array($response->status(), [403, 404]));

        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);

        // Verify Visit A was NOT modified
        $this->visitA->refresh();
        $this->assertEquals('open', $this->visitA->status);
        $this->assertNull($this->visitA->completed_at);
    }

    /**
     * Test 6: Idempotency / State Invariant — Cannot complete an already completed visit.
     */
    public function test_cannot_complete_already_completed_visit(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);

        // Mark visit already completed
        $this->visitA->status = 'completed';
        $this->visitA->completed_at = now()->subMinutes(10);
        $this->visitA->save();

        $response = $this->actingAs($this->dentistA)
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/complete", [
                'follow_up_decision' => 'none',
            ]);

        $this->assertEquals(409, $response->status()); // Throws ConflictHttpException
    }

    /**
     * Test 7: Universal Checkout — Complete visit with package payment only.
     */
    public function test_complete_visit_with_package_payment_only(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);

        $clinicPackage = \App\Models\ClinicPackage::create([
            'tenant_id' => $this->tenantA->id,
            'package_name' => 'Orthodontic Braces Package',
            'contract_amount' => 5000.00,
            'status' => 'ACTIVE',
        ]);

        $patientPackage = \App\Models\PatientPackage::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'package_id' => $clinicPackage->id,
            'contract_amount' => 5000.00,
            'total_payable' => 5000.00,
            'remaining_balance' => 5000.00,
            'status' => 'ACTIVE',
            'enrolled_by_user_id' => $this->dentistA->id,
            'enrolled_at' => now(),
        ]);

        $response = $this->actingAs($this->dentistA)
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/complete", [
                'follow_up_decision' => 'none',
                'package_payment_amount' => 1500.00,
                'patient_package_id' => $patientPackage->id,
                'payment_method' => 'cash',
            ]);

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('show_receipt', true)
            ->assertJsonPath('payment_status', 'PAID IN FULL')
            ->assertJsonPath('receipt.total_billed', 1500)
            ->assertJsonPath('receipt.total_paid', 1500);

        $patientPackage->refresh();
        $this->assertEquals(3500.00, (float) $patientPackage->remaining_balance);

        $this->assertDatabaseHas('package_payments', [
            'tenant_id' => $this->tenantA->id,
            'patient_package_id' => $patientPackage->id,
            'amount_paid' => 1500.00,
            'visit_id' => $this->visitA->id,
            'status' => 'completed',
        ]);
    }

    /**
     * Test 8: Universal Checkout — Combined treatment fee + package installment payment.
     */
    public function test_complete_visit_with_combined_treatment_and_package_payment(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->dentistA);

        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'visit_id' => $this->visitA->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->dentistA->id,
            'ledger_date' => now()->toDateString(),
            'finding' => 'Dental Cleaning',
            'fee' => 800.00,
            'discount_amount' => 0.00,
            'paid_amount' => 0.00,
            'status' => 'in_progress',
        ]);

        $clinicPackage = \App\Models\ClinicPackage::create([
            'tenant_id' => $this->tenantA->id,
            'package_name' => 'Dental Care Subscription',
            'contract_amount' => 6000.00,
            'status' => 'ACTIVE',
        ]);

        $patientPackage = \App\Models\PatientPackage::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'package_id' => $clinicPackage->id,
            'contract_amount' => 6000.00,
            'total_payable' => 6000.00,
            'remaining_balance' => 6000.00,
            'status' => 'ACTIVE',
            'enrolled_by_user_id' => $this->dentistA->id,
            'enrolled_at' => now(),
        ]);

        $response = $this->actingAs($this->dentistA)
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/complete", [
                'follow_up_decision' => 'none',
                'payment_amount' => 800.00,
                'package_payment_amount' => 1200.00,
                'patient_package_id' => $patientPackage->id,
                'payment_method' => 'gcash',
                'reference_number' => 'GCASH-998822',
            ]);

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('show_receipt', true)
            ->assertJsonPath('payment_status', 'PAID IN FULL')
            ->assertJsonPath('receipt.total_billed', 2000)
            ->assertJsonPath('receipt.total_paid', 2000)
            ->assertJsonPath('receipt.balance_due', 0);

        $patientPackage->refresh();
        $this->assertEquals(4800.00, (float) $patientPackage->remaining_balance);

        $this->assertDatabaseHas('invoices', [
            'tenant_id' => $this->tenantA->id,
            'visit_id' => $this->visitA->id,
            'total_amount' => 2000.00,
            'amount_paid' => 2000.00,
            'payment_status' => 'paid',
        ]);

        $this->assertDatabaseHas('invoice_items', [
            'tenant_id' => $this->tenantA->id,
            'source_type' => 'package',
            'line_total' => 1200.00,
        ]);

        $this->assertDatabaseHas('invoice_items', [
            'tenant_id' => $this->tenantA->id,
            'source_type' => 'service',
            'line_total' => 800.00,
        ]);
    }
}
