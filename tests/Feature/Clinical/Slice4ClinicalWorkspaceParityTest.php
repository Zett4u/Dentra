<?php

namespace Tests\Feature\Clinical;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalFollowUp;
use App\Models\ClinicalNote;
use App\Models\DentistChairSession;
use App\Models\DentistProfile;
use App\Models\Invoice;
use App\Models\LedgerEditLog;
use App\Models\OdontogramRecord;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\PatientToothRecord;
use App\Models\User;
use App\Models\VisitAttachment;
use App\Models\VisitTreatmentLedger;
use Carbon\Carbon;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class Slice4ClinicalWorkspaceParityTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenantA;
    private Tenant $tenantB;
    private Branch $branchA1;
    private Branch $branchA2;
    private Branch $branchB;
    private User $doctorA;
    private User $staffA;
    private User $adminA;
    private User $doctorB;
    private Patient $patientA;
    private PatientVisit $visitA;
    private PatientCryptoService $cryptoService;

    protected function setUp(): void
    {
        parent::setUp();
        $pinnedNow = Carbon::parse('2026-12-14 10:00:00', 'Asia/Manila');
        Carbon::setTestNow($pinnedNow);
        CarbonImmutable::setTestNow($pinnedNow);

        Storage::fake('local');
        MockSubscriptionProvider::clearOverrides();
        $this->cryptoService = app(PatientCryptoService::class);

        // 1. Setup Tenant A (Active Operational Clinic)
        $this->tenantA = Tenant::create([
            'name' => 'SmileCare Clinic A',
            'slug' => 'smilecare-a-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenantA->id,
            'plan_code' => 'pro',
            'status' => 'active',
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addDays(25),
            'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations']
        ]);

        $this->branchA1 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Main Branch A1',
            'slug' => 'main-a1-'.uniqid(),
            'status' => 'active',
            'is_main' => true,
        ]);

        $this->branchA2 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Secondary Branch A2',
            'slug' => 'sec-a2-'.uniqid(),
            'status' => 'active',
            'is_main' => false,
        ]);

        // Users for Tenant A
        $this->doctorA = User::create([
            'first_name' => 'Dr. Maria',
            'last_name' => 'Santos',
            'email' => 'maria.santos.'.uniqid().'@smilecare.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->doctorA->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->doctorA->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $this->adminA = User::create([
            'first_name' => 'Admin',
            'last_name' => 'Owner',
            'email' => 'owner.admin.'.uniqid().'@smilecare.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->adminA->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $dentistProfileA = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->doctorA->id,
            'license_number' => 'PRC-12345',
            'specialization' => 'General Dentistry',
            'queue_status' => 'available',
        ]);
        $dentistProfileA->verify($this->adminA);

        $this->staffA = User::create([
            'first_name' => 'Staff',
            'last_name' => 'Ana',
            'email' => 'ana.staff.'.uniqid().'@smilecare.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->staffA->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        // Patient for Tenant A
        $phoneEnc = $this->cryptoService->encryptPhone('+639171234567');
        $emailEnc = $this->cryptoService->encryptEmail('pedro.penduko@example.test');

        $this->patientA = Patient::create([
            'tenant_id' => $this->tenantA->id,
            'first_name' => 'Pedro',
            'last_name' => 'Penduko',
            'dob' => '1990-01-01',
            'gender' => 'male',
            'chart_number' => 'CH-4001',
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
            'status' => 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $this->patientA->id,
            'branch_id' => $this->branchA1->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);

        // Active Visit for Patient A in Branch A1
        $this->visitA = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->doctorA->id,
            'treating_doctor_id' => $this->doctorA->id,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => now(),
            'chief_complaint' => 'Toothache on upper right molar',
        ]);

        ClinicalNote::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'visit_id' => $this->visitA->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->doctorA->id,
            'subjective' => 'Patient complains of mild pain.',
            'objective' => 'Caries detected on tooth 16.',
            'assessment' => 'Class I caries tooth 16.',
            'plan' => 'Composite restoration.',
            'is_locked' => false,
            'version' => 1,
        ]);

        // 2. Setup Tenant B (Expired / Read-Only Clinic)
        $this->tenantB = Tenant::create([
            'name' => 'Expired Clinic B',
            'slug' => 'expired-clinic-b-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenantB->id,
            'plan_code' => 'starter',
            'status' => 'expired',
            'effective_from' => now()->subDays(30),
            'expires_at' => now()->subDays(5),
            'entitlements' => ['appointments', 'patients', 'patient_management', 'follow_up', 'standard_operations']
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Branch B Main',
            'slug' => 'branch-b-'.uniqid(),
            'status' => 'active',
            'is_main' => true,
        ]);

        $this->doctorB = User::create([
            'first_name' => 'Dr. Expired',
            'last_name' => 'Doctor',
            'email' => 'doctor.b.'.uniqid().'@clinicb.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->doctorB->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'user_id' => $this->doctorB->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $adminB = User::create([
            'first_name' => 'Admin',
            'last_name' => 'TenantB',
            'email' => 'admin.b.'.uniqid().'@clinicb.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $adminB->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $dentistProfileB = DentistProfile::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->doctorB->id,
            'license_number' => 'PRC-99999',
            'specialization' => 'General Dentistry',
            'queue_status' => 'available',
        ]);
        $dentistProfileB->verify($adminB);

        $this->setTenantContext($this->tenantA, $this->branchA1, $this->doctorA, 'doctor');
    }

    private function setTenantContext(Tenant $tenant, Branch $branch, User $user, string $role): void
    {
        TenantContext::set(new TenantContext(
            $tenant->id,
            $tenant->slug,
            $tenant->name,
            'active',
            $user->id,
            $role
        ));

        BranchContext::set(new BranchContext(
            $branch->id,
            $tenant->id,
            $branch->name,
            'active',
            $user->id,
            $role
        ));
    }

    /**
     * Test 1: Doctor can save treatment ledger with TDY flag, tooth numbers, and calculates totals correctly.
     */
    public function test_doctor_can_save_treatment_ledger_with_tdy_flag_and_calculates_totals(): void
    {
        $this->actingAs($this->doctorA);
        $this->setTenantContext($this->tenantA, $this->branchA1, $this->doctorA, 'doctor');

        $payload = [
            'edit_reason' => 'Initial consultation procedures',
            'rows' => [
                [
                    'ledger_date' => Carbon::today('Asia/Manila')->toDateString(),
                    'tdy' => true,
                    'tooth_number' => '16',
                    'finding' => 'Composite Restoration (Occlusal)',
                    'remarks' => 'Today procedure performed',
                    'status' => 'in_progress',
                    'fee' => 1500.00,
                    'discount_amount' => 100.00,
                    'paid_amount' => 500.00,
                    'doctor_id' => $this->doctorA->id,
                ],
                [
                    'ledger_date' => Carbon::today('Asia/Manila')->toDateString(),
                    'tdy' => false,
                    'tooth_number' => '21',
                    'finding' => 'Crown Consultation',
                    'remarks' => 'Planned for next month',
                    'status' => 'planned',
                    'fee' => 2000.00,
                    'discount_amount' => 0.00,
                    'paid_amount' => 2000.00,
                    'doctor_id' => $this->doctorA->id,
                ],
            ],
        ];

        $response = $this->postJson("/app/clinical/encounters/{$this->visitA->id}/ledger", $payload);

        $response->assertStatus(200);
        $response->assertJson([
            'success' => true,
            'visit_totals' => [
                'fee' => 3500.00,
                'discount' => 100.00,
                'net' => 3400.00,
                'paid' => 2500.00,
                'balance' => 900.00,
            ],
        ]);

        $this->assertDatabaseHas('visit_treatment_ledgers', [
            'tenant_id' => $this->tenantA->id,
            'visit_id' => $this->visitA->id,
            'tooth_number' => '16',
            'tdy' => true,
            'fee' => 1500.00,
            'discount_amount' => 100.00,
            'is_deleted' => false,
        ]);

        $this->assertDatabaseHas('visit_treatment_ledgers', [
            'tenant_id' => $this->tenantA->id,
            'visit_id' => $this->visitA->id,
            'tooth_number' => '21',
            'tdy' => false,
            'fee' => 2000.00,
            'is_deleted' => false,
        ]);

        // BE-T1 (GAP-02): Verify edit_logs are recorded and returned in ledger response even for open visits
        $editLogs = $response->json('edit_logs');
        $this->assertIsArray($editLogs);
        $this->assertCount(2, $editLogs);
        $this->assertSame('PROCEDURE ADDED', $editLogs[0]['action']);
        $this->assertStringContainsString('Initial consultation procedures', $editLogs[0]['change_summary']);
    }

    /**
     * Test 2: Completed treatment row is locked against ordinary unauthorized alterations without an audit reason.
     */
    public function test_completed_treatment_row_is_locked_against_unauthorized_alteration(): void
    {
        $this->actingAs($this->doctorA);
        $this->setTenantContext($this->tenantA, $this->branchA1, $this->doctorA, 'doctor');

        $completedRow = VisitTreatmentLedger::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->doctorA->id,
            'visit_id' => $this->visitA->id,
            'ledger_date' => Carbon::today('Asia/Manila')->toDateString(),
            'tooth_number' => '14',
            'finding' => 'Root Canal Therapy Stage 1',
            'fee' => 5000.00,
            'discount_amount' => 0.00,
            'paid_amount' => 5000.00,
            'status' => 'completed',
            'tdy' => true,
            'sort_order' => 0,
            'is_deleted' => false,
        ]);

        // 1. Attempt to alter finding and fee without audit reason -> 422 COMPLETED_ROW_LOCKED
        $tamperedPayload = [
            'rows' => [
                [
                    'id' => $completedRow->id,
                    'ledger_date' => Carbon::today('Asia/Manila')->toDateString(),
                    'tooth_number' => '14',
                    'finding' => 'Root Canal Therapy Stage 1 (Altered)',
                    'fee' => 3000.00, // Reduced fee
                    'discount_amount' => 0.00,
                    'paid_amount' => 5000.00,
                    'status' => 'completed',
                    'tdy' => true,
                ],
            ],
        ];

        $response = $this->postJson("/app/clinical/encounters/{$this->visitA->id}/ledger", $tamperedPayload);
        $response->assertStatus(422);

        // 2. Doctor provides explicit audit amendment reason -> Allowed and audited
        $validAuditPayload = [
            'edit_reason' => 'Doctor clinical correction: adjusted fee per senior discount agreement',
            'rows' => [
                [
                    'id' => $completedRow->id,
                    'ledger_date' => Carbon::today('Asia/Manila')->toDateString(),
                    'tooth_number' => '14',
                    'finding' => 'Root Canal Therapy Stage 1 (Discounted)',
                    'fee' => 4000.00,
                    'discount_amount' => 1000.00,
                    'paid_amount' => 4000.00,
                    'status' => 'completed',
                    'tdy' => true,
                ],
            ],
        ];

        $auditResponse = $this->postJson("/app/clinical/encounters/{$this->visitA->id}/ledger", $validAuditPayload);
        $auditResponse->assertStatus(200);

        $this->assertDatabaseHas('visit_treatment_ledgers', [
            'tenant_id' => $this->tenantA->id,
            'visit_id' => $this->visitA->id,
            'tooth_number' => '14',
            'fee' => 4000.00,
            'discount_amount' => 1000.00,
            'is_deleted' => false,
        ]);
    }

    /**
     * Test 3: Staff member is restricted to payment allocation only and blocked from changing clinical details.
     */
    public function test_staff_payment_only_restriction_blocks_altering_clinical_findings_or_fees(): void
    {
        $existingRow = VisitTreatmentLedger::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->doctorA->id,
            'visit_id' => $this->visitA->id,
            'ledger_date' => Carbon::today('Asia/Manila')->toDateString(),
            'tooth_number' => '16',
            'finding' => 'Oral Prophylaxis',
            'fee' => 1200.00,
            'discount_amount' => 0.00,
            'paid_amount' => 0.00,
            'status' => 'in_progress',
            'tdy' => true,
            'sort_order' => 0,
            'is_deleted' => false,
        ]);

        $this->actingAs($this->staffA);
        $this->setTenantContext($this->tenantA, $this->branchA1, $this->staffA, 'staff');

        // 1. Staff attempts to change clinical finding or fee -> 403 UNAUTHORIZED_CLINICAL_MODIFICATION
        $tamperedStaffPayload = [
            'rows' => [
                [
                    'id' => $existingRow->id,
                    'ledger_date' => Carbon::today('Asia/Manila')->toDateString(),
                    'tooth_number' => '16',
                    'finding' => 'Altered by Staff to Deep Scaling',
                    'fee' => 2500.00,
                    'discount_amount' => 0.00,
                    'paid_amount' => 500.00,
                    'status' => 'in_progress',
                    'tdy' => true,
                ],
            ],
        ];

        $response = $this->postJson("/app/clinical/encounters/{$this->visitA->id}/ledger", $tamperedStaffPayload);
        $response->assertStatus(403);

        // 2. Staff attempts to add a new procedure row -> 403
        $newRowStaffPayload = [
            'rows' => [
                [
                    'id' => $existingRow->id,
                    'ledger_date' => Carbon::today('Asia/Manila')->toDateString(),
                    'tooth_number' => '16',
                    'finding' => 'Oral Prophylaxis',
                    'fee' => 1200.00,
                    'discount_amount' => 0.00,
                    'paid_amount' => 1200.00,
                    'status' => 'in_progress',
                    'tdy' => true,
                ],
                [
                    'ledger_date' => Carbon::today('Asia/Manila')->toDateString(),
                    'tooth_number' => null,
                    'finding' => 'New Procedure Added By Staff',
                    'fee' => 500.00,
                    'discount_amount' => 0.00,
                    'paid_amount' => 0.00,
                    'status' => 'in_progress',
                    'tdy' => true,
                ],
            ],
        ];

        $responseNew = $this->postJson("/app/clinical/encounters/{$this->visitA->id}/ledger", $newRowStaffPayload);
        $responseNew->assertStatus(403);

        // 3. Staff updates ONLY paid_amount -> 200 OK
        $paymentOnlyPayload = [
            'rows' => [
                [
                    'id' => $existingRow->id,
                    'ledger_date' => Carbon::today('Asia/Manila')->toDateString(),
                    'tooth_number' => '16',
                    'finding' => 'Oral Prophylaxis',
                    'fee' => 1200.00,
                    'discount_amount' => 0.00,
                    'paid_amount' => 1200.00, // Full payment recorded
                    'status' => 'in_progress',
                    'tdy' => true,
                ],
            ],
        ];

        $validResponse = $this->postJson("/app/clinical/encounters/{$this->visitA->id}/ledger", $paymentOnlyPayload);
        $validResponse->assertStatus(200);

        $this->assertDatabaseHas('visit_treatment_ledgers', [
            'tenant_id' => $this->tenantA->id,
            'visit_id' => $this->visitA->id,
            'paid_amount' => 1200.00,
            'is_deleted' => false,
        ]);

        // 4. SEC-FIN-02: Staff overpayment exceeding net fee (fee - discount) is rejected with 422
        $overpaymentPayload = [
            'rows' => [
                [
                    'id' => $existingRow->id,
                    'ledger_date' => Carbon::today('Asia/Manila')->toDateString(),
                    'tooth_number' => '16',
                    'finding' => 'Oral Prophylaxis',
                    'fee' => 1200.00,
                    'discount_amount' => 0.00,
                    'paid_amount' => 1500.00,
                    'status' => 'in_progress',
                    'tdy' => true,
                ],
            ],
        ];
        $this->postJson("/app/clinical/encounters/{$this->visitA->id}/ledger", $overpaymentPayload)
            ->assertStatus(422);
    }

    /**
     * Test 4: Expired subscription blocks clinical ledger, attachments, odontogram, and completion writes.
     */
    public function test_expired_subscription_blocks_clinical_ledger_attachments_and_odontogram_writes(): void
    {
        $this->actingAs($this->doctorB);
        $this->setTenantContext($this->tenantB, $this->branchB, $this->doctorB, 'doctor');

        // Setup patient visit in expired Clinic B
        $phoneEnc = $this->cryptoService->encryptPhone('+639179998888');
        $emailEnc = $this->cryptoService->encryptEmail('expired.pat@example.test');

        $patientB = Patient::create([
            'tenant_id' => $this->tenantB->id,
            'first_name' => 'Expired',
            'last_name' => 'Patient',
            'dob' => '1985-06-10',
            'gender' => 'other',
            'chart_number' => 'CH-B900',
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
            'status' => 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenantB->id,
            'patient_id' => $patientB->id,
            'branch_id' => $this->branchB->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);

        $visitB = PatientVisit::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'patient_id' => $patientB->id,
            'doctor_id' => $this->doctorB->id,
            'treating_doctor_id' => $this->doctorB->id,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => now(),
        ]);

        // Mock subscription resolver so Tenant B is expired / read-only
        MockSubscriptionProvider::setMockOverride(
            $this->tenantB->id,
            new TenantEffectiveAccess(
                SubscriptionState::EXPIRED,
                'starter',
                ['clinical_records.read' => true],
                now()->subDays(10)
            )
        );

        $this->actingAs($this->doctorB);
        $this->setTenantContext($this->tenantB, $this->branchB, $this->doctorB, 'doctor');

        // 1. Treatment Ledger Write -> 403
        $ledgerRes = $this->postJson("/app/clinical/encounters/{$visitB->id}/ledger", [
            'rows' => [
                [
                    'ledger_date' => Carbon::today('Asia/Manila')->toDateString(),
                    'finding' => 'Unauthorized Procedure',
                    'fee' => 1000.00,
                    'tdy' => true,
                ],
            ],
        ]);
        $ledgerRes->assertStatus(403);

        // 2. Attachment Upload -> 403
        $fakeFile = UploadedFile::fake()->create('xray.jpg', 60, 'image/jpeg');
        $attRes = $this->postJson("/app/clinical/encounters/{$visitB->id}/attachments", [
            'file' => $fakeFile,
            'attachment_type' => 'xray',
            'caption' => 'Unauthorized X-Ray',
        ]);
        $attRes->assertStatus(403);

        // 3. Odontogram Teeth Update -> 403
        $odontRes = $this->postJson("/app/clinical/encounters/{$visitB->id}/odontogram/conditions", [
            'tooth_numbers' => [16],
            'condition' => 'caries',
            'surfaces' => ['occlusal'],
        ]);
        $odontRes->assertStatus(403);

        // 4. Complete Visit -> 403
        $compRes = $this->postJson("/app/clinical/encounters/{$visitB->id}/complete", [
            'follow_up_decision' => 'none',
        ]);
        $compRes->assertStatus(403);

        // Verify zero unauthorized mutations occurred in database for Tenant B
        $this->assertDatabaseMissing('visit_treatment_ledgers', ['tenant_id' => $this->tenantB->id]);
        $this->assertDatabaseMissing('visit_attachments', ['tenant_id' => $this->tenantB->id]);
        $this->assertDatabaseMissing('patient_tooth_records', ['tenant_id' => $this->tenantB->id]);
        $this->assertEquals('open', PatientVisit::withoutGlobalScopes()->find($visitB->id)->status);
    }

    /**
     * Test 5: Cross-tenant and cross-branch clinical isolation.
     */
    public function test_cross_tenant_and_cross_branch_clinical_isolation(): void
    {
        // 1. Cross-tenant attempt: Doctor B from Tenant B attempts to access Tenant A's visit ledger
        $this->actingAs($this->doctorB);
        $this->setTenantContext($this->tenantB, $this->branchB, $this->doctorB, 'doctor');

        $crossTenantRes = $this->getJson("/app/clinical/encounters/{$this->visitA->id}/ledger");
        $this->assertContains($crossTenantRes->status(), [403, 404]);

        // 2. Cross-branch attempt: Doctor A without Branch 2 membership accesses visit in Branch 2
        $this->setTenantContext($this->tenantA, $this->branchA2, $this->doctorA, 'doctor');
        $visitA2 = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA2->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->doctorA->id,
            'treating_doctor_id' => $this->doctorA->id,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => now(),
        ]);

        $this->actingAs($this->doctorA);
        // Set context to Branch A1
        $this->setTenantContext($this->tenantA, $this->branchA1, $this->doctorA, 'doctor');

        $crossBranchRes = $this->getJson("/app/clinical/encounters/{$visitA2->id}/ledger");
        $crossBranchRes->assertStatus(403);
    }

    /**
     * Test 6: Clinical attachments 5-file cap, validation, private storage, and authorized deletion.
     */
    public function test_clinical_attachments_enforces_five_file_limit_and_authorized_deletion(): void
    {
        $this->actingAs($this->doctorA);
        $this->setTenantContext($this->tenantA, $this->branchA1, $this->doctorA, 'doctor');

        $attachmentIds = [];

        // 1. Upload 5 valid images -> all succeed
        for ($i = 1; $i <= 5; $i++) {
            $file = UploadedFile::fake()->create("clinical_photo_{$i}.png", 50, 'image/png');
            $res = $this->postJson("/app/clinical/encounters/{$this->visitA->id}/attachments", [
                'file' => $file,
                'attachment_type' => 'clinical_photo',
                'caption' => "Tooth inspection photo {$i}",
            ]);

            $res->assertStatus(201);
            $res->assertJson(['success' => true]);
            $attachmentIds[] = $res->json('attachment.id');
        }

        $this->assertCount(5, $attachmentIds);
        $this->assertDatabaseCount('visit_attachments', 5);

        // 2. Attempt 6th upload -> 422 limit exceeded
        $sixthFile = UploadedFile::fake()->create("clinical_photo_6.png", 50, 'image/png');
        $resSixth = $this->postJson("/app/clinical/encounters/{$this->visitA->id}/attachments", [
            'file' => $sixthFile,
            'attachment_type' => 'clinical_photo',
            'caption' => "Exceeds cap photo",
        ]);

        $resSixth->assertStatus(422);
        $resSixth->assertJson(['success' => false]);

        // 3. Attempt upload of disallowed script file -> 422
        $scriptFile = UploadedFile::fake()->create('malicious.php', 100, 'text/php');
        $resScript = $this->postJson("/app/clinical/encounters/{$this->visitA->id}/attachments", [
            'file' => $scriptFile,
            'attachment_type' => 'other',
        ]);
        $resScript->assertStatus(422);

        // 4. Secure streaming endpoint
        $showRes = $this->get("/app/clinical/encounters/{$this->visitA->id}/attachments/{$attachmentIds[0]}");
        $showRes->assertStatus(200);

        // 5. Authorized deletion by uploader/doctor -> succeeds
        $delRes = $this->deleteJson("/app/clinical/encounters/{$this->visitA->id}/attachments/{$attachmentIds[0]}");
        $delRes->assertStatus(200);
        $delRes->assertJson(['success' => true]);

        $this->assertDatabaseCount('visit_attachments', 4);
    }

    /**
     * Test 7: SOAP notes autosave, locking on completed visit, and post-completion amendments.
     */
    public function test_soap_notes_autosave_locking_and_post_completion_amendments(): void
    {
        $this->actingAs($this->doctorA);
        $this->setTenantContext($this->tenantA, $this->branchA1, $this->doctorA, 'doctor');

        // 1. Doctor autosaves draft SOAP notes
        $saveRes = $this->postJson("/app/clinical/encounters/{$this->visitA->id}/notes", [
            'subjective' => 'Patient feels severe sensitivity to hot and cold liquids.',
            'objective' => 'Deep occlusal lesion on 16. Percussion sensitive.',
            'assessment' => 'Irreversible pulpitis tooth 16.',
            'plan' => 'Endodontic therapy planned.',
            'version' => 1,
        ]);

        $saveRes->assertStatus(200);
        $saveRes->assertJson(['success' => true]);

        $this->assertDatabaseHas('clinical_notes', [
            'tenant_id' => $this->tenantA->id,
            'visit_id' => $this->visitA->id,
            'subjective' => 'Patient feels severe sensitivity to hot and cold liquids.',
            'assessment' => 'Irreversible pulpitis tooth 16.',
        ]);

        // 2. Complete the visit
        $this->setTenantContext($this->tenantA, $this->branchA1, $this->doctorA, 'doctor');
        $this->visitA->update(['status' => 'completed']);
        $note = ClinicalNote::where('visit_id', $this->visitA->id)->first();
        $note->update(['is_locked' => true]);

        // 3. Attempt direct edit after completion -> rejected
        $lockedEditRes = $this->postJson("/app/clinical/encounters/{$this->visitA->id}/notes", [
            'subjective' => 'Direct edit attempt on completed notes',
            'version' => 2,
        ]);
        $lockedEditRes->assertStatus(422);

        // 4. Audited post-completion amendment
        $amendRes = $this->postJson("/app/clinical/encounters/{$this->visitA->id}/amendments", [
            'amendment_text' => 'Post-treatment observation: Bleeding controlled, patient advised on soft diet.',
            'reason' => 'Late post-op clinical addendum',
        ]);

        $amendRes->assertStatus(200);
        $amendRes->assertJson(['success' => true]);

        $this->assertDatabaseHas('clinical_note_amendments', [
            'clinical_note_id' => $note->id,
            'amendment_text' => 'Post-treatment observation: Bleeding controlled, patient advised on soft diet.',
            'reason' => 'Late post-op clinical addendum',
        ]);
    }

    /**
     * Test 8: Odontogram permanent (11–48) and pediatric (51–85) condition recording and clearing.
     */
    public function test_odontogram_permanent_and_pediatric_condition_recording_and_clearing(): void
    {
        $this->actingAs($this->doctorA);
        $this->setTenantContext($this->tenantA, $this->branchA1, $this->doctorA, 'doctor');

        // 1. Record Permanent tooth 16 Caries on Occlusal surface
        $resPerm = $this->postJson("/app/clinical/encounters/{$this->visitA->id}/odontogram/conditions", [
            'tooth_numbers' => [16],
            'condition' => 'caries',
            'surfaces' => ['occlusal'],
            'notes' => 'Deep occlusal caries',
        ]);
        $resPerm->assertStatus(200);

        // 2. Record Pediatric tooth 54 Restored condition
        $resPed = $this->postJson("/app/clinical/encounters/{$this->visitA->id}/odontogram/conditions", [
            'tooth_numbers' => [54],
            'condition' => 'restored',
            'surfaces' => ['occlusal', 'mesial'],
            'notes' => 'Old composite restoration',
        ]);
        $resPed->assertStatus(200);

        $this->assertDatabaseHas('patient_tooth_records', [
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $this->patientA->id,
            'tooth_number' => 16,
            'condition' => 'caries',
            'is_active' => true,
        ]);

        $this->assertDatabaseHas('patient_tooth_records', [
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $this->patientA->id,
            'tooth_number' => 54,
            'condition' => 'restored',
            'is_active' => true,
        ]);

        // 3. Clear tooth 16
        $resClear = $this->postJson("/app/clinical/encounters/{$this->visitA->id}/odontogram/clear", [
            'tooth_numbers' => [16],
        ]);
        $resClear->assertStatus(200);

        $this->assertDatabaseMissing('patient_tooth_records', [
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $this->patientA->id,
            'tooth_number' => 16,
            'condition' => 'caries',
            'is_active' => true,
        ]);
    }

    /**
     * Test 9: Visit completion releases chair session, generates invoice, records follow-up, and protects against revert.
     */
    public function test_visit_completion_releases_chair_and_generates_invoice_and_creates_followup(): void
    {
        $this->actingAs($this->doctorA);
        $this->setTenantContext($this->tenantA, $this->branchA1, $this->doctorA, 'doctor');

        // Setup Queue Ticket and Dentist Chair Session
        $ticket = QueueTicket::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA->id,
            'dentist_user_id' => $this->doctorA->id,
            'visit_id' => $this->visitA->id,
            'queue_code' => 'DR100-20261109-001',
            'queue_date' => Carbon::today('Asia/Manila')->toDateString(),
            'queue_number' => 1,
            'checked_in_by_user_id' => $this->staffA->id,
            'check_in_time' => now(),
            'status' => 'current',
            'is_walk_in' => false,
            'called_at' => now(),
        ]);

        $chair = DentistChairSession::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'dentist_user_id' => $this->doctorA->id,
            'chair_number' => 1,
            'visit_id' => $this->visitA->id,
            'status' => 'occupied',
            'occupied_at' => now(),
        ]);

        // Add treatment ledger row with balance
        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->doctorA->id,
            'visit_id' => $this->visitA->id,
            'ledger_date' => Carbon::today('Asia/Manila')->toDateString(),
            'tooth_number' => '16',
            'finding' => 'Composite Filling',
            'fee' => 2000.00,
            'discount_amount' => 0.00,
            'paid_amount' => 500.00,
            'status' => 'in_progress',
            'tdy' => true,
            'sort_order' => 0,
            'is_deleted' => false,
        ]);

        $nextWeek = Carbon::today('Asia/Manila')->addDays(7)->toDateString();

        $completeRes = $this->postJson("/app/clinical/encounters/{$this->visitA->id}/complete", [
            'follow_up_decision' => 'scheduled',
            'follow_up_date' => $nextWeek,
            'follow_up_time' => '10:00',
            'follow_up_scheduling_type' => 'fixed_one_hour',
            'follow_up_notes' => 'Check filling margin and occlusion',
            'payment_amount' => 1500.00, // Pay remaining balance at checkout
            'payment_method' => 'cash',
        ]);

        $completeRes->assertStatus(200);
        $completeRes->assertJson(['success' => true]);

        // 1. Visit is completed
        $this->assertDatabaseHas('patient_visits', [
            'id' => $this->visitA->id,
            'status' => 'completed',
        ]);

        // 2. Chair is released
        $this->assertDatabaseHas('dentist_chair_sessions', [
            'id' => $chair->id,
            'status' => 'available',
            'visit_id' => null,
        ]);

        // 3. Invoice generated
        $this->assertDatabaseHas('invoices', [
            'tenant_id' => $this->tenantA->id,
            'visit_id' => $this->visitA->id,
            'patient_id' => $this->patientA->id,
        ]);

        // 4. Clinical Follow-Up created
        $this->assertDatabaseHas('clinical_follow_ups', [
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $this->patientA->id,
            'source_visit_id' => $this->visitA->id,
            'recommended_due_date' => $nextWeek,
        ]);

        // 5. Attempting to revert completed visit is strictly blocked
        $revertRes = $this->postJson("/app/queue/tickets/{$ticket->id}/revert", [
            'reason' => 'Attempt to revert completed visit',
        ]);
        $this->assertContains($revertRes->status(), [422, 403, 500]);
        $this->assertFalse($revertRes->json('success'));
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        CarbonImmutable::setTestNow();
        parent::tearDown();
    }
}

