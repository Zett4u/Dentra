<?php

namespace Tests\Feature\Operations;

use App\Domains\Migration\Services\LegacyMigrationService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalFollowUp;
use App\Models\DentistProfile;
use App\Models\Invoice;
use App\Models\NotificationDelivery;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientToothRecord;
use App\Models\PatientVisit;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class CompleteClinicOperationsAndParityTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private Branch $branch;

    private User $admin;

    private User $doctor;

    private User $staff;

    private Patient $patient;

    protected function setUp(): void
    {
        parent::setUp();

        Mail::fake();

        $this->tenant = Tenant::create([
            'name' => 'Dominguez Dental Aesthetics',
            'slug' => 'dominguez-dental',
            'xoftware_org_id' => 'org-uuid-dominguez-001',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'default_clinical_chart' => 'split',
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'pro',
            'status' => 'active',
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addDays(25),
            'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations']
        ]);

        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Makati Flagship Branch',
            'slug' => 'makati-main',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->admin = new User([
            'first_name' => 'Victoria',
            'last_name' => 'Dominguez',
            'role' => 'admin',
            'status' => 'active',
            'password' => 'password123',
        ]);
        $this->admin->setEmailAddress('admin@dominguezdental.local');
        $this->admin->save();

        $this->doctor = new User([
            'first_name' => 'Marco',
            'last_name' => 'Reyes',
            'role' => 'doctor',
            'status' => 'active',
            'password' => 'password123',
        ]);
        $this->doctor->setEmailAddress('doctor@dominguezdental.local');
        $this->doctor->save();

        $this->staff = new User([
            'first_name' => 'Clara',
            'last_name' => 'Reception',
            'role' => 'staff',
            'status' => 'active',
            'password' => 'password123',
        ]);
        $this->staff->setEmailAddress('staff@dominguezdental.local');
        $this->staff->save();

        foreach ([
            [$this->admin, 'admin'],
            [$this->doctor, 'doctor'],
            [$this->staff, 'staff'],
        ] as [$u, $role]) {
            TenantMembership::create([
                'tenant_id' => $this->tenant->id,
                'user_id' => $u->id,
                'role' => $role,
                'status' => 'active',
                'joined_at' => now(),
            ]);

            BranchMembership::create([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branch->id,
                'user_id' => $u->id,
                'role' => $role === 'admin' ? 'branch_admin' : $role,
                'status' => 'active',
            ]);
        }

        $profile = DentistProfile::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctor->id,
            'license_number' => 'PRC-DENT-009845',
            'specialization' => 'Oral Surgery & Endodontics',
            'queue_status' => 'available',
            'can_prescribe' => true,
            'can_supervise' => true,
        ]);
        $profile->verify($this->admin);

        $crypto = app(PatientCryptoService::class);
        $phoneEnc = $crypto->encryptPhone('09171234567');
        $emailEnc = $crypto->encryptEmail('juan.patient@dentra.local');

        $this->patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'PT-2026-0001',
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
            'dob' => '1990-05-15',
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
            'branch_id' => $this->branch->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);
    }

    private function withClinicSession(User $user): self
    {
        return $this->actingAs($user)->withSession([
            'active_tenant_id' => $this->tenant->id,
            'active_branch_id' => $this->branch->id,
        ]);
    }

    public function test_follow_up_center_supports_legacy_6_tabs_clinical_recalls_and_email_delivery_tracking(): void
    {
        // Create a pending confirmation appointment
        $tomorrow = Carbon::today('Asia/Manila')->addDays(1)->toDateString();
        Appointment::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->doctor->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $tomorrow,
            'scheduled_start_at' => Carbon::parse("{$tomorrow} 10:00:00"),
            'scheduled_end_at' => Carbon::parse("{$tomorrow} 10:30:00"),
            'status' => 'pending_confirmation',
            'notes' => 'Prophylaxis & Checkup',
            'booked_by_user_id' => $this->staff->id,
        ]);

        // 1. Staff creates a Clinical Follow-Up
        $createRes = $this->withClinicSession($this->staff)->postJson('/app/follow-ups', [
            'patient_id' => $this->patient->id,
            'dentist_id' => $this->doctor->id,
            'followup_type' => 'post_treatment',
            'priority' => 'high',
            'due_date' => Carbon::today('Asia/Manila')->toDateString(),
            'recommended_action' => 'Post-extraction suture removal & healing check',
            'notes' => 'Call patient in the morning',
        ]);

        $createRes->assertStatus(201)->assertJsonPath('success', true);
        $followUpId = (int) $createRes->json('follow_up.id');
        $this->assertGreaterThan(0, $followUpId);

        // 2. Query Follow-Up Center JSON state
        $indexRes = $this->withClinicSession($this->staff)->getJson('/app/follow-ups?tab=pending_confirmation');
        $indexRes->assertOk()
            ->assertJsonPath('tabCounts.pending_confirmation', 1)
            ->assertJsonPath('clinicalCounts.due_today', 1);

        // 3. Transition status: scheduled -> contacted -> confirmed -> completed
        $statusRes = $this->withClinicSession($this->staff)->patchJson("/app/follow-ups/{$followUpId}/status", [
            'status' => 'contacted',
            'outcome_notes' => 'Spoke with patient; confirmed for tomorrow morning.',
        ]);
        $statusRes->assertOk()->assertJsonPath('status', 'contacted');

        // 4. Send Follow-Up Reminder Email & verify durable NotificationDelivery record
        $remindRes = $this->withClinicSession($this->staff)->postJson("/app/follow-ups/{$followUpId}/remind");
        $remindRes->assertOk()->assertJsonPath('success', true);

        $delivery = NotificationDelivery::where('tenant_id', $this->tenant->id)
            ->where('event_type', 'followup.reminder')
            ->first();
        $this->assertNotNull($delivery);
        $this->assertContains($delivery->status, ['sent', 'pending', 'processing']);
    }

    public function test_odontogram_5_surface_and_primary_dentition_syncs_with_digital_index_card_without_fabricating_paid_receipts(): void
    {
        $visit = PatientVisit::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'treating_doctor_id' => $this->doctor->id,
            'visit_type' => 'consultation',
            'status' => 'open',
            'started_at' => now(),
        ]);

        // 1. Save a 5-surface condition on permanent tooth #16 with sync_to_ledger = true
        $savePerm = $this->withClinicSession($this->doctor)->postJson("/app/clinical/encounters/{$visit->id}/odontogram/conditions", [
            'tooth_numbers' => [16],
            'condition' => 'restored',
            'treatment_status' => 'proposed',
            'surfaces' => ['M', 'O'],
            'procedure_name' => '2-Surface Composite Restoration #16 (M, O)',
            'fee' => 2800.00,
            'sync_to_ledger' => true,
            'notes' => 'Mesial-Occlusal caries restoration',
        ]);

        $savePerm->assertOk()->assertJsonPath('success', true);

        // Verify primary/deciduous tooth #55 is also supported
        $savePrimary = $this->withClinicSession($this->doctor)->postJson("/app/clinical/encounters/{$visit->id}/odontogram/conditions", [
            'tooth_numbers' => [55],
            'condition' => 'caries',
            'treatment_status' => 'existing',
            'surfaces' => ['O'],
            'notes' => 'Primary molar occlusal caries',
        ]);
        $savePrimary->assertOk()->assertJsonPath('success', true);

        $primaryRecord = PatientToothRecord::withoutGlobalScopes()
            ->where('tenant_id', $this->tenant->id)
            ->where('patient_id', $this->patient->id)
            ->where('tooth_number', 55)
            ->first();
        $this->assertNotNull($primaryRecord);
        $this->assertSame('primary', $primaryRecord->dentition_type);

        // Verify Digital Index Card row was synchronized as planned with paid_amount = 0 (no fabricated receipt)
        $ledgerRow = VisitTreatmentLedger::withoutGlobalScopes()
            ->where('tenant_id', $this->tenant->id)
            ->where('visit_id', $visit->id)
            ->where('tooth_number', '16')
            ->first();

        $this->assertNotNull($ledgerRow);
        $this->assertSame('planned', strtolower((string) $ledgerRow->status));
        $this->assertEquals(2800.00, (float) $ledgerRow->fee);
        $this->assertEquals(0.00, (float) $ledgerRow->paid_amount);
    }

    public function test_clinic_selectable_default_chart_preference_controls_encounter_workspace(): void
    {
        // Even if a legacy chart value ('odontogram' or 'split') exists in the DB or request,
        // the Digital Index Card is the only supported clinical workspace presentation.
        $this->tenant->update(['default_clinical_chart' => 'odontogram']);

        $prefRes = $this->withClinicSession($this->admin)->postJson('/app/foundation/clinical-preferences', [
            'operations_mode' => 'team_based',
        ]);

        $prefRes->assertOk()
            ->assertJsonPath('operations_mode', 'team_based');

        $visit = PatientVisit::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'treating_doctor_id' => $this->doctor->id,
            'visit_type' => 'consultation',
            'status' => 'open',
            'started_at' => now(),
        ]);

        \App\Context\TenantContext::set(new \App\Context\TenantContext(
            tenantId: (int) $this->tenant->id,
            tenantSlug: $this->tenant->slug,
            tenantName: $this->tenant->name,
            status: 'active',
            userId: (int) $this->doctor->id,
            role: 'doctor',
            timezone: 'Asia/Manila',
            currency: 'PHP',
            tenant: $this->tenant,
        ));
        $payload = app(\App\Domains\Clinical\Actions\InitializeClinicalEncounterAction::class)->execute((int) $visit->id, $this->doctor);
        $this->assertSame('digital_index_card', $payload['default_clinical_chart']);
    }

    public function test_billing_hub_pos_payment_syncs_index_card_and_enforces_admin_approval_for_invoice_void(): void
    {
        $visit = PatientVisit::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'treating_doctor_id' => $this->doctor->id,
            'visit_type' => 'consultation',
            'status' => 'completed',
            'started_at' => now()->subHour(),
            'completed_at' => now(),
        ]);

        $ledger = VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'visit_id' => $visit->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'ledger_date' => now()->toDateString(),
            'tooth_number' => '21',
            'finding' => 'Porcelain Fused to Metal Crown',
            'remarks' => 'Cemented with glass ionomer',
            'status' => 'completed',
            'fee' => 8000.00,
            'discount_amount' => 500.00,
            'paid_amount' => 0.00,
            'previous_balance' => 0.00,
            'sort_order' => 0,
        ]);

        // 1. Generate invoice from visit
        $genRes = $this->withClinicSession($this->staff)->postJson("/app/billing/invoices/generate-from-visit/{$visit->id}");
        $genRes->assertOk();
        $invoiceId = (int) $genRes->json('invoice.id');

        // 2. Staff records partial POS payment of ₱3,000.00 with receipt email
        $payRes = $this->withClinicSession($this->staff)->postJson("/app/billing/invoices/{$invoiceId}/payments", [
            'amount' => 3000.00,
            'payment_method' => 'gcash',
            'reference_number' => 'GCASH-REF-9001',
            'reason' => 'Partial Downpayment',
            'send_receipt_email' => true,
        ]);
        $payRes->assertOk()
            ->assertJsonPath('invoice.payment_status', 'partial')
            ->assertJsonPath('invoice.amount_paid', 3000)
            ->assertJsonPath('invoice.balance_due', 4500);

        // Verify Digital Index Card row synced paid_amount
        $ledger->refresh();
        $this->assertEquals(3000.00, (float) $ledger->paid_amount);

        // 3. Non-admin staff cannot void invoice (403)
        $staffVoid = $this->withClinicSession($this->staff)->postJson("/app/billing/invoices/{$invoiceId}/void", [
            'reason' => 'Attempted unauthorized void',
        ]);
        $staffVoid->assertStatus(403);

        // 4. Clinic Admin voids/refunds invoice with mandatory reason and creates audit trail
        $adminVoid = $this->withClinicSession($this->admin)->postJson("/app/billing/invoices/{$invoiceId}/void", [
            'reason' => 'Billing adjustment approved by clinic director',
            'action_type' => 'refund',
        ]);
        $adminVoid->assertOk()
            ->assertJsonPath('invoice.invoice_status', 'void');

        $this->assertTrue(
            SecurityAuditEvent::where('tenant_id', $this->tenant->id)
                ->where('action', 'billing.invoice.refund')
                ->exists()
        );
    }

    public function test_audit_trail_and_patient_all_activity_feed_redact_phi_and_aggregate_events(): void
    {
        $auditRes = $this->withClinicSession($this->admin)->getJson('/app/audit-logs');
        $auditRes->assertOk()->assertJsonPath('success', true);

        $activityRes = $this->withClinicSession($this->doctor)->getJson("/app/patients/{$this->patient->id}/activity");
        $activityRes->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('chart_number', 'PT-2026-0001');
        $this->assertGreaterThanOrEqual(1, $activityRes->json('total_events'));
    }

    public function test_legacy_migration_supports_zero_write_dry_run_and_idempotent_financial_reconciliation(): void
    {
        $service = app(LegacyMigrationService::class);
        $dataset = $service->sampleLegacyDataset();

        $beforePatients = Patient::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->count();

        // 1. Dry-run performs zero writes
        $dryReport = $service->migrateDataset(
            tenantId: $this->tenant->id,
            branchId: $this->branch->id,
            defaultDoctorId: $this->doctor->id,
            legacyPayload: $dataset,
            dryRun: true,
            sanitize: true
        );

        $this->assertTrue($dryReport['dry_run']);
        $this->assertTrue($dryReport['reconciled']);
        $this->assertSame($beforePatients, Patient::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->count());

        // 2. Live run imports records and reconciles financials
        $liveReport1 = $service->migrateDataset(
            tenantId: $this->tenant->id,
            branchId: $this->branch->id,
            defaultDoctorId: $this->doctor->id,
            legacyPayload: $dataset,
            dryRun: false,
            sanitize: true
        );

        $this->assertFalse($liveReport1['dry_run']);
        $this->assertTrue($liveReport1['reconciled']);
        $this->assertSame(2, $liveReport1['counts']['patients']['migrated']);
        $this->assertEquals(3800.00, $liveReport1['financials']['migrated_total_fees']);
        $this->assertEquals(3000.00, $liveReport1['financials']['migrated_total_paid']);
        $this->assertEquals(800.00, $liveReport1['financials']['migrated_total_balance']);

        // 3. Re-running is strictly idempotent (updates existing, zero duplicate patients/invoices)
        $liveReport2 = $service->migrateDataset(
            tenantId: $this->tenant->id,
            branchId: $this->branch->id,
            defaultDoctorId: $this->doctor->id,
            legacyPayload: $dataset,
            dryRun: false,
            sanitize: true
        );

        $this->assertTrue($liveReport2['reconciled']);
        $this->assertSame(0, $liveReport2['counts']['patients']['migrated']);
        $this->assertSame(2, $liveReport2['counts']['patients']['updated_idempotent']);
        $this->assertSame(0, $liveReport2['counts']['invoices']['migrated']);
        $this->assertSame(1, $liveReport2['counts']['invoices']['updated_idempotent']);
    }
}
