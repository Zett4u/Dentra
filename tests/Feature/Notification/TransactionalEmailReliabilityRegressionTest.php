<?php

namespace Tests\Feature\Notification;

use App\Context\TenantContext;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Jobs\SendClinicTransactionalEmailJob;
use App\Jobs\SendStaffPasswordResetEmailJob;
use App\Mail\AppointmentConfirmationMail;
use App\Mail\ClinicalReceiptMail;
use App\Mail\ClinicTransactionalMail;
use App\Models\Appointment;
use App\Models\AppointmentToken;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalFollowUp;
use App\Models\Invoice;
use App\Models\NotificationDelivery;
use App\Models\Patient;
use App\Models\PatientVisit;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Mail\Events\MessageSending;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Symfony\Component\Mime\Email;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class TransactionalEmailReliabilityRegressionTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use DatabaseTransactions;

    private Tenant $tenant;

    private Branch $branch;

    private User $owner;

    private User $doctor;

    private Patient $patient;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenant = Tenant::create([
            'name' => 'Reliability Dental Clinic',
            'slug' => 'rel-clinic-'.Str::random(6),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Main Branch',
            'slug' => 'main-'.Str::random(5),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'reply_to_email' => 'clinic-branch@dentra-clinic.test',
        ]);

        $this->owner = User::create([
            'first_name' => 'Owner',
            'last_name' => 'Rel',
            'email' => 'owner.rel.'.Str::random(5).'@example.test',
            'role' => 'admin',
            'status' => 'active',
            'password' => bcrypt('Secret1234!'),
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->owner->id,
            'role' => 'org_owner',
            'status' => 'active',
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->owner->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        $this->doctor = User::create([
            'first_name' => 'Doc',
            'last_name' => 'Rel',
            'email' => 'doc.rel.'.Str::random(5).'@example.test',
            'role' => 'doctor',
            'status' => 'active',
            'password' => bcrypt('Secret1234!'),
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctor->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->doctor->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $crypto = app(PatientCryptoService::class);
        $encEmail = $crypto->encryptEmail('patient.rel@example.test');
        $encPhone = $crypto->encryptPhone('+639171112233');
        $this->patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'primary_branch_id' => $this->branch->id,
            'chart_number' => 'REL-'.Str::random(5),
            'first_name' => 'Maria',
            'last_name' => 'Santos',
            'email' => 'patient.rel@example.test',
            'email_ciphertext' => $encEmail['ciphertext'],
            'email_lookup_hmac' => $encEmail['hmac'],
            'phone' => '+639171112233',
            'phone_ciphertext' => $encPhone['ciphertext'],
            'phone_lookup_hmac' => $encPhone['hmac'],
            'status' => 'active',
        ]);
    }

    public function test_all_mailables_emit_exactly_one_reply_to_even_when_global_always_reply_to_is_configured(): void
    {
        $capturedEmails = [];
        Event::listen(MessageSending::class, function (MessageSending $event) use (&$capturedEmails): void {
            $capturedEmails[] = $event->message;
        });

        config([
            'mail.default' => 'array',
            'mail.delivery_mode' => 'operational',
            'mail.reply_to.address' => 'inquiry@xoftwarex.com',
            'mail.reply_to.name' => 'DENTRA Inquiries',
        ]);
        Mail::mailer('array')->alwaysReplyTo('inquiry@xoftwarex.com', 'DENTRA Inquiries');

        Mail::mailer('array')->to('patient.rel@example.test')->send(new ClinicTransactionalMail(
            clinicName: $this->tenant->name,
            branchName: $this->branch->name,
            emailSubject: 'Follow-Up Reminder',
            heading: 'Reminder',
            patientFirstName: 'Maria',
            introMessage: 'Please visit soon.',
            replyToEmail: 'clinic-branch@dentra-clinic.test',
            tenantId: $this->tenant->id,
            branchId: $this->branch->id
        ));

        $membership = TenantMembership::where('tenant_id', $this->tenant->id)->where('user_id', $this->owner->id)->firstOrFail();
        TenantContext::set(TenantContext::fromMembership($this->tenant, $this->owner, $membership));
        try {
            $appt = Appointment::create([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branch->id,
                'patient_id' => $this->patient->id,
                'dentist_user_id' => $this->doctor->id,
                'appointment_day' => now()->addDays(2)->toDateString(),
                'scheduling_type' => 'fixed_one_hour',
                'scheduled_start_at' => now()->addDays(2)->setTime(9, 0),
                'scheduled_end_at' => now()->addDays(2)->setTime(10, 0),
                'status' => 'pending_confirmation',
                'revision' => 1,
            ]);
            $token = AppointmentToken::create([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branch->id,
                'appointment_id' => $appt->id,
                'patient_id' => $this->patient->id,
                'token_type' => 'confirm',
                'token_hash' => hash('sha256', 'tok-rel'),
                'expires_at' => now()->addDay(),
                'created_by' => $this->owner->id,
            ]);

            Mail::mailer('array')->to('patient.rel@example.test')->send(new AppointmentConfirmationMail(
                appointment: $appt->fresh(['tenant', 'branch', 'patient', 'dentist']),
                token: $token,
                rawToken: 'tok-rel',
                patientEmail: 'patient.rel@example.test',
                replyToEmail: 'clinic-branch@dentra-clinic.test'
            ));

            $visit = PatientVisit::create([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branch->id,
                'patient_id' => $this->patient->id,
                'doctor_id' => $this->doctor->id,
                'treating_doctor_id' => $this->doctor->id,
                'started_at' => now()->subHour(),
                'completed_at' => now(),
                'status' => 'completed',
            ]);

            Mail::mailer('array')->to('patient.rel@example.test')->send(new ClinicalReceiptMail($visit));
        } finally {
            TenantContext::clear();
        }

        $this->assertCount(3, $capturedEmails);
        foreach ($capturedEmails as $symEmail) {
            $this->assertInstanceOf(Email::class, $symEmail);
            $replyToList = $symEmail->getReplyTo();
            $this->assertCount(1, $replyToList, 'Expected single Reply-To without alwaysReplyTo duplication.');
            $this->assertSame('clinic-branch@dentra-clinic.test', $replyToList[0]->getAddress());
        }

        // Fallback when neither branch nor tenant defines reply_to_email: still emits 1 Reply-To (never 2).
        $this->branch->update(['reply_to_email' => null]);
        $capturedEmails = [];
        Mail::mailer('array')->to('patient.rel@example.test')->send(new ClinicTransactionalMail(
            clinicName: $this->tenant->name,
            branchName: $this->branch->name,
            emailSubject: 'Fallback Reply-To Test',
            heading: 'Test',
            patientFirstName: 'Maria',
            introMessage: 'Body',
            replyToEmail: null,
            tenantId: $this->tenant->id,
            branchId: $this->branch->id
        ));
        $this->assertCount(1, $capturedEmails);
        $this->assertCount(1, $capturedEmails[0]->getReplyTo());
        $this->assertSame('inquiry@xoftwarex.com', $capturedEmails[0]->getReplyTo()[0]->getAddress());
    }

    public function test_same_minute_password_reset_repeat_creates_distinct_deliveries_and_reports_terminal_failures_honestly(): void
    {
        Queue::fake();

        $session = [
            'active_tenant_id' => $this->tenant->id,
            'active_tenant_slug' => $this->tenant->slug,
            'active_branch_id' => $this->branch->id,
        ];

        $res1 = $this->actingAs($this->owner)->withSession($session)
            ->postJson("/app/foundation/members/{$this->doctor->id}/reset-password");
        $res1->assertOk()->assertJsonPath('email_sent', true);

        $res2 = $this->actingAs($this->owner)->withSession($session)
            ->postJson("/app/foundation/members/{$this->doctor->id}/reset-password");
        $res2->assertOk()->assertJsonPath('email_sent', true);

        $this->assertNotSame($res1->json('delivery_id'), $res2->json('delivery_id'));
        $this->assertSame(2, NotificationDelivery::where('resource_type', 'user')->where('resource_id', $this->doctor->id)->count());
        Queue::assertPushed(SendStaffPasswordResetEmailJob::class, 2);

        $badUser = User::create([
            'first_name' => 'No',
            'last_name' => 'Email',
            'email' => 'not-a-valid-email',
            'role' => 'staff',
            'status' => 'active',
            'password' => bcrypt('Secret1234!'),
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $badUser->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $res3 = $this->actingAs($this->owner)->withSession($session)
            ->postJson("/app/foundation/members/{$badUser->id}/reset-password");
        $res3->assertOk()
            ->assertJsonPath('email_sent', false)
            ->assertJsonPath('delivery_status', 'failed_terminal');
    }

    public function test_followup_center_isolates_email_status_per_section_and_retry_creates_new_delivery(): void
    {
        Queue::fake();

        $appt = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->doctor->id,
            'appointment_day' => now()->addDays(3)->toDateString(),
            'scheduling_type' => 'fixed_one_hour',
            'scheduled_start_at' => now()->addDays(3)->setTime(10, 0),
            'scheduled_end_at' => now()->addDays(3)->setTime(11, 0),
            'status' => 'confirmed',
            'revision' => 2,
        ]);

        // Historical confirmation was sent while pending, and an invoice balance exists,
        // yet Confirmed tab and Balance tab must NOT show 'sent' for un-sent reminder/payment emails.
        NotificationDelivery::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'channel' => 'email',
            'event_type' => 'appointment.confirmation_requested',
            'recipient_reference' => 'pa***@example.test',
            'subject_summary' => 'Please Confirm',
            'resource_type' => 'appointment',
            'resource_id' => $appt->id,
            'idempotency_key' => 'conf-sent-'.Str::random(10),
            'status' => 'sent',
            'delivery_outcome' => null,
            'attempt_count' => 1,
        ]);

        Invoice::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'created_by_user_id' => $this->owner->id,
            'invoice_number' => 'INV-REL-001',
            'subtotal' => 1500,
            'discount_amount' => 0,
            'total_amount' => 1500,
            'amount_paid' => 0,
            'balance_due' => 1500,
            'invoice_status' => 'finalized',
            'payment_status' => 'unpaid',
            'finalized_at' => now(),
        ]);

        $session = [
            'active_tenant_id' => $this->tenant->id,
            'active_tenant_slug' => $this->tenant->slug,
            'active_branch_id' => $this->branch->id,
        ];

        $confirmedRes = $this->actingAs($this->owner)->withSession($session)
            ->get('/app/follow-ups?tab=confirmed');
        $confirmedRes->assertOk();
        $confirmedRow = collect($confirmedRes->viewData('page')['props']['appointmentFollowUps'])->firstWhere('id', $appt->id);
        $this->assertNotNull($confirmedRow);
        $this->assertSame('not_sent', $confirmedRow['email_status']);

        $balanceRes = $this->actingAs($this->owner)->withSession($session)
            ->get('/app/follow-ups?tab=with_balance');
        $balanceRes->assertOk();
        $balanceRow = collect($balanceRes->viewData('page')['props']['appointmentFollowUps'])->firstWhere('patient_id', $this->patient->id);
        $this->assertNotNull($balanceRow);
        $this->assertSame('not_sent', $balanceRow['email_status']);

        // Follow-up retry within same minute must create distinct rows instead of overwriting.
        $membership = TenantMembership::where('tenant_id', $this->tenant->id)->where('user_id', $this->owner->id)->firstOrFail();
        TenantContext::set(TenantContext::fromMembership($this->tenant, $this->owner, $membership));
        try {
            $cf = ClinicalFollowUp::create([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branch->id,
                'patient_id' => $this->patient->id,
                'responsible_user_id' => $this->doctor->id,
                'created_by_user_id' => $this->owner->id,
                'followup_type' => 'recall',
                'recommended_due_date' => now()->addDays(4)->toDateString(),
                'status' => ClinicalFollowUp::STATUS_SCHEDULED,
            ]);

            $d1 = app(TransactionalEmailService::class)->dispatchFollowUpReminderEmail($cf, $this->owner->id);
            $d2 = app(TransactionalEmailService::class)->dispatchFollowUpReminderEmail($cf, $this->owner->id);
            $this->assertNotSame($d1->id, $d2->id);
        } finally {
            TenantContext::clear();
        }
    }

    public function test_send_clinic_transactional_email_job_marks_retryable_on_transient_error_and_clears_tenant_context(): void
    {
        $delivery = NotificationDelivery::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'channel' => 'email',
            'event_type' => 'followup.reminder',
            'recipient_reference' => 'pa***@example.test',
            'subject_summary' => 'Test Retry',
            'resource_type' => 'patient',
            'resource_id' => $this->patient->id,
            'idempotency_key' => 'retry-test-'.Str::random(10),
            'status' => 'pending',
            'attempt_count' => 0,
            'lease_expires_at' => now()->addMinutes(5),
        ]);

        TenantContext::clear();
        config(['mail.default' => 'smtp', 'mail.mailers.smtp.host' => '127.0.0.1', 'mail.mailers.smtp.port' => 59999, 'mail.delivery_mode' => 'operational']);

        $job = new SendClinicTransactionalEmailJob(
            deliveryId: $delivery->id,
            tenantId: $this->tenant->id,
            recipientEmail: 'patient.rel@example.test',
            clinicName: $this->tenant->name,
            branchName: $this->branch->name,
            emailSubject: 'Retry Subject',
            heading: 'Retry',
            patientFirstName: 'Maria',
            introMessage: 'Body',
            branchId: $this->branch->id
        );
        $job->handle(app(SecurityAuditService::class));

        $this->assertNull(TenantContext::current(), 'TenantContext must be cleared after background job execution.');
        $this->assertSame('failed_retryable', $delivery->fresh()->status);
    }

    public function test_email_layout_omits_dynamic_logo_image_tag(): void
    {
        $html = (new ClinicTransactionalMail(
            clinicName: $this->tenant->name,
            branchName: $this->branch->name,
            emailSubject: 'Logo Omitted Check',
            heading: 'Check',
            patientFirstName: 'Maria',
            introMessage: 'Body text',
            logoUrl: 'https://clinicstaging.xoftwarex.com/storage/logos/clinic.png',
            tenantId: $this->tenant->id,
            branchId: $this->branch->id
        ))->render();

        $this->assertStringNotContainsString('<img', strtolower($html));
        $this->assertStringContainsString($this->tenant->name, $html);
    }
}
