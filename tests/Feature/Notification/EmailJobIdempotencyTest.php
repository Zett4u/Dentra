<?php

namespace Tests\Feature\Notification;

use App\Domains\Notification\Services\DeliveryStatusReconciler;
use App\Jobs\SendAppointmentConfirmationEmailJob;
use App\Jobs\SendClinicTransactionalEmailJob;
use App\Jobs\SendStaffPasswordResetEmailJob;
use App\Mail\ClinicTransactionalMail;
use App\Models\Branch;
use App\Models\NotificationDelivery;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use RuntimeException;
use Tests\TestCase;

class EmailJobIdempotencyTest extends TestCase
{
    use RefreshDatabase;

    private function createTenantAndBranch(string $slug = 'clinic-a'): array
    {
        $tenant = Tenant::create([
            'name' => ucfirst($slug),
            'slug' => $slug,
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Main Branch',
            'slug' => $slug.'-main',
            'code' => strtoupper(substr($slug, 0, 4)).'-MAIN',
            'is_default' => true,
            'is_active' => true,
            'reply_to_email' => "desk@{$slug}.example.test",
        ]);

        return [$tenant, $branch];
    }

    private function createDelivery(Tenant $tenant, Branch $branch, array $overrides = []): NotificationDelivery
    {
        return NotificationDelivery::create(array_merge([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'channel' => 'email',
            'event_type' => 'appointment.confirmed',
            'recipient_reference' => 'p***@example.test',
            'subject_summary' => 'Appointment Confirmed',
            'resource_type' => 'appointment',
            'resource_id' => 101,
            'idempotency_key' => (string) Str::uuid(),
            'status' => 'pending',
            'attempt_count' => 0,
            'lease_expires_at' => now()->addMinutes(5),
        ], $overrides));
    }

    private function makeJob(NotificationDelivery $delivery, ?int $tenantId = null, string $email = 'patient@example.test'): SendClinicTransactionalEmailJob
    {
        return new SendClinicTransactionalEmailJob(
            deliveryId: $delivery->id,
            tenantId: $tenantId ?? (int) $delivery->tenant_id,
            recipientEmail: $email,
            clinicName: 'Clinic A',
            branchName: 'Main Branch',
            emailSubject: 'Appointment Confirmed',
            heading: 'Appointment Confirmed',
            patientFirstName: 'Maria',
            introMessage: 'Your appointment is confirmed.',
            branchId: (int) $delivery->branch_id
        );
    }

    public function test_case_1_already_sent_delivery_is_not_resent(): void
    {
        Mail::fake();
        [$tenant, $branch] = $this->createTenantAndBranch();
        $delivery = $this->createDelivery($tenant, $branch, [
            'status' => 'sent',
            'provider_message_id' => 'msg_existing_1',
            'lease_expires_at' => null,
            'attempt_count' => 1,
        ]);

        $this->makeJob($delivery)->handle(app(SecurityAuditService::class));

        Mail::assertNothingSent();
        $fresh = $delivery->fresh();
        $this->assertSame('sent', $fresh->status);
        $this->assertSame(1, $fresh->attempt_count);
    }

    public function test_case_2_already_delivered_delivery_is_not_resent(): void
    {
        Mail::fake();
        [$tenant, $branch] = $this->createTenantAndBranch();
        $delivery = $this->createDelivery($tenant, $branch, [
            'status' => 'sent',
            'delivery_outcome' => 'delivered',
            'provider_message_id' => 'msg_delivered_1',
            'lease_expires_at' => null,
            'attempt_count' => 1,
        ]);

        $this->makeJob($delivery)->handle(app(SecurityAuditService::class));

        Mail::assertNothingSent();
        $fresh = $delivery->fresh();
        $this->assertSame('sent', $fresh->status);
        $this->assertSame('delivered', $fresh->delivery_outcome);
    }

