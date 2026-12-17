<?php

namespace Tests\Feature\Patient;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Billing\Actions\RecordPackagePaymentAction;
use App\Domains\Billing\Services\PatientFinancialSummaryService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicPackage;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientPackage;
use App\Models\PatientVisit;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\VisitAttachment;
use App\Models\VisitTreatmentLedger;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class PatientWorkspaceAndDocumentTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;
    private Branch $branch;
    private User $staff;
    private User $doctor;
    private Patient $patient;
    private TenantMembership $staffTenantMembership;
    private BranchMembership $staffBranchMembership;

    protected function setUp(): void
    {
        parent::setUp();
        MockSubscriptionProvider::clearOverrides();
        Storage::fake('local');

        $this->tenant = Tenant::create([
            'name' => 'Dentra Manila Center',
            'slug' => 'dentra-manila-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'dentra_pro',
            'status' => 'active',
            'effective_from' => now()->subDays(10),
            'expires_at' => now()->addDays(20),
            'subscription_version' => 1,
        ]);

        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Makati Branch',
            'slug' => 'mkt-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->staff = User::create([
            'first_name' => 'Ana',
            'last_name' => 'Reyes',
            'email' => 'ana.reyes@example.com',
            'password' => bcrypt('password123'),
            'role' => 'staff',
            'status' => 'active',
        ]);

        $this->doctor = User::create([
            'first_name' => 'Jose',
            'last_name' => 'Rizal',
            'email' => 'jose.rizal@example.com',
            'password' => bcrypt('password123'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $this->staffTenantMembership = TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->staff->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $this->staffBranchMembership = BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->staff->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctor->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->doctor->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $crypto = app(PatientCryptoService::class);
        $phoneCrypto = $crypto->encryptPhone('+639171234567');
        $emailCrypto = $crypto->encryptEmail('juan.delacruz@example.com');

        $this->patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'DENTRA-001',
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
            'dob' => '1990-01-01',
            'gender' => 'male',
            'phone_ciphertext' => $phoneCrypto['ciphertext'],
            'phone_lookup_hmac' => $phoneCrypto['hmac'],
            'email_ciphertext' => $emailCrypto['ciphertext'],
            'email_lookup_hmac' => $emailCrypto['hmac'],
            'status' => 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenant->id,
            'patient_id' => $this->patient->id,
            'branch_id' => $this->branch->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);
    }

    public function test_workspace_route_renders_inertia_patients_workspace_component(): void
    {
        $response = $this->actingAs($this->staff)
            ->withSession([
                'active_tenant_id' => $this->tenant->id,
                'active_branch_id' => $this->branch->id,
            ])
            ->withHeader('X-Branch-Id', (string) $this->branch->id)
            ->get('/app/patients/'.$this->patient->id.'?tab=ledger');

        $response->assertOk();
        $response->assertInertia(fn (Assert $page) => $page
            ->component('Patients/Workspace')
            ->has('patient')
            ->where('activeTab', 'ledger')
            ->where('patient.chart_number', 'DENTRA-001')
        );
    }

    public function test_directory_index_with_patient_id_redirects_to_canonical_workspace(): void
    {
        $response = $this->actingAs($this->staff)
            ->withSession([
                'active_tenant_id' => $this->tenant->id,
                'active_branch_id' => $this->branch->id,
            ])
            ->withHeader('X-Branch-Id', (string) $this->branch->id)
            ->get('/app/patients?patient_id='.$this->patient->id.'&tab=billing');

        $response->assertRedirect('/app/patients/'.$this->patient->id.'?tab=billing');
    }

    public function test_patient_financial_summary_service_canonical_calculation(): void
    {
        TenantContext::set(TenantContext::fromMembership($this->tenant, $this->staff, $this->staffTenantMembership));
        BranchContext::set(BranchContext::fromMembership($this->branch, $this->staff, $this->staffBranchMembership));

        // 1. Visit with ledger row: fee=1000, discount=100, paid=200 -> net=900, balance=700
        $visit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'treating_doctor_id' => $this->doctor->id,
            'status' => 'open',
            'started_at' => now(),
        ]);

        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'visit_id' => $visit->id,
            'ledger_date' => now()->toDateString(),
            'fee' => 1000.00,
            'discount_amount' => 100.00,
            'paid_amount' => 200.00,
            'status' => 'in_progress',
        ]);

        // 2. Invoice for same visit: total=900, paid=200, balance=700
        Invoice::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'visit_id' => $visit->id,
            'invoice_number' => 'INV-0001',
            'invoice_status' => 'finalized',
            'payment_status' => 'partial',
            'subtotal' => 1000.00,
            'discount_amount' => 100.00,
            'tax_amount' => 0.00,
            'total_amount' => 900.00,
            'amount_paid' => 200.00,
            'balance_due' => 700.00,
            'created_by_user_id' => $this->staff->id,
        ]);

        // 3. Active package: contract=5000, remaining=3000
        $pkg = ClinicPackage::create([
            'tenant_id' => $this->tenant->id,
            'package_name' => 'Orthodontic Braces Tier 1',
            'contract_amount' => 5000.00,
            'status' => 'ACTIVE',
        ]);

        PatientPackage::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'package_id' => $pkg->id,
            'contract_amount' => 5000.00,
            'total_payable' => 5000.00,
            'discount_amount' => 0.00,
            'remaining_balance' => 3000.00,
            'amount_paid' => 2000.00,
            'status' => 'ACTIVE',
            'enrolled_at' => now(),
            'enrolled_by_user_id' => $this->staff->id,
        ]);

        $service = app(PatientFinancialSummaryService::class);
        $summary = $service->forPatient($this->tenant->id, $this->patient->id);

        $this->assertEquals(1000.00, $summary['index_card_totals']['fee']);
        $this->assertEquals(100.00, $summary['index_card_totals']['discount']);
        $this->assertEquals(900.00, $summary['index_card_totals']['net']);
        $this->assertEquals(200.00, $summary['index_card_totals']['paid']);
        $this->assertEquals(700.00, $summary['index_card_totals']['balance']);

        $this->assertEquals(700.00, $summary['treatment_balance_due']);
        $this->assertEquals(700.00, $summary['billing_balance_due']);
        $this->assertEquals(3000.00, $summary['package_remaining_balance']);

        // Anti-double-counting: max(ledger: 700, invoice: 700) + package: 3000 = 3700 (NOT 700 + 700 + 3000 = 4400)
        $this->assertEquals(3700.00, $summary['total_outstanding']);
    }

    public function test_patient_document_upload_stream_and_delete_lifecycle(): void
    {
        $file = UploadedFile::fake()->createWithContent('consent_form.pdf', "%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF");

        // 1. Upload patient document (visit_id null)
        $uploadResponse = $this->actingAs($this->staff)
            ->withSession([
                'active_tenant_id' => $this->tenant->id,
                'active_branch_id' => $this->branch->id,
            ])
            ->withHeader('X-Branch-Id', (string) $this->branch->id)
            ->post('/app/patients/'.$this->patient->id.'/documents', [
                'file' => $file,
                'attachment_type' => 'consent',
                'caption' => 'Informed Consent Form 2026',
            ]);

        $uploadResponse->assertStatus(201);
        $uploadResponse->assertJsonPath('success', true);
        $documentId = $uploadResponse->json('document.id');
        $this->assertNotNull($documentId);

        // Verify database row
        $attachment = VisitAttachment::withoutGlobalScopes()->findOrFail($documentId);
        $this->assertNull($attachment->visit_id);
        $this->assertEquals('consent', $attachment->attachment_type);
        $this->assertEquals('Informed Consent Form 2026', $attachment->caption);

        // 2. Stream document
        $streamResponse = $this->actingAs($this->staff)
            ->withSession([
                'active_tenant_id' => $this->tenant->id,
                'active_branch_id' => $this->branch->id,
            ])
            ->withHeader('X-Branch-Id', (string) $this->branch->id)
            ->get('/app/patients/'.$this->patient->id.'/documents/'.$documentId);

        $streamResponse->assertOk();
        $streamResponse->assertHeader('X-Content-Type-Options', 'nosniff');

        // 3. Delete document
        $deleteResponse = $this->actingAs($this->staff)
            ->withSession([
                'active_tenant_id' => $this->tenant->id,
                'active_branch_id' => $this->branch->id,
            ])
            ->withHeader('X-Branch-Id', (string) $this->branch->id)
            ->delete('/app/patients/'.$this->patient->id.'/documents/'.$documentId);

        $deleteResponse->assertOk();
        $deleteResponse->assertJsonPath('success', true);
        $this->assertDatabaseMissing('visit_attachments', ['id' => $documentId]);
    }

    public function test_record_package_payment_action_15_second_rapid_duplicate_guard(): void
    {
        TenantContext::set(TenantContext::fromMembership($this->tenant, $this->staff, $this->staffTenantMembership));
        BranchContext::set(BranchContext::fromMembership($this->branch, $this->staff, $this->staffBranchMembership));

        $pkg = ClinicPackage::create([
            'tenant_id' => $this->tenant->id,
            'package_name' => 'Orthodontic Braces Tier 2',
            'contract_amount' => 10000.00,
            'status' => 'ACTIVE',
        ]);

        $patientPkg = PatientPackage::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'package_id' => $pkg->id,
            'contract_amount' => 10000.00,
            'total_payable' => 10000.00,
            'discount_amount' => 0.00,
            'remaining_balance' => 10000.00,
            'amount_paid' => 0.00,
            'status' => 'ACTIVE',
            'enrolled_at' => now(),
            'enrolled_by_user_id' => $this->staff->id,
        ]);

        $action = app(RecordPackagePaymentAction::class);

        // First payment succeeds
        $payment1 = $action->execute(
            patientPackageId: $patientPkg->id,
            amount: 1000.00,
            userId: $this->staff->id,
            remarks: 'First installment'
        );
        $this->assertNotNull($payment1->id);

        // Immediate duplicate payment fails with validation exception
        $this->expectException(ValidationException::class);
        $action->execute(
            patientPackageId: $patientPkg->id,
            amount: 1000.00,
            userId: $this->staff->id,
            remarks: 'First installment'
        );
    }
}
