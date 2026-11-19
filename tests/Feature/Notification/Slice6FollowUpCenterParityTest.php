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

    // --- Helpers ---

    private function setContext(Tenant $tenant, Branch $branch, User $user, ?string $roleOverride = null): void
    {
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