    public function test_case_3_pending_delivery_sends_once_and_marks_sent_not_delivered(): void
    {
        Mail::fake();
        [$tenant, $branch] = $this->createTenantAndBranch();
        $delivery = $this->createDelivery($tenant, $branch, ['status' => 'pending']);

        $this->makeJob($delivery)->handle(app(SecurityAuditService::class));

        Mail::assertSent(ClinicTransactionalMail::class, 1);
        $fresh = $delivery->fresh();
        $this->assertSame('sent', $fresh->status);
        $this->assertNull($fresh->delivery_outcome);
        $this->assertSame(1, $fresh->attempt_count);
    }

    public function test_case_4_retryable_failure_respects_backoff_and_attempt_limit(): void
    {
        Mail::fake();
        [$tenant, $branch] = $this->createTenantAndBranch();

        // Unexpired backoff cannot be claimed prematurely
        $backedOff = $this->createDelivery($tenant, $branch, [
            'status' => 'failed_retryable',
            'attempt_count' => 1,
            'lease_expires_at' => now()->addSeconds(45),
        ]);
        $this->makeJob($backedOff)->handle(app(SecurityAuditService::class));
        Mail::assertNothingSent();

        // Expired backoff IS eligible and succeeds once
        $eligible = $this->createDelivery($tenant, $branch, [
            'status' => 'failed_retryable',
            'attempt_count' => 1,
            'lease_expires_at' => now()->subSecond(),
        ]);
        $this->makeJob($eligible)->handle(app(SecurityAuditService::class));
        Mail::assertSent(ClinicTransactionalMail::class, 1);
        $this->assertSame('sent', $eligible->fresh()->status);
        $this->assertSame(2, $eligible->fresh()->attempt_count);

        // Exhausted attempts (attempt_count >= 3) are not claimed
        $exhausted = $this->createDelivery($tenant, $branch, [
            'status' => 'failed_retryable',
            'attempt_count' => 3,
            'lease_expires_at' => now()->subSecond(),
        ]);
        $this->makeJob($exhausted)->handle(app(SecurityAuditService::class));
        Mail::assertSent(ClinicTransactionalMail::class, 1);
    }

    public function test_case_5_terminal_failure_is_not_resent(): void
    {
        Mail::fake();
        [$tenant, $branch] = $this->createTenantAndBranch();
        $delivery = $this->createDelivery($tenant, $branch, [
            'status' => 'failed_terminal',
            'last_error' => 'Outbound email blocked by staging recipient safelist.',
            'lease_expires_at' => null,
            'attempt_count' => 1,
        ]);

        $this->makeJob($delivery)->handle(app(SecurityAuditService::class));

        Mail::assertNothingSent();
        $this->assertSame('failed_terminal', $delivery->fresh()->status);
        $this->assertSame(1, $delivery->fresh()->attempt_count);
    }

    public function test_case_6_duplicate_job_execution_never_sends_twice(): void
    {
        Mail::fake();
        [$tenant, $branch] = $this->createTenantAndBranch();
        $delivery = $this->createDelivery($tenant, $branch, ['status' => 'pending']);

        $job = $this->makeJob($delivery);
        $job->handle(app(SecurityAuditService::class));
        $job->handle(app(SecurityAuditService::class));

        Mail::assertSent(ClinicTransactionalMail::class, 1);
        $this->assertSame(1, $delivery->fresh()->attempt_count);

        // Password reset job with deliveryId is equally protected against duplicate execution
        $resetDelivery = $this->createDelivery($tenant, $branch, [
            'event_type' => 'staff.password_reset',
            'status' => 'pending',
        ]);
        $resetJob = new SendStaffPasswordResetEmailJob(
            recipientEmail: 'staff@example.test',
            clinicName: 'Clinic A',
            branchName: 'Main Branch',
            patientFirstName: 'Dr. Ana',
            introMessage: 'Reset password',
            details: [],
            actionUrl: 'https://clinic.example.test/reset-password/secret-token-123',
            footerNote: 'Clinic A',
            tenantId: $tenant->id,
            deliveryId: $resetDelivery->id,
            branchId: $branch->id
        );
        $resetJob->handle();
        $resetJob->handle();

        Mail::assertSent(ClinicTransactionalMail::class, 2);
        $this->assertSame(1, $resetDelivery->fresh()->attempt_count);
    }

