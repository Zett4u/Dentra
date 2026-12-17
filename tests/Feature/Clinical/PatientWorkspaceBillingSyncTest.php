<?php

namespace Tests\Feature\Clinical;

use App\Domains\Billing\Actions\CreateInvoiceFromVisitAction;
use App\Domains\Billing\Actions\RecordPackagePaymentAction;
use App\Domains\Billing\Services\TenantSequenceService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicPackage;
use App\Models\DentistProfile;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientPackage;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class PatientWorkspaceBillingSyncTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenant;
    private Branch $branch;
    private User $dentist;
    private User $admin;
    private Patient $patient;
    private PatientVisit $visit;
    private QueueTicket $ticket;

    protected function setUp(): void
    {
        parent::setUp();

        MockSubscriptionProvider::clearOverrides();
        $crypto = app(PatientCryptoService::class);

        $this->tenant = Tenant::create([
            'name' => 'Sync Clinic',
            'slug' => 'sync-clinic-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Main Branch',
            'slug' => 'main-' . uniqid(),
            'status' => 'active',
            'is_main' => true,
        ]);

        $this->dentist = User::create([
            'first_name' => 'Elena',
            'last_name' => 'Santos',
            'email' => 'elena.' . uniqid() . '@sync.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->dentist->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->dentist->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $profile = DentistProfile::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->dentist->id,
            'license_number' => 'DENT-SYNC-1',
            'specialization' => 'General Dentistry',
            'status' => 'active',
            'queue_status' => 'available',
        ]);

        $this->admin = User::create([
            'first_name' => 'Owner',
            'last_name' => 'Sync',
            'email' => 'owner.' . uniqid() . '@sync.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->admin->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->admin->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        $profile->verify($this->admin);

        $phoneEnc = $crypto->encryptPhone('+639171234567');
        $emailEnc = $crypto->encryptEmail('patient@sync.test');

        $this->patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
            'dob' => '1992-01-10',
            'gender' => 'male',
            'chart_number' => 'CH-SYNC-1',
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
            'status' => 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'assigned_by' => $this->dentist->id,
            'assigned_at' => now(),
            'is_primary' => true,
        ]);

        $this->ticket = QueueTicket::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'queue_number' => 1,
            'queue_code' => 'T-001',
            'queue_date' => Carbon::today()->toDateString(),
            'status' => 'current',
            'checked_in_by_user_id' => $this->dentist->id,
            'check_in_time' => now()->subMinutes(10),
            'started_at' => now()->subMinutes(5),
            'revision' => 1,
        ]);

        $this->visit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->dentist->id,
            'treating_doctor_id' => $this->dentist->id,
            'queue_ticket_id' => $this->ticket->id,
            'visit_type' => 'consultation',
            'status' => 'open',
            'started_at' => now()->subMinutes(5),
        ]);

        $this->ticket->update(['visit_id' => $this->visit->id]);
    }

    public function test_mid_visit_package_payment_does_not_block_clinical_invoice_creation_on_completion(): void
    {
        $pkg = ClinicPackage::create([
            'tenant_id' => $this->tenant->id,
            'package_name' => 'Braces Package',
            'payment_type' => 'Installment',
            'contract_amount' => 30000.00,
            'status' => 'ACTIVE',
            'created_by' => $this->admin->id,
        ]);

        $patientPkg = PatientPackage::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'package_id' => $pkg->id,
            'contract_amount' => 30000.00,
            'discount_amount' => 0.00,
            'total_payable' => 30000.00,
            'amount_paid' => 0.00,
            'remaining_balance' => 30000.00,
            'status' => 'ACTIVE',
            'enrolled_by_user_id' => $this->admin->id,
            'enrolled_at' => now(),
        ]);

        // Record mid-visit package payment linked to the same visit
        $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $this->tenant->id])
            ->withHeader('X-Branch-Id', (string) $this->branch->id)
            ->postJson("/app/patients/packages/{$patientPkg->id}/payments", [
                'amount' => 5000.00,
                'payment_method' => 'cash',
                'remarks' => 'Mid-visit package installment',
                'visit_id' => $this->visit->id,
            ])
            ->assertCreated();

        // Add a clinical procedure row to the visit
        $row = VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->dentist->id,
            'visit_id' => $this->visit->id,
            'ledger_date' => Carbon::today()->toDateString(),
            'tooth_number' => '11',
            'finding' => 'Oral Prophylaxis',
            'fee' => 1500.00,
            'discount_amount' => 0.00,
            'paid_amount' => 0.00,
            'status' => 'in_progress',
            'signed_by_user_id' => $this->dentist->id,
            'sort_order' => 0,
            'is_deleted' => false,
        ]);

        // Complete the clinical encounter
        $this->actingAs($this->dentist)
            ->withSession(['active_tenant_id' => $this->tenant->id])
            ->withHeader('X-Branch-Id', (string) $this->branch->id)
            ->postJson("/app/clinical/encounters/{$this->visit->id}/complete", [
                'amount_paid' => 1500.00,
                'payment_method' => 'cash',
                'follow_up_decision' => 'none',
            ])
            ->assertOk();

        // Both package-only invoice AND clinical service invoice should exist
        $clinicalInvoices = Invoice::withoutGlobalScopes()
            ->where('tenant_id', $this->tenant->id)
            ->where('visit_id', $this->visit->id)
            ->whereHas('items', fn ($q) => $q->withoutGlobalScopes()->where('source_type', 'service'))
            ->get();

        $this->assertCount(1, $clinicalInvoices);
        $this->assertEquals(1500.00, (float) $clinicalInvoices->first()->total_amount);
    }

    public function test_ledger_save_clamps_discount_and_syncs_visit_invoice_and_payment_transaction(): void
    {
        $row = VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->dentist->id,
            'visit_id' => $this->visit->id,
            'ledger_date' => Carbon::today()->toDateString(),
            'tooth_number' => '21',
            'finding' => 'Composite Filling',
            'fee' => 2000.00,
            'discount_amount' => 0.00,
            'paid_amount' => 0.00,
            'status' => 'in_progress',
            'signed_by_user_id' => $this->dentist->id,
            'sort_order' => 0,
            'is_deleted' => false,
        ]);

        // Complete encounter unpaid first to generate clinical invoice
        $this->actingAs($this->dentist)
            ->withSession(['active_tenant_id' => $this->tenant->id])
            ->withHeader('X-Branch-Id', (string) $this->branch->id)
            ->postJson("/app/clinical/encounters/{$this->visit->id}/complete", [
                'amount_paid' => 0.00,
                'payment_method' => 'cash',
                'follow_up_decision' => 'none',
            ])
            ->assertOk();

        $invoice = Invoice::withoutGlobalScopes()
            ->where('tenant_id', $this->tenant->id)
            ->where('visit_id', $this->visit->id)
            ->whereHas('items', fn ($q) => $q->withoutGlobalScopes()->where('source_type', 'service'))
            ->firstOrFail();

        $this->assertEquals('unpaid', $invoice->payment_status);

        // Now record a row-level payment via ClinicalLedgerController::save with gcash
        $this->actingAs($this->dentist)
            ->withSession(['active_tenant_id' => $this->tenant->id])
            ->withHeader('X-Branch-Id', (string) $this->branch->id)
            ->postJson("/app/clinical/encounters/{$this->visit->id}/ledger", [
                'edit_reason' => 'Patient paid partial via GCash',
                'payment_method' => 'gcash',
                'rows' => [
                    [
                        'id' => $row->id,
                        'ledger_date' => Carbon::today()->toDateString(),
                        'tooth_number' => '21',
                        'finding' => 'Composite Filling',
                        'status' => 'locked',
                        'fee' => 2000.00,
                        'discount_amount' => 500.00,
                        'paid_amount' => 1000.00,
                        'doctor_id' => $this->dentist->id,
                    ],
                ],
            ])
            ->assertOk();

        $invoice->refresh();
        $this->visit->refresh();

        $this->assertEquals(1500.00, (float) $invoice->total_amount);
        $this->assertEquals(1000.00, (float) $invoice->amount_paid);
        $this->assertEquals(500.00, (float) $invoice->balance_due);
        $this->assertEquals('partial', $invoice->payment_status);

        $this->assertEquals(1500.00, (float) $this->visit->total_billed);
        $this->assertEquals(1000.00, (float) $this->visit->total_paid);
        $this->assertEquals(500.00, (float) $this->visit->balance_due);

        $this->assertDatabaseHas('payment_transactions', [
            'invoice_id' => $invoice->id,
            'amount' => 1000.00,
            'payment_method' => 'gcash',
            'action' => 'payment',
        ]);
    }

    public function test_voiding_package_invoice_adjusts_patient_visit_total_billed_and_balance_due(): void
    {
        $pkg = ClinicPackage::create([
            'tenant_id' => $this->tenant->id,
            'package_name' => 'Whitening Package',
            'payment_type' => 'Installment',
            'contract_amount' => 10000.00,
            'status' => 'ACTIVE',
            'created_by' => $this->admin->id,
        ]);

        $patientPkg = PatientPackage::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'package_id' => $pkg->id,
            'contract_amount' => 10000.00,
            'discount_amount' => 0.00,
            'total_payable' => 10000.00,
            'amount_paid' => 0.00,
            'remaining_balance' => 10000.00,
            'status' => 'ACTIVE',
            'enrolled_by_user_id' => $this->admin->id,
            'enrolled_at' => now(),
        ]);

        $this->visit->update([
            'total_billed' => 1500.00,
            'total_paid' => 1500.00,
            'balance_due' => 0.00,
        ]);

        $payRes = $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $this->tenant->id])
            ->withHeader('X-Branch-Id', (string) $this->branch->id)
            ->postJson("/app/patients/packages/{$patientPkg->id}/payments", [
                'amount' => 3000.00,
                'payment_method' => 'cash',
                'remarks' => 'Package installment for void test',
                'visit_id' => $this->visit->id,
            ])
            ->assertCreated();

        $invoiceId = (int) Invoice::withoutGlobalScopes()
            ->where('tenant_id', $this->tenant->id)
            ->where('visit_id', $this->visit->id)
            ->orderByDesc('id')
            ->value('id');
        $this->assertGreaterThan(0, $invoiceId);

        $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $this->tenant->id])
            ->withHeader('X-Branch-Id', (string) $this->branch->id)
            ->postJson("/app/billing/invoices/{$invoiceId}/void", [
                'reason' => 'Entered wrong package payment amount',
                'action_type' => 'refund',
            ])
            ->assertOk();

        $this->visit->refresh();
        $this->assertEquals(1500.00, (float) $this->visit->total_billed);
        $this->assertEquals(0.00, (float) $this->visit->balance_due);
    }

    public function test_pt01_claim_next_skips_patient_already_seated_in_another_doctors_chair(): void
    {
        $dentist2 = User::create([
            'first_name' => 'Marco',
            'last_name' => 'Reyes',
            'email' => 'marco.' . uniqid() . '@sync.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $dentist2->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $dentist2->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $profile2 = DentistProfile::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $dentist2->id,
            'license_number' => 'DENT-SYNC-2',
            'specialization' => 'General Dentistry',
            'status' => 'active',
            'queue_status' => 'available',
        ]);
        $profile2->verify($this->admin);

        // $this->ticket is already 'current' for $this->patient with $this->dentist.
        // Create a second waiting ticket for the same patient assigned to $dentist2.
        QueueTicket::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $dentist2->id,
            'queue_number' => 2,
            'queue_code' => 'T-002',
            'queue_date' => Carbon::today()->toDateString(),
            'status' => 'waiting',
            'checked_in_by_user_id' => $this->admin->id,
            'check_in_time' => now()->subMinutes(2),
            'revision' => 1,
        ]);

        $res = $this->actingAs($dentist2)
            ->withSession(['active_tenant_id' => $this->tenant->id])
            ->withHeader('X-Branch-Id', (string) $this->branch->id)
            ->postJson('/app/queue/call-next');

        $res->assertJsonPath('no_patient', true);
    }

    public function test_pt02_pos_payment_on_package_invoice_with_visit_id_does_not_corrupt_clinical_ledger(): void
    {
        $row = VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->dentist->id,
            'visit_id' => $this->visit->id,
            'ledger_date' => Carbon::today()->toDateString(),
            'tooth_number' => '14',
            'finding' => 'Extraction',
            'fee' => 1200.00,
            'discount_amount' => 0.00,
            'paid_amount' => 0.00,
            'status' => 'in_progress',
            'signed_by_user_id' => $this->dentist->id,
            'sort_order' => 0,
            'is_deleted' => false,
        ]);

        $pkgInvoice = Invoice::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'visit_id' => $this->visit->id,
            'doctor_id' => $this->dentist->id,
            'invoice_number' => 'INV-PKG-' . uniqid(),
            'invoice_status' => 'issued',
            'payment_status' => 'unpaid',
            'subtotal' => 5000.00,
            'discount_amount' => 0.00,
            'total_amount' => 5000.00,
            'amount_paid' => 0.00,
            'balance_due' => 5000.00,
            'created_by_user_id' => $this->admin->id,
            'issued_at' => now(),
        ]);
        InvoiceItem::create([
            'tenant_id' => $this->tenant->id,
            'invoice_id' => $pkgInvoice->id,
            'source_type' => 'package',
            'source_id' => 1,
            'service_name_snapshot' => 'Braces Installment',
            'unit_price_snapshot' => 5000.00,
            'quantity' => 1,
            'discount_amount' => 0.00,
            'line_total' => 5000.00,
        ]);

        $this->actingAs($this->admin)
            ->withSession(['active_tenant_id' => $this->tenant->id])
            ->withHeader('X-Branch-Id', (string) $this->branch->id)
            ->postJson("/app/billing/invoices/{$pkgInvoice->id}/payments", [
                'amount' => 1000.00,
                'payment_method' => 'cash',
                'reason' => 'Package POS payment',
            ])
            ->assertOk();

        $row->refresh();
        $this->visit->refresh();
        $this->assertEquals(0.00, (float) $row->paid_amount);
        $this->assertEquals(0.00, (float) $this->visit->total_paid);
    }

    public function test_pt03_ledger_amendment_reducing_or_deleting_paid_row_reduces_invoice_amount_paid(): void
    {
        $row1 = VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->dentist->id,
            'visit_id' => $this->visit->id,
            'ledger_date' => Carbon::today()->toDateString(),
            'tooth_number' => '11',
            'finding' => 'Filling A',
            'fee' => 1000.00,
            'discount_amount' => 0.00,
            'paid_amount' => 1000.00,
            'status' => 'in_progress',
            'signed_by_user_id' => $this->dentist->id,
            'sort_order' => 0,
            'is_deleted' => false,
        ]);

        $this->actingAs($this->dentist)
            ->withSession(['active_tenant_id' => $this->tenant->id])
            ->withHeader('X-Branch-Id', (string) $this->branch->id)
            ->postJson("/app/clinical/encounters/{$this->visit->id}/complete", [
                'amount_paid' => 0.00,
                'payment_method' => 'cash',
                'follow_up_decision' => 'none',
            ])
            ->assertOk();

        $invoice = Invoice::withoutGlobalScopes()
            ->where('tenant_id', $this->tenant->id)
            ->where('visit_id', $this->visit->id)
            ->whereHas('items', fn ($q) => $q->withoutGlobalScopes()->where('source_type', 'service'))
            ->firstOrFail();

        $this->assertEquals(1000.00, (float) $invoice->amount_paid);

        // Amend completed visit to reduce paid_amount from 1000 to 400
        $this->actingAs($this->dentist)
            ->withSession(['active_tenant_id' => $this->tenant->id])
            ->withHeader('X-Branch-Id', (string) $this->branch->id)
            ->postJson("/app/clinical/encounters/{$this->visit->id}/ledger", [
                'edit_reason' => 'Corrected payment allocation error',
                'payment_method' => 'cash',
                'rows' => [
                    [
                        'id' => $row1->id,
                        'ledger_date' => Carbon::today()->toDateString(),
                        'tooth_number' => '11',
                        'finding' => 'Filling A',
                        'status' => 'locked',
                        'fee' => 1000.00,
                        'discount_amount' => 0.00,
                        'paid_amount' => 400.00,
                        'doctor_id' => $this->dentist->id,
                    ],
                ],
            ])
            ->assertOk();

        $invoice->refresh();
        $this->visit->refresh();
        $this->assertEquals(400.00, (float) $invoice->amount_paid);
        $this->assertEquals(600.00, (float) $invoice->balance_due);
        $this->assertEquals('partial', $invoice->payment_status);
        $this->assertEquals(400.00, (float) $this->visit->total_paid);
        $this->assertEquals(600.00, (float) $this->visit->balance_due);
    }
}
