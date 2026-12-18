<?php

namespace Tests\Feature\Notification;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Services\AppointmentTokenService;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Jobs\SendAppointmentConfirmationEmailJob;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalFollowUp;
use App\Models\DentistProfile;
use App\Models\Invoice;
use App\Models\NotificationDelivery;
use App\Models\Patient;
use App\Models\PatientAvailabilityInvitation;
use App\Models\PatientDoctorAssignment;
use App\Models\PatientPackage;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class Slice6FollowUpCenterParityTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenantA;
    private Branch $branchA1;
    private Branch $branchA2;
    private Tenant $tenantB;
    private Branch $branchB;
    private User $adminA;
    private User $staffA1;
    private User $doctorA1;
    private User $doctorA2;
    private User $adminB;

    protected function setUp(): void
    {
        parent::setUp();

        Mail::fake();
        Bus::fake([SendAppointmentConfirmationEmailJob::class]);
        MockSubscriptionProvider::clearOverrides();

        $this->tenantA = Tenant::create([
            'name' => 'Clinic A FollowUp Parity',
            'slug' => 'clinic-a-fup-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchA1 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Main Branch A1',
            'slug' => 'branch-a1-' . uniqid(),
            'status' => 'active',
            'is_main' => true,
        ]);

        $this->branchA2 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Satellite Branch A2',
            'slug' => 'branch-a2-' . uniqid(),
            'status' => 'active',
            'is_main' => false,
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenantA->id,
            'plan_code' => 'clinic-pro',
            'status' => 'active',
            'effective_from' => now()->subDays(10),
            'expires_at' => now()->addDays(300),
            'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations']
        ]);

        $this->adminA = $this->createUser('Admin', 'One', 'adminA@fup.test', 'admin');
        $this->staffA1 = $this->createUser('Staff', 'One', 'staffA1@fup.test', 'staff');
        $this->doctorA1 = $this->createUser('Doctor', 'One', 'doctorA1@fup.test', 'doctor');
        $this->doctorA2 = $this->createUser('Doctor', 'Two', 'doctorA2@fup.test', 'doctor');

        $this->attachMembership($this->tenantA, $this->branchA1, $this->adminA, 'admin', 'branch_admin');
        $this->attachMembership($this->tenantA, $this->branchA1, $this->staffA1, 'staff', 'staff');
        $this->attachMembership($this->tenantA, $this->branchA1, $this->doctorA1, 'doctor', 'doctor');
        $this->attachMembership($this->tenantA, $this->branchA2, $this->doctorA2, 'doctor', 'doctor');

        DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->doctorA1->id,
            'license_number' => 'PRC-FUP-01',
            'specialization' => 'General Dentistry',
            'status' => 'active',
            'chair_count' => 1,
        ])->verify($this->adminA);

        DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->doctorA2->id,
            'license_number' => 'PRC-FUP-02',
            'specialization' => 'Orthodontics',
            'status' => 'active',
            'chair_count' => 1,
        ])->verify($this->adminA);

        // Tenant B (Expired Read-Only Clinic)
        $this->tenantB = Tenant::create([
            'name' => 'Expired Clinic B',
            'slug' => 'clinic-b-fup-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Main Branch B',
            'slug' => 'branch-b-' . uniqid(),
            'status' => 'active',
            'is_main' => true,
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenantB->id,
            'plan_code' => 'clinic-pro',
            'status' => 'expired',
            'effective_from' => now()->subDays(90),
            'expires_at' => now()->subDays(5),
            'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations']
        ]);

        $this->adminB = $this->createUser('Admin', 'Expired', 'adminB@fup.test', 'admin');
        $this->attachMembership($this->tenantB, $this->branchB, $this->adminB, 'admin', 'branch_admin');

        MockSubscriptionProvider::setMockOverride(
            $this->tenantB->id,
            new TenantEffectiveAccess(
                SubscriptionState::EXPIRED,
                'clinic-pro',
                ['patients', 'appointments', 'queue', 'clinical_records', 'billing_core', 'billing_packages'],
                now()->subDays(5)
            )
        );
    }

    /**
     * Test DEF-S6-01 remediation:
     * 1. Active membership role is enforced rather than global $user->role.
     * 2. Branch scoping isolates appointments, clinical follow-ups, and NotificationDelivery records between Branch A1 and Branch A2.
     * 3. Doctor auto-scoping restricts views and accessible patient dropdown to assigned/treated patients.
     */
    public function test_def_s6_01_membership_role_and_branch_isolation_enforced(): void
    {
        $this->setContext($this->tenantA, $this->branchA1, $this->staffA1);

        $patientA1 = $this->createPatient($this->tenantA->id, 'Maria', 'Clara', 'maria.clara@fup.test');
        $patientA2 = $this->createPatient($this->tenantA->id, 'Crisostomo', 'Ibarra', 'ibarra@fup.test');

        PatientDoctorAssignment::create([
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $patientA1->id,
            'doctor_id' => $this->doctorA1->id,
            'assigned_by_user_id' => $this->staffA1->id,
            'is_active' => true,
            'assigned_at' => now(),
        ]);

        $tomorrow = Carbon::now('Asia/Manila')->addDay()->toDateString();

        $apptA1 = Appointment::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $patientA1->id,
            'dentist_user_id' => $this->doctorA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $tomorrow,
            'scheduled_start_at' => "{$tomorrow} 10:00:00",
            'scheduled_end_at' => "{$tomorrow} 11:00:00",
            'status' => 'pending_confirmation',
            'created_by_user_id' => $this->staffA1->id,
        ]);

        $apptA2 = Appointment::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA2->id,
            'patient_id' => $patientA2->id,
            'dentist_user_id' => $this->doctorA2->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $tomorrow,
            'scheduled_start_at' => "{$tomorrow} 14:00:00",
            'scheduled_end_at' => "{$tomorrow} 15:00:00",
            'status' => 'pending_confirmation',
            'created_by_user_id' => $this->adminA->id,
        ]);

        $deliveryA1 = NotificationDelivery::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $patientA1->id,
            'channel' => 'email',
            'event_type' => 'appointment.confirmation',
            'recipient_reference' => 'maria.clara@fup.test',
            'subject_summary' => 'Branch A1 Confirmation',
            'resource_type' => 'appointment',
            'resource_id' => $apptA1->id,
            'idempotency_key' => 'deliv-a1-' . uniqid(),
            'status' => 'sent',
            'delivery_outcome' => 'delivered',
        ]);

        $deliveryA2 = NotificationDelivery::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA2->id,
            'patient_id' => $patientA2->id,
            'channel' => 'email',
            'event_type' => 'appointment.confirmation',
            'recipient_reference' => 'ibarra@fup.test',
            'subject_summary' => 'Branch A2 Confirmation',
            'resource_type' => 'appointment',
            'resource_id' => $apptA2->id,
            'idempotency_key' => 'deliv-a2-' . uniqid(),
            'status' => 'sent',
            'delivery_outcome' => 'delivered',
        ]);

        // 1. Staff in Branch A1 only sees Branch A1 appointments and Branch A1 email deliveries
        $resA1 = $this->actingAs($this->staffA1)->getJson('/app/follow-ups?tab=all');
        $resA1->assertStatus(200);
        $apptIds = collect($resA1->json('appointmentFollowUps'))->pluck('id')->all();
        $this->assertContains($apptA1->id, $apptIds);
        $this->assertNotContains($apptA2->id, $apptIds);

        $deliveryIds = collect($resA1->json('emailDeliveries'))->pluck('id')->all();
        $this->assertContains($deliveryA1->id, $deliveryIds);
        $this->assertNotContains($deliveryA2->id, $deliveryIds);

        // 2. Staff in Branch A1 cannot retry Branch A2's email delivery (returns 404)
        $retryCrossBranch = $this->actingAs($this->staffA1)
            ->postJson("/app/follow-ups/email-deliveries/{$deliveryA2->id}/retry");
        $retryCrossBranch->assertStatus(404);

        // 3. Doctor A1 in Branch A1 only sees assigned patientA1 in accessible patients list, not unassigned patientA2
        $this->setContext($this->tenantA, $this->branchA1, $this->doctorA1);
        $docRes = $this->actingAs($this->doctorA1)->getJson('/app/follow-ups?tab=all');
        $docRes->assertStatus(200);
        $this->assertEquals($this->doctorA1->id, $docRes->json('dentistFilter'));
        $accessiblePatientIds = collect($docRes->json('patients'))->pluck('id')->all();
        $this->assertContains($patientA1->id, $accessiblePatientIds);
        $this->assertNotContains($patientA2->id, $accessiblePatientIds);

        // 4. User whose global $user->role is 'staff' in another org but has 'doctor' membership in Tenant A
        // is treated as 'doctor' by FollowUpCenterController
        $multiTenantDoc = $this->createUser('Multi', 'Doc', 'multidoc@fup.test', 'staff');
        $this->attachMembership($this->tenantA, $this->branchA1, $multiTenantDoc, 'doctor', 'doctor');
        $this->setContext($this->tenantA, $this->branchA1, $multiTenantDoc, 'doctor');

        $multiRes = $this->actingAs($multiTenantDoc)->getJson('/app/follow-ups');
        $multiRes->assertStatus(200);
        // Auto-scoped to multiTenantDoc's own ID because effective membership role is 'doctor'
        $this->assertEquals($multiTenantDoc->id, $multiRes->json('dentistFilter'));
    }

    /**
     * Test all 6 legacy tabs, clinical recall filters, follow-up lifecycle, and bulk resend parity.
     */
    public function test_legacy_6_tabs_clinical_followups_and_bulk_resend_parity(): void
    {
        $this->setContext($this->tenantA, $this->branchA1, $this->staffA1);

        $today = Carbon::now('Asia/Manila')->toDateString();
        $tomorrow = Carbon::now('Asia/Manila')->addDay()->toDateString();
        $yesterday = Carbon::now('Asia/Manila')->subDay()->toDateString();

        $pPending1 = $this->createPatient($this->tenantA->id, 'Pending', 'One', 'pending1@fup.test');
        $pPending2 = $this->createPatient($this->tenantA->id, 'Pending', 'Two', 'pending2@fup.test');
        $pNoEmail = $this->createPatient($this->tenantA->id, 'NoEmail', 'Patient', null);
        $pConfirmed = $this->createPatient($this->tenantA->id, 'Confirmed', 'WithBalance', 'confirmed@fup.test');
        $pMissed = $this->createPatient($this->tenantA->id, 'Missed', 'Reschedule', 'missed@fup.test');

        $apptPending1 = Appointment::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $pPending1->id,
            'dentist_user_id' => $this->doctorA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $tomorrow,
            'scheduled_start_at' => "{$tomorrow} 09:00:00",
            'scheduled_end_at' => "{$tomorrow} 10:00:00",
            'status' => 'pending_confirmation',
            'created_by_user_id' => $this->staffA1->id,
        ]);

        $apptPending2 = Appointment::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $pPending2->id,
            'dentist_user_id' => $this->doctorA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $tomorrow,
            'scheduled_start_at' => "{$tomorrow} 11:00:00",
            'scheduled_end_at' => "{$tomorrow} 12:00:00",
            'status' => 'pending_confirmation',
            'created_by_user_id' => $this->staffA1->id,
        ]);

        $apptNoEmail = Appointment::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $pNoEmail->id,
            'dentist_user_id' => $this->doctorA1->id,
            'scheduling_type' => 'open_time',
            'appointment_day' => $tomorrow,
            'status' => 'pending_confirmation',
            'created_by_user_id' => $this->staffA1->id,
        ]);

        $apptConfirmed = Appointment::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $pConfirmed->id,
            'dentist_user_id' => $this->doctorA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $tomorrow,
            'scheduled_start_at' => "{$tomorrow} 13:00:00",
            'scheduled_end_at' => "{$tomorrow} 14:00:00",
            'status' => 'confirmed',
            'created_by_user_id' => $this->staffA1->id,
        ]);

        // Give pConfirmed an unpaid finalized invoice so 'with_balance' tab matches
        Invoice::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $pConfirmed->id,
            'invoice_number' => 'INV-FUP-001',
            'invoice_status' => 'finalized',
            'payment_status' => 'unpaid',
            'subtotal' => 3500.00,
            'discount_amount' => 0.00,
            'total_amount' => 3500.00,
            'amount_paid' => 0.00,
            'balance_due' => 3500.00,
            'created_by_user_id' => $this->staffA1->id,
            'issued_at' => now(),
        ]);

        $apptMissed = Appointment::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $pMissed->id,
            'dentist_user_id' => $this->doctorA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $yesterday,
            'scheduled_start_at' => "{$yesterday} 15:00:00",
            'scheduled_end_at' => "{$yesterday} 16:00:00",
            'status' => 'no_show',
            'created_by_user_id' => $this->staffA1->id,
        ]);

        // Create a submitted patient availability invitation so ready_to_schedule tab matches
        PatientAvailabilityInvitation::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $pMissed->id,
            'token_hash' => hash('sha256', 'test-token-' . uniqid()),
            'expires_at' => now()->addDays(7),
            'status' => PatientAvailabilityInvitation::STATUS_SUBMITTED,
            'today_morning' => true,
            'submitted_at' => now(),
        ]);

        // Verify 6 legacy tab counts
        $indexRes = $this->actingAs($this->staffA1)->getJson('/app/follow-ups?tab=all');
        $indexRes->assertStatus(200);
        $this->assertEquals(5, $indexRes->json('tabCounts.all'));
        $this->assertEquals(3, $indexRes->json('tabCounts.pending_confirmation'));
        $this->assertEquals(1, $indexRes->json('tabCounts.confirmed'));
        $this->assertEquals(1, $indexRes->json('tabCounts.inactive'));
        $this->assertEquals(1, $indexRes->json('tabCounts.with_balance'));
        $this->assertEquals(1, $indexRes->json('tabCounts.ready_to_schedule'));

        // BE-T2 (GAP-03): Verify date_filter ('upcoming' vs 'past_due') and invoice_balance breakdown
        $upcomingRes = $this->actingAs($this->staffA1)->getJson('/app/follow-ups?tab=all&date_filter=upcoming');
        $upcomingRes->assertStatus(200)->assertJsonPath('filters.date_filter', 'upcoming');
        $this->assertCount(4, $upcomingRes->json('appointmentFollowUps'));

        $pastDueRes = $this->actingAs($this->staffA1)->getJson('/app/follow-ups?tab=all&date_filter=past_due');
        $pastDueRes->assertStatus(200);
        $this->assertCount(1, $pastDueRes->json('appointmentFollowUps'));
        $this->assertEquals($apptMissed->id, $pastDueRes->json('appointmentFollowUps.0.id'));

        $withBalRes = $this->actingAs($this->staffA1)->getJson('/app/follow-ups?tab=with_balance');
        $withBalRes->assertStatus(200);
        $this->assertEquals(3500.00, (float) $withBalRes->json('appointmentFollowUps.0.invoice_balance'));
        $this->assertEquals(0.00, (float) $withBalRes->json('appointmentFollowUps.0.package_balance'));

        // BE-T2 (GAP-03): Appointment-less debtor with unpaid invoice appears in with_balance tab
        $pDebtorNoAppt = $this->createPatient($this->tenantA->id, 'Debtor', 'NoAppt', 'debtor.noappt@fup.test');
        Invoice::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $pDebtorNoAppt->id,
            'invoice_number' => 'INV-FUP-NOAPPT',
            'invoice_status' => 'finalized',
            'payment_status' => 'unpaid',
            'subtotal' => 2000.00,
            'discount_amount' => 0.00,
            'total_amount' => 2000.00,
            'amount_paid' => 0.00,
            'balance_due' => 2000.00,
            'created_by_user_id' => $this->staffA1->id,
            'issued_at' => now(),
        ]);

        $withBalWithSyntheticRes = $this->actingAs($this->staffA1)->getJson('/app/follow-ups?tab=with_balance');
        $withBalWithSyntheticRes->assertStatus(200);
        $this->assertEquals(2, $withBalWithSyntheticRes->json('tabCounts.with_balance'));
        $debtorPatientIdsInTab = collect($withBalWithSyntheticRes->json('appointmentFollowUps'))->pluck('patient_id')->all();
        $this->assertContains($pDebtorNoAppt->id, $debtorPatientIdsInTab);

        // Verify Bulk Resend requires confirm_bulk flag
        $missingFlagRes = $this->actingAs($this->staffA1)->postJson('/app/follow-ups/bulk-resend', []);
        $missingFlagRes->assertStatus(422);

        // Execute Bulk Resend Pending Confirmations
        $bulkRes = $this->actingAs($this->staffA1)->postJson('/app/follow-ups/bulk-resend', [
            'confirm_bulk' => true,
        ]);
        $bulkRes->assertStatus(200);
        $this->assertEquals(3, $bulkRes->json('batch.processed'));
        $this->assertEquals(2, $bulkRes->json('batch.sent')); // 2 with email sent
        $this->assertEquals(1, $bulkRes->json('batch.skipped')); // 1 without email skipped

        Bus::assertDispatchedTimes(SendAppointmentConfirmationEmailJob::class, 2);

        // Immediate second bulk resend must skip the 2 recently sent appointments due to 60s cooldown
        $secondBulkRes = $this->actingAs($this->staffA1)->postJson('/app/follow-ups/bulk-resend', [
            'confirm_bulk' => true,
        ]);
        $secondBulkRes->assertStatus(200);
        $this->assertEquals(0, $secondBulkRes->json('batch.sent'));
        $this->assertEquals(3, $secondBulkRes->json('batch.skipped'));

        // Verify audit log for bulk resend
        $this->assertDatabaseHas('security_audit_events', [
            'tenant_id' => $this->tenantA->id,
            'actor_id' => $this->staffA1->id,
            'action' => 'followup.bulk_resend_confirmations',
        ]);

        // Create a Clinical Follow-Up / Recall item
        $storeCfRes = $this->actingAs($this->staffA1)->postJson('/app/follow-ups', [
            'patient_id' => $pConfirmed->id,
            'followup_type' => 'post_treatment',
            'recommended_due_date' => $today,
            'interval_label' => '1 week',
            'responsible_user_id' => $this->doctorA1->id,
            'notes' => 'Post-extraction suture removal check',
        ]);
        $storeCfRes->assertStatus(201);
        $cfId = (int) $storeCfRes->json('follow_up.id');

        // Send clinical follow-up reminder
        $remindRes = $this->actingAs($this->staffA1)->postJson("/app/follow-ups/{$cfId}/remind");
        $remindRes->assertStatus(200);
        $this->assertDatabaseHas('clinical_follow_ups', [
            'id' => $cfId,
            'reminder_count' => 1,
            'status' => ClinicalFollowUp::STATUS_AWAITING_RESPONSE,
        ]);

        // Cancel without reason fails with 422
        $badCancelRes = $this->actingAs($this->staffA1)->patchJson("/app/follow-ups/{$cfId}/status", [
            'status' => 'cancelled',
        ]);
        $badCancelRes->assertStatus(422);

        // Complete clinical follow-up
        $completeCfRes = $this->actingAs($this->staffA1)->patchJson("/app/follow-ups/{$cfId}/status", [
            'status' => 'completed',
            'outcome_notes' => 'Patient came in and sutures were removed cleanly.',
        ]);
        $completeCfRes->assertStatus(200);
        $this->assertDatabaseHas('clinical_follow_ups', [
            'id' => $cfId,
            'status' => 'completed',
        ]);
    }

    /**
     * Test Expired Subscription Read-Only Mode blocks all Follow-Up Center mutations.
     */
    public function test_expired_subscription_blocks_all_followup_mutations(): void
    {
        $this->setContext($this->tenantB, $this->branchB, $this->adminB);

        $patientB = $this->createPatient($this->tenantB->id, 'Read', 'Only', 'readonly@fup.test');
        $cfB = ClinicalFollowUp::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'patient_id' => $patientB->id,
            'responsible_user_id' => $this->adminB->id,
            'created_by_user_id' => $this->adminB->id,
            'followup_type' => 'recall',
            'recommended_due_date' => now()->toDateString(),
            'status' => 'scheduled',
        ]);

        // Historical read succeeds with isReadOnly = true
        $readRes = $this->actingAs($this->adminB)->getJson('/app/follow-ups');
        $readRes->assertStatus(200);
        $this->assertTrue((bool) $readRes->json('isReadOnly'));

        // Mutations all return 403 SUBSCRIPTION_EXPIRED_READ_ONLY
        $this->actingAs($this->adminB)->postJson('/app/follow-ups', [
            'patient_id' => $patientB->id,
            'followup_type' => 'recall',
            'recommended_due_date' => now()->addDays(7)->toDateString(),
        ])->assertStatus(403);

        $this->actingAs($this->adminB)->patchJson("/app/follow-ups/{$cfB->id}/status", [
            'status' => 'completed',
        ])->assertStatus(403);

        $this->actingAs($this->adminB)->postJson("/app/follow-ups/{$cfB->id}/remind")
            ->assertStatus(403);

        $this->actingAs($this->adminB)->postJson('/app/follow-ups/bulk-resend', [
            'confirm_bulk' => true,
        ])->assertStatus(403);

        $this->actingAs($this->adminB)->postJson('/app/follow-ups/invite-patient', [
            'patient_id' => $patientB->id,
        ])->assertStatus(403);

        $this->actingAs($this->adminB)->postJson('/app/follow-ups/payment-remind', [
            'patient_id' => $patientB->id,
        ])->assertStatus(403);

        $this->actingAs($this->adminB)->postJson('/app/follow-ups/bulk-remind', [
            'confirm_bulk' => true,
        ])->assertStatus(403);

        $this->actingAs($this->adminB)->postJson('/app/follow-ups/bulk-invite', [
            'confirm_bulk' => true,
        ])->assertStatus(403);

        $this->actingAs($this->adminB)->postJson('/app/follow-ups/bulk-payment-reminders', [
            'confirm_bulk' => true,
        ])->assertStatus(403);

        $this->assertEquals('scheduled', $cfB->fresh()->status);
    }

    /**
     * Test Doctor treating a patient via substitute-dentist QueueTicket handoff or PatientVisit
     * can select that patient in Follow-Up Center while unrelated clinic patients stay isolated.
     */
    public function test_handoff_doctor_with_visit_or_queue_ticket_can_access_treated_patient_for_followup(): void
    {
        $handoffPatient = $this->createPatient($this->tenantA->id, 'Handoff', 'Patient', 'handoff@fup.test');
        $unrelatedPatient = $this->createPatient($this->tenantA->id, 'Unrelated', 'OtherDoc', 'unrelated@fup.test');

        $appt = Appointment::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $handoffPatient->id,
            'dentist_user_id' => $this->doctorA2->id,
            'scheduling_type' => 'open_time',
            'appointment_day' => Carbon::now('Asia/Manila')->toDateString(),
            'status' => 'checked_in',
            'created_by_user_id' => $this->staffA1->id,
        ]);

        QueueTicket::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'dentist_user_id' => $this->doctorA1->id,
            'scheduled_dentist_user_id' => $this->doctorA2->id,
            'patient_id' => $handoffPatient->id,
            'appointment_id' => $appt->id,
            'queue_date' => Carbon::now('Asia/Manila')->toDateString(),
            'queue_number' => 91,
            'queue_code' => 'DR-091',
            'status' => 'done',
            'queue_type' => 'open_time',
            'checked_in_by_user_id' => $this->staffA1->id,
            'check_in_time' => now(),
        ]);

        PatientVisit::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $handoffPatient->id,
            'doctor_id' => $this->doctorA1->id,
            'treating_doctor_id' => $this->doctorA1->id,
            'appointment_id' => $appt->id,
            'status' => 'completed',
            'started_at' => now()->subMinutes(20),
            'completed_at' => now(),
        ]);

        $this->setContext($this->tenantA, $this->branchA1, $this->doctorA1);
        $docRes = $this->actingAs($this->doctorA1)->getJson('/app/follow-ups?tab=all');
        $docRes->assertStatus(200);

        $accessibleIds = collect($docRes->json('patients'))->pluck('id')->all();
        $this->assertContains($handoffPatient->id, $accessibleIds);
        $this->assertNotContains($unrelatedPatient->id, $accessibleIds);
    }

    /**
     * Test Patient Availability Invitation Lifecycle & Public Portal submission.
     */
    public function test_patient_availability_invitation_lifecycle_and_public_portal(): void
    {
        $this->setContext($this->tenantA, $this->branchA1, $this->staffA1);

        $patient = $this->createPatient($this->tenantA->id, 'Clara', 'Availability', 'clara.avail@fup.test');

        // 1. Staff dispatches availability invite
        $inviteRes = $this->actingAs($this->staffA1)->postJson('/app/follow-ups/invite-patient', [
            'patient_id' => $patient->id,
        ]);
        $inviteRes->assertStatus(200);
        $inviteRes->assertJsonPath('success', true);
        $invitationId = $inviteRes->json('invitation_id');
        $url = $inviteRes->json('url');
        $this->assertNotEmpty($url);

        // Extract raw token from URL
        $parts = explode('/portal/availability/', $url);
        $rawToken = end($parts);

        // Verify record in database with SHA-256 hash
        $this->assertDatabaseHas('patient_availability_invitations', [
            'id' => $invitationId,
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $patient->id,
            'token_hash' => hash('sha256', $rawToken),
            'status' => 'pending',
        ]);

        // Verify queued notification delivery
        $this->assertDatabaseHas('notification_deliveries', [
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $patient->id,
            'event_type' => 'appointment.availability_invitation',
        ]);

        // 2. Public Portal Inspection
        // Invalid token returns 404
        $invalidRes = $this->getJson('/portal/availability/non-existent-token-12345');
        $invalidRes->assertStatus(404);

        // Valid token returns 200 with clinic info and patient first name (zero PHI leak)
        $validRes = $this->getJson("/portal/availability/{$rawToken}");
        $validRes->assertStatus(200);
        $this->assertEquals('Clara', $validRes->json('invitation.patientFirstName'));
        $this->assertFalse((bool) $validRes->json('invitation.isSubmitted'));

        // 3. Public Form Submission
        $submitRes = $this->postJson("/portal/availability/{$rawToken}", [
            'today_morning' => true,
            'today_afternoon' => false,
            'today_evening' => true,
            'preferred_dates' => [
                ['date' => '2026-11-25', 'time_of_day' => 'morning'],
            ],
            'patient_notes' => 'Preferred doctor is Dr. One.',
        ]);
        $submitRes->assertStatus(200);
        $submitRes->assertJsonPath('success', true);

        // Verify updated database state
        $invitation = PatientAvailabilityInvitation::find($invitationId);
        $this->assertEquals('submitted', $invitation->status);
        $this->assertTrue((bool) $invitation->today_morning);
        $this->assertFalse((bool) $invitation->today_afternoon);
        $this->assertTrue((bool) $invitation->today_evening);
        $this->assertEquals('Preferred doctor is Dr. One.', $invitation->patient_notes);
        $this->assertNotNull($invitation->submitted_at);

        // 4. Staff fetches availability request details
        $getRes = $this->actingAs($this->staffA1)->getJson("/app/follow-ups/availability/{$patient->id}");
        $getRes->assertStatus(200);
        $this->assertEquals('submitted', $getRes->json('invitation.status'));
        $this->assertTrue((bool) $getRes->json('invitation.today_morning'));

        // 5. Staff cancels availability request
        $cancelRes = $this->actingAs($this->staffA1)->postJson("/app/follow-ups/availability/{$invitationId}/cancel");
        $cancelRes->assertStatus(200);
        $this->assertEquals('cancelled', $invitation->fresh()->status);
        $this->assertNotNull($invitation->fresh()->revoked_at);

        // Cancelled token returns 410 on public portal
        $revokedRes = $this->getJson("/portal/availability/{$rawToken}");
        $revokedRes->assertStatus(410);
        $this->assertEquals('TOKEN_REVOKED', $revokedRes->json('error'));
    }

    /**
     * Test ready_to_schedule tab queries real availability and excludes patients who have upcoming appointments.
     */
    public function test_ready_to_schedule_tab_queries_real_availability_and_excludes_scheduled(): void
    {
        $this->setContext($this->tenantA, $this->branchA1, $this->staffA1);

        $patient = $this->createPatient($this->tenantA->id, 'Simoun', 'Ready', 'simoun.ready@fup.test');

        // Create a submitted availability invitation
        $invitation = PatientAvailabilityInvitation::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $patient->id,
            'token_hash' => hash('sha256', 'simoun-token-' . uniqid()),
            'expires_at' => now()->addDays(7),
            'status' => PatientAvailabilityInvitation::STATUS_SUBMITTED,
            'today_morning' => true,
            'today_afternoon' => true,
            'submitted_at' => now(),
            'patient_notes' => 'Available all day Friday.',
        ]);

        // Patient appears in ready_to_schedule tab
        $res = $this->actingAs($this->staffA1)->getJson('/app/follow-ups?tab=ready_to_schedule');
        $res->assertStatus(200);
        $rows = collect($res->json('appointmentFollowUps'));
        $matched = $rows->firstWhere('patient_id', $patient->id);
        $this->assertNotNull($matched);
        $this->assertTrue((bool) $matched['ready_to_schedule']);
        $this->assertEquals('submitted', $matched['availability_status']);
        $this->assertEquals($invitation->id, $matched['availability_invitation_id']);

        // Now book a confirmed upcoming appointment for tomorrow
        $tomorrow = Carbon::now('Asia/Manila')->addDay()->toDateString();
        Appointment::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $patient->id,
            'dentist_user_id' => $this->doctorA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $tomorrow,
            'scheduled_start_at' => "{$tomorrow} 10:00:00",
            'scheduled_end_at' => "{$tomorrow} 11:00:00",
            'status' => 'confirmed',
            'created_by_user_id' => $this->staffA1->id,
        ]);

        // Patient is now excluded from ready_to_schedule because they have an active upcoming appointment
        $resAfter = $this->actingAs($this->staffA1)->getJson('/app/follow-ups?tab=ready_to_schedule');
        $resAfter->assertStatus(200);
        $rowsAfter = collect($resAfter->json('appointmentFollowUps'));
        $matchedAfter = $rowsAfter->firstWhere('patient_id', $patient->id);
        $this->assertNull($matchedAfter);
    }

    /**
     * Test single payment reminder dispatch and daily deduplication.
     */
    public function test_send_payment_reminder_and_daily_deduplication(): void
    {
        $this->setContext($this->tenantA, $this->branchA1, $this->staffA1);

        $patient = $this->createPatient($this->tenantA->id, 'Debtor', 'Reminder', 'debtor.remind@fup.test');

        // Patient with no balance returns 422
        $noBalRes = $this->actingAs($this->staffA1)->postJson('/app/follow-ups/payment-remind', [
            'patient_id' => $patient->id,
        ]);
        $noBalRes->assertStatus(422);
        $this->assertEquals('NO_OUTSTANDING_BALANCE', $noBalRes->json('error'));

        // Create finalized unpaid invoice
        Invoice::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $patient->id,
            'invoice_number' => 'INV-REMIND-01',
            'invoice_status' => 'finalized',
            'payment_status' => 'unpaid',
            'subtotal' => 4500.00,
            'discount_amount' => 0.00,
            'total_amount' => 4500.00,
            'amount_paid' => 0.00,
            'balance_due' => 4500.00,
            'created_by_user_id' => $this->staffA1->id,
            'issued_at' => now(),
        ]);

        // Send payment reminder
        $remindRes = $this->actingAs($this->staffA1)->postJson('/app/follow-ups/payment-remind', [
            'patient_id' => $patient->id,
        ]);
        $remindRes->assertStatus(200);
        $remindRes->assertJsonPath('success', true);
        $deliveryId = $remindRes->json('delivery_id');

        $this->assertDatabaseHas('notification_deliveries', [
            'id' => $deliveryId,
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $patient->id,
            'event_type' => 'billing.payment_reminder',
        ]);

        // Second payment reminder on the same day is deduplicated (returns same delivery)
        $secondRes = $this->actingAs($this->staffA1)->postJson('/app/follow-ups/payment-remind', [
            'patient_id' => $patient->id,
        ]);
        $secondRes->assertStatus(200);
        $this->assertEquals($deliveryId, $secondRes->json('delivery_id'));

        $this->assertEquals(
            1,
            NotificationDelivery::where('patient_id', $patient->id)->where('event_type', 'billing.payment_reminder')->count()
        );
    }

    /**
     * Test multi-mode bulk operations: bulk-remind, bulk-invite, and bulk-payment-reminders.
     */
    public function test_multi_tab_bulk_operations(): void
    {
        $this->setContext($this->tenantA, $this->branchA1, $this->staffA1);

        $tomorrow = Carbon::now('Asia/Manila')->addDay()->toDateString();

        // 1. Bulk Confirmed Appointment Reminders
        $pConfirmed1 = $this->createPatient($this->tenantA->id, 'Bulk', 'Conf1', 'bulk.conf1@fup.test');
        $pConfirmed2 = $this->createPatient($this->tenantA->id, 'Bulk', 'Conf2', 'bulk.conf2@fup.test');

        $appt1 = Appointment::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $pConfirmed1->id,
            'dentist_user_id' => $this->doctorA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $tomorrow,
            'scheduled_start_at' => "{$tomorrow} 09:00:00",
            'scheduled_end_at' => "{$tomorrow} 10:00:00",
            'status' => 'confirmed',
            'created_by_user_id' => $this->staffA1->id,
        ]);

        $appt2 = Appointment::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $pConfirmed2->id,
            'dentist_user_id' => $this->doctorA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $tomorrow,
            'scheduled_start_at' => "{$tomorrow} 11:00:00",
            'scheduled_end_at' => "{$tomorrow} 12:00:00",
            'status' => 'confirmed',
            'created_by_user_id' => $this->staffA1->id,
        ]);

        $bulkRemindRes = $this->actingAs($this->staffA1)->postJson('/app/follow-ups/bulk-remind', [
            'confirm_bulk' => true,
            'appointment_ids' => [$appt1->id, $appt2->id],
        ]);
        $bulkRemindRes->assertStatus(200);
        $this->assertEquals(2, $bulkRemindRes->json('batch.sent'));

        // Cooldown skips immediate retry
        $secondBulkRemind = $this->actingAs($this->staffA1)->postJson('/app/follow-ups/bulk-remind', [
            'confirm_bulk' => true,
            'appointment_ids' => [$appt1->id, $appt2->id],
        ]);
        $secondBulkRemind->assertStatus(200);
        $this->assertEquals(2, $secondBulkRemind->json('batch.skipped'));

        // 2. Bulk Availability Invites
        $pInactive = $this->createPatient($this->tenantA->id, 'Bulk', 'Inactive', 'bulk.inactive@fup.test');

        $bulkInviteRes = $this->actingAs($this->staffA1)->postJson('/app/follow-ups/bulk-invite', [
            'confirm_bulk' => true,
            'patient_ids' => [$pInactive->id],
        ]);
        $bulkInviteRes->assertStatus(200);
        $this->assertEquals(1, $bulkInviteRes->json('batch.sent'));

        // 3. Bulk Payment Reminders
        $pDebtor = $this->createPatient($this->tenantA->id, 'Bulk', 'Debtor', 'bulk.debtor@fup.test');
        Invoice::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $pDebtor->id,
            'invoice_number' => 'INV-BULK-PAY-01',
            'invoice_status' => 'finalized',
            'payment_status' => 'unpaid',
            'subtotal' => 2500.00,
            'discount_amount' => 0.00,
            'total_amount' => 2500.00,
            'amount_paid' => 0.00,
            'balance_due' => 2500.00,
            'created_by_user_id' => $this->staffA1->id,
            'issued_at' => now(),
        ]);

        $bulkPayRes = $this->actingAs($this->staffA1)->postJson('/app/follow-ups/bulk-payment-reminders', [
            'confirm_bulk' => true,
            'patient_ids' => [$pDebtor->id],
        ]);
        $bulkPayRes->assertStatus(200);
        $this->assertEquals(1, $bulkPayRes->json('batch.sent'));
    }

    /**
     * Test Doctor Practitioner Scoping on availability and payment reminders (SEC-S6-05).
     */
    public function test_doctor_practitioner_scoping_on_availability_and_payment_reminders(): void
    {
        // Doctor A1 (branch A1) vs Doctor A2 (branch A2)
        $otherPatient = $this->createPatient($this->tenantA->id, 'Other', 'BranchDoc', 'other.patient@fup.test');
        $this->attachPatientBranch($otherPatient, $this->tenantA->id, $this->branchA2->id);

        $this->setContext($this->tenantA, $this->branchA1, $this->doctorA1);

        // Doctor A1 cannot invite Doctor A2's branch patient (returns 403)
        $inviteRes = $this->actingAs($this->doctorA1)->postJson('/app/follow-ups/invite-patient', [
            'patient_id' => $otherPatient->id,
        ]);
        $inviteRes->assertStatus(403);

        // Doctor A1 cannot send payment reminder to unassigned other branch patient
        $payRes = $this->actingAs($this->doctorA1)->postJson('/app/follow-ups/payment-remind', [
            'patient_id' => $otherPatient->id,
        ]);
        $payRes->assertStatus(403);
    }

    /**
     * Test same-branch cross-doctor isolation (DEF-FUP-03), same-minute resend idempotency (DEF-FUP-04),
     * and debtor availability in ready_to_schedule tab (DEF-FUP-08).
     */
    public function test_same_branch_doctor_isolation_and_resend_idempotency_and_debtor_availability(): void
    {
        $this->setContext($this->tenantA, $this->branchA1, $this->staffA1);

        // 1. DEF-FUP-03: Same-branch cross-doctor call
        $sameBranchDoc2Patient = $this->createPatient($this->tenantA->id, 'SameBranch', 'Doc2Patient', 'doc2.patient@fup.test');
        $this->attachPatientBranch($sameBranchDoc2Patient, $this->tenantA->id, $this->branchA1->id);

        // Assign only to Doctor A2 via PatientDoctorAssignment
        \App\Models\PatientDoctorAssignment::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $sameBranchDoc2Patient->id,
            'doctor_id' => $this->doctorA2->id,
            'is_active' => true,
            'assigned_at' => now(),
        ]);

        $this->setContext($this->tenantA, $this->branchA1, $this->doctorA1);

        // Doctor A1 calls invite-patient on Doctor A2's same-branch patient -> returns 403 (not 500 SQL error)
        $doc1InviteRes = $this->actingAs($this->doctorA1)->postJson('/app/follow-ups/invite-patient', [
            'patient_id' => $sameBranchDoc2Patient->id,
        ]);
        $doc1InviteRes->assertStatus(403);

        // Doctor A1 calls payment-remind on Doctor A2's same-branch patient -> returns 403 (not 500 SQL error)
        $doc1PayRes = $this->actingAs($this->doctorA1)->postJson('/app/follow-ups/payment-remind', [
            'patient_id' => $sameBranchDoc2Patient->id,
        ]);
        $doc1PayRes->assertStatus(403);

        // 2. DEF-FUP-04: Same-minute resend idempotency in TransactionalEmailService
        $this->setContext($this->tenantA, $this->branchA1, $this->staffA1);
        $emailService = app(\App\Domains\Notification\Services\TransactionalEmailService::class);
        $delivery1 = $emailService->dispatchAvailabilityInvitationEmail(
            $sameBranchDoc2Patient,
            'https://dentra.local/portal/availability/test-token-1',
            $this->staffA1->id,
            $this->branchA1->id
        );
        $this->assertNotNull($delivery1->id);

        // Immediate resend in the same minute returns the existing delivery or creates safely without SQL 23000 error
        $delivery2 = $emailService->dispatchAvailabilityInvitationEmail(
            $sameBranchDoc2Patient,
            'https://dentra.local/portal/availability/test-token-2',
            $this->staffA1->id,
            $this->branchA1->id
        );
        $this->assertEquals($delivery1->id, $delivery2->id);

        // 3. DEF-FUP-08: Debtor patient with submitted availability appears in ready_to_schedule tab
        $debtorAvailPatient = $this->createPatient($this->tenantA->id, 'Debtor', 'WithAvailability', 'debtor.avail@fup.test');
        $this->attachPatientBranch($debtorAvailPatient, $this->tenantA->id, $this->branchA1->id);

        // Outstanding balance
        Invoice::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $debtorAvailPatient->id,
            'invoice_number' => 'INV-DEBTOR-AVAIL-01',
            'invoice_status' => 'finalized',
            'payment_status' => 'unpaid',
            'subtotal' => 1500.00,
            'discount_amount' => 0.00,
            'total_amount' => 1500.00,
            'amount_paid' => 0.00,
            'balance_due' => 1500.00,
            'created_by_user_id' => $this->staffA1->id,
            'issued_at' => now(),
        ]);

        // Submitted availability invitation
        PatientAvailabilityInvitation::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $debtorAvailPatient->id,
            'token_hash' => hash('sha256', 'debtor-avail-token-12345'),
            'status' => PatientAvailabilityInvitation::STATUS_SUBMITTED,
            'expires_at' => now()->addDays(7),
            'submitted_at' => now(),
            'today_morning' => true,
            'preferred_dates' => ['2026-11-25 morning'],
            'patient_notes' => 'Prefer morning slots',
            'invited_by_user_id' => $this->staffA1->id,
        ]);

        $this->setContext($this->tenantA, $this->branchA1, $this->staffA1);
        $readyRes = $this->actingAs($this->staffA1)->getJson('/app/follow-ups?tab=ready_to_schedule');
        $readyRes->assertStatus(200);

        $matchingRows = collect($readyRes->json('appointmentFollowUps'))->where('patient_id', $debtorAvailPatient->id);
        $this->assertNotEmpty($matchingRows, 'Debtor with submitted availability must appear in ready_to_schedule tab');
        $row = $matchingRows->first();
        $this->assertTrue((bool) $row['ready_to_schedule']);
        $this->assertTrue((bool) $row['today_morning']);
        $this->assertEquals(1500.00, (float) $row['outstanding_balance']);

        // 4. DEF-FUP-07: Bulk payment reminders correctly resolves negative debtor row IDs and positive appointment IDs
        $bulkPayRes = $this->actingAs($this->staffA1)->postJson('/app/follow-ups/bulk-payment-reminders', [
            'confirm_bulk' => true,
            'appointment_ids' => [-$debtorAvailPatient->id],
        ]);
        $bulkPayRes->assertStatus(200);
        $this->assertEquals(1, $bulkPayRes->json('batch.sent'));
    }

    public function test_followup_tabs_isolate_email_status_and_reflect_real_patient_deliveries(): void
    {
        Queue::fake();
        $this->setContext($this->tenantA, $this->branchA1, $this->staffA1);

        $tomorrow = Carbon::now('Asia/Manila')->addDay()->toDateString();

        // Patient with pending appointment (sent confirmation) AND outstanding invoice AND inactive history
        $patient = $this->createPatient($this->tenantA->id, 'Test', 'CrossTab', 'cross.tab@fup.test');
        $this->attachPatientBranch($patient, $this->tenantA->id, $this->branchA1->id);

        $pendingAppt = Appointment::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $patient->id,
            'dentist_user_id' => $this->doctorA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $tomorrow,
            'scheduled_start_at' => "{$tomorrow} 09:00:00",
            'scheduled_end_at' => "{$tomorrow} 10:00:00",
            'status' => 'pending_confirmation',
            'created_by_user_id' => $this->staffA1->id,
        ]);

        NotificationDelivery::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $patient->id,
            'channel' => 'email',
            'event_type' => 'appointment.confirmation_requested',
            'recipient_reference' => 'cr***@fup.test',
            'subject_summary' => 'Please confirm appointment',
            'resource_type' => 'appointment',
            'resource_id' => $pendingAppt->id,
            'triggered_by_user_id' => $this->staffA1->id,
            'idempotency_key' => 'test-crosstab-conf-' . uniqid(),
            'status' => 'sent',
        ]);

        Invoice::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $patient->id,
            'invoice_number' => 'INV-CROSSTAB-01',
            'invoice_status' => 'finalized',
            'payment_status' => 'unpaid',
            'subtotal' => 2500.00,
            'discount_amount' => 0.00,
            'total_amount' => 2500.00,
            'amount_paid' => 0.00,
            'balance_due' => 2500.00,
            'created_by_user_id' => $this->staffA1->id,
            'issued_at' => now(),
        ]);

        // Debtor-only patient (synthetic row id < 0)
        $debtorOnly = $this->createPatient($this->tenantA->id, 'Debtor', 'Synthetic', 'debtor.synth@fup.test');
        $this->attachPatientBranch($debtorOnly, $this->tenantA->id, $this->branchA1->id);
        Invoice::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $debtorOnly->id,
            'invoice_number' => 'INV-DEBTOR-SYNTH-01',
            'invoice_status' => 'finalized',
            'payment_status' => 'unpaid',
            'subtotal' => 900.00,
            'discount_amount' => 0.00,
            'total_amount' => 900.00,
            'amount_paid' => 0.00,
            'balance_due' => 900.00,
            'created_by_user_id' => $this->staffA1->id,
            'issued_at' => now(),
        ]);

        // Inactive patient with a sent past appointment
        $inactivePatient = $this->createPatient($this->tenantA->id, 'Inactive', 'CleanStatus', 'inactive.clean@fup.test');
        $this->attachPatientBranch($inactivePatient, $this->tenantA->id, $this->branchA1->id);
        $pastDay = Carbon::now('Asia/Manila')->subDays(10)->toDateString();
        $noShowAppt = Appointment::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $inactivePatient->id,
            'dentist_user_id' => $this->doctorA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $pastDay,
            'scheduled_start_at' => "{$pastDay} 10:00:00",
            'scheduled_end_at' => "{$pastDay} 11:00:00",
            'status' => 'no_show',
            'created_by_user_id' => $this->staffA1->id,
        ]);
        NotificationDelivery::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $inactivePatient->id,
            'channel' => 'email',
            'event_type' => 'appointment.reminder',
            'recipient_reference' => 'in***@fup.test',
            'subject_summary' => 'Old reminder',
            'resource_type' => 'appointment',
            'resource_id' => $noShowAppt->id,
            'triggered_by_user_id' => $this->staffA1->id,
            'idempotency_key' => 'test-inactive-old-' . uniqid(),
            'status' => 'sent',
        ]);

        // 1. Pending tab shows 'sent' for pendingAppt
        $pendingTab = $this->actingAs($this->staffA1)->getJson('/app/follow-ups?tab=pending_confirmation');
        $pendingTab->assertStatus(200);
        $pendingRow = collect($pendingTab->json('appointmentFollowUps'))->firstWhere('patient_id', $patient->id);
        $this->assertNotNull($pendingRow);
        $this->assertEquals('sent', $pendingRow['email_status']);

        // 2. Balance tab must NOT inherit appointment confirmation 'sent' status; both start as 'not_sent'
        $balanceBefore = $this->actingAs($this->staffA1)->getJson('/app/follow-ups?tab=with_balance');
        $balanceBefore->assertStatus(200);
        $patientBalRow = collect($balanceBefore->json('appointmentFollowUps'))->firstWhere('patient_id', $patient->id);
        $debtorBalRow = collect($balanceBefore->json('appointmentFollowUps'))->firstWhere('patient_id', $debtorOnly->id);
        $this->assertNotNull($patientBalRow);
        $this->assertNotNull($debtorBalRow);
        $this->assertEquals('not_sent', $patientBalRow['email_status']);
        $this->assertEquals('not_sent', $debtorBalRow['email_status']);

        // Send payment reminder to debtor-only row -> Balance tab immediately shows 'pending' (queued)
        $payRes = $this->actingAs($this->staffA1)->postJson('/app/follow-ups/payment-remind', [
            'patient_id' => $debtorOnly->id,
        ]);
        $payRes->assertStatus(200)->assertJsonPath('delivery_status', 'pending');

        $balanceQueued = $this->actingAs($this->staffA1)->getJson('/app/follow-ups?tab=with_balance');
        $debtorQueuedRow = collect($balanceQueued->json('appointmentFollowUps'))->firstWhere('patient_id', $debtorOnly->id);
        $this->assertEquals('pending', $debtorQueuedRow['email_status']);

        // 3. Inactive tab starts 'not_sent' despite sent past appointment, then reflects invitation pending -> sent -> re-invite pending
        $inactiveBefore = $this->actingAs($this->staffA1)->getJson('/app/follow-ups?tab=inactive');
        $inactiveRowBefore = collect($inactiveBefore->json('appointmentFollowUps'))->firstWhere('patient_id', $inactivePatient->id);
        $this->assertNotNull($inactiveRowBefore);
        $this->assertEquals('not_sent', $inactiveRowBefore['email_status']);

        $inviteRes1 = $this->actingAs($this->staffA1)->postJson('/app/follow-ups/invite-patient', [
            'patient_id' => $inactivePatient->id,
        ]);
        $inviteRes1->assertStatus(200)->assertJsonPath('delivery_status', 'pending');
        $inviteDeliveryId = $inviteRes1->json('delivery_id');

        // Worker marks it sent
        NotificationDelivery::where('id', $inviteDeliveryId)->update(['status' => 'sent']);
        $inactiveSent = $this->actingAs($this->staffA1)->getJson('/app/follow-ups?tab=inactive');
        $this->assertEquals(
            'sent',
            collect($inactiveSent->json('appointmentFollowUps'))->firstWhere('patient_id', $inactivePatient->id)['email_status']
        );

        // Sending invite again transitions status back to 'pending' (queued) before worker finishes
        $inviteRes2 = $this->actingAs($this->staffA1)->postJson('/app/follow-ups/invite-patient', [
            'patient_id' => $inactivePatient->id,
        ]);
        $inviteRes2->assertStatus(200)->assertJsonPath('delivery_status', 'pending');
    }

    public function test_retrying_failed_emails_bypasses_cooldown_and_requeues_worker_delivery(): void
    {
        Queue::fake();
        $this->setContext($this->tenantA, $this->branchA1, $this->staffA1);

        $tomorrow = Carbon::now('Asia/Manila')->addDay()->toDateString();
        $patient = $this->createPatient($this->tenantA->id, 'Retry', 'AfterFail', 'retry.fail@fup.test');
        $this->attachPatientBranch($patient, $this->tenantA->id, $this->branchA1->id);

        $appt = Appointment::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $patient->id,
            'dentist_user_id' => $this->doctorA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $tomorrow,
            'scheduled_start_at' => "{$tomorrow} 13:00:00",
            'scheduled_end_at' => "{$tomorrow} 14:00:00",
            'status' => 'pending_confirmation',
            'created_by_user_id' => $this->staffA1->id,
        ]);

        // Recent token (5 seconds ago) whose delivery FAILED -> resendConfirmation must NOT 429
        $tokenData = app(\App\Domains\Appointment\Services\AppointmentTokenService::class)
            ->createConfirmationToken($appt, $this->staffA1->id);
        $failedConfDelivery = app(\App\Domains\Notification\Services\TransactionalEmailService::class)
            ->createAppointmentConfirmationDelivery($appt, (int) $tokenData['token_id'], $this->staffA1->id);
        $failedConfDelivery->update([
            'status' => 'failed_terminal',
            'delivery_outcome' => 'confirmed_failed',
            'last_error' => 'Simulated SMTP failure',
            'attempt_count' => 1,
        ]);

        $resendRes = $this->actingAs($this->staffA1)->postJson("/app/appointments/{$appt->id}/resend-confirmation");
        $resendRes->assertStatus(200)
            ->assertJsonPath('success', true)
            ->assertJsonPath('delivery_status', 'pending');
        $this->assertNotEquals($failedConfDelivery->id, $resendRes->json('delivery_id'));

        // Failed payment reminder same day -> re-sending resets it back to 'pending' and dispatches job
        Invoice::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $patient->id,
            'invoice_number' => 'INV-RETRY-FAIL-01',
            'invoice_status' => 'finalized',
            'payment_status' => 'unpaid',
            'subtotal' => 1200.00,
            'discount_amount' => 0.00,
            'total_amount' => 1200.00,
            'amount_paid' => 0.00,
            'balance_due' => 1200.00,
            'created_by_user_id' => $this->staffA1->id,
            'issued_at' => now(),
        ]);

        $firstPayRes = $this->actingAs($this->staffA1)->postJson('/app/follow-ups/payment-remind', [
            'patient_id' => $patient->id,
        ]);
        $firstPayRes->assertStatus(200);
        $payDeliveryId = (int) $firstPayRes->json('delivery_id');

        NotificationDelivery::where('id', $payDeliveryId)->update([
            'status' => 'failed_terminal',
            'delivery_outcome' => 'confirmed_failed',
            'last_error' => 'Simulated SMTP block',
            'attempt_count' => 2,
        ]);

        $retryPayRes = $this->actingAs($this->staffA1)->postJson('/app/follow-ups/payment-remind', [
            'patient_id' => $patient->id,
        ]);
        $retryPayRes->assertStatus(200)
            ->assertJsonPath('delivery_id', $payDeliveryId)
            ->assertJsonPath('delivery_status', 'pending');

        $reloaded = NotificationDelivery::find($payDeliveryId);
        $this->assertEquals('pending', $reloaded->status);
        $this->assertNull($reloaded->delivery_outcome);
        $this->assertNull($reloaded->last_error);
        $this->assertEquals(0, (int) $reloaded->attempt_count);

        // Retry via Email Log endpoint on failed payment delivery also returns delivery_status
        NotificationDelivery::where('id', $payDeliveryId)->update([
            'status' => 'failed_terminal',
            'delivery_outcome' => 'confirmed_failed',
        ]);
        $logRetryRes = $this->actingAs($this->staffA1)->postJson("/app/follow-ups/email-deliveries/{$payDeliveryId}/retry");
        $logRetryRes->assertStatus(200)
            ->assertJsonPath('delivery_id', $payDeliveryId)
            ->assertJsonPath('delivery_status', 'pending');
    }

    public function test_availability_portal_schedule_and_multi_hour_confirm_respect_branch_maximum(): void
    {
        $this->setContext($this->tenantA, $this->branchA1, $this->staffA1);
        $this->branchA1->update(['max_appointments_per_hour' => 4]);

        \App\Models\DentistProfile::firstOrCreate(
            ['tenant_id' => $this->tenantA->id, 'user_id' => $this->doctorA1->id],
            ['specialization' => 'General Dentistry', 'license_number' => 'LIC-AVAIL-01', 'status' => 'active']
        );
        \App\Models\DentistSchedule::updateOrCreate(
            ['tenant_id' => $this->tenantA->id, 'dentist_user_id' => $this->doctorA1->id, 'branch_id' => $this->branchA1->id],
            [
                'mon_working' => true, 'mon_start' => '09:00:00', 'mon_end' => '17:00:00',
                'tue_working' => true, 'tue_start' => '09:00:00', 'tue_end' => '17:00:00',
                'wed_working' => true, 'wed_start' => '09:00:00', 'wed_end' => '17:00:00',
                'thu_working' => true, 'thu_start' => '09:00:00', 'thu_end' => '17:00:00',
                'fri_working' => true, 'fri_start' => '09:00:00', 'fri_end' => '17:00:00',
                'sat_working' => true, 'sat_start' => '09:00:00', 'sat_end' => '17:00:00',
                'sun_working' => true, 'sun_start' => '09:00:00', 'sun_end' => '17:00:00',
                'slot_duration_minutes' => 60,
            ]
        );

        $patient = $this->createPatient($this->tenantA->id, 'Multi', 'HourPatient', 'multihr@fup.test');
        $rawToken = bin2hex(random_bytes(16));
        $targetDate = Carbon::now('Asia/Manila')->addDays(2);
        if ($targetDate->isSunday()) {
            $targetDate = $targetDate->addDay();
        }
        $targetDay = $targetDate->format('Y-m-d');

        $inv = PatientAvailabilityInvitation::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $patient->id,
            'invited_by_user_id' => $this->staffA1->id,
            'token_hash' => hash('sha256', $rawToken),
            'status' => PatientAvailabilityInvitation::STATUS_SUBMITTED,
            'submitted_at' => now(),
            'expires_at' => now()->addDays(5),
            'preferred_dates' => [['date' => $targetDay, 'time_of_day' => 'morning']],
        ]);

        // Zero-PHI portal schedule reflects branch max_appointments_per_hour=4 cleanly
        $portalRes = $this->getJson("/portal/availability/{$rawToken}/schedule?date={$targetDay}");
        $portalRes->assertStatus(200)
            ->assertJsonPath('success', true)
            ->assertJsonPath('schedule.max_appointments_per_hour', 4)
            ->assertJsonPath('schedule.periods.morning.available', true);
        $this->assertStringNotContainsString('HourPatient', (string) $portalRes->getContent());

        // Confirm availability with 2 consecutive hours (09:00 + 10:00 => 120 minutes)
        $confirmRes = $this->actingAs($this->staffA1)->postJson("/app/follow-ups/availability/{$inv->id}/confirm", [
            'dentist_user_id' => $this->doctorA1->id,
            'appointment_day' => $targetDay,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '09:00',
            'selected_slots' => ['09:00:00', '10:00:00'],
            'duration_minutes' => 120,
        ]);

        $confirmRes->assertStatus(200)
            ->assertJsonPath('success', true)
            ->assertJsonPath('appointment.duration_minutes', 120);

        $appt = Appointment::withoutGlobalScopes()->findOrFail((int) $confirmRes->json('appointment.id'));
        $this->assertSame(120, (int) $appt->duration_minutes);
        $this->assertSame("{$targetDay} 09:00:00", $appt->scheduled_start_at->format('Y-m-d H:i:s'));
        $this->assertSame("{$targetDay} 11:00:00", $appt->scheduled_end_at->format('Y-m-d H:i:s'));
    }

    private function attachPatientBranch(Patient $patient, int $tenantId, int $branchId): void
    {
        \App\Models\PatientBranchAssignment::create([
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
            'patient_id' => $patient->id,
            'assigned_by_user_id' => $this->adminA->id,
            'assigned_at' => now(),
        ]);
    }

    // --- Helpers ---

    private function setContext(Tenant $tenant, Branch $branch, User $user, ?string $roleOverride = null): void
    {
        $this->flushSession();
        $role = $roleOverride ?? $user->role;

        TenantContext::set(new TenantContext(
            tenantId: (int) $tenant->id,
            tenantSlug: (string) $tenant->slug,
            tenantName: (string) $tenant->name,
            status: (string) $tenant->status,
            userId: (int) $user->id,
            role: $role,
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
            role: $role,
            isOrgAdminBypass: in_array($role, ['admin', 'org_owner'], true),
            branch: $branch
        ));

        session([
            'active_tenant_id' => $tenant->id,
            'active_branch_id' => $branch->id,
        ]);

        $this->withHeader('X-Tenant-Id', (string) $tenant->id);
        $this->withHeader('X-Branch-Id', (string) $branch->id);
    }

    private function createUser(string $first, string $last, string $email, string $role): User
    {
        $u = new User([
            'first_name' => $first,
            'last_name' => $last,
            'role' => $role,
            'status' => 'active',
            'password' => 'test-password',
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
            'assigned_at' => now(),
        ]);
    }

    private function createPatient(int $tenantId, string $first, string $last, ?string $email): Patient
    {
        $crypto = app(\App\Domains\Patient\Services\PatientCryptoService::class);
        $phoneEnc = $crypto->encryptPhone('+639170001122');
        $emailEnc = $email ? $crypto->encryptEmail($email) : null;

        return Patient::withoutGlobalScopes()->create([
            'tenant_id' => $tenantId,
            'chart_number' => 'FUP-' . uniqid(),
            'first_name' => $first,
            'last_name' => $last,
            'dob' => '1992-04-12',
            'gender' => 'female',
            'status' => 'active',
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'email_ciphertext' => $emailEnc ? $emailEnc['ciphertext'] : null,
            'email_lookup_hmac' => $emailEnc ? $emailEnc['hmac'] : null,
        ]);
    }
}
