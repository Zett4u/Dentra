<?php

namespace Tests\Feature\Appointment;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Actions\CreateAppointmentAction;
use App\Domains\Appointment\Actions\RescheduleAppointmentAction;
use App\Domains\Appointment\Services\AppointmentLifecycleService;
use App\Domains\Appointment\Services\AppointmentTokenService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Jobs\SendAppointmentConfirmationEmailJob;
use App\Mail\AppointmentConfirmationMail;
use App\Models\Appointment;
use App\Models\AppointmentToken;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\Patient;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Carbon\Carbon;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class AppointmentConfirmationLoopTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    private Tenant $tenantA;
    private Tenant $tenantB;
    private Branch $branchA1;
    private Branch $branchA2;
    private Branch $branchB;
    private User $orgAdminA;
    private User $receptionistA1;
    private User $receptionistA2;
    private User $receptionistB;
    private User $dentistA1;
    private Patient $patientA1;
    private Patient $patientB1;
    private PatientCryptoService $cryptoService;
    private AppointmentTokenService $tokenService;

    protected function setUp(): void
    {
        parent::setUp();
        MockSubscriptionProvider::clearOverrides();

        $this->cryptoService = app(PatientCryptoService::class);
        $this->tokenService = app(AppointmentTokenService::class);

        // 1. Tenants
        $this->tenantA = Tenant::create([
            'name' => 'Dominguez Dental Aesthetics',
            'slug' => 'dominguez-dental-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->tenantB = Tenant::create([
            'name' => 'Cebu Dental Center',
            'slug' => 'cebu-dental-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        // 2. Branches
        $this->branchA1 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Silang Flagship Branch',
            'slug' => 'slg-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->branchA2 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Tagaytay Satellite Branch',
            'slug' => 'tgt-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Cebu Main Branch',
            'slug' => 'ceb-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        // 3. Admin & Receptionists
        $this->orgAdminA = User::create([
            'first_name' => 'Dr. Victoria',
            'last_name' => 'Dominguez',
            'email' => 'dr.victoria.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->orgAdminA->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $this->receptionistA1 = User::create([
            'first_name' => 'Patricia',
            'last_name' => 'Reyes',
            'email' => 'patricia.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->receptionistA1->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->receptionistA1->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $this->receptionistA2 = User::create([
            'first_name' => 'Bianca',
            'last_name' => 'Cruz',
            'email' => 'bianca.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->receptionistA2->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA2->id,
            'user_id' => $this->receptionistA2->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $this->receptionistB = User::create([
            'first_name' => 'Theresa',
            'last_name' => 'Montes',
            'email' => 'theresa.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->receptionistB->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'user_id' => $this->receptionistB->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        // 4. Dentist
        $this->dentistA1 = User::create([
            'first_name' => 'Dr. Victoria',
            'last_name' => 'Dominguez',
            'email' => 'dentist.victoria.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA1->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->dentistA1->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $dentistProfile = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA1->id,
            'license_number' => 'PRC-'.rand(100000, 999999),
            'specialization' => 'General Dentistry & Aesthetics',
            'can_prescribe' => true,
            'can_supervise' => true,
        ]);
        $dentistProfile->verify($this->orgAdminA);
        DentistSchedule::create([
            'tenant_id' => $this->tenantA->id,
            'dentist_user_id' => $this->dentistA1->id,
            'branch_id' => $this->branchA1->id,
            'mon_working' => true,
            'mon_start' => '09:00:00',
            'mon_end' => '17:00:00',
            'tue_working' => true,
            'tue_start' => '09:00:00',
            'tue_end' => '17:00:00',
            'wed_working' => true,
            'wed_start' => '09:00:00',
            'wed_end' => '17:00:00',
            'thu_working' => true,
            'thu_start' => '09:00:00',
            'thu_end' => '17:00:00',
            'fri_working' => true,
            'fri_start' => '09:00:00',
            'fri_end' => '17:00:00',
            'sat_working' => true,
            'sat_start' => '09:00:00',
            'sat_end' => '17:00:00',
            'sun_working' => false,
            'lunch_start' => '12:00:00',
            'lunch_end' => '13:00:00',
            'slot_duration_minutes' => 60,
        ]);

        // 5. Patients
        $this->patientA1 = $this->createPatientRecord($this->tenantA, $this->branchA1, [
            'first_name' => 'Carlos',
            'last_name' => 'Reyes',
            'email' => 'carlos.reyes@example.local',
        ]);

        $this->patientB1 = $this->createPatientRecord($this->tenantB, $this->branchB, [
            'first_name' => 'Emilio',
            'last_name' => 'Aguinaldo',
            'email' => 'emilio.aguinaldo@example.local',
        ]);

        TenantContext::set(new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->receptionistA1->id, 'staff'));
        BranchContext::set(new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->receptionistA1->id, 'staff'));
    }

    protected function tearDown(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        MockSubscriptionProvider::clearOverrides();
        parent::tearDown();
    }

    private function createPatientRecord(Tenant $tenant, Branch $branch, array $attrs = []): Patient
    {
        $rand = rand(1000000, 9999999);
        $phoneEnc = $this->cryptoService->encryptPhone($attrs['phone'] ?? "0917{$rand}");
        $emailEnc = $this->cryptoService->encryptEmail($attrs['email'] ?? "patient.{$rand}@example.local");

        $patient = Patient::create([
            'tenant_id' => $tenant->id,
            'chart_number' => 'CHR-'.rand(10000, 99999),
            'first_name' => $attrs['first_name'] ?? 'Mateo',
            'last_name' => $attrs['last_name'] ?? 'Santos',
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'status' => 'active',
        ]);

        return $patient;
    }

    private function getFutureWorkingDay(): string
    {
        $date = CarbonImmutable::now()->addDays(2);
        while ($date->isSunday()) {
            $date = $date->addDay();
        }

        return $date->toDateString();
    }

    public function test_booking_with_requires_confirmation_sets_pending_and_queues_email(): void
    {
        Queue::fake();

        $day = $this->getFutureWorkingDay();

        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA1->id,
                'appointment_day' => $day,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slot' => '09:00:00',
                'notes' => 'Dental scaling and cleaning',
                'requires_confirmation' => true,
            ]);

        $response->assertStatus(201);
        $apptId = $response->json('appointment.id');

        $this->assertDatabaseHas('appointments', [
            'id' => $apptId,
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'status' => 'pending_confirmation',
        ]);

        $this->assertDatabaseHas('appointment_tokens', [
            'appointment_id' => $apptId,
            'tenant_id' => $this->tenantA->id,
            'token_type' => 'confirm',
            'used_at' => null,
            'revoked_at' => null,
        ]);

        Queue::assertPushed(SendAppointmentConfirmationEmailJob::class, function ($job) use ($apptId) {
            return $job->appointmentId === $apptId && $job->tenantId === $this->tenantA->id;
        });
    }

    public function test_job_sends_transactional_email_without_phi(): void
    {
        Mail::fake();

        $day = $this->getFutureWorkingDay();
        $appointment = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 10:00:00",
            'scheduled_end_at' => "{$day} 11:00:00",
            'status' => 'pending_confirmation',
            'revision' => 1,
            'notes' => 'Dental scaling',
            'booked_by_user_id' => $this->receptionistA1->id,
        ]);

        $tokenData = $this->tokenService->createConfirmationToken($appointment, $this->receptionistA1->id);

        $job = new SendAppointmentConfirmationEmailJob(
            appointmentId: $appointment->id,
            tokenId: $tokenData['token_id'],
            rawToken: $tokenData['raw_token'],
            tenantId: $this->tenantA->id
        );

        $job->handle(app(\App\Services\Audit\SecurityAuditService::class));

        Mail::assertSent(AppointmentConfirmationMail::class, function ($mail) use ($tokenData) {
            $this->assertSame('carlos.reyes@example.local', $mail->patientEmail);
            $this->assertStringContainsString($tokenData['raw_token'], $mail->content()->with['confirmationUrl']);
            // Zero PHI Plaintext assertion: chart number and sensitive medical notes are never in the email
            $this->assertStringNotContainsString($this->patientA1->chart_number, $mail->content()->with['purpose']);
            return true;
        });
    }

    public function test_public_confirmation_view_renders_details_for_valid_token(): void
    {
        $day = $this->getFutureWorkingDay();
        $appointment = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 10:00:00",
            'scheduled_end_at' => "{$day} 11:00:00",
            'status' => 'pending_confirmation',
            'revision' => 1,
            'notes' => 'Dental scaling',
            'booked_by_user_id' => $this->receptionistA1->id,
        ]);

        $tokenData = $this->tokenService->createConfirmationToken($appointment, $this->receptionistA1->id);

        $response = $this->get("/confirm-appointment?token={$tokenData['raw_token']}");
        $response->assertStatus(200);
        $response->assertInertia(fn ($page) => $page
            ->component('Appointments/PatientConfirmation')
            ->where('viewState', 'confirm')
            ->where('status', 'ACTIVE')
            ->where('appointment.patientFirstName', 'Carlos')
            ->where('appointment.doctorName', 'Dr. Victoria Dominguez')
            ->where('clinicName', 'Dominguez Dental Aesthetics')
        );
    }

    public function test_public_confirmation_submit_transitions_appointment_to_confirmed(): void
    {
        $day = $this->getFutureWorkingDay();
        $appointment = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 14:00:00",
            'scheduled_end_at' => "{$day} 15:00:00",
            'status' => 'pending_confirmation',
            'revision' => 1,
            'notes' => 'Consultation',
            'booked_by_user_id' => $this->receptionistA1->id,
        ]);

        $tokenData = $this->tokenService->createConfirmationToken($appointment, $this->receptionistA1->id);

        $response = $this->postJson('/confirm-appointment', [
            'token' => $tokenData['raw_token'],
        ]);

        $response->assertStatus(200);
        $response->assertJson([
            'success' => true,
            'already_confirmed' => false,
            'message' => 'Your appointment has been successfully confirmed.',
            'appointment' => [
                'id' => $appointment->id,
                'status' => 'confirmed',
            ],
        ]);

        // Assert database appointment transitioned
        $this->assertDatabaseHas('appointments', [
            'id' => $appointment->id,
            'status' => 'confirmed',
            'revision' => 2,
        ]);

        // Assert token is marked used
        $token = AppointmentToken::find($tokenData['token_id']);
        $this->assertNotNull($token->used_at);

        // Assert status history recorded
        $this->assertDatabaseHas('appointment_status_histories', [
            'appointment_id' => $appointment->id,
            'from_status' => 'pending_confirmation',
            'to_status' => 'confirmed',
            'reason_code' => 'patient_confirmed',
        ]);

        // Assert calendar outbox entry recorded
        $this->assertDatabaseHas('calendar_change_events', [
            'appointment_id' => $appointment->id,
            'change_type' => 'appointment.confirmed',
        ]);
    }

    public function test_public_confirmation_submit_is_replay_safe_and_idempotent(): void
    {
        $day = $this->getFutureWorkingDay();
        $appointment = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 11:00:00",
            'scheduled_end_at' => "{$day} 12:00:00",
            'status' => 'pending_confirmation',
            'revision' => 1,
            'notes' => 'Dental Cleaning',
            'booked_by_user_id' => $this->receptionistA1->id,
        ]);

        $tokenData = $this->tokenService->createConfirmationToken($appointment, $this->receptionistA1->id);

        // First confirmation
        $res1 = $this->postJson('/confirm-appointment', ['token' => $tokenData['raw_token']]);
        $res1->assertStatus(200);
        $res1->assertJson(['success' => true, 'already_confirmed' => false]);

        // Second confirmation with same token (idempotent replay)
        $res2 = $this->postJson('/confirm-appointment', ['token' => $tokenData['raw_token']]);
        $res2->assertStatus(200);
        $res2->assertJson(['success' => true, 'already_confirmed' => true]);
    }

    public function test_expired_token_is_rejected(): void
    {
        $day = $this->getFutureWorkingDay();
        $appointment = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 11:00:00",
            'scheduled_end_at' => "{$day} 12:00:00",
            'status' => 'pending_confirmation',
            'revision' => 1,
            'notes' => 'Dental Cleaning',
            'booked_by_user_id' => $this->receptionistA1->id,
        ]);

        $tokenData = $this->tokenService->createConfirmationToken($appointment, $this->receptionistA1->id);

        // Force expiration
        AppointmentToken::where('id', $tokenData['token_id'])->update([
            'expires_at' => Carbon::now()->subMinutes(10),
        ]);

        // GET renders notice
        $getView = $this->get("/confirm-appointment?token={$tokenData['raw_token']}");
        $getView->assertStatus(200);
        $getView->assertInertia(fn ($page) => $page
            ->component('Appointments/PatientConfirmation')
            ->where('viewState', 'notice')
            ->where('status', 'TOKEN_EXPIRED')
        );

        // POST rejects with 410
        $postRes = $this->postJson('/confirm-appointment', ['token' => $tokenData['raw_token']]);
        $postRes->assertStatus(410);
        $postRes->assertJson(['success' => false, 'error' => 'TOKEN_EXPIRED']);

        // Appointment remains pending
        $this->assertDatabaseHas('appointments', [
            'id' => $appointment->id,
            'status' => 'pending_confirmation',
        ]);
    }

    public function test_rescheduling_appointment_revokes_stale_confirmation_token(): void
    {
        $day1 = $this->getFutureWorkingDay();
        $day2 = CarbonImmutable::parse($day1)->addDays(3);
        while ($day2->isSunday()) {
            $day2 = $day2->addDay();
        }
        $day2Str = $day2->toDateString();

        $appointment = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day1,
            'scheduled_start_at' => "{$day1} 09:00:00",
            'scheduled_end_at' => "{$day1} 10:00:00",
            'status' => 'pending_confirmation',
            'revision' => 1,
            'notes' => 'Initial booking',
            'booked_by_user_id' => $this->receptionistA1->id,
        ]);

        $tokenData1 = $this->tokenService->createConfirmationToken($appointment, $this->receptionistA1->id);

        // Reschedule appointment to day2 via HTTP endpoint
        $rescheduleRes = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->patchJson("/app/appointments/{$appointment->id}/reschedule", [
                'appointment_day' => $day2Str,
                'selected_slot' => '14:00:00',
                'expected_revision' => 1,
                'requires_confirmation' => true,
            ]);
        $rescheduleRes->assertStatus(200);

        // Old token must be revoked
        $token1 = AppointmentToken::find($tokenData1['token_id']);
        $this->assertNotNull($token1->revoked_at);

        // Old token cannot confirm the rescheduled appointment
        $rejectRes = $this->postJson('/confirm-appointment', ['token' => $tokenData1['raw_token']]);
        $rejectRes->assertStatus(410);
        $rejectRes->assertJson(['success' => false, 'error' => 'TOKEN_REVOKED']);

        // A new confirmation token must exist
        $newToken = AppointmentToken::where('appointment_id', $appointment->id)
            ->where('id', '<>', $token1->id)
            ->whereNull('revoked_at')
            ->whereNull('used_at')
            ->first();

        $this->assertNotNull($newToken);
    }

    public function test_staff_can_resend_confirmation_email(): void
    {
        Queue::fake();

        $day = $this->getFutureWorkingDay();
        $appointment = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 10:00:00",
            'scheduled_end_at' => "{$day} 11:00:00",
            'status' => 'pending_confirmation',
            'revision' => 1,
            'notes' => 'Consultation',
            'booked_by_user_id' => $this->receptionistA1->id,
        ]);

        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/appointments/{$appointment->id}/resend-confirmation");

        $response->assertStatus(200);
        $response->assertJson([
            'success' => true,
            'message' => 'Confirmation email queued successfully.',
            'cooldown_seconds' => 60,
        ]);

        Queue::assertPushed(SendAppointmentConfirmationEmailJob::class);
    }

    public function test_staff_resend_cooldown_rate_limits_rapid_retries(): void
    {
        $day = $this->getFutureWorkingDay();
        $appointment = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 10:00:00",
            'scheduled_end_at' => "{$day} 11:00:00",
            'status' => 'pending_confirmation',
            'revision' => 1,
            'notes' => 'Consultation',
            'booked_by_user_id' => $this->receptionistA1->id,
        ]);

        // First resend succeeds
        $res1 = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/appointments/{$appointment->id}/resend-confirmation");

        $res1->assertStatus(200);

        // Immediate retry returns 429
        $res2 = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/appointments/{$appointment->id}/resend-confirmation");

        $res2->assertStatus(429);
        $res2->assertJson(['success' => false, 'error' => 'RESEND_COOLDOWN_ACTIVE']);
    }

    public function test_multi_tenant_isolation_cross_tenant_resend_blocked(): void
    {
        $day = $this->getFutureWorkingDay();
        $appointmentA = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 10:00:00",
            'scheduled_end_at' => "{$day} 11:00:00",
            'status' => 'pending_confirmation',
            'revision' => 1,
            'notes' => 'Consultation',
            'booked_by_user_id' => $this->receptionistA1->id,
        ]);

        // Tenant B receptionist attempts to resend Tenant A appointment -> 404
        $response = $this->actingAs($this->receptionistB)
            ->withSession(['active_tenant_id' => $this->tenantB->id])
            ->withHeader('X-Branch-Id', (string) $this->branchB->id)
            ->postJson("/app/appointments/{$appointmentA->id}/resend-confirmation");

        $response->assertStatus(404);
    }

    public function test_imminent_appointment_expiry_is_bounded_by_start_time_not_grace_period(): void
    {
        $now = CarbonImmutable::parse('2026-11-10 09:00:00', 'Asia/Manila');
        $imminentStart = $now->addHours(4); // 13:00 today in branch timezone

        $appointment = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $now->toDateString(),
            'scheduled_start_at' => $imminentStart->toDateTimeString(),
            'scheduled_end_at' => $imminentStart->addHour()->toDateTimeString(),
            'status' => 'pending_confirmation',
            'revision' => 1,
            'notes' => 'Urgent toothache',
            'booked_by_user_id' => $this->receptionistA1->id,
        ]);

        $expiry = $this->tokenService->calculateExpiry($appointment, $now);

        // Expiry must be precisely at scheduled start time (13:00), NOT now + 24h
        $this->assertSame($imminentStart->toDateTimeString(), $expiry->toDateTimeString());
    }

    public function test_confirmation_attempt_after_appointment_start_time_returns_410(): void
    {
        $pastDay = CarbonImmutable::now()->subDays(1);
        $appointment = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $pastDay->toDateString(),
            'scheduled_start_at' => $pastDay->setTime(9, 0, 0)->toDateTimeString(),
            'scheduled_end_at' => $pastDay->setTime(10, 0, 0)->toDateTimeString(),
            'status' => 'pending_confirmation',
            'revision' => 1,
            'notes' => 'Yesterday appointment',
            'booked_by_user_id' => $this->receptionistA1->id,
        ]);

        // Manually create token with future expires_at to test start_at guard specifically
        $rawToken = bin2hex(random_bytes(32));
        $token = AppointmentToken::create([
            'tenant_id' => $appointment->tenant_id,
            'branch_id' => $appointment->branch_id,
            'appointment_id' => $appointment->id,
            'token_hash' => hash('sha256', $rawToken),
            'token_type' => AppointmentTokenService::TOKEN_TYPE_CONFIRM,
            'expires_at' => CarbonImmutable::now()->addHour(),
            'created_by' => $this->receptionistA1->id,
        ]);

        // Validation returns APPOINTMENT_ALREADY_STARTED
        $validation = $this->tokenService->validateConfirmationToken($rawToken);
        $this->assertFalse($validation['valid']);
        $this->assertSame('APPOINTMENT_ALREADY_STARTED', $validation['error']);
        $this->assertSame(410, $validation['status_code']);

        // POST returns 410
        $postRes = $this->postJson('/confirm-appointment', ['token' => $rawToken]);
        $postRes->assertStatus(410);
        $postRes->assertJson([
            'success' => false,
            'error' => 'APPOINTMENT_ALREADY_STARTED',
        ]);
    }
}
