<?php

namespace Tests\Feature\Notification;

use App\Domains\Notification\Services\DeliveryStatusReconciler;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Jobs\SendClinicTransactionalEmailJob;
use App\Mail\ClinicTransactionalMail;
use App\Models\Branch;
use App\Models\NotificationDelivery;
use App\Models\Tenant;
use App\Models\TenantSubscription;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Tests\TestCase;

class OperationalEmailDeliveryPolicyTest extends TestCase
{
    use RefreshDatabase;

    public function test_staging_allowlist_mode_blocks_empty_allowlist_and_surfaces_health_status(): void
    {
        config([
            'mail.default' => 'smtp',
            'mail.delivery_mode' => 'allowlist',
            'mail.allowed_recipients' => [],
        ]);

        $previousEnv = $this->app['env'];
        $this->app['env'] = 'staging';
        try {
            $health = $this->getJson('/api/health');
            $health->assertOk();
            $health->assertJsonPath('checks.mail_delivery', 'blocked_by_staging_policy');
            $health->assertJsonPath('mail_delivery.status', 'blocked_by_staging_policy');
            $health->assertJsonPath('mail_delivery.delivery_mode', 'allowlist');
            $health->assertJsonPath('mail_delivery.allowlist_configured', false);

            // Switch underlying mailer transport to array only after asserting health probe,
            // and verify MessageSending blocks when mail.default=smtp in staging
            $mail = new ClinicTransactionalMail(
                clinicName: 'Dominguez Dental',
                branchName: 'Main Branch',
                emailSubject: 'Policy Check',
                heading: 'Policy Check',
                patientFirstName: 'Ana',
                introMessage: 'Body',
                replyToEmail: 'inquiry@xoftwarex.com'
            );

            $this->assertNull(Mail::mailer('array')->to('patient@example.test')->send($mail));
        } finally {
            $this->app['env'] = $previousEnv;
        }
    }

    public function test_staging_operational_mode_permits_transactional_recipients_and_reports_ready(): void
    {
        config([
            'mail.default' => 'smtp',
            'mail.delivery_mode' => 'operational',
            'mail.allowed_recipients' => [],
        ]);

        $previousEnv = $this->app['env'];
        $this->app['env'] = 'staging';
        try {
            $health = $this->getJson('/api/health');
            $health->assertOk();
            $health->assertJsonPath('checks.mail_delivery', 'ready');
            $health->assertJsonPath('mail_delivery.status', 'ready');
            $health->assertJsonPath('mail_delivery.delivery_mode', 'operational');

            $mail = new ClinicTransactionalMail(
                clinicName: 'Dominguez Dental',
                branchName: 'Main Branch',
                emailSubject: 'Operational Mode Check',
                heading: 'Operational Mode Check',
                patientFirstName: 'Ana',
                introMessage: 'Body',
                replyToEmail: 'inquiry@xoftwarex.com'
            );

            $this->assertNotNull(Mail::mailer('array')->to('patient@example.test')->send($mail));
        } finally {
            $this->app['env'] = $previousEnv;
        }
    }

    public function test_non_empty_allowlist_always_evaluates_to_cc_and_bcc_even_in_operational_mode(): void
    {
        config([
            'mail.default' => 'smtp',
            'mail.delivery_mode' => 'operational',
            'mail.allowed_recipients' => ['approved@clinic.test'],
        ]);

        $mail = new ClinicTransactionalMail(
            clinicName: 'Dominguez Dental',
            branchName: 'Main Branch',
            emailSubject: 'Cc/Bcc Check',
            heading: 'Cc/Bcc Check',
            patientFirstName: 'Ana',
            introMessage: 'Body',
            replyToEmail: 'inquiry@xoftwarex.com'
        );

        $blockedCc = Mail::mailer('array')
            ->to('approved@clinic.test')
            ->cc('unapproved-cc@example.test')
            ->send(clone $mail);
        $this->assertNull($blockedCc);

        $blockedBcc = Mail::mailer('array')
            ->to('approved@clinic.test')
            ->bcc('unapproved-bcc@example.test')
            ->send(clone $mail);
        $this->assertNull($blockedBcc);

        $allowed = Mail::mailer('array')
            ->to('approved@clinic.test')
            ->send(clone $mail);
        $this->assertNotNull($allowed);
    }