    public function test_case_7_concurrent_active_lease_blocks_second_worker_until_expired(): void
    {
        Mail::fake();
        [$tenant, $branch] = $this->createTenantAndBranch();
        $delivery = $this->createDelivery($tenant, $branch, [
            'status' => 'processing',
            'claim_token' => 'worker-1-lease',
            'lease_expires_at' => now()->addMinutes(4),
            'attempt_count' => 1,
        ]);

        // Second worker cannot claim active lease
        $this->assertNull(NotificationDelivery::claimForDispatch($delivery->id, $tenant->id));
        $this->makeJob($delivery)->handle(app(SecurityAuditService::class));
        Mail::assertNothingSent();

        // Once lease expires (e.g. worker crashed), a new worker can reclaim atomically
        $delivery->update(['lease_expires_at' => now()->subSecond()]);
        $this->makeJob($delivery)->handle(app(SecurityAuditService::class));
        Mail::assertSent(ClinicTransactionalMail::class, 1);
        $this->assertSame('sent', $delivery->fresh()->status);
    }

    public function test_case_8_cross_tenant_job_cannot_claim_other_tenants_delivery(): void
    {
        Mail::fake();
        [$tenantA, $branchA] = $this->createTenantAndBranch('clinic-alpha');
        [$tenantB] = $this->createTenantAndBranch('clinic-beta');

        $deliveryA = $this->createDelivery($tenantA, $branchA, ['status' => 'pending']);

        $this->makeJob($deliveryA, tenantId: $tenantB->id)->handle(app(SecurityAuditService::class));

        Mail::assertNothingSent();
        $this->assertSame('pending', $deliveryA->fresh()->status);
        $this->assertSame(0, $deliveryA->fresh()->attempt_count);
    }

    public function test_case_9_reconciliation_marks_delivered_without_resending(): void
    {
        Mail::fake();
        [$tenant, $branch] = $this->createTenantAndBranch();
        $delivery = $this->createDelivery($tenant, $branch, ['status' => 'pending']);

        $this->makeJob($delivery)->handle(app(SecurityAuditService::class));
        Mail::assertSent(ClinicTransactionalMail::class, 1);

        $fresh = $delivery->fresh();
        $this->assertSame('sent', $fresh->status);

        app(DeliveryStatusReconciler::class)->reconcile(
            tenantId: $tenant->id,
            channel: 'email',
            driver: 'smtp',
            providerAccountId: 'site4now_main',
            providerMessageId: $fresh->provider_message_id,
            eventType: 'delivered'
        );
        $this->assertSame('delivered', $fresh->fresh()->delivery_outcome);

        // Re-running job after reconciliation does not resend
        $this->makeJob($delivery)->handle(app(SecurityAuditService::class));
        Mail::assertSent(ClinicTransactionalMail::class, 1);
    }

