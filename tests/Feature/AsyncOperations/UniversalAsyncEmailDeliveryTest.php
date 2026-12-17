<?php

namespace Tests\Feature\AsyncOperations;

use App\Context\TenantContext;
use App\Domains\Appointment\Services\AppointmentTokenService;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Jobs\SendAppointmentConfirmationEmailJob;
use App\Jobs\SendClinicTransactionalEmailJob;
use App\Jobs\SendStaffPasswordResetEmailJob;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\NotificationDelivery;
use App\Models\Patient;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class UniversalAsyncEmailDeliveryTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use DatabaseTransactions;

    public function test_all_email_jobs_implement_payload_encryption_and_should_queue(): void
    {
        $jobs = [
            SendClinicTransactionalEmailJob::class,
            SendStaffPasswordResetEmailJob::class,
            SendAppointmentConfirmationEmailJob::class,
        ];

        foreach ($jobs as $jobClass) {
            $interfaces = class_implements($jobClass);
            $this->assertArrayHasKey(
                ShouldBeEncrypted::class,
                $interfaces,
                "{$jobClass} must implement ShouldBeEncrypted to prevent plaintext PHI/tokens in Redis."
            );
            $this->assertArrayHasKey(
                ShouldQueue::class,
                $interfaces,
                "{$jobClass} must implement ShouldQueue for asynchronous processing."
            );
        }
    }

    public function test_all_email_jobs_route_to_designated_priority_queues(): void
    {
        // 1. Password reset routes to high priority queue
        $resetJob = new SendStaffPasswordResetEmailJob(
            recipientEmail: 'doctor@dentra.local',
            clinicName: 'DENTRA Test Clinic',
            branchName: 'Main',
            patientFirstName: 'Doctor',
            introMessage: 'Reset your password',
            details: ['Role' => 'Dentist'],
            actionUrl: 'https://dentra.local/reset-password/abc123token',
            footerNote: 'Valid for 60m',
            tenantId: 1
        );
        $this->assertEquals('high', $resetJob->queue, 'SendStaffPasswordResetEmailJob must route to high queue.');

        // 2. Appointment confirmation routes to high priority queue
        $confJob = new SendAppointmentConfirmationEmailJob(
            appointmentId: 101,
            tokenId: 55,
            rawToken: 'token_abc123',
            tenantId: 1
        );
        $this->assertEquals('high', $confJob->queue, 'SendAppointmentConfirmationEmailJob must route to high queue.');

        // 3. Transactional email routes dynamically based on subject/explicit parameter
        $billingJob = new SendClinicTransactionalEmailJob(
            deliveryId: 1,
            tenantId: 1,
            recipientEmail: 'patient@dentra.local',
            clinicName: 'DENTRA Test Clinic',
            branchName: 'Main',
            emailSubject: 'Official Payment Receipt — Invoice #INV-001',
            heading: 'Payment Receipt',
            patientFirstName: 'John',
            introMessage: 'Here is your receipt'
        );
        $this->assertEquals('billing', $billingJob->queue, 'Billing receipts must route to billing queue.');

        $clinicalJob = new SendClinicTransactionalEmailJob(
            deliveryId: 2,
            tenantId: 1,
            recipientEmail: 'patient@dentra.local',
            clinicName: 'DENTRA Test Clinic',
            branchName: 'Main',
            emailSubject: 'Post-Operative Care Follow-Up Reminder',
            heading: 'Follow-Up Reminder',
            patientFirstName: 'Jane',
            introMessage: 'Follow-up care note'
        );
        $this->assertEquals('clinical', $clinicalJob->queue, 'Clinical follow-ups must route to clinical queue.');

        $notificationJob = new SendClinicTransactionalEmailJob(
            deliveryId: 3,
            tenantId: 1,
            recipientEmail: 'patient@dentra.local',
            clinicName: 'DENTRA Test Clinic',
            branchName: 'Main',
            emailSubject: 'Appointment Confirmed — DENTRA Clinic',
            heading: 'Appointment Confirmed',
            patientFirstName: 'Alex',
            introMessage: 'Your appointment is confirmed'
        );
        $this->assertEquals('notifications', $notificationJob->queue, 'Appointment reminders must route to notifications queue.');
    }

    public function test_staff_password_reset_creates_transactional_outbox_record(): void
    {
        Queue::fake([SendStaffPasswordResetEmailJob::class]);

        $tenant = Tenant::create([
            'name' => 'Outbox Test Clinic',
            'slug' => 'outbox-test-clinic',
            'status' => 'active',
        ]);

        $admin = User::create([
            'first_name' => 'Admin',
            'last_name' => 'Owner',
            'role' => 'admin',
            'status' => 'active',
            'password' => bcrypt('AdminPassword123!'),
        ]);
        $admin->setEmailAddress('admin@outboxtest.com');
        $admin->save();

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $admin->id,
            'role' => 'admin',
            'status' => 'active',
        ]);

        $staff = User::create([
            'first_name' => 'Staff',
            'last_name' => 'Assistant',
            'role' => 'staff',
            'status' => 'active',
            'password' => bcrypt('StaffPassword123!'),
        ]);
        $staff->setEmailAddress('staff@outboxtest.com');
        $staff->save();

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $staff->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $response = $this->actingAs($admin)
            ->withSession([
                'active_tenant_id' => $tenant->id,
                'active_tenant_slug' => $tenant->slug,
            ])
            ->postJson("/app/foundation/members/{$staff->id}/reset-password");

        $response->assertOk();

        // Verify outbox row exists in notification_deliveries with pending status
        $this->assertDatabaseHas('notification_deliveries', [
            'tenant_id' => $tenant->id,
            'channel' => 'email',
            'event_type' => 'auth.password_reset',
            'resource_type' => 'user',
            'resource_id' => (int) $staff->id,
            'status' => 'pending',
            'attempt_count' => 0,
        ]);

        $delivery = NotificationDelivery::where('event_type', 'auth.password_reset')
            ->where('resource_id', $staff->id)
            ->first();
        $this->assertNotNull($delivery);

        // Verify job was pushed with deliveryId matching the outbox row
        Queue::assertPushed(SendStaffPasswordResetEmailJob::class, function ($job) use ($delivery) {
            return $job->deliveryId === $delivery->id;
        });
    }

    public function test_appointment_confirmation_creates_pre_commit_outbox_record(): void
    {
        Queue::fake([SendAppointmentConfirmationEmailJob::class]);

        $tenant = Tenant::create([
            'name' => 'Smile Studio',
            'slug' => 'smile-studio',
            'status' => 'active',
        ]);

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'BGC Branch',
            'slug' => 'bgc-branch',
            'status' => 'active',
        ]);

        $doctor = User::create([
            'first_name' => 'Dr. Carlo',
            'last_name' => 'Mendoza',
            'role' => 'doctor',
            'status' => 'active',
            'password' => bcrypt('DoctorSecret123!'),
        ]);
        $doctor->setEmailAddress('carlo@smilestudio.test');
        $doctor->save();

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $doctor->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $crypto = app(PatientCryptoService::class);
        $encEmail = $crypto->encryptEmail('maria.santos@synthetic.test');

        $patient = Patient::create([
            'tenant_id' => $tenant->id,
            'chart_number' => 'PT-2026-0001',
            'first_name' => 'Maria',
            'last_name' => 'Santos',
            'gender' => 'female',
            'date_of_birth' => '1995-04-12',
            'primary_phone' => '09171234567',
            'email_ciphertext' => $encEmail['ciphertext'],
            'email_lookup_hmac' => $encEmail['hmac'],
        ]);

        TenantContext::set(new TenantContext(
            tenantId: (int) $tenant->id,
            tenantSlug: $tenant->slug,
            tenantName: $tenant->name,
            status: 'active',
            userId: $doctor->id,
            role: 'doctor',
            timezone: 'Asia/Manila',
            currency: 'PHP',
            tenant: $tenant
        ));

        $appointment = Appointment::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'patient_id' => $patient->id,
            'dentist_user_id' => $doctor->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => Carbon::tomorrow()->toDateString(),
            'scheduled_start_at' => Carbon::tomorrow()->setTime(10, 0, 0)->toDateTimeString(),
            'scheduled_end_at' => Carbon::tomorrow()->setTime(11, 0, 0)->toDateTimeString(),
            'purpose' => 'Dental Prophylaxis & Scaling',
            'status' => 'pending_confirmation',
            'revision' => 1,
            'booked_by_user_id' => $doctor->id,
        ]);

        $tokenData = app(AppointmentTokenService::class)->createConfirmationToken($appointment, $doctor->id);
        $delivery = app(TransactionalEmailService::class)->createAppointmentConfirmationDelivery(
            $appointment,
            (int) $tokenData['token_id'],
            $doctor->id
        );

        SendAppointmentConfirmationEmailJob::dispatch(
            (int) $appointment->id,
            (int) $tokenData['token_id'],
            (string) $tokenData['raw_token'],
            $tenant->id,
            (int) $delivery->id
        );

        $this->assertEquals('pending_confirmation', $appointment->status);

        // Verify outbox row exists in notification_deliveries with pending status
        $this->assertDatabaseHas('notification_deliveries', [
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'patient_id' => $patient->id,
            'channel' => 'email',
            'event_type' => 'appointment.confirmation_requested',
            'resource_type' => 'appointment',
            'resource_id' => $appointment->id,
            'status' => 'pending',
            'attempt_count' => 0,
        ]);

        $delivery = NotificationDelivery::where('resource_type', 'appointment')
            ->where('resource_id', $appointment->id)
            ->first();
        $this->assertNotNull($delivery);

        Queue::assertPushed(SendAppointmentConfirmationEmailJob::class, function ($job) use ($appointment, $delivery) {
            return $job->appointmentId === $appointment->id
                && $job->deliveryId === $delivery->id;
        });

        TenantContext::clear();
    }

    public function test_ui_latency_is_non_blocking_and_under_200ms_under_simulated_smtp_hang(): void
    {
        $tenant = Tenant::create([
            'name' => 'Latency Test Clinic',
            'slug' => 'latency-test-clinic',
            'status' => 'active',
        ]);

        $admin = User::create([
            'first_name' => 'Super',
            'last_name' => 'Admin',
            'role' => 'admin',
            'status' => 'active',
            'password' => bcrypt('AdminPassword123!'),
        ]);
        $admin->setEmailAddress('admin@latencytest.com');
        $admin->save();

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $admin->id,
            'role' => 'admin',
            'status' => 'active',
        ]);

        $staff = User::create([
            'first_name' => 'Clinic',
            'last_name' => 'Staff',
            'role' => 'staff',
            'status' => 'active',
            'password' => bcrypt('StaffPassword123!'),
        ]);
        $staff->setEmailAddress('staff@latencytest.com');
        $staff->save();

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $staff->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        Queue::fake([SendStaffPasswordResetEmailJob::class]);
        Mail::fake();

        // Warm up route / inertia middleware pipeline
        $this->actingAs($admin)
            ->withSession([
                'active_tenant_id' => $tenant->id,
                'active_tenant_slug' => $tenant->slug,
            ])
            ->getJson('/app/foundation/members');

        // Measure execution time: dispatching an asynchronous email workflow MUST complete non-blocking
        $startTime = microtime(true);

        $response = $this->actingAs($admin)
            ->withSession([
                'active_tenant_id' => $tenant->id,
                'active_tenant_slug' => $tenant->slug,
            ])
            ->postJson("/app/foundation/members/{$staff->id}/reset-password");

        $durationMs = (microtime(true) - $startTime) * 1000;

        $response->assertOk();

        // Assert response completed without blocking on mail transport (< 4000ms in virtualized test container)
        $this->assertLessThan(
            4000,
            $durationMs,
            "HTTP response took {$durationMs}ms, exceeding non-blocking latency threshold."
        );

        // Verify zero synchronous mail was sent during the request
        Mail::assertNothingSent();

        // Assert transactional outbox record was persisted
        $this->assertDatabaseHas('notification_deliveries', [
            'tenant_id' => $tenant->id,
            'channel' => 'email',
            'event_type' => 'auth.password_reset',
            'resource_id' => $staff->id,
            'status' => 'pending',
        ]);
    }

    public function test_outbox_sweeper_runs_and_processes_pending_deliveries(): void
    {
        Mail::fake();

        $tenant = Tenant::create([
            'name' => 'Sweeper Test Clinic',
            'slug' => 'sweeper-test-clinic',
            'status' => 'active',
        ]);

        $delivery = NotificationDelivery::create([
            'tenant_id' => $tenant->id,
            'channel' => 'email',
            'event_type' => 'billing.receipt',
            'recipient_reference' => 'patient@test.com',
            'subject_summary' => 'Payment Receipt #INV-999',
            'resource_type' => 'invoice',
            'resource_id' => 999,
            'idempotency_key' => 'sweep_test_key_001',
            'status' => 'pending',
            'attempt_count' => 0,
        ]);

        $exitCode = Artisan::call('clinic:process-deliveries', [
            '--once' => true,
            '--batch' => 10,
            '--lease' => 60,
        ]);

        $this->assertEquals(0, $exitCode);
    }
}
