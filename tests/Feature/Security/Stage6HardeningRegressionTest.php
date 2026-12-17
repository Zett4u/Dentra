<?php

namespace Tests\Feature\Security;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Services\CalendarChangePublisher;
use App\Domains\Billing\Actions\CreateInvoiceFromVisitAction;
use App\Domains\Billing\Actions\RecordPaymentTransactionAction;
use App\Domains\Migration\Services\LegacyMigrationService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicPackage;
use App\Models\DentistProfile;
use App\Models\Invoice;
use App\Models\LedgerEditLog;
use App\Models\NotificationDelivery;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientPackage;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use App\Models\WalkInIntake;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class Stage6HardeningRegressionTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenant;
    private Branch $branchA;
    private Branch $branchB;
    private User $owner;
    private User $doctorA;
    private User $doctorA2;
    private User $staffA;
    private User $staffB;
    private Patient $patientA;
    private Patient $patientB;
    private PatientCryptoService $crypto;

    protected function setUp(): void
    {
        parent::setUp();

        MockSubscriptionProvider::clearOverrides();
        $this->crypto = app(PatientCryptoService::class);

        $this->tenant = Tenant::create([
            'name' => 'Stage 6 Hardening Clinic',
            'slug' => 'stage6-hardening-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchA = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Branch Alpha',
            'slug' => 'branch-alpha-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Branch Beta',
            'slug' => 'branch-beta-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->owner = $this->createUserWithMemberships('org_owner', 'branch_admin', $this->branchA);
        $this->doctorA = $this->createUserWithMemberships('doctor', 'doctor', $this->branchA, verifiedDoctor: true);
        $this->doctorA2 = $this->createUserWithMemberships('doctor', 'doctor', $this->branchA, verifiedDoctor: true);
        $this->staffA = $this->createUserWithMemberships('staff', 'staff', $this->branchA);
        $this->staffB = $this->createUserWithMemberships('staff', 'staff', $this->branchB);

        $this->setContext($this->staffA, $this->branchA);
        $this->patientA = $this->createPatient('Alice', 'Alpha', 'alice.alpha@example.com', $this->branchA);
        $this->patientB = $this->createPatient('Bob', 'Beta', 'bob.beta@example.com', $this->branchB);
    }

    protected function tearDown(): void
    {
        MockSubscriptionProvider::clearOverrides();
        TenantContext::clear();
        BranchContext::clear();
        parent::tearDown();
    }

    private function createUserWithMemberships(
        string $tenantRole,
        string $branchRole,
        Branch $branch,
        bool $verifiedDoctor = false
    ): User {
        $user = User::create([
            'first_name' => ucfirst($tenantRole),
            'last_name' => 'User' . rand(100, 999),
            'email' => $tenantRole . '.' . uniqid() . '@stage6.test',
            'password' => bcrypt('password'),
            'role' => $tenantRole === 'org_owner' ? 'admin' : $tenantRole,
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $user->id,
            'role' => $tenantRole,
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $user->id,
            'role' => $branchRole,
            'status' => 'active',
        ]);

        if ($verifiedDoctor) {
            $profile = DentistProfile::create([
                'tenant_id' => $this->tenant->id,
                'user_id' => $user->id,
                'license_number' => 'PRC-S6-' . rand(10000, 99999),
                'specialization' => 'General Dentistry',
                'status' => 'active',
                'queue_status' => 'available',
            ]);
            $profile->verify($this->owner);
        }

        return $user;
    }

    private function createPatient(string $first, string $last, ?string $email, Branch $branch): Patient
    {
        $phoneEnc = $this->crypto->encryptPhone('+63917' . rand(1000000, 9999999));
        $emailEnc = $email !== null ? $this->crypto->encryptEmail($email) : ['ciphertext' => null, 'hmac' => null];

        $patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'primary_branch_id' => $branch->id,
            'chart_number' => 'CH-S6-' . uniqid(),
            'first_name' => $first,
            'last_name' => $last,
            'dob' => '1992-05-10',
            'gender' => 'female',
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenant->id,
            'patient_id' => $patient->id,
            'branch_id' => $branch->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);

        return $patient;
    }

    private function setContext(User $user, Branch $branch): void
    {
        $effectiveRole = $user->role === 'admin' ? 'org_owner' : (string) $user->role;

        TenantContext::set(new TenantContext(
            tenantId: (int) $this->tenant->id,
            tenantSlug: (string) $this->tenant->slug,
            tenantName: (string) $this->tenant->name,
            status: (string) $this->tenant->status,
            userId: (int) $user->id,
            role: $effectiveRole,
            timezone: 'Asia/Manila',
            currency: 'PHP',
            tenant: $this->tenant
        ));

        BranchContext::set(new BranchContext(
            branchId: (int) $branch->id,
            tenantId: (int) $this->tenant->id,
            branchName: (string) $branch->name,
            status: (string) $branch->status,
            userId: (int) $user->id,
            role: $effectiveRole === 'org_owner' ? 'branch_admin' : $effectiveRole,
            isOrgAdminBypass: false,
            branch: $branch
        ));

        $this->withSession([
            'active_tenant_id' => $this->tenant->id,
            'active_branch_id' => $branch->id,
        ]);
    }

    private function createOpenVisit(Patient $patient, Branch $branch, User $doctor): PatientVisit
    {
        return PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $branch->id,
            'patient_id' => $patient->id,
            'doctor_id' => $doctor->id,
            'treating_doctor_id' => $doctor->id,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => now(),
        ]);
    }

    public function test_sec_s6_02_clinic_starter_blocks_clinical_write_endpoints_with_403(): void
    {
        $this->setContext($this->doctorA, $this->branchA);
        $visit = $this->createOpenVisit($this->patientA, $this->branchA, $this->doctorA);

        MockSubscriptionProvider::setMockOverride(
            $this->tenant->id,
            new TenantEffectiveAccess(
                SubscriptionState::ACTIVE,
                'clinic-starter',
                ['patients' => true, 'appointments' => true]
            )
        );

        $this->actingAs($this->doctorA)
            ->postJson("/app/clinical/encounters/{$visit->id}/ledger", ['rows' => []])
            ->assertStatus(403)
            ->assertJsonPath('error', 'PLAN_UPGRADE_REQUIRED');

        $this->actingAs($this->doctorA)
            ->postJson("/app/clinical/encounters/{$visit->id}/notes", [
                'subjective' => 'Pain',
                'sign' => false,
            ])
            ->assertStatus(403)
            ->assertJsonPath('error', 'PLAN_UPGRADE_REQUIRED');

        $this->actingAs($this->doctorA)
            ->postJson("/app/clinical/encounters/{$visit->id}/odontogram/conditions", [
                'tooth_number' => 11,
                'condition' => 'caries',
            ])
            ->assertStatus(403)
            ->assertJsonPath('error', 'PLAN_UPGRADE_REQUIRED');

        Storage::fake('local');
        $this->actingAs($this->doctorA)
            ->postJson("/app/clinical/encounters/{$visit->id}/attachments", [
                'file' => UploadedFile::fake()->create('xray.pdf', 10, 'application/pdf'),
            ])
            ->assertStatus(403)
            ->assertJsonPath('error', 'PLAN_UPGRADE_REQUIRED');

        $this->actingAs($this->doctorA)
            ->postJson("/app/clinical/encounters/{$visit->id}/complete", [
                'clinical_summary' => 'Done',
                'follow_up_decision' => 'none',
            ])
            ->assertStatus(403)
            ->assertJsonPath('error', 'PLAN_UPGRADE_REQUIRED');

        $this->actingAs($this->doctorA)
            ->postJson("/app/clinical/encounters/{$visit->id}/receipt/send")
            ->assertStatus(403)
            ->assertJsonPath('error', 'PLAN_UPGRADE_REQUIRED');
    }

    public function test_sec_s6_04_visit_billing_summary_and_nullable_branch_package_payment_enforce_branch_isolation(): void
    {
        $this->setContext($this->doctorA, $this->branchA);
        $visitA = $this->createOpenVisit($this->patientA, $this->branchA, $this->doctorA);

        // Cross-branch staff B cannot read Branch A visit billing summary
        $this->setContext($this->staffB, $this->branchB);
        $this->actingAs($this->staffB)
            ->getJson("/app/clinical/encounters/{$visitA->id}/billing-summary")
            ->assertStatus(403);

        // Starter plan blocked on getVisitBillingSummary
        $this->setContext($this->staffA, $this->branchA);
        MockSubscriptionProvider::setMockOverride(
            $this->tenant->id,
            new TenantEffectiveAccess(
                SubscriptionState::ACTIVE,
                'clinic-starter',
                ['patients' => true, 'appointments' => true]
            )
        );
        $this->actingAs($this->staffA)
            ->getJson("/app/clinical/encounters/{$visitA->id}/billing-summary")
            ->assertStatus(403);

        MockSubscriptionProvider::clearOverrides();

        // Nullable-branch PatientPackage falls back to assertPatientBranchAccess
        $pkg = ClinicPackage::create([
            'tenant_id' => $this->tenant->id,
            'package_name' => 'Legacy Braces Null Branch',
            'payment_type' => 'Installment',
            'contract_amount' => 30000.00,
            'status' => 'ACTIVE',
            'created_by' => $this->staffA->id,
        ]);

        $enrollment = PatientPackage::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'package_id' => $pkg->id,
            'contract_amount' => 30000.00,
            'discount_percent' => 0.00,
            'discount_amount' => 0.00,
            'total_payable' => 30000.00,
            'amount_paid' => 0.00,
            'remaining_balance' => 30000.00,
            'status' => 'ACTIVE',
            'enrolled_at' => now(),
            'enrolled_by_user_id' => $this->staffA->id,
        ]);

        // Branch B staff cannot record payment against Patient A's null-branch package
        $this->setContext($this->staffB, $this->branchB);
        $this->actingAs($this->staffB)
            ->postJson("/app/patients/packages/{$enrollment->id}/payments", [
                'amount' => 5000.00,
                'payment_method' => 'cash',
                'remarks' => 'Cross branch attempt',
            ])
            ->assertStatus(403);

        // Branch A staff (assigned branch) succeeds
        $this->setContext($this->staffA, $this->branchA);
        $this->actingAs($this->staffA)
            ->postJson("/app/patients/packages/{$enrollment->id}/payments", [
                'amount' => 5000.00,
                'payment_method' => 'cash',
                'remarks' => 'Authorized Branch A installment',
            ])
            ->assertStatus(201);
    }

    public function test_api_01_and_sec_s6_05_followup_bulk_resend_guards_and_synthetic_debtor_branch_isolation(): void
    {
        Mail::fake();
        $this->setContext($this->staffA, $this->branchA);

        $tomorrow = CarbonImmutable::now('Asia/Manila')->addDay()->toDateString();
        Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'dentist_user_id' => $this->doctorA2->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $tomorrow,
            'scheduled_start_at' => "{$tomorrow} 10:00:00",
            'scheduled_end_at' => "{$tomorrow} 11:00:00",
            'status' => 'pending_confirmation',
            'purpose' => 'Checkup',
            'revision' => 1,
        ]);

        // Empty appointment_ids must short-circuit with sent=0 (never mass-email unselected rows)
        $emptyRes = $this->actingAs($this->staffA)->postJson('/app/follow-ups/bulk-resend', [
            'confirm_bulk' => true,
            'appointment_ids' => [],
        ]);
        $emptyRes->assertOk()
            ->assertJsonPath('sent', 0)
            ->assertJsonPath('processed', 0);

        // Synthetic negative IDs must also short-circuit with sent=0
        $synthRes = $this->actingAs($this->staffA)->postJson('/app/follow-ups/bulk-resend', [
            'confirm_bulk' => true,
            'appointment_ids' => [-42],
        ]);
        $synthRes->assertOk()
            ->assertJsonPath('sent', 0)
            ->assertJsonPath('processed', 0);

        // Doctor A cannot override dentist_id to resend Doctor A2's pending confirmation
        $this->setContext($this->doctorA, $this->branchA);
        $docRes = $this->actingAs($this->doctorA)->postJson('/app/follow-ups/bulk-resend', [
            'confirm_bulk' => true,
            'dentist_id' => $this->doctorA2->id,
        ]);
        $docRes->assertOk()
            ->assertJsonPath('batch.sent', 0);

        // Synthetic debtor belonging ONLY to Branch B must NOT leak into Branch A Follow-Up Center
        Invoice::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchB->id,
            'patient_id' => $this->patientB->id,
            'invoice_number' => 'INV-BRANCH-B-ONLY',
            'invoice_status' => 'finalized',
            'payment_status' => 'unpaid',
            'subtotal' => 4500.00,
            'discount_amount' => 0.00,
            'total_amount' => 4500.00,
            'amount_paid' => 0.00,
            'balance_due' => 4500.00,
            'created_by_user_id' => $this->staffB->id,
            'issued_at' => now(),
        ]);

        $this->setContext($this->staffA, $this->branchA);
        $fupRes = $this->actingAs($this->staffA)->getJson('/app/follow-ups?tab=with_balance');
        $fupRes->assertOk();
        $patientIds = collect($fupRes->json('appointmentFollowUps'))->pluck('patient_id')->all();
        $this->assertNotContains($this->patientB->id, $patientIds);
    }

    public function test_sec_s6_06_audit_trail_patient_activity_redacts_clinical_phi_for_non_clinicians(): void
    {
        $this->setContext($this->doctorA, $this->branchA);
        $visit = $this->createOpenVisit($this->patientA, $this->branchA, $this->doctorA);
        $visit->update(['clinical_summary' => 'Sensitive Pulpitis Diagnosis #16']);

        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'visit_id' => $visit->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->doctorA->id,
            'ledger_date' => now()->toDateString(),
            'tooth_number' => '16',
            'finding' => 'Secret Root Canal Pathology',
            'fee' => 8000.00,
            'discount_amount' => 0.00,
            'paid_amount' => 0.00,
            'status' => 'in_progress',
            'is_deleted' => false,
        ]);

        LedgerEditLog::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'visit_id' => $visit->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->doctorA->id,
            'field_changed' => 'procedure_added',
            'new_value' => json_encode(['finding' => 'Secret Root Canal Pathology', 'tooth_number' => '16', 'fee' => 8000]),
            'edit_reason' => 'Confidential diagnosis note',
            'edited_by_user_id' => $this->doctorA->id,
        ]);

        // Non-clinician staff must NOT see raw clinical findings/diagnosis PHI
        $this->setContext($this->staffA, $this->branchA);
        $staffRes = $this->actingAs($this->staffA)->getJson("/app/patients/{$this->patientA->id}/activity");
        $staffRes->assertOk();
        $staffPayload = json_encode($staffRes->json('activity'));
        $this->assertStringNotContainsString('Secret Root Canal Pathology', $staffPayload);
        $this->assertStringNotContainsString('Sensitive Pulpitis Diagnosis', $staffPayload);

        // Verified clinician sees full clinical activity details
        $this->setContext($this->doctorA, $this->branchA);
        $docRes = $this->actingAs($this->doctorA)->getJson("/app/patients/{$this->patientA->id}/activity");
        $docRes->assertOk();
        $docPayload = json_encode($docRes->json('activity'));
        $this->assertStringContainsString('Secret Root Canal Pathology', $docPayload);
    }

    public function test_be_03_clinical_workspace_send_receipt_tracks_notification_delivery_and_masks_email(): void
    {
        Mail::fake();
        $this->setContext($this->doctorA, $this->branchA);
        $visit = $this->createOpenVisit($this->patientA, $this->branchA, $this->doctorA);

        $res = $this->actingAs($this->doctorA)->postJson("/app/clinical/encounters/{$visit->id}/receipt/send");
        $res->assertOk()
            ->assertJsonPath('success', true);

        // Raw email address must NOT be echoed in JSON response
        $this->assertStringNotContainsString('alice.alpha@example.com', (string) $res->json('message'));
        $this->assertNotEmpty($res->json('delivery_id'));

        $this->assertDatabaseHas('notification_deliveries', [
            'id' => $res->json('delivery_id'),
            'tenant_id' => $this->tenant->id,
            'resource_id' => $visit->id,
        ]);

        $this->assertDatabaseHas('security_audit_events', [
            'tenant_id' => $this->tenant->id,
            'action' => 'clinical_receipt.dispatched',
            'resource_id' => $visit->id,
        ]);

        // Patient without email fails cleanly with 422
        $noEmailPatient = $this->createPatient('NoMail', 'Patient', null, $this->branchA);
        $noEmailVisit = $this->createOpenVisit($noEmailPatient, $this->branchA, $this->doctorA);

        $this->actingAs($this->doctorA)
            ->postJson("/app/clinical/encounters/{$noEmailVisit->id}/receipt/send")
            ->assertStatus(422);
    }

    public function test_db_01_ledger_save_blocks_deleting_completed_row_without_reason_and_preserves_row_ids(): void
    {
        $this->setContext($this->doctorA, $this->branchA);
        $visit = $this->createOpenVisit($this->patientA, $this->branchA, $this->doctorA);

        $initialSave = $this->actingAs($this->doctorA)->postJson("/app/clinical/encounters/{$visit->id}/ledger", [
            'rows' => [
                [
                    'ledger_date' => now()->toDateString(),
                    'tooth_number' => '11',
                    'finding' => 'Oral Prophylaxis',
                    'fee' => 1500.00,
                    'discount_amount' => 0.00,
                    'paid_amount' => 0.00,
                    'status' => 'completed',
                    'tdy' => true,
                ],
                [
                    'ledger_date' => now()->toDateString(),
                    'tooth_number' => '21',
                    'finding' => 'Composite Filling',
                    'fee' => 2000.00,
                    'discount_amount' => 0.00,
                    'paid_amount' => 0.00,
                    'status' => 'in_progress',
                    'tdy' => true,
                ],
            ],
        ]);
        $initialSave->assertOk();
        $row1Id = $initialSave->json('rows.0.id');
        $row2Id = $initialSave->json('rows.1.id');

        // Re-saving unchanged rows must keep exact IDs (zero ID churn)
        $repeatSave = $this->actingAs($this->doctorA)->postJson("/app/clinical/encounters/{$visit->id}/ledger", [
            'rows' => [
                [
                    'id' => $row1Id,
                    'ledger_date' => now()->toDateString(),
                    'tooth_number' => '11',
                    'finding' => 'Oral Prophylaxis',
                    'fee' => 1500.00,
                    'discount_amount' => 0.00,
                    'paid_amount' => 0.00,
                    'status' => 'completed',
                    'tdy' => true,
                ],
                [
                    'id' => $row2Id,
                    'ledger_date' => now()->toDateString(),
                    'tooth_number' => '21',
                    'finding' => 'Composite Filling',
                    'fee' => 2000.00,
                    'discount_amount' => 0.00,
                    'paid_amount' => 0.00,
                    'status' => 'in_progress',
                    'tdy' => true,
                ],
            ],
        ]);
        $repeatSave->assertOk();
        $this->assertSame($row1Id, $repeatSave->json('rows.0.id'));
        $this->assertSame($row2Id, $repeatSave->json('rows.1.id'));

        // Omitting/deleting the completed row without edit_reason must fail with 422 COMPLETED_ROW_LOCKED
        $deleteWithoutReason = $this->actingAs($this->doctorA)->postJson("/app/clinical/encounters/{$visit->id}/ledger", [
            'rows' => [
                [
                    'id' => $row2Id,
                    'ledger_date' => now()->toDateString(),
                    'tooth_number' => '21',
                    'finding' => 'Composite Filling',
                    'fee' => 2000.00,
                    'discount_amount' => 0.00,
                    'paid_amount' => 0.00,
                    'status' => 'in_progress',
                    'tdy' => true,
                ],
            ],
        ]);
        $deleteWithoutReason->assertStatus(422);
        $this->assertStringContainsString('COMPLETED_ROW_LOCKED', (string) $deleteWithoutReason->json('message'));
    }

    public function test_db_02_and_db_10_double_void_rejected_with_422_and_regenerate_never_unvoids(): void
    {
        $this->setContext($this->owner, $this->branchA);
        $visit = $this->createOpenVisit($this->patientA, $this->branchA, $this->doctorA);

        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'visit_id' => $visit->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->doctorA->id,
            'ledger_date' => now()->toDateString(),
            'tooth_number' => '14',
            'finding' => 'Scaling',
            'fee' => 1800.00,
            'discount_amount' => 0.00,
            'paid_amount' => 0.00,
            'status' => 'completed',
            'is_deleted' => false,
        ]);

        /** @var CreateInvoiceFromVisitAction $creator */
        $creator = app(CreateInvoiceFromVisitAction::class);
        $invoice1 = $creator->execute($visit, $this->owner);

        // First void succeeds
        $this->actingAs($this->owner)
            ->postJson("/app/billing/invoices/{$invoice1->id}/void", ['reason' => 'Billing correction'])
            ->assertOk();

        // Double-void rejected with 422
        $this->actingAs($this->owner)
            ->postJson("/app/billing/invoices/{$invoice1->id}/void", ['reason' => 'Duplicate void attempt'])
            ->assertStatus(422);

        // Re-generating invoice from visit creates a NEW invoice without un-voiding $invoice1
        $this->setContext($this->owner, $this->branchA);
        $invoice2 = $creator->execute($visit, $this->owner);
        $this->assertNotSame($invoice1->id, $invoice2->id);
        $this->assertSame('void', $invoice1->fresh()->invoice_status);
        $this->assertSame('finalized', $invoice2->invoice_status);
    }

    public function test_db_03_mark_elapsed_no_show_dry_run_idempotency_and_blocking_records(): void
    {
        $this->setContext($this->staffA, $this->branchA);
        $yesterday = CarbonImmutable::now('Asia/Manila')->subDay()->toDateString();

        $eligibleAppt = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'dentist_user_id' => $this->doctorA->id,
            'scheduling_type' => 'open_time',
            'appointment_day' => $yesterday,
            'status' => 'confirmed',
            'purpose' => 'Eligible Open Time',
            'revision' => 1,
        ]);

        // Blocked by interrupted visit
        $apptWithInterruptedVisit = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'dentist_user_id' => $this->doctorA->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $yesterday,
            'scheduled_start_at' => "{$yesterday} 09:00:00",
            'scheduled_end_at' => "{$yesterday} 10:00:00",
            'status' => 'confirmed',
            'purpose' => 'Interrupted Visit',
            'revision' => 1,
        ]);
        PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->doctorA->id,
            'treating_doctor_id' => $this->doctorA->id,
            'appointment_id' => $apptWithInterruptedVisit->id,
            'status' => 'interrupted',
            'visit_type' => 'consultation',
            'started_at' => now()->subDay(),
        ]);

        // Blocked by pending queue ticket
        $apptWithPendingTicket = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'dentist_user_id' => $this->doctorA->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $yesterday,
            'scheduled_start_at' => "{$yesterday} 11:00:00",
            'scheduled_end_at' => "{$yesterday} 12:00:00",
            'status' => 'confirmed',
            'purpose' => 'Pending Queue Ticket',
            'revision' => 1,
        ]);
        QueueTicket::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'appointment_id' => $apptWithPendingTicket->id,
            'doctor_id' => $this->doctorA->id,
            'queue_date' => $yesterday,
            'queue_number' => 1,
            'queue_code' => 'A001',
            'status' => 'pending',
            'queue_type' => 'fixed_one_hour',
            'checked_in_by_user_id' => $this->staffA->id,
            'check_in_time' => now()->subDay(),
        ]);

        // Blocked by walk_in_intakes
        $pWalkIn = $this->createPatient('WalkIn', 'Patient', 'walkin@stage6.test', $this->branchA);
        $apptWithWalkIn = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $pWalkIn->id,
            'dentist_user_id' => $this->doctorA->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $yesterday,
            'scheduled_start_at' => "{$yesterday} 13:00:00",
            'scheduled_end_at' => "{$yesterday} 14:00:00",
            'status' => 'confirmed',
            'purpose' => 'WalkIn Arrival',
            'revision' => 1,
        ]);
        WalkInIntake::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $pWalkIn->id,
            'appointment_id' => $apptWithWalkIn->id,
            'arrival_day' => $yesterday,
            'arrived_at' => now()->subDay(),
            'intake_status' => 'queued',
            'source' => 'reception_walk_in',
            'recorded_by_user_id' => $this->staffA->id,
        ]);

        // Dry run must not mutate any status
        $this->artisan('appointments:mark-elapsed-no-show', [
            '--tenant' => $this->tenant->id,
            '--dry-run' => true,
        ])->assertExitCode(0);
        $this->assertSame('confirmed', $eligibleAppt->fresh()->status);

        // Live run transitions ONLY eligible appointment & publishes outbox event
        $this->artisan('appointments:mark-elapsed-no-show', [
            '--tenant' => $this->tenant->id,
        ])->assertExitCode(0);

        $this->assertSame('no_show', $eligibleAppt->fresh()->status);
        $this->assertSame('confirmed', $apptWithInterruptedVisit->fresh()->status);
        $this->assertSame('confirmed', $apptWithPendingTicket->fresh()->status);
        $this->assertSame('confirmed', $apptWithWalkIn->fresh()->status);

        $this->assertDatabaseCount('appointment_status_histories', 1);
        $this->assertDatabaseHas('calendar_change_events', [
            'tenant_id' => $this->tenant->id,
            'change_type' => CalendarChangePublisher::NO_SHOW,
            'appointment_id' => $eligibleAppt->id,
        ]);

        // Re-running is strictly idempotent (zero duplicate history rows)
        $this->artisan('appointments:mark-elapsed-no-show', [
            '--tenant' => $this->tenant->id,
        ])->assertExitCode(0);
        $this->assertDatabaseCount('appointment_status_histories', 1);
    }

    public function test_db_07_payment_idempotency_wildcard_non_collision_and_pos_ledger_edit_log(): void
    {
        $this->setContext($this->staffA, $this->branchA);
        $visit = $this->createOpenVisit($this->patientA, $this->branchA, $this->doctorA);

        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'visit_id' => $visit->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->doctorA->id,
            'ledger_date' => now()->toDateString(),
            'tooth_number' => '12',
            'finding' => 'Cleaning',
            'fee' => 2000.00,
            'discount_amount' => 0.00,
            'paid_amount' => 0.00,
            'status' => 'completed',
            'is_deleted' => false,
        ]);

        $invoice = app(CreateInvoiceFromVisitAction::class)->execute($visit, $this->staffA);
        /** @var RecordPaymentTransactionAction $payAction */
        $payAction = app(RecordPaymentTransactionAction::class);

        $payAction->execute($invoice, $this->staffA, [
            'amount' => 500.00,
            'payment_method' => 'cash',
            'idempotency_key' => 'pay_abc_1',
        ]);

        // Wildcard characters % and _ must NOT falsely collide with 'pay_abc_1'
        $second = $payAction->execute($invoice->fresh(), $this->staffA, [
            'amount' => 400.00,
            'payment_method' => 'gcash',
            'idempotency_key' => 'pay_%_1',
        ]);
        $this->assertTrue($second['success']);

        // Exact repeat of 'pay_%_1' IS rejected
        $this->expectException(\DomainException::class);
        try {
            $payAction->execute($invoice->fresh(), $this->staffA, [
                'amount' => 100.00,
                'payment_method' => 'cash',
                'idempotency_key' => 'pay_%_1',
            ]);
        } finally {
            $this->assertDatabaseHas('ledger_edit_logs', [
                'tenant_id' => $this->tenant->id,
                'visit_id' => $visit->id,
                'field_changed' => 'paid_amount',
            ]);
        }
    }

    public function test_s6_p2_11_ex_06_preflight_emits_legacy_partial_status_fully_paid_tx_anomaly(): void
    {
        $sqlPath = storage_path('framework/testing/stage6_ex06_' . uniqid() . '.sql');
        @mkdir(dirname($sqlPath), 0777, true);
        file_put_contents($sqlPath, <<<'SQL'
INSERT INTO `users` (`id`, `full_name`, `first_name`, `last_name`, `email`, `role`, `is_walk_in`, `account_enabled`, `created_at`, `birthday`, `gender`, `phone`) VALUES
(201, 'Maria Santos', 'Maria', 'Santos', 'maria.ex06@example.com', 'patient', 0, 1, '2026-01-10 08:00:00', '1990-01-01', 'F', '09171234567');
INSERT INTO `invoices` (`invoice_id`, `invoice_number`, `patient_id`, `doctor_id`, `visit_id`, `appointment_id`, `queue_id`, `invoice_status`, `payment_status`, `subtotal`, `total`, `created_by_user_id`, `finalized_at`, `voided_at`) VALUES
(302, 'INV-EX06-302', 201, NULL, NULL, NULL, NULL, 'ready', 'partial', 1000.00, 1000.00, NULL, '2026-01-10 10:00:00', NULL);
INSERT INTO `payment_transactions` (`transaction_id`, `invoice_id`, `action`, `amount`, `previous_payment_status`, `new_payment_status`, `recorded_by_user_id`, `reason`, `recorded_at`) VALUES
(501, 302, 'payment', 1000.00, 'unpaid', 'partial', NULL, 'Full payment on partial invoice', '2026-01-10 10:05:00');
SQL);

        try {
            /** @var LegacyMigrationService $service */
            $service = app(LegacyMigrationService::class);
            $report = $service->migrateFromSqlDump(
                tenantId: $this->tenant->id,
                branchId: $this->branchA->id,
                defaultDoctorId: $this->doctorA->id,
                sqlPath: $sqlPath,
                dryRun: true
            );

            $codes = collect($report['anomalies'] ?? [])->pluck('code')->all();
            $this->assertContains('LEGACY_PARTIAL_STATUS_FULLY_PAID_TX', $codes);
        } finally {
            @unlink($sqlPath);
        }
    }
}
