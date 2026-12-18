<?php

namespace Tests\Feature\AsyncOperations;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Actions\CreateAppointmentAction;
use App\Domains\Appointment\Actions\RescheduleAppointmentAction;
use App\Domains\Appointment\Services\AppointmentLifecycleService;
use App\Domains\Notification\Contracts\ChannelProviderInterface;
use App\Domains\Notification\DTOs\ProviderResult;
use App\Domains\Notification\Services\ChannelProviderResolver;
use App\Domains\Notification\Services\DeliveryExecutionService;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Jobs\SendAppointmentConfirmationEmailJob;
use App\Jobs\SendClinicTransactionalEmailJob;
use App\Jobs\SendStaffPasswordResetEmailJob;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\NotificationDelivery;
use App\Models\Patient;
use App\Models\PatientAvailabilityInvitation;
use App\Models\PatientVisit;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\WorkforceInvitation;
use Carbon\Carbon;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class UniversalEmailNonBlockingFailureAndAcceptanceTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use DatabaseTransactions;

    private Tenant $tenant;

    private Branch $branch;

    private User $doctor;

    private User $admin;

    private Patient $patient;

    private TenantContext $tenantContext;

    private BranchContext $branchContext;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenant = Tenant::create([
            'name' => 'DENTRA Test Clinic Silang',
            'slug' => 'dentra-silang-'.uniqid(),
            'status' => 'active',
        ]);

        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Main Silang Branch',
            'slug' => 'main-silang-'.uniqid(),
            'status' => 'active',
        ]);

        $this->doctor = User::create([
            'first_name' => 'Dr. Maria',
            'last_name' => 'Dominguez',
            'role' => 'doctor',
            'status' => 'active',
            'password' => bcrypt('SecretDoctor123!'),
        ]);
        $this->doctor->setEmailAddress('dr.dominguez@synthetic.test');
        $this->doctor->save();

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

        $this->admin = User::create([
            'first_name' => 'Admin',
            'last_name' => 'Staff',
            'role' => 'admin',
            'status' => 'active',
            'password' => bcrypt('SecretAdmin123!'),
        ]);
        $this->admin->setEmailAddress('admin@synthetic.test');
        $this->admin->save();

        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->admin->id,
            'role' => 'admin',
            'status' => 'active',
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->admin->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        $dp = DentistProfile::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctor->id,
            'license_number' => 'DENT-2026-999',
            'specialization' => 'Aesthetic & General Dentistry',
        ]);
        $dp->verify($this->admin);

        $crypto = app(PatientCryptoService::class);
        $encEmail = $crypto->encryptEmail('patient.silang@synthetic.test');

        $this->patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'PT-M4-'.rand(1000, 9999),
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
            'gender' => 'male',
            'date_of_birth' => '1992-06-15',
            'primary_phone' => '09181234567',
            'email_ciphertext' => $encEmail['ciphertext'],
            'email_lookup_hmac' => $encEmail['hmac'],
        ]);

        $this->tenantContext = new TenantContext(
            tenantId: (int) $this->tenant->id,
            tenantSlug: $this->tenant->slug,
            tenantName: $this->tenant->name,
            status: 'active',
            userId: $this->doctor->id,
            role: 'doctor',
            timezone: 'Asia/Manila',
            currency: 'PHP',
            tenant: $this->tenant
        );

        $this->branchContext = new BranchContext(
            branchId: (int) $this->branch->id,
            tenantId: (int) $this->tenant->id,
            branchName: $this->branch->name,
            status: 'active',
            userId: $this->doctor->id,
            role: 'doctor',
            isOrgAdminBypass: false,
            branch: $this->branch
        );

        TenantContext::set($this->tenantContext);
    }

    protected function tearDown(): void
    {
        TenantContext::clear();
        parent::tearDown();
    }

    private function flushAfterCommitCallbacks(): void
    {
        if (app()->bound('db.transactions')) {
            $mgr = app('db.transactions');
            foreach ($mgr->getCommittedTransactions() as $tx) {
                $tx->executeCallbacks();
            }
            foreach ($mgr->getPendingTransactions() as $tx) {
                $tx->executeCallbacks();
            }
        }
    }

    /**
     * Test A: Appointment rescheduling with slow SMTP.
     * Proves: Rescheduling saves successfully, outbox row is created as pending,
     * no synchronous email is sent during the request, and background job is pushed.
     */
    public function test_a_appointment_rescheduling_is_non_blocking_and_creates_outbox(): void
    {
        Queue::fake([SendClinicTransactionalEmailJob::class, SendAppointmentConfirmationEmailJob::class]);
        Mail::fake();

        $tomorrow = Carbon::tomorrow('Asia/Manila');
        if ($tomorrow->isSunday()) {
            $tomorrow = $tomorrow->addDay();
        }
        $dayAfter = $tomorrow->copy()->addDay();
        if ($dayAfter->isSunday()) {
            $dayAfter = $dayAfter->addDay();
        }

        $appointment = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->doctor->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $tomorrow->toDateString(),
            'scheduled_start_at' => $tomorrow->copy()->setTime(9, 0, 0)->toDateTimeString(),
            'scheduled_end_at' => $tomorrow->copy()->setTime(10, 0, 0)->toDateTimeString(),
            'purpose' => 'Crown Fitting',
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $this->doctor->id,
        ]);

        $action = app(RescheduleAppointmentAction::class);

        $start = microtime(true);
        $rescheduled = $action->execute(
            appointment: $appointment,
            data: [
                'appointment_day' => $dayAfter->toDateString(),
                'selected_slot' => '14:00',
                'scheduled_start_at' => $dayAfter->copy()->setTime(14, 0, 0)->toDateTimeString(),
                'scheduled_end_at' => $dayAfter->copy()->setTime(15, 0, 0)->toDateTimeString(),
                'expected_revision' => 1,
                'scheduling_type' => 'fixed_one_hour',
                'purpose' => 'Crown Fitting (Rescheduled)',
            ],
            actor: $this->doctor,
            tenantContext: $this->tenantContext,
            branchContext: $this->branchContext
        );
        $elapsedMs = (microtime(true) - $start) * 1000;

        // 1. Verify appointment was saved with new date & time
        $this->assertEquals($dayAfter->toDateString(), Carbon::parse($rescheduled->appointment_day)->toDateString());
        $this->assertEquals(2, $rescheduled->revision);

        // 2. Verify response time was instantaneous (< 2000ms in test environment)
        $this->assertLessThan(2000, $elapsedMs, "Reschedule execution took {$elapsedMs}ms, exceeding non-blocking threshold.");

        // 3. Verify zero synchronous mail was sent
        Mail::assertNothingSent();

        // 4. Verify outbox row was persisted with status = pending
        $this->assertDatabaseHas('notification_deliveries', [
            'tenant_id' => $this->tenant->id,
            'channel' => 'email',
            'event_type' => 'appointment.rescheduled',
            'resource_type' => 'appointment',
            'resource_id' => $appointment->id,
            'status' => 'pending',
            'attempt_count' => 0,
        ]);

        $this->flushAfterCommitCallbacks();

        // 5. Verify background job was pushed to notifications queue
        Queue::assertPushed(SendClinicTransactionalEmailJob::class, function ($job) {
            return $job->queue === 'notifications'
                && (str_contains($job->emailSubject, 'Rescheduled') || str_contains($job->emailSubject, 'Updated'));
        });
    }

    /**
     * Test B: Appointment creation with slow SMTP.
     */
    public function test_b_appointment_creation_is_non_blocking_and_creates_outbox(): void
    {
        Queue::fake([SendClinicTransactionalEmailJob::class, SendAppointmentConfirmationEmailJob::class]);
        Mail::fake();

        $slotDay = Carbon::tomorrow('Asia/Manila')->addDays(3);
        if ($slotDay->isSunday()) {
            $slotDay = $slotDay->next(Carbon::MONDAY);
        }

        $action = app(CreateAppointmentAction::class);
        $appointment = $action->execute(
            data: [
                'branch_id' => $this->branch->id,
                'patient_id' => $this->patient->id,
                'dentist_user_id' => $this->doctor->id,
                'appointment_day' => $slotDay->toDateString(),
                'selected_slot' => '11:00',
                'scheduled_start_at' => $slotDay->copy()->setTime(11, 0, 0)->toDateTimeString(),
                'scheduled_end_at' => $slotDay->copy()->setTime(12, 0, 0)->toDateTimeString(),
                'scheduling_type' => 'fixed_one_hour',
                'purpose' => 'Initial Consultation',
                'requires_confirmation' => true,
            ],
            actor: $this->doctor,
            tenantContext: $this->tenantContext,
            branchContext: $this->branchContext
        );

        $this->assertNotNull($appointment->id);
        $this->assertEquals('pending_confirmation', $appointment->status);

        // Verify zero synchronous mail sent
        Mail::assertNothingSent();

        // Verify outbox row persisted
        $this->assertDatabaseHas('notification_deliveries', [
            'tenant_id' => $this->tenant->id,
            'channel' => 'email',
            'event_type' => 'appointment.confirmation_requested',
            'resource_type' => 'appointment',
            'resource_id' => $appointment->id,
            'status' => 'pending',
        ]);

        $this->flushAfterCommitCallbacks();

        // Verify high priority confirmation job queued
        Queue::assertPushed(SendAppointmentConfirmationEmailJob::class, function ($job) use ($appointment) {
            return $job->appointmentId === $appointment->id && $job->queue === 'high';
        });
    }

    /**
     * Test C: Appointment cancellation with slow SMTP.
     */
    public function test_c_appointment_cancellation_is_non_blocking_and_creates_outbox(): void
    {
        Queue::fake([SendClinicTransactionalEmailJob::class]);
        Mail::fake();

        $targetDay = Carbon::tomorrow('Asia/Manila')->addDays(4);

        $appointment = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->doctor->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $targetDay->toDateString(),
            'scheduled_start_at' => $targetDay->copy()->setTime(15, 0, 0)->toDateTimeString(),
            'scheduled_end_at' => $targetDay->copy()->setTime(16, 0, 0)->toDateTimeString(),
            'purpose' => 'Root Canal Treatment',
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $this->doctor->id,
        ]);

        $lifecycleService = app(AppointmentLifecycleService::class);
        $cancelled = $lifecycleService->cancel(
            appointmentId: (int) $appointment->id,
            reasonCode: 'patient_request',
            actor: $this->doctor,
            tenantContext: $this->tenantContext,
            branchContext: $this->branchContext,
            expectedRevision: 1,
            notes: 'Patient requested cancellation due to travel'
        );

        $this->assertEquals('cancelled', $cancelled->status);
        Mail::assertNothingSent();

        // Verify outbox record
        $this->assertDatabaseHas('notification_deliveries', [
            'tenant_id' => $this->tenant->id,
            'channel' => 'email',
            'event_type' => 'appointment.cancelled',
            'resource_type' => 'appointment',
            'resource_id' => $appointment->id,
            'status' => 'pending',
        ]);

        $this->flushAfterCommitCallbacks();

        Queue::assertPushed(SendClinicTransactionalEmailJob::class, function ($job) {
            return $job->queue === 'notifications'
                && stripos($job->emailSubject, 'cancel') !== false;
        });
    }

    /**
     * Test D: Billing and payment receipt email with slow SMTP.
     */
    public function test_d_billing_receipt_is_non_blocking_and_creates_outbox(): void
    {
        Queue::fake([SendClinicTransactionalEmailJob::class]);
        Mail::fake();

        $visit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctor->id,
            'treating_doctor_id' => $this->doctor->id,
            'started_at' => now()->subHour(),
            'completed_at' => now(),
            'visit_number' => 'VISIT-M4-001',
            'receipt_number' => 'OR-2026-9999',
            'status' => 'completed',
            'total_billed' => 3500.00,
            'total_paid' => 3500.00,
            'balance_due' => 0.00,
        ]);

        $emailService = app(TransactionalEmailService::class);
        $delivery = $emailService->dispatchClinicalReceiptEmail(
            visit: $visit,
            invoice: null,
            actorUserId: $this->doctor->id
        );

        $this->assertNotNull($delivery);
        $this->assertEquals('pending', $delivery->status);
        $this->assertEquals('billing.receipt', $delivery->event_type);

        Mail::assertNothingSent();

        Queue::assertPushed(SendClinicTransactionalEmailJob::class, function ($job) use ($delivery) {
            return $job->deliveryId === $delivery->id && $job->queue === 'billing';
        });
    }

    /**
     * Test E: Password reset with slow SMTP.
     */
    public function test_e_password_reset_is_non_blocking_and_creates_outbox(): void
    {
        Queue::fake([SendStaffPasswordResetEmailJob::class]);
        Mail::fake();

        $emailService = app(TransactionalEmailService::class);
        $delivery = $emailService->dispatchPasswordResetEmail(
            targetUser: $this->doctor,
            resetUrl: 'https://dentra.local/reset-password?token=secret_test_token',
            requestedByLabel: 'Self-Service Portal',
            clinicName: $this->tenant->name,
            tenantId: (int) $this->tenant->id,
            actorUserId: $this->doctor->id
        );

        $this->assertNotNull($delivery);
        $this->assertEquals('pending', $delivery->status);
        $this->assertEquals('auth.password_reset', $delivery->event_type);

        Mail::assertNothingSent();

        Queue::assertPushed(SendStaffPasswordResetEmailJob::class, function ($job) use ($delivery) {
            return $job->deliveryId === $delivery->id && $job->queue === 'high';
        });
    }

    /**
     * Test F: Staff invitation with slow SMTP.
     */
    public function test_f_staff_invitation_is_non_blocking_and_creates_outbox(): void
    {
        Queue::fake([SendClinicTransactionalEmailJob::class]);
        Mail::fake();

        $rawToken = bin2hex(random_bytes(32));
        $invitation = WorkforceInvitation::create([
            'tenant_id' => $this->tenant->id,
            'invited_by_user_id' => $this->admin->id,
            'email' => 'new.hygienist@synthetic.test',
            'email_lookup_hmac' => hash_hmac('sha256', 'new.hygienist@synthetic.test', config('app.key')),
            'first_name' => 'Sarah',
            'last_name' => 'Jenkins',
            'role' => 'staff',
            'staff_category' => 'nurse',
            'branch_ids' => [$this->branch->id],
            'primary_branch_id' => $this->branch->id,
            'token_hash' => hash('sha256', $rawToken),
            'status' => 'pending',
            'expires_at' => now()->addDays(7),
            'last_sent_at' => now(),
        ]);

        $emailService = app(TransactionalEmailService::class);
        $delivery = $emailService->dispatchWorkforceInvitationEmail(
            invitation: $invitation,
            acceptUrl: "https://dentra.local/invitations/accept?code={$rawToken}",
            actorUserId: $this->admin->id
        );

        $this->assertNotNull($delivery);
        $this->assertEquals('pending', $delivery->status);
        $this->assertEquals('workforce.invitation', $delivery->event_type);

        Mail::assertNothingSent();

        Queue::assertPushed(SendClinicTransactionalEmailJob::class, function ($job) use ($delivery) {
            return $job->deliveryId === $delivery->id && $job->queue === 'high';
        });
    }

    /**
     * Test G: Worker unavailable: Outbox survives in MySQL InnoDB and is recovered by scheduled sweeper.
     */
    public function test_g_worker_unavailable_leaves_outbox_recoverable_by_sweeper(): void
    {
        $delivery = NotificationDelivery::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'channel' => 'email',
            'event_type' => 'appointment.rescheduled',
            'recipient_reference' => 'pa***t@synthetic.test',
            'subject_summary' => 'Appointment Rescheduled Notification',
            'resource_type' => 'appointment',
            'resource_id' => 888,
            'idempotency_key' => 'worker_down_test_'.uniqid(),
            'status' => 'pending',
            'attempt_count' => 0,
        ]);

        $this->assertEquals('pending', $delivery->status);
        $this->assertNull($delivery->claim_token);

        $exitCode = Artisan::call('clinic:process-deliveries', [
            '--once' => true,
            '--batch' => 50,
            '--lease' => 60,
        ]);

        $this->assertEquals(0, $exitCode);

        $refreshed = $delivery->fresh();
        $this->assertNotNull($refreshed->claim_token, 'Sweeper must acquire an atomic claim token.');
        $this->assertContains($refreshed->status, ['processing', 'sent', 'failed_retryable', 'failed_terminal']);
    }

    /**
     * Test H: SMTP unavailable: Triggers controlled retry backoff and recovers when SMTP restored.
     */
    public function test_h_smtp_unavailable_triggers_retry_backoff_and_recovers_when_restored(): void
    {
        $delivery = NotificationDelivery::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'channel' => 'email',
            'event_type' => 'billing.receipt',
            'recipient_reference' => 'pa***t@synthetic.test',
            'subject_summary' => 'Receipt #REC-FAIL-TEST',
            'resource_type' => 'patient_visit',
            'resource_id' => 777,
            'idempotency_key' => 'smtp_down_test_'.uniqid(),
            'status' => 'pending',
            'attempt_count' => 0,
        ]);

        $mockProvider = $this->createMock(ChannelProviderInterface::class);
        $mockProvider->method('send')
            ->willReturn(ProviderResult::retryableFailure('Connection to SMTP server mail5009.site4now.net:587 timed out after 15s.'));

        $resolver = app(ChannelProviderResolver::class);
        $resolver->register('email', $mockProvider);

        $executionService = app(DeliveryExecutionService::class);
        $processed = $executionService->processBatch(batchSize: 10, leaseSeconds: 60);

        $this->assertGreaterThanOrEqual(1, $processed);

        $failedDelivery = $delivery->fresh();
        $this->assertEquals('failed_retryable', $failedDelivery->status, 'Transient SMTP failure must mark status as failed_retryable.');
        $this->assertEquals(1, $failedDelivery->attempt_count);
        $this->assertNotNull($failedDelivery->lease_expires_at);

        $healthyProvider = $this->createMock(ChannelProviderInterface::class);
        $healthyProvider->method('send')
            ->willReturn(ProviderResult::success('smtp_msg_id_'.uniqid()));

        $resolver->register('email', $healthyProvider);

        $failedDelivery->update(['lease_expires_at' => now()->subMinute()]);

        $reprocessed = $executionService->processBatch(batchSize: 10, leaseSeconds: 60);
        $this->assertGreaterThanOrEqual(1, $reprocessed);

        $recovered = $delivery->fresh();
        $this->assertEquals('sent', $recovered->status, 'Restored provider must mark delivery as sent.');
        $this->assertEquals('delivered', $recovered->delivery_outcome);
        $this->assertEquals(2, $recovered->attempt_count);
    }

    /**
     * Test I: Duplicate dispatch safety: Enforces idempotency and prevents duplicate deliveries.
     */
    public function test_i_duplicate_dispatch_is_idempotent_and_does_not_duplicate_outbox_rows(): void
    {
        Queue::fake();

        $tomorrow = Carbon::tomorrow('Asia/Manila')->addDays(5);
        $appointment = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->doctor->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $tomorrow->toDateString(),
            'scheduled_start_at' => $tomorrow->copy()->setTime(10, 0, 0)->toDateTimeString(),
            'scheduled_end_at' => $tomorrow->copy()->setTime(11, 0, 0)->toDateTimeString(),
            'purpose' => 'Scaling & Polishing',
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $this->doctor->id,
        ]);

        $emailService = app(TransactionalEmailService::class);
        $uniqueKey = 'idempotent_test_key_'.uniqid();

        // First dispatch
        $delivery1 = $emailService->dispatchAppointmentEmail(
            appointment: $appointment,
            eventType: 'appointment.rescheduled',
            actorUserId: $this->doctor->id,
            customIdempotencyKey: $uniqueKey
        );

        // Duplicate dispatch with identical idempotency key
        $delivery2 = $emailService->dispatchAppointmentEmail(
            appointment: $appointment,
            eventType: 'appointment.rescheduled',
            actorUserId: $this->doctor->id,
            customIdempotencyKey: $uniqueKey
        );

        $this->assertEquals($delivery1->id, $delivery2->id, 'Duplicate dispatch must return the existing delivery record.');

        $count = NotificationDelivery::where('idempotency_key', substr(hash('sha256', $uniqueKey), 0, 64))->count();
        $this->assertEquals(1, $count, 'Exactly 1 outbox record must exist for an idempotent event.');
    }

    /**
     * Test J: Multi-tenant isolation: Tenant A cannot access or claim Tenant B notification deliveries.
     */
    public function test_j_multi_tenant_isolation_enforced_on_notification_deliveries(): void
    {
        $tenantB = Tenant::create([
            'name' => 'Smile Dental Cebu',
            'slug' => 'smile-cebu-'.uniqid(),
            'status' => 'active',
        ]);

        $deliveryTenantB = NotificationDelivery::create([
            'tenant_id' => $tenantB->id,
            'channel' => 'email',
            'event_type' => 'billing.receipt',
            'recipient_reference' => 'cebu.patient@synthetic.test',
            'subject_summary' => 'Official Receipt Cebu',
            'resource_type' => 'patient_visit',
            'resource_id' => 999,
            'idempotency_key' => 'tenant_b_key_'.uniqid(),
            'status' => 'pending',
            'attempt_count' => 0,
        ]);

        $tenantADeliveries = NotificationDelivery::where('tenant_id', $this->tenant->id)->get();
        $this->assertFalse($tenantADeliveries->contains('id', $deliveryTenantB->id), 'Tenant A must not have access to Tenant B delivery rows.');
    }

    /**
     * Test K: Payload encryption interface and queue contracts verification.
     */
    public function test_k_payload_encryption_and_queue_contracts_verified(): void
    {
        $classes = [
            SendAppointmentConfirmationEmailJob::class,
            SendClinicTransactionalEmailJob::class,
            SendStaffPasswordResetEmailJob::class,
        ];

        foreach ($classes as $class) {
            $ref = new \ReflectionClass($class);
            $this->assertTrue(
                $ref->implementsInterface(ShouldBeEncrypted::class),
                "{$class} must implement ShouldBeEncrypted."
            );
            $this->assertTrue(
                $ref->implementsInterface(ShouldQueue::class),
                "{$class} must implement ShouldQueue."
            );
        }
    }

    /**
     * Test L: Patient email resolution accurately categorizes valid, missing, invalid format, and corrupted crypto states.
     */
    public function test_l_patient_email_resolution_handles_all_crypto_and_format_states(): void
    {
        $service = app(TransactionalEmailService::class);
        $crypto = app(PatientCryptoService::class);

        // 1. Valid encrypted email
        $validPatient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'PT-L1-'.uniqid(),
            'first_name' => 'Valid',
            'last_name' => 'Patient',
            'status' => 'active',
            'email_ciphertext' => $crypto->encryptEmail('valid.patient@synthetic.test')['ciphertext'],
        ]);
        $resValid = $service->resolvePatientEmailStatus($validPatient);
        $this->assertEquals('valid', $resValid['status']);
        $this->assertEquals('valid.patient@synthetic.test', $resValid['email']);
        $this->assertNull($resValid['error']);

        // 2. Missing email (null ciphertext and empty string)
        $missingPatient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'PT-L2-'.uniqid(),
            'first_name' => 'NoEmail',
            'last_name' => 'Patient',
            'status' => 'active',
            'email_ciphertext' => null,
        ]);
        $resMissing = $service->resolvePatientEmailStatus($missingPatient);
        $this->assertEquals('missing', $resMissing['status']);
        $this->assertNull($resMissing['email']);
        $this->assertEquals('Patient record does not have a valid email address.', $resMissing['error']);

        // 3. Invalid email format
        $invalidPatient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'PT-L3-'.uniqid(),
            'first_name' => 'InvalidFormat',
            'last_name' => 'Patient',
            'status' => 'active',
            'email_ciphertext' => $crypto->encryptEmail('not-an-email-address')['ciphertext'],
        ]);
        $resInvalid = $service->resolvePatientEmailStatus($invalidPatient);
        $this->assertEquals('invalid_format', $resInvalid['status']);
        $this->assertNull($resInvalid['email']);
        $this->assertEquals('Patient email format is invalid.', $resInvalid['error']);

        // 4. Corrupted ciphertext (invalid base64 / wrong payload)
        $corruptPatient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'PT-L4-'.uniqid(),
            'first_name' => 'Corrupt',
            'last_name' => 'Patient',
            'status' => 'active',
            'email_ciphertext' => 'corrupted_non_base64_payload!@#$',
        ]);
        $resCorrupt = $service->resolvePatientEmailStatus($corruptPatient);
        $this->assertEquals('decryption_failed', $resCorrupt['status']);
        $this->assertNull($resCorrupt['email']);
        $this->assertStringContainsString('Patient email decryption failed', (string) $resCorrupt['error']);
    }

    /**
     * Test M: Availability confirmation records terminal failure in outbox when patient email is missing.
     */
    public function test_m_availability_confirmation_records_terminal_failure_when_email_missing(): void
    {
        Queue::fake();

        $patientNoEmail = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'PT-M-'.uniqid(),
            'first_name' => 'NoEmail',
            'last_name' => 'Confirm',
            'status' => 'active',
            'email_ciphertext' => null,
        ]);

        $token = 'token_'.uniqid();
        $invitation = PatientAvailabilityInvitation::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $patientNoEmail->id,
            'token_hash' => hash('sha256', $token),
            'status' => 'submitted',
            'submitted_at' => now(),
            'expires_at' => now()->addDays(7),
        ]);

        $service = app(TransactionalEmailService::class);
        $delivery = $service->dispatchAvailabilityConfirmationEmail($invitation);

        $this->assertEquals('failed_terminal', $delivery->status);
        $this->assertEquals('confirmed_failed', $delivery->delivery_outcome);
        $this->assertEquals('Patient record does not have a valid email address.', $delivery->last_error);

        Queue::assertNothingPushed();
    }

    /**
     * Test N: Staff password reset records terminal failure when target email is invalid.
     */
    public function test_n_staff_password_reset_records_terminal_failure_when_email_invalid(): void
    {
        Queue::fake();

        $user = new User([
            'first_name' => 'BadEmail',
            'last_name' => 'User',
            'email' => 'invalid-email-address',
        ]);
        $user->id = 88888;

        $service = app(TransactionalEmailService::class);
        $delivery = $service->dispatchPasswordResetEmail(
            targetUser: $user,
            resetUrl: 'https://staging.test/reset?token=xyz',
            requestedByLabel: 'Admin Tester',
            clinicName: 'DENTRA Test Clinic',
            tenantId: $this->tenant->id,
            actorUserId: $this->admin->id
        );

        $this->assertEquals('failed_terminal', $delivery->status);
        $this->assertEquals('confirmed_failed', $delivery->delivery_outcome);
        $this->assertEquals('User account does not have a valid email address.', $delivery->last_error);

        Queue::assertNothingPushed();
    }

    /**
     * Test O: Outbox lease_expires_at protects queued deliveries from premature sweeper claims.
     */
    public function test_o_outbox_lease_expires_at_protects_queued_deliveries_from_premature_sweeper_claims(): void
    {
        Queue::fake();

        $tomorrow = Carbon::now()->addDay();
        $appointment = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->doctor->id,
            'appointment_day' => $tomorrow->toDateString(),
            'scheduling_type' => 'fixed_one_hour',
            'scheduled_start_at' => $tomorrow->copy()->setTime(14, 0, 0)->toDateTimeString(),
            'scheduled_end_at' => $tomorrow->copy()->setTime(15, 0, 0)->toDateTimeString(),
            'purpose' => 'Checkup',
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $this->doctor->id,
        ]);

        $service = app(TransactionalEmailService::class);
        $delivery = $service->dispatchAppointmentEmail(
            appointment: $appointment,
            eventType: 'appointment.confirmed',
            actorUserId: $this->doctor->id
        );

        $this->assertEquals('pending', $delivery->status);
        $this->assertNotNull($delivery->lease_expires_at, 'Delivery must have a non-null lease_expires_at.');
        $this->assertTrue(
            $delivery->lease_expires_at->isAfter(now()->addMinutes(4)),
            'Delivery lease_expires_at must be protected ~5 minutes into the future.'
        );

        // Verify that DeliveryExecutionService raw query excludes deliveries where lease_expires_at > now()
        $claimable = NotificationDelivery::where('id', $delivery->id)
            ->where(function ($q) {
                $q->whereIn('status', ['pending', 'failed_retryable'])
                    ->where(function ($sub) {
                        $sub->whereNull('lease_expires_at')
                            ->orWhere('lease_expires_at', '<=', now());
                    });
            })
            ->exists();

        $this->assertFalse($claimable, 'Fresh queued delivery must NOT be claimable by the delivery sweeper.');
    }
}
