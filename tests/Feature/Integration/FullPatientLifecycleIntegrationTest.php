<?php

namespace Tests\Feature\Integration;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Services\AppointmentTokenService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicPackage;
use App\Models\DentistChairSession;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\Invoice;
use App\Models\PackagePayment;
use App\Models\Patient;
use App\Models\PatientPackage;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\QueueTicket;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class FullPatientLifecycleIntegrationTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenantA;
    private Tenant $tenantB;
    private Tenant $tenantC;
    private Branch $branchA;
    private Branch $branchB;
    private Branch $branchC;
    private User $adminA;
    private User $staffA;
    private User $doctorA;
    private User $adminB;
    private User $adminC;
    private DentistProfile $doctorProfileA;
    private PatientCryptoService $cryptoService;
    private AppointmentTokenService $tokenService;

    protected function setUp(): void
    {
        parent::setUp();

        MockSubscriptionProvider::clearOverrides();
        $this->cryptoService = app(PatientCryptoService::class);
        $this->tokenService = app(AppointmentTokenService::class);
        Storage::fake('private');

        // Setup Tenant A (Active Pro Clinic)
        $this->tenantA = Tenant::create([
            'name' => 'Dentra Flagship Integration Clinic',
            'slug' => 'dentra-integration-a-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchA = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Makati Central Branch',
            'slug' => 'makati-central-' . uniqid(),
            'status' => 'active',
            'is_main' => true,
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenantA->id,
            'plan_code' => 'clinic-pro',
            'status' => 'active',
            'effective_from' => now()->subDays(30),
            'expires_at' => now()->addDays(365),
            'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations']
        ]);

        // Users in Tenant A
        $this->adminA = $this->createClinicUser('Admin', 'Dominquez', 'adminA@integration.test', 'admin');
        $this->staffA = $this->createClinicUser('Staff', 'Reyes', 'staffA@integration.test', 'staff');
        $this->doctorA = $this->createClinicUser('Doctor', 'Mercado', 'doctorA@integration.test', 'doctor');

        $this->attachMembership($this->tenantA, $this->branchA, $this->adminA, 'admin', 'branch_admin');
        $this->attachMembership($this->tenantA, $this->branchA, $this->staffA, 'staff', 'staff');
        $this->attachMembership($this->tenantA, $this->branchA, $this->doctorA, 'doctor', 'doctor');

        $this->doctorProfileA = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->doctorA->id,
            'license_number' => 'DDS-INT-2026',
            'specialization' => 'Orthodontics & General Dentistry',
            'status' => 'active',
            'chair_count' => 2,
        ]);
        $this->doctorProfileA->verify($this->adminA);

        DentistSchedule::create([
            'tenant_id' => $this->tenantA->id,
            'dentist_user_id' => $this->doctorA->id,
            'branch_id' => $this->branchA->id,
            'mon_working' => true,
            'mon_start' => '09:00:00',
            'mon_end' => '17:00:00',
            'tue_working' => true,
            'tue_start' => '09:00:00',
            'tue_end' => '17:00:00',
            'wed_working' => true,
            'wed_start' => '09:00:00',
            'wed_end' => '17:00:00',
            'thu_working' => true,
            'thu_start' => '09:00:00',
            'thu_end' => '17:00:00',
            'fri_working' => true,
            'fri_start' => '09:00:00',
            'fri_end' => '17:00:00',
            'sat_working' => true,
            'sat_start' => '09:00:00',
            'sat_end' => '17:00:00',
            'sun_working' => false,
            'slot_duration_minutes' => 60,
        ]);

        // Setup Tenant B (Expired Clinic)
        $this->tenantB = Tenant::create([
            'name' => 'Expired Clinic B',
            'slug' => 'expired-b-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Expired Branch B',
            'slug' => 'branch-b-' . uniqid(),
            'status' => 'active',
            'is_main' => true,
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenantB->id,
            'plan_code' => 'clinic-pro',
            'status' => 'expired',
            'effective_from' => now()->subDays(60),
            'expires_at' => now()->subDays(10),
            'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations']
        ]);

        $this->adminB = $this->createClinicUser('Admin', 'B', 'adminB@integration.test', 'admin');
        $this->attachMembership($this->tenantB, $this->branchB, $this->adminB, 'admin', 'branch_admin');

        // Setup Tenant C (Starter Tier Clinic)
        $this->tenantC = Tenant::create([
            'name' => 'Starter Clinic C',
            'slug' => 'starter-c-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchC = Branch::create([
            'tenant_id' => $this->tenantC->id,
            'name' => 'Starter Branch C',
            'slug' => 'branch-c-' . uniqid(),
            'status' => 'active',
            'is_main' => true,
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenantC->id,
            'plan_code' => 'clinic-starter',
            'status' => 'active',
            'effective_from' => now()->subDays(10),
            'expires_at' => now()->addDays(50),
            'entitlements' => ['appointments', 'patients', 'patient_management', 'follow_up', 'standard_operations']
        ]);

        $this->adminC = $this->createClinicUser('Admin', 'C', 'adminC@integration.test', 'admin');
        $this->attachMembership($this->tenantC, $this->branchC, $this->adminC, 'admin', 'branch_admin');

        MockSubscriptionProvider::setMockOverride(
            $this->tenantB->id,
            new TenantEffectiveAccess(
                SubscriptionState::EXPIRED,
                'clinic-pro',
                ['patients', 'appointments', 'queue', 'clinical_records', 'billing_core', 'billing_packages'],
                now()->subDays(10)
            )
        );

        MockSubscriptionProvider::setMockOverride(
            $this->tenantC->id,
            new TenantEffectiveAccess(
                SubscriptionState::ACTIVE,
                'clinic-starter',
                ['patients', 'appointments', 'queue', 'clinical_records', 'billing_core'],
                now()->addDays(50)
            )
        );
    }

    /**
     * Master End-to-End Integration Scenario crossing Slices 1–5:
     * Full Patient Lifecycle from Registration through Booking, Confirmation,
     * Reception Queue, DCC Seating, Clinical Encounter, Invoicing, Partial Settlement,
     * Package Enrollment, Installment Payment, Void Reversal, and Security Boundaries.
     */
    public function test_complete_integrated_patient_journey_across_slices_1_to_5(): void
    {
        $this->setTenantContext($this->tenantA, $this->branchA, $this->staffA);

        // -----------------------------------------------------------------
        // STEP 1: Staff registers synthetic patient Jose Rizal (Slice 1)
        // -----------------------------------------------------------------
        $phoneCipher = $this->cryptoService->encryptPhone('+639171112233');
        $emailCipher = $this->cryptoService->encryptEmail('jose.rizal@philippines.test');

        $registerRes = $this->actingAs($this->staffA)->postJson('/app/patients', [
            'first_name' => 'Jose',
            'last_name' => 'Rizal',
            'dob' => '1990-06-19',
            'gender' => 'male',
            'phone' => '+639171112233',
            'email' => 'jose.rizal@philippines.test',
            'medical_alerts' => 'Penicillin Allergy',
            'allergies' => 'Latex sensitive',
        ]);
        $registerRes->assertStatus(201);
        $patientId = (int) $registerRes->json('patient.id');
        $chartNumber = $registerRes->json('patient.chart_number');
        $this->assertNotEmpty($chartNumber);

        $patient = Patient::withoutGlobalScopes()->findOrFail($patientId);
        $this->assertEquals($this->tenantA->id, $patient->tenant_id);
        $this->assertEquals('Jose', $patient->first_name);
        $this->assertEquals('Rizal', $patient->last_name);

        // -----------------------------------------------------------------
        // STEP 2: Staff assigns patient to verified Doctor Mercado (Slice 1)
        // -----------------------------------------------------------------
        $assignRes = $this->actingAs($this->staffA)->postJson("/app/patients/{$patientId}/assign-doctor", [
            'doctor_id' => $this->doctorA->id,
            'assignment_reason' => 'Primary comprehensive care assignment',
        ]);
        $assignRes->assertStatus(200);
        $this->assertDatabaseHas('patient_doctor_assignments', [
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $patientId,
            'doctor_id' => $this->doctorA->id,
            'is_active' => true,
        ]);

        // -----------------------------------------------------------------
        // STEP 3: Staff books fixed appointment (Slice 2)
        // -----------------------------------------------------------------
        $day = Carbon::now('Asia/Manila')->addDays(2);
        while ($day->isSunday()) {
            $day->addDay();
        }
        $bookRes = $this->actingAs($this->staffA)
            ->withSession(['active_tenant_id' => $this->tenantA->id, 'active_branch_id' => $this->branchA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA->id)
            ->postJson('/app/appointments', [
                'patient_id' => $patientId,
                'dentist_user_id' => $this->doctorA->id,
                'appointment_day' => $day->format('Y-m-d'),
                'scheduling_type' => 'fixed_one_hour',
                'selected_slot' => '10:00:00',
                'procedure_category' => 'General Examination & Prophylaxis',
                'notes' => 'Patient requested morning session for routine cleaning.',
                'requires_confirmation' => true,
            ]);
        $bookRes->assertStatus(201);
        $appointmentId = (int) $bookRes->json('appointment.id');
        $appointment = Appointment::withoutGlobalScopes()->findOrFail($appointmentId);
        $this->assertEquals('pending_confirmation', $appointment->status);

        // -----------------------------------------------------------------
        // STEP 4: Patient completes confirmation via public token (Slice 2)
        // -----------------------------------------------------------------
        $tokenData = $this->tokenService->createConfirmationToken($appointment, $this->staffA->id);
        $rawToken = $tokenData['raw_token'];

        $this->get("/confirm-appointment?token={$rawToken}")->assertStatus(200);
        $this->postJson('/confirm-appointment', ['token' => $rawToken])->assertStatus(200);

        $appointment->refresh();
        $this->assertEquals('confirmed', $appointment->status);

        // -----------------------------------------------------------------
        // STEP 5: Staff checks patient in -> Queue Ticket & Slip (Slice 3)
        // -----------------------------------------------------------------
        $checkinRes = $this->actingAs($this->staffA)->postJson('/app/queue/tickets', [
            'patient_id' => $patientId,
            'dentist_user_id' => $this->doctorA->id,
            'appointment_id' => $appointmentId,
            'source' => 'scheduled',
        ]);
        $checkinRes->assertStatus(201);
        $ticketId = (int) $checkinRes->json('ticket_id');
        $queueCode = $checkinRes->json('queue_code');
        $this->assertNotEmpty($queueCode);

        $ticket = QueueTicket::withoutGlobalScopes()->findOrFail($ticketId);
        $this->assertEquals('waiting', $ticket->status);

        // -----------------------------------------------------------------
        // STEP 6: Doctor calls patient in DCC -> Chair Allocated (Slice 3)
        // -----------------------------------------------------------------
        $this->setTenantContext($this->tenantA, $this->branchA, $this->doctorA);

        // Mark doctor chair as available
        $this->actingAs($this->doctorA)->postJson('/app/dentists/status', [
            'status' => 'available',
        ])->assertStatus(200);

        $callNextRes = $this->actingAs($this->doctorA)->postJson('/app/queue/call-next');
        $callNextRes->assertStatus(200);

        $ticket->refresh();
        $this->assertEquals('current', $ticket->status);

        $this->setTenantContext($this->tenantA, $this->branchA, $this->doctorA);

        $chairSession = DentistChairSession::withoutGlobalScopes()
            ->where('tenant_id', $this->tenantA->id)
            ->where('dentist_user_id', $this->doctorA->id)
            ->where('patient_id', $patientId)
            ->where('status', 'occupied')
            ->first();
        $this->assertNotNull($chairSession);

        // Active patient visit created
        $visit = PatientVisit::withoutGlobalScopes()
            ->where('tenant_id', $this->tenantA->id)
            ->where('patient_id', $patientId)
            ->where('status', 'open')
            ->first();
        $this->assertNotNull($visit);
        $visitId = $visit->id;

        // -----------------------------------------------------------------
        // STEP 7 & 8: Doctor opens Clinical Workspace, records treatments,
        // SOAP notes, attachments, and odontogram conditions (Slice 4)
        // -----------------------------------------------------------------
        $openWorkspaceRes = $this->actingAs($this->doctorA)->getJson("/app/clinical/encounters/{$visitId}");
        $openWorkspaceRes->assertStatus(200);

        // Save Treatment Ledger rows with TDY flag
        $ledgerRes = $this->actingAs($this->doctorA)->postJson("/app/clinical/encounters/{$visitId}/ledger", [
            'rows' => [
                [
                    'ledger_date' => date('Y-m-d'),
                    'finding' => 'Comprehensive Oral Prophylaxis',
                    'tooth_number' => null,
                    'surface' => null,
                    'fee' => 2500.00,
                    'discount_amount' => 0.00,
                    'paid_amount' => 0.00,
                    'status' => 'in_progress',
                    'tdy' => true,
                    'doctor_id' => $this->doctorA->id,
                ],
            ],
        ]);
        $ledgerRes->assertStatus(200);
        $this->assertEquals(2500.00, (float) $ledgerRes->json('visit_totals.fee'));

        // Save SOAP Notes
        $notesRes = $this->actingAs($this->doctorA)->postJson("/app/clinical/encounters/{$visitId}/notes", [
            'subjective' => 'Patient reports mild gingival bleeding during brushing.',
            'objective' => 'Moderate supragingival calculus on lingual of lower anteriors.',
            'assessment' => 'Chronic marginal gingivitis, plaque-induced.',
            'plan' => 'Full mouth scaling and polishing completed; OHI given.',
        ]);
        $notesRes->assertStatus(200);

        // Upload Clinical Attachment
        $fakeImage = UploadedFile::fake()->create('pre_op_intraoral.png', 50, 'image/png');
        $uploadRes = $this->actingAs($this->doctorA)->postJson("/app/clinical/encounters/{$visitId}/attachments", [
            'file' => $fakeImage,
            'attachment_type' => 'clinical_photo',
            'caption' => 'Pre-operative lingual anterior view',
        ]);
        $uploadRes->assertStatus(201);
        $this->assertDatabaseHas('visit_attachments', [
            'tenant_id' => $this->tenantA->id,
            'visit_id' => $visitId,
            'file_name' => 'pre_op_intraoral.png',
        ]);

        // Record Odontogram condition on tooth 16
        $odontRes = $this->actingAs($this->doctorA)->postJson("/app/clinical/encounters/{$visitId}/odontogram/conditions", [
            'tooth_numbers' => [16],
            'condition' => 'caries',
            'surfaces' => ['occlusal'],
            'notes' => 'Deep occlusal caries noted on 16',
        ]);
        $odontRes->assertStatus(200);

        // -----------------------------------------------------------------
        // STEP 9: Doctor completes visit -> releases chair & follow-up (Slice 4)
        // -----------------------------------------------------------------
        $nextWeek = Carbon::now('Asia/Manila')->addDays(7);
        while ($nextWeek->isSunday()) {
            $nextWeek->addDay();
        }
        $completeRes = $this->actingAs($this->doctorA)->postJson("/app/clinical/encounters/{$visitId}/complete", [
            'follow_up_decision' => 'scheduled',
            'follow_up_date' => $nextWeek->format('Y-m-d'),
            'follow_up_time' => '10:00',
            'follow_up_scheduling_type' => 'fixed_one_hour',
            'follow_up_notes' => '6-month routine periodontal recall and caries restoration.',
        ]);
        $completeRes->assertStatus(200);

        $visit->refresh();
        $this->assertEquals('completed', $visit->status);

        // Verify chair session was released
        $chairSession->refresh();
        $this->assertEquals('available', $chairSession->status);

        // -----------------------------------------------------------------
        // STEP 10: System generates clinical invoice (Slice 4 & 5)
        // -----------------------------------------------------------------
        $invoice = Invoice::withoutGlobalScopes()
            ->where('tenant_id', $this->tenantA->id)
            ->where('visit_id', $visitId)
            ->first();
        $this->assertNotNull($invoice);
        $this->assertEquals(2500.00, (float) $invoice->total_amount);
        $this->assertEquals(0.00, (float) $invoice->amount_paid);
        $this->assertEquals(2500.00, (float) $invoice->balance_due);
        $this->assertEquals('unpaid', $invoice->payment_status);

        // -----------------------------------------------------------------
        // STEP 11: Authorized staff records partial payment ₱1,000.00 (Slice 5)
        // -----------------------------------------------------------------
        $this->setTenantContext($this->tenantA, $this->branchA, $this->staffA);

        $payRes = $this->actingAs($this->staffA)->postJson("/app/billing/invoices/{$invoice->id}/payments", [
            'amount' => 1000.00,
            'payment_method' => 'cash',
            'reference_number' => 'CASH-REC-001',
            'notes' => 'Partial cash settlement at reception checkout',
        ]);
        $payRes->assertStatus(200);

        $invoice->refresh();
        $this->assertEquals(1000.00, (float) $invoice->amount_paid);
        $this->assertEquals(1500.00, (float) $invoice->balance_due);
        $this->assertEquals('partial', $invoice->payment_status);

        // Verify transaction logged
        $this->assertDatabaseHas('payment_transactions', [
            'tenant_id' => $this->tenantA->id,
            'invoice_id' => $invoice->id,
            'amount' => 1000.00,
            'action' => 'payment',
            'payment_method' => 'cash',
        ]);

        // -----------------------------------------------------------------
        // STEP 12: Verify matching balances across billing & patient profiles
        // -----------------------------------------------------------------
        $billingListRes = $this->actingAs($this->staffA)->getJson('/app/billing');
        $billingListRes->assertStatus(200);
        $matchedInvoice = collect($billingListRes->json('invoices'))->firstWhere('id', $invoice->id);
        $this->assertNotNull($matchedInvoice);
        $this->assertEquals(1500.00, (float) $matchedInvoice['balance_due']);

        // -----------------------------------------------------------------
        // STEP 13: Staff enrolls patient into orthodontic package (Slice 5)
        // -----------------------------------------------------------------
        $catalogPkg = ClinicPackage::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'package_name' => 'Orthodontic Ceramic Brackets Program',
            'payment_type' => 'Installment',
            'discount_percent' => 10.00,
            'contract_amount' => 50000.00,
            'status' => 'ACTIVE',
            'created_by' => $this->adminA->id,
        ]);

        $enrollRes = $this->actingAs($this->staffA)->postJson("/app/patients/{$patientId}/packages/enroll", [
            'package_id' => $catalogPkg->id,
            'notes' => '24-month installment contract, 10% cash discount agreement',
        ]);
        $enrollRes->assertStatus(201);
        $patientPackageId = (int) $enrollRes->json('patient_package.id');

        $patientPackage = PatientPackage::withoutGlobalScopes()->findOrFail($patientPackageId);
        // Total Payable: 50,000 - 5,000 (10%) = 45,000.00
        $this->assertEquals(50000.00, (float) $patientPackage->contract_amount);
        $this->assertEquals(5000.00, (float) $patientPackage->discount_amount);
        $this->assertEquals(45000.00, (float) $patientPackage->total_payable);
        $this->assertEquals(0.00, (float) $patientPackage->amount_paid);
        $this->assertEquals(45000.00, (float) $patientPackage->remaining_balance);
        $this->assertEquals('ACTIVE', $patientPackage->status);

        // -----------------------------------------------------------------
        // STEP 14: Staff records package installment payment ₱15,000.00 (Slice 5)
        // -----------------------------------------------------------------
        $instPayRes = $this->actingAs($this->staffA)->postJson("/app/patients/packages/{$patientPackageId}/payments", [
            'amount' => 15000.00,
            'payment_method' => 'credit_card',
            'remarks' => 'Downpayment',
        ]);
        $instPayRes->assertStatus(201);
        $this->setTenantContext($this->tenantA, $this->branchA, $this->staffA);

        $patientPackage->refresh();
        $this->assertEquals(15000.00, (float) $patientPackage->amount_paid);
        $this->assertEquals(30000.00, (float) $patientPackage->remaining_balance); // 45000 - 15000

        // Verify package installment invoice was generated with source_type = 'package'
        $pkgInvoice = Invoice::withoutGlobalScopes()
            ->where('tenant_id', $this->tenantA->id)
            ->where('patient_id', $patientId)
            ->whereHas('items', fn ($q) => $q->withoutGlobalScopes()->where('source_type', 'package'))
            ->first();
        $this->assertNotNull($pkgInvoice);
        $this->assertEquals(15000.00, (float) $pkgInvoice->total_amount);
        $this->assertEquals(15000.00, (float) $pkgInvoice->amount_paid);
        $this->assertEquals(0.00, (float) $pkgInvoice->balance_due);
        $this->assertEquals('paid', $pkgInvoice->payment_status);

        // -----------------------------------------------------------------
        // STEP 15: Reconcile financial ledgers (No double-counting)
        // -----------------------------------------------------------------
        // Filter by package source: returns package invoice only
        $pkgFilterRes = $this->actingAs($this->staffA)->getJson('/app/billing?source=package');
        $pkgFilterRes->assertStatus(200);
        $pkgInvoices = collect($pkgFilterRes->json('invoices'));
        $this->assertTrue($pkgInvoices->every(fn ($inv) => $inv['source'] === 'package'));

        // Filter by clinical source: returns clinical invoice only
        $clinFilterRes = $this->actingAs($this->staffA)->getJson('/app/billing?source=clinical');
        $clinFilterRes->assertStatus(200);
        $clinInvoices = collect($clinFilterRes->json('invoices'));
        $this->assertTrue($clinInvoices->every(fn ($inv) => $inv['source'] === 'clinical'));

        // -----------------------------------------------------------------
        // STEP 16 & 17: Admin performs controlled financial void on separate
        // test transaction with mandatory reason & audit reconciliation (Slice 5)
        // -----------------------------------------------------------------
        $this->setTenantContext($this->tenantA, $this->branchA, $this->adminA);

        $voidRes = $this->actingAs($this->adminA)->postJson("/app/billing/invoices/{$pkgInvoice->id}/void", [
            'action_type' => 'void',
            'reason' => 'Credit card terminal batch mismatch - void requested by accounting',
        ]);
        $voidRes->assertStatus(200);
        $this->setTenantContext($this->tenantA, $this->branchA, $this->adminA);

        $pkgInvoice->refresh();
        $this->assertEquals('void', $pkgInvoice->invoice_status);

        // Package payment must be marked voided and package balance restored
        $patientPackage->refresh();
        $this->assertEquals(0.00, (float) $patientPackage->amount_paid);
        $this->assertEquals(45000.00, (float) $patientPackage->remaining_balance);

        // Verify audit log exists
        $this->assertDatabaseHas('security_audit_events', [
            'tenant_id' => $this->tenantA->id,
            'actor_id' => $this->adminA->id,
            'action' => 'billing.invoice.void',
            'resource_id' => $pkgInvoice->id,
        ]);

        // -----------------------------------------------------------------
        // STEP 18: Doctor and Staff re-login role-scoped views
        // -----------------------------------------------------------------
        $this->setTenantContext($this->tenantA, $this->branchA, $this->doctorA);
        $docDccRes = $this->actingAs($this->doctorA)->get('/app/dcc');
        $docDccRes->assertStatus(200);

        $this->setTenantContext($this->tenantA, $this->branchA, $this->staffA);
        $staffDashRes = $this->actingAs($this->staffA)->get('/app/staff/dashboard');
        $staffDashRes->assertStatus(200);

        // -----------------------------------------------------------------
        // STEP 19: Subscription boundaries - Expired Clinic B & Starter Clinic C
        // -----------------------------------------------------------------
        // Expired Clinic B: Read-only mode blocks all write mutations
        $this->setTenantContext($this->tenantB, $this->branchB, $this->adminB);

        $expiredRes = $this->actingAs($this->adminB)->postJson('/app/billing/packages', [
            'package_name' => 'Expired Clinic Package Attempt',
            'payment_type' => 'Full Payment',
            'contract_amount' => 10000.00,
        ]);
        $expiredRes->assertStatus(403);
        $this->assertStringContainsStringIgnoringCase('read-only mode', $expiredRes->getContent());

        // Starter Clinic C: Gating blocks Pro-only billing features
        $this->setTenantContext($this->tenantC, $this->branchC, $this->adminC);

        $starterPkgRes = $this->actingAs($this->adminC)->postJson('/app/billing/packages', [
            'package_name' => 'Starter Clinic Package Attempt',
            'payment_type' => 'Full Payment',
            'contract_amount' => 10000.00,
        ]);
        $starterPkgRes->assertStatus(403);
        $this->assertStringContainsStringIgnoringCase('plan_upgrade_required', $starterPkgRes->getContent());

        // -----------------------------------------------------------------
        // STEP 20: Cross-tenant isolation verification
        // -----------------------------------------------------------------
        // Admin B cannot access Clinic A's invoice or patient
        $this->setTenantContext($this->tenantB, $this->branchB, $this->adminB);

        $crossInvoiceRes = $this->actingAs($this->adminB)->getJson("/app/billing/invoices/{$invoice->id}");
        $this->assertTrue(in_array($crossInvoiceRes->status(), [403, 404], true));

        $crossPatientRes = $this->actingAs($this->adminB)->getJson("/app/patients/{$patientId}");
        $this->assertTrue(in_array($crossPatientRes->status(), [403, 404], true));
    }

    // --- Helpers ---

    private function setTenantContext(Tenant $tenant, Branch $branch, User $user): void
    {
        TenantContext::set(new TenantContext(
            tenantId: (int) $tenant->id,
            tenantSlug: (string) $tenant->slug,
            tenantName: (string) $tenant->name,
            status: (string) $tenant->status,
            userId: (int) $user->id,
            role: (string) $user->role,
            timezone: 'Asia/Manila',
            currency: 'PHP',
            tenant: $tenant
        ));

        BranchContext::set(new BranchContext(
            branchId: (int) $branch->id,
            tenantId: (int) $tenant->id,
            branchName: (string) $branch->name,
            status: (string) $branch->status,
            userId: (int) $user->id,
            role: (string) $user->role,
            isOrgAdminBypass: false,
            branch: $branch
        ));

        session([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch->id,
        ]);

        $this->withHeader('X-Tenant-Id', (string) $tenant->id);
        $this->withHeader('X-Branch-Id', (string) $branch->id);
    }

    private function createClinicUser(string $first, string $last, string $email, string $role): User
    {
        $u = new User([
            'first_name' => $first,
            'last_name' => $last,
            'role' => $role,
            'status' => 'active',
            'password' => 'integration-test-password',
        ]);
        $u->setEmailAddress($email);
        $u->save();

        return $u;
    }

    private function attachMembership(Tenant $t, Branch $b, User $u, string $tRole, string $bRole): void
    {
        TenantMembership::create([
            'tenant_id' => $t->id,
            'user_id' => $u->id,
            'role' => $tRole,
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $t->id,
            'branch_id' => $b->id,
            'user_id' => $u->id,
            'role' => $bRole,
            'status' => 'active',
        ]);
    }
}

