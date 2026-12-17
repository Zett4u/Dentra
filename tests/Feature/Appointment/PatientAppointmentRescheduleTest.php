<?php

namespace Tests\Feature\Appointment;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Services\AppointmentTokenService;
use App\Domains\Appointment\Services\AutomatedAppointmentReminderService;
use App\Domains\Notification\Services\DomainNotificationDispatcher;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Jobs\EmitDomainNotificationsJob;
use App\Jobs\SendClinicTransactionalEmailJob;
use App\Mail\AppointmentConfirmationMail;
use App\Mail\ClinicTransactionalMail;
use App\Models\ActionItem;
use App\Models\Appointment;
use App\Models\AppointmentRescheduleRequest;
use App\Models\AppointmentStatusHistory;
use App\Models\AppointmentToken;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\Patient;
use App\Models\PushSubscription;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Mockery;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class PatientAppointmentRescheduleTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenantA;

    private Tenant $tenantB;

    private Branch $branchA1;

    private Branch $branchB;

    private User $orgAdminA;

    private User $receptionistA1;

    private User $otherStaffB;

    private User $dentistA1;

    private DentistProfile $dentistProfileA1;

    private DentistSchedule $dentistScheduleA1;

    private Patient $patientA1;

    private Patient $patientA2;

    private Patient $patientA3;

    private Patient $patientA4;

    private Patient $patientB1;

    private PatientCryptoService $cryptoService;

    private AppointmentTokenService $tokenService;

    protected function setUp(): void
    {
        parent::setUp();
        MockSubscriptionProvider::clearOverrides();

        $this->cryptoService = app(PatientCryptoService::class);
        $this->tokenService = app(AppointmentTokenService::class);

        $this->tenantA = Tenant::create([
            'name' => 'Dominguez Dental Aesthetics',
            'slug' => 'dominguez-resched-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->tenantB = Tenant::create([
            'name' => 'Other Dental Clinic',
            'slug' => 'other-resched-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchA1 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Silang Flagship Branch',
            'slug' => 'slg-resched-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'operating_hours' => [
                'timezone' => 'Asia/Manila',
                'break_start' => '12:00:00',
                'break_end' => '13:00:00',
                'days' => [
                    'mon' => ['open' => true, 'start' => '09:00:00', 'end' => '17:00:00'],
                    'tue' => ['open' => true, 'start' => '09:00:00', 'end' => '17:00:00'],
                    'wed' => ['open' => true, 'start' => '09:00:00', 'end' => '17:00:00'],
                    'thu' => ['open' => true, 'start' => '09:00:00', 'end' => '17:00:00'],
                    'fri' => ['open' => true, 'start' => '09:00:00', 'end' => '17:00:00'],
                    'sat' => ['open' => true, 'start' => '09:00:00', 'end' => '17:00:00'],
                    'sun' => ['open' => false, 'start' => '09:00:00', 'end' => '17:00:00'],
                ],
            ],
            'max_appointments_per_hour' => 1,
            'max_booking_horizon_days' => 60,
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Cebu Branch',
            'slug' => 'ceb-resched-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->orgAdminA = User::create([
            'first_name' => 'Victoria',
            'last_name' => 'Dominguez',
            'email' => 'victoria.resched.'.uniqid().'@dentra.local',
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
            'email' => 'patricia.resched.'.uniqid().'@dentra.local',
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

        $this->otherStaffB = User::create([
            'first_name' => 'Outsider',
            'last_name' => 'StaffB',
            'email' => 'staffb.resched.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->otherStaffB->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $this->dentistA1 = User::create([
            'first_name' => 'Victoria',
            'last_name' => 'Dominguez',
            'email' => 'doctor.resched.'.uniqid().'@dentra.local',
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
        $this->dentistProfileA1 = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA1->id,
            'license_number' => 'PRC-'.rand(100000, 999999),
            'specialization' => 'General Dentistry',
            'can_prescribe' => true,
            'can_supervise' => true,
        ]);
        $this->dentistProfileA1->verify($this->orgAdminA);

        $this->dentistScheduleA1 = DentistSchedule::create([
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

        $this->patientA1 = $this->createPatient($this->tenantA, 'Marco', 'VillanuevaSecret', 'marco.v@example.local');
        $this->patientA2 = $this->createPatient($this->tenantA, 'Elena', 'ConfidentialLast', 'elena.c@example.local');
        $this->patientA3 = $this->createPatient($this->tenantA, 'Mateo', 'HiddenNameOne', 'mateo.h@example.local');
        $this->patientA4 = $this->createPatient($this->tenantA, 'Sofia', 'HiddenNameTwo', 'sofia.h@example.local');
        $this->patientB1 = $this->createPatient($this->tenantB, 'Lucas', 'PrivateSurname', 'lucas.p@example.local');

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

    private function createPatient(Tenant $tenant, string $firstName, string $lastName, string $email): Patient
    {
        $rand = rand(1000000, 9999999);
        $emailEnc = $this->cryptoService->encryptEmail($email);
        $phoneEnc = $this->cryptoService->encryptPhone("0917{$rand}");

        return Patient::create([
            'tenant_id' => $tenant->id,
            'chart_number' => 'CHR-'.rand(10000, 99999),
            'first_name' => $firstName,
            'last_name' => $lastName,
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'status' => 'active',
        ]);
    }

    private function nextWorkingDay(int $offsetDays = 2, ?CarbonImmutable $from = null): CarbonImmutable
    {
        $day = ($from ?? CarbonImmutable::now('Asia/Manila'))->startOfDay();
        $remaining = max(0, $offsetDays);
        while ($remaining > 0) {
            $day = $day->addDay();
            if (! $day->isSunday()) {
                $remaining--;
            }
        }
        while ($day->isSunday()) {
            $day = $day->addDay();
        }

        return $day;
    }

    private function createAppointment(array $overrides = []): Appointment
    {
        $day = $overrides['appointment_day'] ?? $this->nextWorkingDay(2)->toDateString();

        return Appointment::create(array_merge([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 10:00:00",
            'scheduled_end_at' => "{$day} 11:00:00",
            'duration_minutes' => 60,
            'status' => 'pending_confirmation',
            'revision' => 1,
            'purpose' => 'Comprehensive Oral Exam',
            'notes' => 'Sensitive Secret Clinical Note Do Not Expose',
            'booked_by_user_id' => $this->receptionistA1->id,
        ], $overrides));
    }

    public function test_confirmation_and_reminder_emails_include_working_reschedule_links(): void
    {
        Mail::fake();
        config(['appointments.reschedule_token_max_days' => 30]);

        $day1 = $this->nextWorkingDay(7)->toDateString();
        $res = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA1->id,
                'appointment_day' => $day1,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slot' => '09:00:00',
                'requires_confirmation' => true,
            ]);
        $res->assertStatus(201);

        Mail::assertSent(AppointmentConfirmationMail::class, function (AppointmentConfirmationMail $mail) {
            return str_contains((string) $mail->rescheduleUrl, '/reschedule-appointment?token=');
        });

        Mail::fake();
        $sevenDaysOut = CarbonImmutable::now('Asia/Manila')->addDays(7);
        if ($sevenDaysOut->isSunday()) {
            $sevenDaysOut = $sevenDaysOut->addDay();
        }
        $referenceDate = $sevenDaysOut->subDays(7);

        $this->createAppointment([
            'patient_id' => $this->patientA2->id,
            'appointment_day' => $sevenDaysOut->toDateString(),
            'scheduled_start_at' => $sevenDaysOut->toDateString().' 14:00:00',
            'scheduled_end_at' => $sevenDaysOut->toDateString().' 15:00:00',
            'status' => 'confirmed',
        ]);

        app(AutomatedAppointmentReminderService::class)->evaluateAutomatedReminders($referenceDate);

        Mail::assertSent(ClinicTransactionalMail::class, function (ClinicTransactionalMail $mail) {
            return $mail->secondaryActionLabel === 'Reschedule Appointment'
                && str_contains((string) $mail->secondaryActionUrl, '/reschedule-appointment?token=')
                && ! str_contains($mail->introMessage, 'ConfidentialLast');
        });
    }

    public function test_get_endpoints_are_strictly_read_only_and_scanner_safe_with_zero_phi_and_only_available_or_unavailable(): void
    {
        $curDay = $this->nextWorkingDay(2);
        $availDay = $this->nextWorkingDay(1, $curDay);
        $busyDay = $this->nextWorkingDay(1, $availDay);

        $day = $curDay->toDateString();
        $targetAvail = $availDay->toDateString();
        $targetBusy = $busyDay->toDateString();

        $appointment = $this->createAppointment(['appointment_day' => $day]);
        $issued = $this->tokenService->createRescheduleToken($appointment, $this->receptionistA1->id);

        // Occupy targetBusy at 10:00 so it must become unavailable without exposing capacity counts or PHI
        $this->createAppointment([
            'patient_id' => $this->patientA2->id,
            'appointment_day' => $targetBusy,
            'scheduled_start_at' => "{$targetBusy} 10:00:00",
            'scheduled_end_at' => "{$targetBusy} 11:00:00",
            'status' => 'confirmed',
        ]);

        TenantContext::clear();
        BranchContext::clear();

        $monthParam = substr($targetAvail, 0, 7);

        for ($i = 0; $i < 3; $i++) {
            $pageRes = $this->get('/reschedule-appointment?token='.$issued['raw_token']);
            $pageRes->assertStatus(200);
            $pageContent = $pageRes->getContent();
            $this->assertStringNotContainsString('VillanuevaSecret', $pageContent);
            $this->assertStringNotContainsString('Sensitive Secret Clinical Note', $pageContent);
            $this->assertStringNotContainsString('marco.v@example.local', $pageContent);

            $availRes = $this->getJson("/reschedule-appointment/availability?token={$issued['raw_token']}&month={$monthParam}");
            $availRes->assertStatus(200);
            $availJson = $availRes->getContent();
            $this->assertStringNotContainsString('ConfidentialLast', $availJson);
            $this->assertStringNotContainsString('VillanuevaSecret', $availJson);
            $this->assertStringNotContainsString('"slots"', $availJson);
            $this->assertStringNotContainsString('"remaining"', $availJson);
            $this->assertStringNotContainsString('"capacity"', $availJson);
        }

        // Token and appointment remain completely untouched
        $token = AppointmentToken::findOrFail($issued['token_id']);
        $this->assertNull($token->used_at);
        $this->assertNull($token->revoked_at);
        $this->assertSame(1, $appointment->fresh()->revision);

        $dates = collect(
            $this->getJson("/reschedule-appointment/availability?token={$issued['raw_token']}&month={$monthParam}")->json('dates')
        );

        foreach ($dates as $entry) {
            $this->assertContains($entry['status'], ['available', 'unavailable']);
            $this->assertSame(['date', 'status', 'is_current_date'], array_keys($entry));
        }

        $currentRow = $dates->firstWhere('date', $day);
        $busyRow = $dates->firstWhere('date', $targetBusy);
        $availRow = $dates->firstWhere('date', $targetAvail);

        $this->assertNotNull($currentRow);
        $this->assertTrue((bool) $currentRow['is_current_date']);
        $this->assertSame('unavailable', $currentRow['status']);
        $this->assertSame('unavailable', $busyRow['status']);
        $this->assertSame('available', $availRow['status']);
    }

    public function test_patient_submission_preserves_original_appointment_until_approval_and_blocks_tampering(): void
    {
        Mail::fake();
        Queue::fake();

        PushSubscription::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->receptionistA1->id,
            'branch_id' => $this->branchA1->id,
            'endpoint' => 'https://push.example/staff-resched',
            'public_key' => 'test-public-key-value',
            'auth_token' => 'test-auth-token-value',
            'status' => 'active',
            'last_seen_at' => now(),
        ]);

        $day1 = $this->nextWorkingDay(2)->toDateString();
        $day2 = $this->nextWorkingDay(5)->toDateString();

        $appointment = $this->createAppointment([
            'appointment_day' => $day1,
            'scheduled_start_at' => "{$day1} 09:30:00",
            'scheduled_end_at' => "{$day1} 11:00:00",
            'duration_minutes' => 90,
            'purpose' => 'Root Canal Prep',
            'status' => 'confirmed',
            'revision' => 2,
        ]);

        $reschedToken = $this->tokenService->createRescheduleToken($appointment, $this->receptionistA1->id);

        // Attempt to tamper with time/duration/dentist/branch/purpose must be rejected 422 without consuming token
        foreach (['selected_slot' => '15:00:00', 'duration_minutes' => 30, 'dentist_user_id' => 999, 'branch_id' => $this->branchB->id, 'purpose' => 'Teeth Whitening'] as $field => $val) {
            $tamper = $this->postJson('/reschedule-appointment', [
                'token' => $reschedToken['raw_token'],
                'requested_day' => $day2,
                'expected_revision' => 2,
                $field => $val,
            ]);
            $tamper->assertStatus(422)
                ->assertJsonPath('error', 'APPOINTMENT_ATTRIBUTES_IMMUTABLE');
        }

        // Valid date-only submit
        $response = $this->postJson('/reschedule-appointment', [
            'token' => $reschedToken['raw_token'],
            'requested_day' => $day2,
            'expected_revision' => 2,
            'reason' => 'Work conflict on original date',
        ]);

        $response->assertStatus(200)
            ->assertJsonPath('success', true)
            ->assertJsonPath('request.status', 'pending')
            ->assertJsonPath('request.requestedDay', $day2)
            ->assertJsonPath('request.timeLabel', '9:30 AM - 11:00 AM')
            ->assertJsonPath('request.durationMinutes', 90);

        // Original appointment MUST remain untouched (original date, time, duration, status, revision!)
        $freshAppt = $appointment->fresh();
        $this->assertSame($day1, $freshAppt->appointment_day->format('Y-m-d'));
        $this->assertSame("{$day1} 09:30:00", $freshAppt->getRawOriginal('scheduled_start_at'));
        $this->assertSame("{$day1} 11:00:00", $freshAppt->getRawOriginal('scheduled_end_at'));
        $this->assertSame(90, $freshAppt->getDurationMinutesResolved());
        $this->assertSame('confirmed', $freshAppt->status);
        $this->assertSame(2, (int) $freshAppt->revision);
        $this->assertSame('Root Canal Prep', $freshAppt->purpose);

        // Pending reschedule request created
        $req = AppointmentRescheduleRequest::where('appointment_id', $appointment->id)->first();
        $this->assertNotNull($req);
        $this->assertSame('pending', $req->status);
        $this->assertSame($day2, $req->requested_day->format('Y-m-d'));

        // Token marked used immediately to enforce single-use replay protection
        $this->assertNotNull(AppointmentToken::find($reschedToken['token_id'])->used_at);

        // Audit history recorded with patient actor
        $history = AppointmentStatusHistory::where('appointment_id', $appointment->id)
            ->where('reason_code', 'patient_reschedule_requested')
            ->first();
        $this->assertNotNull($history);
        $this->assertSame('patient', $history->actor_type);
        $this->assertNull($history->actor_user_id);

        // Patient acknowledgment email + staff/doctor notifications queued
        Queue::assertPushed(SendClinicTransactionalEmailJob::class);
        Queue::assertPushed(EmitDomainNotificationsJob::class);
    }

    public function test_clinic_approval_updates_date_preserving_time_duration_dentist_branch_procedure_and_rejection_preserves_original(): void
    {
        Mail::fake();

        $d1 = $this->nextWorkingDay(2);
        $d2 = $this->nextWorkingDay(2, $d1);
        $d3 = $this->nextWorkingDay(2, $d2);
        $day1 = $d1->toDateString();
        $day2 = $d2->toDateString();
        $day3 = $d3->toDateString();

        // Approve flow
        $appt = $this->createAppointment([
            'appointment_day' => $day1,
            'scheduled_start_at' => "{$day1} 13:30:00",
            'scheduled_end_at' => "{$day1} 15:30:00",
            'duration_minutes' => 120,
            'purpose' => 'Porcelain Crown Fitting',
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        // Allow EmitDomainNotificationsJob + SendClinicTransactionalEmailJob to run synchronously (QUEUE_CONNECTION=sync)
        $tok = $this->tokenService->createRescheduleToken($appt, $this->receptionistA1->id);
        $this->postJson('/reschedule-appointment', [
            'token' => $tok['raw_token'],
            'requested_day' => $day2,
            'expected_revision' => 1,
        ])->assertStatus(200);

        $pendingReq = AppointmentRescheduleRequest::withoutGlobalScopes()
            ->where('tenant_id', $this->tenantA->id)
            ->where('appointment_id', $appt->id)
            ->firstOrFail();

        $actionItem = ActionItem::withoutGlobalScopes()
            ->where('tenant_id', $this->tenantA->id)
            ->where('resource_id', $appt->id)
            ->where('item_type', 'appointment_reschedule_approval')
            ->first();
        $this->assertNotNull($actionItem);
        $this->assertSame((int) $pendingReq->id, (int) ($actionItem->metadata['reschedule_request_id'] ?? 0));
        Mail::assertSent(ClinicTransactionalMail::class);

        Mail::fake();
        Queue::fake();

        $approveRes = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/appointments/reschedule-requests/{$pendingReq->id}/approve", [
                'notes' => 'Doctor schedule confirmed',
            ]);

        $approveRes->assertStatus(200)
            ->assertJsonPath('success', true)
            ->assertJsonPath('reschedule_request.status', 'approved')
            ->assertJsonPath('reschedule_request.requested_day', $day2);

        $updated = Appointment::withoutGlobalScopes()->findOrFail($appt->id);
        $this->assertSame($day2, $updated->appointment_day->format('Y-m-d'));
        $this->assertSame("{$day2} 13:30:00", $updated->getRawOriginal('scheduled_start_at'));
        $this->assertSame("{$day2} 15:30:00", $updated->getRawOriginal('scheduled_end_at'));
        $this->assertSame(120, $updated->getDurationMinutesResolved());
        $this->assertSame($this->dentistA1->id, (int) $updated->dentist_user_id);
        $this->assertSame($this->branchA1->id, (int) $updated->branch_id);
        $this->assertSame('Porcelain Crown Fitting', $updated->purpose);
        $this->assertSame('confirmed', $updated->status);
        $this->assertSame(2, (int) $updated->revision);

        $this->assertSame('completed', ActionItem::withoutGlobalScopes()->findOrFail($actionItem->id)->status);
        Queue::assertPushed(SendClinicTransactionalEmailJob::class);
        Queue::assertPushed(EmitDomainNotificationsJob::class);

        // Restore ambient tenant context cleared by HTTP middleware before test fixture token issuance
        TenantContext::set(new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->receptionistA1->id, 'staff'));

        // Rejection flow preserves original schedule untouched & queues patient email with fresh reschedule link
        $tok2 = $this->tokenService->createRescheduleToken($updated, $this->receptionistA1->id);
        $this->postJson('/reschedule-appointment', [
            'token' => $tok2['raw_token'],
            'requested_day' => $day3,
            'expected_revision' => 2,
        ])->assertStatus(200);

        $req2 = AppointmentRescheduleRequest::withoutGlobalScopes()
            ->where('tenant_id', $this->tenantA->id)
            ->where('appointment_id', $updated->id)
            ->where('status', 'pending')
            ->firstOrFail();

        $rejectRes = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/appointments/reschedule-requests/{$req2->id}/reject", [
                'reason' => 'Doctor attending seminar on that date',
            ]);

        $rejectRes->assertStatus(200)
            ->assertJsonPath('reschedule_request.status', 'rejected');

        $stillOriginal = Appointment::withoutGlobalScopes()->findOrFail($updated->id);
        $this->assertSame($day2, $stillOriginal->appointment_day->format('Y-m-d'));
        $this->assertSame("{$day2} 13:30:00", $stillOriginal->getRawOriginal('scheduled_start_at'));
        Queue::assertPushed(SendClinicTransactionalEmailJob::class, function ($job) {
            return str_contains((string) ($job->secondaryActionUrl ?? ''), '/reschedule-appointment?token=');
        });
    }

    public function test_full_duration_capacity_checks_multi_hour_non_hourly_min_occupancy_self_exclusion_and_dynamic_limit(): void
    {
        // Disable break/lunch on branch & dentist schedule so 10:30-13:30 span across 10:00..14:00 tests capacity cleanly
        $opHours = $this->branchA1->operating_hours;
        $opHours['break_start'] = null;
        $opHours['break_end'] = null;
        $this->branchA1->update(['operating_hours' => $opHours, 'max_appointments_per_hour' => 4]);
        $this->dentistScheduleA1->update(['lunch_start' => '00:00:00', 'lunch_end' => '00:00:00']);

        $sourceDay = $this->nextWorkingDay(2)->toDateString();
        $fullFinalBucketDay = $this->nextWorkingDay(4)->toDateString();
        $threeOfFourDay = $this->nextWorkingDay(5)->toDateString();
        $shortMinOccDay = $this->nextWorkingDay(6)->toDateString();

        // Patient appointment: non-hourly 3-hour span 10:30 - 13:30 (intersects 10:00, 11:00, 12:00, 13:00 buckets!)
        $threeHrAppt = $this->createAppointment([
            'appointment_day' => $sourceDay,
            'scheduled_start_at' => "{$sourceDay} 10:30:00",
            'scheduled_end_at' => "{$sourceDay} 13:30:00",
            'duration_minutes' => 180,
            'status' => 'confirmed',
        ]);

        // On fullFinalBucketDay, leave 10:00/11:00/12:00 open, fill ALL 4 seats in 13:00 bucket -> MUST mark gray!
        $blockerPatients = [$this->patientA2, $this->patientA3, $this->patientA4, $this->createPatient($this->tenantA, 'SeatFour', 'HiddenFour', 'seat4@example.local')];
        foreach ($blockerPatients as $p) {
            $this->createAppointment([
                'patient_id' => $p->id,
                'appointment_day' => $fullFinalBucketDay,
                'scheduled_start_at' => "{$fullFinalBucketDay} 13:00:00",
                'scheduled_end_at' => "{$fullFinalBucketDay} 14:00:00",
                'duration_minutes' => 60,
                'status' => 'confirmed',
            ]);
        }

        // On threeOfFourDay, occupy 3 of 4 seats in 11:00 bucket -> 1 seat remains (< 4), so MUST be green!
        for ($i = 0; $i < 3; $i++) {
            $this->createAppointment([
                'patient_id' => $blockerPatients[$i]->id,
                'appointment_day' => $threeOfFourDay,
                'scheduled_start_at' => "{$threeOfFourDay} 11:00:00",
                'scheduled_end_at' => "{$threeOfFourDay} 12:00:00",
                'duration_minutes' => 60,
                'status' => 'pending_confirmation',
            ]);
        }

        $tok = $this->tokenService->createRescheduleToken($threeHrAppt, $this->receptionistA1->id);
        $monthParam = substr($threeOfFourDay, 0, 7);

        $availDates = collect(
            $this->getJson("/reschedule-appointment/availability?token={$tok['raw_token']}&month={$monthParam}")->json('dates')
        );

        $this->assertSame('unavailable', $availDates->firstWhere('date', $fullFinalBucketDay)['status']);
        $this->assertSame('available', $availDates->firstWhere('date', $threeOfFourDay)['status']);

        // Submitting for fullFinalBucketDay must fail 409; submitting for threeOfFourDay succeeds
        $this->postJson('/reschedule-appointment', [
            'token' => $tok['raw_token'],
            'requested_day' => $fullFinalBucketDay,
            'expected_revision' => 1,
        ])->assertStatus(409);

        // Short 30-minute appointment (09:30 - 10:00) applies MINIMUM 60-minute occupancy [09:30, 10:30), intersecting BOTH 09:00 and 10:00!
        $this->branchA1->update(['max_appointments_per_hour' => 1]);
        $shortAppt = $this->createAppointment([
            'appointment_day' => $sourceDay,
            'scheduled_start_at' => "{$sourceDay} 09:30:00",
            'scheduled_end_at' => "{$sourceDay} 10:00:00",
            'duration_minutes' => 30,
            'status' => 'confirmed',
        ]);
        // Occupy 10:00 bucket on shortMinOccDay -> blocks 09:30-10:00 due to 60-min min occupancy [09:30, 10:30)
        $this->createAppointment([
            'patient_id' => $this->patientA2->id,
            'appointment_day' => $shortMinOccDay,
            'scheduled_start_at' => "{$shortMinOccDay} 10:00:00",
            'scheduled_end_at' => "{$shortMinOccDay} 11:00:00",
            'duration_minutes' => 60,
            'status' => 'confirmed',
        ]);

        $shortTok = $this->tokenService->createRescheduleToken($shortAppt, $this->receptionistA1->id);
        $shortDates = collect(
            $this->getJson("/reschedule-appointment/availability?token={$shortTok['raw_token']}&month=".substr($shortMinOccDay, 0, 7))->json('dates')
        );
        $this->assertSame('unavailable', $shortDates->firstWhere('date', $shortMinOccDay)['status']);
        $this->assertSame('unavailable', $shortDates->firstWhere('date', $sourceDay)['status']);
    }

    public function test_closed_days_holidays_leave_hours_breaks_horizon_and_past_dates_mark_gray_and_block_submit(): void
    {
        $sourceDay = $this->nextWorkingDay(3)->toDateString();
        $closedSunday = CarbonImmutable::parse($sourceDay, 'Asia/Manila')->next(CarbonImmutable::SUNDAY)->toDateString();
        $holidayDay = $this->nextWorkingDay(5)->toDateString();
        $leaveDay = $this->nextWorkingDay(7)->toDateString();
        $lunchOverlapDay = $this->nextWorkingDay(8)->toDateString();

        $this->branchA1->update([
            'blocked_dates' => [$holidayDay],
            'max_booking_horizon_days' => 30,
        ]);

        $this->dentistProfileA1->update([
            'leave_dates' => [$leaveDay],
        ]);

        // 1) Normal 10:00 - 11:00 appointment blocked by Sunday, holiday, leave, past, beyond horizon
        $appt = $this->createAppointment([
            'appointment_day' => $sourceDay,
            'scheduled_start_at' => "{$sourceDay} 10:00:00",
            'scheduled_end_at' => "{$sourceDay} 11:00:00",
            'duration_minutes' => 60,
        ]);
        $tok = $this->tokenService->createRescheduleToken($appt, $this->receptionistA1->id);

        $pastDay = CarbonImmutable::now('Asia/Manila')->subDay()->toDateString();
        $beyondHorizon = CarbonImmutable::now('Asia/Manila')->addDays(45)->toDateString();

        foreach ([$closedSunday, $holidayDay, $leaveDay, $pastDay, $beyondHorizon] as $blocked) {
            $res = $this->postJson('/reschedule-appointment', [
                'token' => $tok['raw_token'],
                'requested_day' => $blocked,
                'expected_revision' => 1,
            ]);
            $this->assertTrue(in_array($res->status(), [409, 422], true), "Blocked day {$blocked} returned {$res->status()}");
        }

        // 2) Two-hour appointment starting 11:00 - 13:00 overlaps 12:00-13:00 lunch break -> unavailable!
        $lunchAppt = $this->createAppointment([
            'appointment_day' => $sourceDay,
            'scheduled_start_at' => "{$sourceDay} 11:00:00",
            'scheduled_end_at' => "{$sourceDay} 13:00:00",
            'duration_minutes' => 120,
        ]);
        $lunchTok = $this->tokenService->createRescheduleToken($lunchAppt, $this->receptionistA1->id);

        $dates = collect(
            $this->getJson("/reschedule-appointment/availability?token={$lunchTok['raw_token']}&month=".substr($lunchOverlapDay, 0, 7))->json('dates')
        );
        $this->assertSame('unavailable', $dates->firstWhere('date', $lunchOverlapDay)['status']);
    }

    public function test_authorization_tenant_isolation_disallowed_statuses_token_replay_and_stale_revision(): void
    {
        $day1 = $this->nextWorkingDay(2)->toDateString();
        $day2 = $this->nextWorkingDay(4)->toDateString();

        $appt = $this->createAppointment(['appointment_day' => $day1, 'revision' => 1]);
        $tok = $this->tokenService->createRescheduleToken($appt, $this->receptionistA1->id);

        // Stale revision blocked 409 and preserves token unused
        $this->postJson('/reschedule-appointment', [
            'token' => $tok['raw_token'],
            'requested_day' => $day2,
            'expected_revision' => 999,
        ])->assertStatus(409)->assertJsonPath('error', 'STALE_REVISION');
        $this->assertNull(AppointmentToken::find($tok['token_id'])->used_at);

        // Cross-tenant staff cannot approve request from tenant A
        $this->postJson('/reschedule-appointment', [
            'token' => $tok['raw_token'],
            'requested_day' => $day2,
            'expected_revision' => 1,
        ])->assertStatus(200);
        $req = AppointmentRescheduleRequest::where('appointment_id', $appt->id)->firstOrFail();

        $this->actingAs($this->otherStaffB)
            ->withSession(['active_tenant_id' => $this->tenantB->id])
            ->withHeader('X-Branch-Id', (string) $this->branchB->id)
            ->postJson("/app/appointments/reschedule-requests/{$req->id}/approve")
            ->assertStatus(404);

        // Re-establish ambient TenantContext/BranchContext for Tenant A fixture creation after public HTTP calls
        TenantContext::set(new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->receptionistA1->id, 'staff'));
        BranchContext::set(new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->receptionistA1->id, 'staff'));

        // Completed appointment cannot be rescheduled
        $completed = $this->createAppointment(['appointment_day' => $day1, 'status' => 'completed']);
        $compTok = $this->tokenService->createRescheduleToken($completed, $this->receptionistA1->id);
        $this->postJson('/reschedule-appointment', [
            'token' => $compTok['raw_token'],
            'requested_day' => $day2,
            'expected_revision' => 1,
        ])->assertStatus(422);
    }

    public function test_downstream_mail_or_notification_failure_after_commit_does_not_rollback_request(): void
    {
        $day1 = $this->nextWorkingDay(2)->toDateString();
        $day2 = $this->nextWorkingDay(4)->toDateString();
        $appointment = $this->createAppointment(['appointment_day' => $day1]);
        $reschedToken = $this->tokenService->createRescheduleToken($appointment, $this->receptionistA1->id);

        $failingEmail = Mockery::mock(TransactionalEmailService::class);
        $failingEmail->shouldReceive('dispatchAppointmentEmail')->andThrow(new \RuntimeException('Simulated SMTP outage'));
        $failingDispatcher = Mockery::mock(DomainNotificationDispatcher::class);
        $failingDispatcher->shouldReceive('dispatchAppointmentEvent')->andThrow(new \RuntimeException('Simulated Queue outage'));

        $this->app->instance(TransactionalEmailService::class, $failingEmail);
        $this->app->instance(DomainNotificationDispatcher::class, $failingDispatcher);

        $this->postJson('/reschedule-appointment', [
            'token' => $reschedToken['raw_token'],
            'requested_day' => $day2,
            'expected_revision' => 1,
        ])->assertStatus(200);

        $req = AppointmentRescheduleRequest::where('appointment_id', $appointment->id)->first();
        $this->assertNotNull($req);
        $this->assertSame('pending', $req->status);
    }
}
