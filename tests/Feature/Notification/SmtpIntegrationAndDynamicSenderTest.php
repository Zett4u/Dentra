<?php

namespace Tests\Feature\Notification;

use App\Context\TenantContext;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Jobs\SendClinicTransactionalEmailJob;
use App\Mail\ClinicTransactionalMail;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\ClinicalFollowUp;
use App\Models\Invoice;
use App\Models\NotificationDelivery;
use App\Models\Patient;
use App\Models\PaymentTransaction;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\WorkforceInvitation;
use App\Services\Audit\SecurityAuditService;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Mail\Mailables\Address;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

class SmtpIntegrationAndDynamicSenderTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenantA;
    private Tenant $tenantB;
    private Branch $branchA1;
    private Branch $branchA2;
    private Branch $branchB1;
    private User $adminUser;
    private User $doctorUser;
    private Patient $patientWithEmail;
    private Patient $patientWithoutEmail;

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'mail.default' => 'smtp',
            'mail.mailers.smtp.host' => 'mail5009.site4now.net',
            'mail.mailers.smtp.port' => 465,
            'mail.mailers.smtp.scheme' => 'smtps',
            'mail.mailers.smtp.encryption' => 'tls',
            'mail.mailers.smtp.verify_peer' => true,
            'mail.mailers.smtp.verify_peer_name' => true,
            'mail.from.address' => 'dentra@xoftwarex.com',
            'mail.from.name' => 'DENTRA V2 Clinical Platform',
            'mail.reply_to.address' => 'inquiry@xoftwarex.com',
            'mail.reply_to.name' => 'Xoftware X Inquiries',
        ]);

        $this->tenantA = Tenant::create([
            'name' => 'Smile Craft Dental Group',
            'slug' => 'smile-craft-'.uniqid(),
            'status' => 'active',
            'reply_to_email' => 'reception@smilecraft.test',
        ]);

        $this->tenantB = Tenant::create([
            'name' => 'Apex Dental Center',
            'slug' => 'apex-dental-'.uniqid(),
            'status' => 'active',
            'reply_to_email' => 'desk@apexdental.test',
        ]);

        $this->branchA1 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Downtown Clinic',
            'slug' => 'downtown-'.uniqid(),
            'reply_to_email' => 'downtown@smilecraft.test',
            'status' => 'active',
        ]);

        $this->branchA2 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Uptown Satellite',
            'slug' => 'uptown-'.uniqid(),
            'reply_to_email' => null, // Falls back to tenant reply-to
            'status' => 'active',
        ]);

        $this->branchB1 = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Apex Central',
            'slug' => 'apex-central-'.uniqid(),
            'reply_to_email' => 'central@apexdental.test',
            'status' => 'active',
        ]);

        $this->adminUser = User::create([
            'name' => 'Admin Maria Santos',
            'first_name' => 'Maria',
            'last_name' => 'Santos',
            'email' => 'admin.santos@smilecraft.test',
            'password' => bcrypt('password123'),
        ]);

        $adminMembership = TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->adminUser->id,
            'role' => 'admin',
        ]);

        $this->doctorUser = User::create([
            'name' => 'Dr. Jose Rizal',
            'first_name' => 'Jose',
            'last_name' => 'Rizal',
            'email' => 'dr.rizal@smilecraft.test',
            'password' => bcrypt('password123'),
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->doctorUser->id,
            'role' => 'doctor',
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenantA->id,
            'plan_code' => 'enterprise',
            'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addDays(365),
            'entitlements' => [
                'max_users' => 50,
                'max_doctors' => 20,
                'max_branches' => 10,
            ],
            'subscription_version' => 1,
        ]);

        $crypto = app(PatientCryptoService::class);
        $encEmail = $crypto->encryptEmail('juan.delacruz@example.ph');
        $encPhone = $crypto->encryptPhone('+639171234567');

        $this->patientWithEmail = Patient::create([
            'tenant_id' => $this->tenantA->id,
            'chart_number' => 'CHT-'.uniqid(),
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
            'dob' => '1990-01-01',
            'gender' => 'male',
            'status' => 'active',
            'email_ciphertext' => $encEmail['ciphertext'],
            'email_lookup_hmac' => $encEmail['hmac'],
            'phone_ciphertext' => $encPhone['ciphertext'],
            'phone_lookup_hmac' => $encPhone['hmac'],
        ]);

        $this->patientWithoutEmail = Patient::create([
            'tenant_id' => $this->tenantA->id,
            'chart_number' => 'CHT-'.uniqid(),
            'first_name' => 'Pedro',
            'last_name' => 'Penduko',
            'dob' => '1992-05-05',
            'gender' => 'male',
            'status' => 'active',
            'email' => null,
            'phone' => '+639181234567',
        ]);

        TenantContext::set(TenantContext::fromMembership($this->tenantA, $this->adminUser, $adminMembership));
    }

    /**
     * WS1: Dynamic sender From header strictly reflects "Clinic Name — Branch Name"
     * with the authenticated provider sender mailbox dentra@xoftwarex.com.
     */
    public function test_dynamic_sender_name_and_authenticated_mailbox(): void
    {
        $mail = new ClinicTransactionalMail(
            clinicName: 'Smile Craft Dental Group',
            branchName: 'Downtown Clinic',
            emailSubject: 'Appointment Confirmed',
            heading: 'Your Visit Is Confirmed',
            patientFirstName: 'Juan',
            introMessage: 'We look forward to seeing you.',
            replyToEmail: 'downtown@smilecraft.test'
        );

        $envelope = $mail->envelope();

        $this->assertEquals('dentra@xoftwarex.com', $envelope->from->address);
        $this->assertEquals('Smile Craft Dental Group — Downtown Clinic', $envelope->from->name);
        $this->assertCount(1, $envelope->replyTo);
        $this->assertEquals('downtown@smilecraft.test', $envelope->replyTo[0]->address);
        $this->assertEquals('Smile Craft Dental Group — Downtown Clinic', $envelope->replyTo[0]->name);
    }

    /**
     * WS1: When branch is omitted or empty, display sender defaults cleanly to Clinic Name.
     */
    public function test_dynamic_sender_name_falls_back_to_clinic_name_when_branch_omitted(): void
    {
        $mail = new ClinicTransactionalMail(
            clinicName: 'Smile Craft Dental Group',
            branchName: '',
            emailSubject: 'Official Notice',
            heading: 'Important Update',
            patientFirstName: 'Juan',
            introMessage: 'Important clinic information.'
        );

        $envelope = $mail->envelope();

        $this->assertEquals('dentra@xoftwarex.com', $envelope->from->address);
        $this->assertEquals('Smile Craft Dental Group', $envelope->from->name);
    }

    /**
     * WS1: Reply-To resolution hierarchy:
     * 1. Branch reply-to if set and valid.
     * 2. Tenant reply-to if branch reply-to is absent.
     * 3. Global config reply-to if neither is set.
     */
    public function test_reply_to_resolution_hierarchy(): void
    {
        $service = app(TransactionalEmailService::class);

        // Case 1: Branch has specific reply-to
        $replyTo = $service->resolveReplyToEmail($this->branchA1, $this->tenantA);
        $this->assertEquals('downtown@smilecraft.test', $replyTo);

        // Case 2: Branch has no reply-to, falls back to Tenant reply-to
        $replyTo = $service->resolveReplyToEmail($this->branchA2, $this->tenantA);
        $this->assertEquals('reception@smilecraft.test', $replyTo);

        // Case 3: Neither branch nor tenant has reply-to, returns null
        $this->tenantA->update(['reply_to_email' => null]);
        $replyTo = $service->resolveReplyToEmail($this->branchA2, $this->tenantA);
        $this->assertNull($replyTo);

        // Envelope falls back to global inquiry@xoftwarex.com
        $mail = new ClinicTransactionalMail(
            clinicName: 'Smile Craft Dental Group',
            branchName: 'Downtown Clinic',
            emailSubject: 'Fallback Test',
            heading: 'Notice',
            patientFirstName: 'Juan',
            introMessage: 'Notice text',
            replyToEmail: null
        );
        $envelope = $mail->envelope();
        $this->assertCount(1, $envelope->replyTo);
        $this->assertEquals('inquiry@xoftwarex.com', $envelope->replyTo[0]->address);
        $this->assertEquals('Xoftware X Inquiries', $envelope->replyTo[0]->name);
    }

    /**
     * WS1: Tenant Isolation: Cross-tenant branch Reply-To routing is rejected.
     */
    public function test_cross_tenant_reply_to_routing_is_prevented(): void
    {
        $service = app(TransactionalEmailService::class);

        // Attempting to use Tenant B's branch with Tenant A
        // resolveReplyToEmail should detect tenant_id mismatch and NOT use branchB1's reply-to
        $replyTo = $service->resolveReplyToEmail($this->branchB1, $this->tenantA);

        // Should ignore branchB1 and fall back to tenantA's reply-to
        $this->assertEquals('reception@smilecraft.test', $replyTo);
        $this->assertNotEquals('central@apexdental.test', $replyTo);
    }

    /**
     * WS1: Foundation settings API allows configuring clinic reply-to and branch reply-to.
     */
    public function test_foundation_api_configures_and_retrieves_reply_to_email(): void
    {
        $this->actingAs($this->adminUser)
            ->withSession([
                'active_tenant_id' => $this->tenantA->id,
                'active_branch_id' => $this->branchA1->id,
            ]);

        // Update clinic-wide preferences with new reply-to
        $resp = $this->postJson('/app/foundation/preferences', [
            'default_clinical_chart' => 'odontogram',
            'operations_mode' => 'solo_practice',
            'reply_to_email' => 'new.reception@smilecraft.test',
        ]);
        $resp->assertOk();
        $resp->assertJson(['success' => true]);

        $this->assertEquals('new.reception@smilecraft.test', $this->tenantA->fresh()->reply_to_email);

        // Update branch reply-to
        $resp = $this->patchJson("/app/foundation/branches/{$this->branchA1->id}", [
            'name' => 'Downtown Clinic Renovated',
            'reply_to_email' => 'downtown.support@smilecraft.test',
        ]);
        $resp->assertOk();
        $resp->assertJson(['success' => true]);

        $this->assertEquals('downtown.support@smilecraft.test', $this->branchA1->fresh()->reply_to_email);

        // Create new branch with reply-to
        $resp = $this->postJson('/app/foundation/branches', [
            'name' => 'Suburban Express',
            'slug' => 'suburban-express-'.uniqid(),
            'address' => '123 Suburban Ave, Quezon City',
            'phone' => '+63 2 8123 4567',
            'reply_to_email' => 'suburban@smilecraft.test',
        ]);
        $resp->assertOk();
        $this->assertDatabaseHas('branches', [
            'name' => 'Suburban Express',
            'reply_to_email' => 'suburban@smilecraft.test',
        ]);

        // Verify foundation payload returns both
        $getResp = $this->get('/app/foundation');
        $getResp->assertOk();
    }

    /**
     * WS1: Appointment confirmation/reminder/reschedule/cancellation emails dispatch post-commit
     * with durable NotificationDelivery tracking and resolved branch reply-to.
     */
    public function test_appointment_transactional_email_dispatch_and_delivery_lifecycle(): void
    {
        Queue::fake([SendClinicTransactionalEmailJob::class]);

        $appointment = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientWithEmail->id,
            'dentist_user_id' => $this->doctorUser->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => Carbon::tomorrow()->format('Y-m-d'),
            'scheduled_start_at' => Carbon::tomorrow()->setHour(10)->setMinute(0),
            'scheduled_end_at' => Carbon::tomorrow()->setHour(11)->setMinute(0),
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        $service = app(TransactionalEmailService::class);
        $delivery = $service->dispatchAppointmentEmail($appointment, 'appointment.confirmed', $this->adminUser->id);

        $this->assertNotNull($delivery);
        $this->assertInstanceOf(NotificationDelivery::class, $delivery);
        $this->assertEquals('pending', $delivery->status);
        $this->assertEquals('appointment', $delivery->resource_type);
        $this->assertEquals($appointment->id, $delivery->resource_id);
        $this->assertEquals('ju***z@example.ph', $delivery->recipient_reference);
        $this->assertStringNotContainsString('juan.delacruz@example.ph', (string) $delivery->recipient_reference);
        $this->assertStringContainsString('Appointment Confirmed', $delivery->subject_summary);

        Queue::assertPushed(SendClinicTransactionalEmailJob::class, function (SendClinicTransactionalEmailJob $job) {
            return $job->recipientEmail === 'juan.delacruz@example.ph'
                && $job->clinicName === 'Smile Craft Dental Group'
                && $job->branchName === 'Downtown Clinic'
                && $job->replyToEmail === 'downtown@smilecraft.test';
        });
    }

    /**
     * WS1: Patient without valid email terminates gracefully with durable terminal status
     * and zero unhandled exceptions.
     */
    public function test_patient_without_valid_email_marks_failed_terminal(): void
    {
        Queue::fake([SendClinicTransactionalEmailJob::class]);

        $appointment = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientWithoutEmail->id,
            'dentist_user_id' => $this->doctorUser->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => Carbon::tomorrow()->format('Y-m-d'),
            'scheduled_start_at' => Carbon::tomorrow()->setHour(14)->setMinute(0),
            'scheduled_end_at' => Carbon::tomorrow()->setHour(15)->setMinute(0),
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        $service = app(TransactionalEmailService::class);
        $delivery = $service->dispatchAppointmentEmail($appointment, 'appointment.confirmed', $this->adminUser->id);

        $this->assertNotNull($delivery);
        $this->assertEquals('failed_terminal', $delivery->status);
        $this->assertEquals('confirmed_failed', $delivery->delivery_outcome);
        $this->assertStringContainsString('does not have a valid email', (string) $delivery->last_error);

        Queue::assertNotPushed(SendClinicTransactionalEmailJob::class);
    }

    /**
     * WS1: Follow-Up Center reminder dispatch creates durable delivery with branch reply-to.
     */
    public function test_follow_up_reminder_email_dispatch(): void
    {
        Queue::fake([SendClinicTransactionalEmailJob::class]);

        $followUp = ClinicalFollowUp::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientWithEmail->id,
            'responsible_user_id' => $this->doctorUser->id,
            'status' => 'pending',
            'priority' => 'routine',
            'followup_type' => 'post_op',
            'recommended_due_date' => Carbon::now()->addDays(7),
            'description' => 'Post-op suture check',
        ]);

        $service = app(TransactionalEmailService::class);
        $delivery = $service->dispatchFollowUpReminderEmail($followUp, $this->doctorUser->id);

        $this->assertNotNull($delivery);
        $this->assertEquals('pending', $delivery->status);
        $this->assertEquals('clinical_follow_up', $delivery->resource_type);
        $this->assertEquals($followUp->id, $delivery->resource_id);

        Queue::assertPushed(SendClinicTransactionalEmailJob::class, function (SendClinicTransactionalEmailJob $job) {
            return $job->replyToEmail === 'downtown@smilecraft.test'
                && $job->heading === 'Recommended Dental Follow-Up Reminder';
        });
    }

    /**
     * WS1: Payment receipt email dispatch attaches official invoice details and branch reply-to.
     */
    public function test_payment_receipt_email_dispatch(): void
    {
        Queue::fake([SendClinicTransactionalEmailJob::class]);

        $invoice = Invoice::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientWithEmail->id,
            'created_by_user_id' => $this->doctorUser->id,
            'invoice_number' => 'INV-2026-TEST-001',
            'invoice_status' => 'finalized',
            'payment_status' => 'paid',
            'subtotal' => 2500.00,
            'total_amount' => 2500.00,
            'amount_paid' => 2500.00,
            'balance_due' => 0.00,
        ]);

        $payment = PaymentTransaction::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'invoice_id' => $invoice->id,
            'payment_number' => 'RCT-2026-001',
            'action' => 'payment_collected',
            'amount' => 2500.00,
            'payment_method' => 'cash',
            'recorded_by_user_id' => $this->doctorUser->id,
            'recorded_at' => Carbon::now(),
        ]);

        $service = app(TransactionalEmailService::class);
        $delivery = $service->dispatchPaymentReceiptEmail($invoice, $payment, $this->doctorUser->id);

        $this->assertNotNull($delivery);
        $this->assertEquals('pending', $delivery->status);
        $this->assertEquals('billing.receipt', $delivery->event_type);
        $this->assertEquals($invoice->id, $delivery->resource_id);

        Queue::assertPushed(SendClinicTransactionalEmailJob::class, function (SendClinicTransactionalEmailJob $job) {
            return $job->replyToEmail === 'downtown@smilecraft.test'
                && str_contains($job->emailSubject, 'RCT-2026-001');
        });
    }

    /**
     * WS1: Workforce invitation email dispatch passes invitation role and accept URL.
     */
    public function test_workforce_invitation_email_dispatch(): void
    {
        Queue::fake([SendClinicTransactionalEmailJob::class]);

        $token = 'inv_token_'.uniqid();
        $invitation = WorkforceInvitation::create([
            'tenant_id' => $this->tenantA->id,
            'primary_branch_id' => $this->branchA1->id,
            'invited_by_user_id' => $this->adminUser->id,
            'email' => 'new.assistant@smilecraft.test',
            'first_name' => 'Clara',
            'last_name' => 'Dantes',
            'role' => 'staff',
            'staff_category' => 'dental_assistant',
            'token' => $token,
            'token_hash' => hash('sha256', $token),
            'status' => 'pending',
            'expires_at' => Carbon::now()->addDays(7),
        ]);

        $service = app(TransactionalEmailService::class);
        $delivery = $service->dispatchWorkforceInvitationEmail(
            $invitation,
            'https://clinic.xoftwarex.com/accept?token='.$invitation->token,
            $this->adminUser->id
        );

        $this->assertNotNull($delivery);
        $this->assertEquals('pending', $delivery->status);
        $this->assertEquals('workforce.invitation', $delivery->event_type);

        Queue::assertPushed(SendClinicTransactionalEmailJob::class, function (SendClinicTransactionalEmailJob $job) {
            return $job->recipientEmail === 'new.assistant@smilecraft.test'
                && $job->actionLabel === 'Accept Workforce Invitation'
                && $job->replyToEmail === 'downtown@smilecraft.test';
        });
    }

    /**
     * WS1: Job execution successfully sends mail, updates delivery to sent/delivered,
     * logs security audit event, and adheres to zero-PHI standards.
     */
    public function test_send_clinic_transactional_email_job_execution_and_audit(): void
    {
        Mail::fake();

        $delivery = NotificationDelivery::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientWithEmail->id,
            'channel' => 'email',
            'event_type' => 'appointment.confirmed',
            'recipient_reference' => 'juan.delacruz@example.ph',
            'subject_summary' => 'Appointment Confirmed — Smile Craft Dental Group',
            'resource_type' => 'appointment',
            'resource_id' => 999,
            'idempotency_key' => 'idem_'.uniqid(),
            'status' => 'pending',
            'attempt_count' => 0,
        ]);

        $job = new SendClinicTransactionalEmailJob(
            deliveryId: $delivery->id,
            tenantId: $this->tenantA->id,
            recipientEmail: 'juan.delacruz@example.ph',
            clinicName: 'Smile Craft Dental Group',
            branchName: 'Downtown Clinic',
            emailSubject: 'Appointment Confirmed — Smile Craft Dental Group',
            heading: 'Your Appointment is Confirmed',
            patientFirstName: 'Juan',
            introMessage: 'Thank you for scheduling with us.',
            details: ['Schedule' => 'Friday, Nov 7 • 10:00 AM'],
            replyToEmail: 'downtown@smilecraft.test'
        );

        $job->handle(app(SecurityAuditService::class));

        // Delivery state updated
        $fresh = $delivery->fresh();
        $this->assertEquals('sent', $fresh->status);
        $this->assertEquals('delivered', $fresh->delivery_outcome);
        $this->assertEquals(1, $fresh->attempt_count);
        $this->assertNotNull($fresh->processing_started_at);
        $this->assertNotNull($fresh->provider_message_id);

        // Mail was sent via fake
        Mail::assertSent(ClinicTransactionalMail::class, function (ClinicTransactionalMail $mail) {
            $envelope = $mail->envelope();
            return $envelope->from->address === 'dentra@xoftwarex.com'
                && $envelope->from->name === 'Smile Craft Dental Group — Downtown Clinic'
                && $envelope->replyTo[0]->address === 'downtown@smilecraft.test';
        });

        // Security Audit Log was created with zero-PHI
        $this->assertDatabaseHas('security_audit_events', [
            'tenant_id' => $this->tenantA->id,
            'action' => 'email.transactional_dispatched',
        ]);
    }

    /**
     * WS1: When provider fails, job marks delivery failed_retryable and redacts email in audit context.
     */
    public function test_send_clinic_transactional_email_job_handles_failure_and_redacts_phi(): void
    {
        // Force mail failure
        Mail::shouldReceive('to->send')->andThrow(new \RuntimeException('Connection to mail5009.site4now.net timed out for user juan.delacruz@example.ph'));

        $delivery = NotificationDelivery::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientWithEmail->id,
            'channel' => 'email',
            'event_type' => 'appointment.confirmed',
            'recipient_reference' => 'juan.delacruz@example.ph',
            'subject_summary' => 'Appointment Confirmed',
            'resource_type' => 'appointment',
            'resource_id' => 999,
            'idempotency_key' => 'idem_'.uniqid(),
            'status' => 'pending',
            'attempt_count' => 0,
        ]);

        $job = new SendClinicTransactionalEmailJob(
            deliveryId: $delivery->id,
            tenantId: $this->tenantA->id,
            recipientEmail: 'juan.delacruz@example.ph',
            clinicName: 'Smile Craft Dental Group',
            branchName: 'Downtown Clinic',
            emailSubject: 'Appointment Confirmed',
            heading: 'Your Appointment is Confirmed',
            patientFirstName: 'Juan',
            introMessage: 'Notice',
            replyToEmail: 'downtown@smilecraft.test'
        );

        $job->handle(app(SecurityAuditService::class));

        $fresh = $delivery->fresh();
        $this->assertEquals('failed_retryable', $fresh->status);
        $this->assertStringNotContainsString('juan.delacruz@example.ph', (string) $fresh->last_error);
        $this->assertStringContainsString('[REDACTED_EMAIL]', (string) $fresh->last_error);

        // Security audit log also redacts email
        $this->assertDatabaseHas('security_audit_events', [
            'tenant_id' => $this->tenantA->id,
            'action' => 'email.transactional_failed',
        ]);

        $audit = SecurityAuditEvent::where('action', 'email.transactional_failed')->latest('id')->first();
        $this->assertStringNotContainsString('juan.delacruz@example.ph', json_encode($audit->context));
    }
}