    public function test_queued_job_marks_failed_terminal_when_blocked_by_staging_policy(): void
    {
        $tenant = Tenant::create([
            'name' => 'Clinic '.Str::random(4),
            'slug' => 'clinic-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'xoftware_org_id' => 'org-'.uniqid(),
        ]);

        TenantSubscription::create([
            'tenant_id' => $tenant->id,
            'plan_code' => 'clinic-pro',
            'status' => SubscriptionState::ACTIVE,
            'subscription_version' => 1,
            'effective_from' => now()->subDay(),
            'expires_at' => now()->addYear(),
            'entitlements' => ['emr' => true],
        ]);

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Main Branch',
            'slug' => 'main-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $delivery = NotificationDelivery::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'channel' => 'email',
            'event_type' => 'appointment.confirmed',
            'recipient_reference' => 'pa***t@example.test',
            'status' => 'pending',
            'idempotency_key' => 'idem-'.Str::uuid(),
        ]);

        config([
            'mail.default' => 'smtp',
            'mail.delivery_mode' => 'allowlist',
            'mail.allowed_recipients' => [],
            'mail.mailers.smtp.transport' => 'array',
        ]);

        $previousEnv = $this->app['env'];
        $this->app['env'] = 'staging';
        try {
            $job = new SendClinicTransactionalEmailJob(
                deliveryId: $delivery->id,
                tenantId: $tenant->id,
                recipientEmail: 'patient@example.test',
                clinicName: $tenant->name,
                branchName: $branch->name,
                emailSubject: 'Appointment Confirmed',
                heading: 'Appointment Confirmed',
                patientFirstName: 'Ana',
                introMessage: 'Confirmed.',
                branchId: $branch->id
            );

            app()->call([$job, 'handle']);

            $delivery->refresh();
            $this->assertSame('failed_terminal', $delivery->status);
            $this->assertStringContainsString('staging recipient safelist', (string) $delivery->last_error);
        } finally {
            $this->app['env'] = $previousEnv;
        }
    }

    public function test_transport_acceptance_marks_sent_only_until_provider_confirms_delivered(): void
    {
        $tenant = Tenant::create([
            'name' => 'Clinic '.Str::random(4),
            'slug' => 'clinic-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'xoftware_org_id' => 'org-'.uniqid(),
        ]);

        TenantSubscription::create([
            'tenant_id' => $tenant->id,
            'plan_code' => 'clinic-pro',
            'status' => SubscriptionState::ACTIVE,
            'subscription_version' => 1,
            'effective_from' => now()->subDay(),
            'expires_at' => now()->addYear(),
            'entitlements' => ['emr' => true],
        ]);

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Main Branch',
            'slug' => 'main-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $delivery = NotificationDelivery::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'channel' => 'email',
            'event_type' => 'appointment.confirmed',
            'recipient_reference' => 'pa***t@example.test',
            'status' => 'pending',
            'idempotency_key' => 'idem-'.Str::uuid(),
        ]);

        config([
            'mail.default' => 'smtp',
            'mail.delivery_mode' => 'operational',
            'mail.allowed_recipients' => [],
            'mail.mailers.smtp.transport' => 'array',
        ]);

        $job = new SendClinicTransactionalEmailJob(
            deliveryId: $delivery->id,
            tenantId: $tenant->id,
            recipientEmail: 'patient@example.test',
            clinicName: $tenant->name,
            branchName: $branch->name,
            emailSubject: 'Appointment Confirmed',
            heading: 'Appointment Confirmed',
            patientFirstName: 'Ana',
            introMessage: 'Confirmed.',
            branchId: $branch->id
        );

        app()->call([$job, 'handle']);

        $delivery->refresh();
        $this->assertSame('sent', $delivery->status);
        $this->assertNull($delivery->delivery_outcome);

        // Actual provider confirmation is required to mark delivered
        app(DeliveryStatusReconciler::class)->reconcile(
            tenantId: $tenant->id,
            channel: 'email',
            driver: 'smtp',
            providerAccountId: 'smtp-primary',
            providerMessageId: (string) $delivery->provider_message_id,
            eventType: 'delivered'
        );

        $this->assertSame('delivered', $delivery->fresh()->delivery_outcome);
    }

    public function test_delivery_error_persistence_redacts_emails_and_tokens(): void
    {
        $sanitized = TransactionalEmailService::sanitizeErrorMessage(
            'SMTP RCPT TO <patient.secret@example.com> failed for https://clinic.test/reset-password/raw_tok_999?token=secret_123'
        );

        $this->assertStringNotContainsString('patient.secret@example.com', $sanitized);
        $this->assertStringNotContainsString('raw_tok_999', $sanitized);
        $this->assertStringNotContainsString('secret_123', $sanitized);
        $this->assertStringContainsString('[REDACTED_EMAIL]', $sanitized);
        $this->assertStringContainsString('[REDACTED_TOKEN]', $sanitized);
    }

    public function test_delivery_error_persistence_redacts_emails_and_tokens(): void
    {
        $sanitized = \App\Domains\Notification\Services\TransactionalEmailService::sanitizeErrorMessage(
            'SMTP RCPT TO <patient.secret@example.com> failed for https://clinic.test/reset-password/raw_tok_999?token=secret_123'
        );

        $this->assertStringNotContainsString('patient.secret@example.com', $sanitized);
        $this->assertStringNotContainsString('raw_tok_999', $sanitized);
        $this->assertStringNotContainsString('secret_123', $sanitized);
        $this->assertStringContainsString('[REDACTED_EMAIL]', $sanitized);
        $this->assertStringContainsString('[REDACTED_TOKEN]', $sanitized);
    }
}