    public function test_case_10_exception_and_audit_log_redact_phi_and_tokens(): void
    {
        [$tenant, $branch] = $this->createTenantAndBranch();
        $delivery = $this->createDelivery($tenant, $branch, ['status' => 'pending']);

        Mail::shouldReceive('to')->once()->andThrow(new RuntimeException(
            'SMTP failed for patient.phi@example.ph with https://clinic.test/reset-password/supersecrettoken123 and Bearer jwt.secret.token'
        ));

        $this->makeJob($delivery, email: 'patient.phi@example.ph')->handle(app(SecurityAuditService::class));

        $fresh = $delivery->fresh();
        $this->assertSame('failed_retryable', $fresh->status);
        $this->assertStringNotContainsString('patient.phi@example.ph', (string) $fresh->last_error);
        $this->assertStringNotContainsString('supersecrettoken123', (string) $fresh->last_error);
        $this->assertStringNotContainsString('jwt.secret.token', (string) $fresh->last_error);
        $this->assertStringContainsString('[REDACTED_EMAIL]', (string) $fresh->last_error);
        $this->assertStringContainsString('[REDACTED_TOKEN]', (string) $fresh->last_error);

        $event = SecurityAuditEvent::where('action', 'email.transactional_failed')->latest('id')->first();
        $this->assertNotNull($event);
        $this->assertStringNotContainsString('patient.phi@example.ph', json_encode($event->context));
        $this->assertStringNotContainsString('supersecrettoken123', json_encode($event->context));
    }

    public function test_case_11_rethrowing_jobs_back_off_at_least_as_long_as_the_retry_lease(): void
    {
        // These jobs rethrow, so Laravel retries them; without a backoff the retry lands inside the 60s
        // failed_retryable lease, claimForDispatch() refuses it, and the delivery silently stalls.
        $reset = new SendStaffPasswordResetEmailJob('s@example.test', 'C', 'B', 'Ana', 'x', [], 'https://c.test/r/t', 'f', 1, 1, 1);
        $confirm = new SendAppointmentConfirmationEmailJob(1, 1, 'raw', 1, 1);

        $this->assertGreaterThanOrEqual(60, $reset->backoff());
        $this->assertGreaterThanOrEqual(60, $confirm->backoff());
    }

    public function test_case_12_permanent_smtp_error_marks_failed_terminal_immediately_without_retry(): void
    {
        [$tenant, $branch] = $this->createTenantAndBranch();
        $delivery = $this->createDelivery($tenant, $branch, ['status' => 'pending']);

        Mail::shouldReceive('to')->once()->andThrow(new RuntimeException(
            '550 5.1.1 <bad.user@example.ph>: Recipient address rejected: User unknown'
        ));

        $this->makeJob($delivery, email: 'bad.user@example.ph')->handle(app(SecurityAuditService::class));

        $fresh = $delivery->fresh();
        $this->assertSame('failed_terminal', $fresh->status);
        $this->assertSame('confirmed_failed', $fresh->delivery_outcome);
        $this->assertStringContainsString('Permanent delivery failure:', (string) $fresh->last_error);
        $this->assertStringNotContainsString('bad.user@example.ph', (string) $fresh->last_error);

        // Historical terminal record must never claim or replay on re-run (Mockery ->once() would fail if Mail::to is called)
        $this->makeJob($fresh, email: 'bad.user@example.ph')->handle(app(SecurityAuditService::class));
        $this->assertSame('failed_terminal', $fresh->fresh()->status);
        $this->assertSame(1, $fresh->fresh()->attempt_count);
    }

    public function test_case_13_exhausted_transient_failures_transition_to_failed_terminal_with_backoff(): void
    {
        [$tenant, $branch] = $this->createTenantAndBranch();
        $delivery = $this->createDelivery($tenant, $branch, [
            'status' => 'failed_retryable',
            'attempt_count' => 2,
            'lease_expires_at' => now()->subMinute(),
        ]);

        Mail::shouldReceive('to')->once()->andThrow(new RuntimeException(
            'Connection timed out after 30 seconds'
        ));

        $this->makeJob($delivery)->handle(app(SecurityAuditService::class));

        $fresh = $delivery->fresh();
        $this->assertSame(3, $fresh->attempt_count);
        $this->assertSame('failed_terminal', $fresh->status);
        $this->assertSame('confirmed_failed', $fresh->delivery_outcome);
        $this->assertStringContainsString('Max delivery attempts exceeded:', (string) $fresh->last_error);
    }
}
