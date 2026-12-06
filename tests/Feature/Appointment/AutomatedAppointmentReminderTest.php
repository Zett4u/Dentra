<?php

namespace Tests\Feature\Appointment;

use App\Context\TenantContext;
use App\Domains\Appointment\Services\AutomatedAppointmentReminderService;
use App\Services\Audit\SecurityAuditService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Jobs\SendClinicTransactionalEmailJob;
use App\Mail\ClinicTransactionalMail;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\NotificationDelivery;
use App\Models\Patient;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

class AutomatedAppointmentReminderTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;
    private Branch $branch;
    private User $dentist;
    private Patient $patient;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenant = Tenant::create([
            'name' => 'Automated Reminder Dental Clinic',
            'slug' => 'auto-reminder-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Main Branch',
            'slug' => 'main-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->dentist = User::create([
            'first_name' => 'Mateo',
            'last_name' => 'Cruz',
            'email' => 'dr.cruz.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->dentist->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        TenantContext::set(new TenantContext(
            tenantId: $this->tenant->id,
            tenantSlug: $this->tenant->slug,
            tenantName: $this->tenant->name,
            status: $this->tenant->status,
            userId: $this->dentist->id,
            role: 'doctor',
            timezone: 'Asia/Manila',
            currency: 'PHP',
            tenant: $this->tenant
        ));

        $crypto = app(PatientCryptoService::class);
        $encEmail = $crypto->encryptEmail('patient.test@example.com');
        $encPhone = $crypto->encryptPhone('09171234567');

        $this->patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'PT-AUTO-'.rand(1000, 9999),
            'first_name' => 'Maria',
            'last_name' => 'Santos',
            'dob' => '1995-05-15',
            'gender' => 'female',
            'email_ciphertext' => $encEmail['ciphertext'],
            'email_lookup_hmac' => $encEmail['hmac'],
            'phone_ciphertext' => $encPhone['ciphertext'],
            'phone_lookup_hmac' => $encPhone['hmac'],
            'status' => 'active',
        ]);
    }

    public function test_dispatches_automated_emails_for_seven_and_one_day_confirmed_and_pending_appointments(): void
    {
        Mail::fake();
        $service = app(AutomatedAppointmentReminderService::class);
        $today = CarbonImmutable::parse('2026-11-20', 'Asia/Manila');

        // Milestone 1: 7 days away (1 week left) -> confirmed appointment dispatches reminder
        $appt1WeekConfirmed = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'appointment_day' => '2026-11-27',
            'scheduling_type' => 'fixed_one_hour',
            'scheduled_start_at' => '2026-11-27 10:00:00',
            'scheduled_end_at' => '2026-11-27 11:00:00',
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $this->dentist->id,
        ]);

        // Milestone 2: 1 day away (1 day left / tomorrow) -> confirmed appointment dispatches reminder
        $appt1DayConfirmed = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'appointment_day' => '2026-11-21',
            'scheduling_type' => 'fixed_one_hour',
            'scheduled_start_at' => '2026-11-21 14:00:00',
            'scheduled_end_at' => '2026-11-21 15:00:00',
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $this->dentist->id,
        ]);

        // Milestone 3: 7 days away -> pending_confirmation dispatches confirmation request
        $appt1WeekPending = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'appointment_day' => '2026-11-27',
            'scheduling_type' => 'fixed_one_hour',
            'scheduled_start_at' => '2026-11-27 13:00:00',
            'scheduled_end_at' => '2026-11-27 14:00:00',
            'status' => 'pending_confirmation',
            'revision' => 1,
            'booked_by_user_id' => $this->dentist->id,
        ]);

        // Milestone 4: 1 day away -> pending_confirmation dispatches urgent confirmation request
        $appt1DayPending = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'appointment_day' => '2026-11-21',
            'scheduling_type' => 'fixed_one_hour',
            'scheduled_start_at' => '2026-11-21 16:00:00',
            'scheduled_end_at' => '2026-11-21 17:00:00',
            'status' => 'pending_confirmation',
            'revision' => 1,
            'booked_by_user_id' => $this->dentist->id,
        ]);

        // 3 days away -> no longer an automated reminder milestone (7-day and 1-day only)
        $appt3Days = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'appointment_day' => '2026-11-23',
            'scheduling_type' => 'fixed_one_hour',
            'scheduled_start_at' => '2026-11-23 11:00:00',
            'scheduled_end_at' => '2026-11-23 12:00:00',
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $this->dentist->id,
        ]);

        // 0 days away (today) -> Should NOT trigger automated reminder milestone
        $appt0Days = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'appointment_day' => '2026-11-20',
            'scheduling_type' => 'fixed_one_hour',
            'scheduled_start_at' => '2026-11-20 16:00:00',
            'scheduled_end_at' => '2026-11-20 17:00:00',
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $this->dentist->id,
        ]);

        // Non-milestone: 5 days away -> 2026-11-25 (should NOT trigger)
        $appt5Days = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'appointment_day' => '2026-11-25',
            'scheduling_type' => 'fixed_one_hour',
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $this->dentist->id,
        ]);

        // Completed & cancelled appointments -> MUST NOT trigger
        $apptCompleted = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'appointment_day' => '2026-11-27',
            'scheduling_type' => 'fixed_one_hour',
            'status' => 'completed',
            'revision' => 1,
            'booked_by_user_id' => $this->dentist->id,
        ]);

        $apptCancelled = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'appointment_day' => '2026-11-21',
            'scheduling_type' => 'fixed_one_hour',
            'status' => 'cancelled',
            'revision' => 1,
            'booked_by_user_id' => $this->dentist->id,
        ]);

        $dispatched = $service->evaluateAutomatedReminders($today);

        // Exactly 4 eligible milestone appointments dispatched (7d+1d confirmed and 7d+1d pending_confirmation)
        $this->assertEquals(4, $dispatched);
        Mail::assertSent(ClinicTransactionalMail::class, 4);

        $del1Week = NotificationDelivery::where('resource_id', $appt1WeekConfirmed->id)->first();
        $this->assertNotNull($del1Week);
        $this->assertEquals('appointment.reminder', $del1Week->event_type);
        $this->assertStringContainsString('in 1 Week', $del1Week->subject_summary);

        $del1Day = NotificationDelivery::where('resource_id', $appt1DayConfirmed->id)->first();
        $this->assertNotNull($del1Day);
        $this->assertEquals('appointment.reminder', $del1Day->event_type);
        $this->assertStringContainsString('Tomorrow', $del1Day->subject_summary);

        $del1WeekPending = NotificationDelivery::where('resource_id', $appt1WeekPending->id)->first();
        $this->assertNotNull($del1WeekPending);
        $this->assertEquals('appointment.confirmation_requested', $del1WeekPending->event_type);
        $this->assertStringContainsString('Please Confirm', $del1WeekPending->subject_summary);

        $del1DayPending = NotificationDelivery::where('resource_id', $appt1DayPending->id)->first();
        $this->assertNotNull($del1DayPending);
        $this->assertEquals('appointment.confirmation_requested', $del1DayPending->event_type);
        $this->assertStringContainsString('Urgent', $del1DayPending->subject_summary);

        // Pending confirmation emails MUST contain /confirm-appointment?token= and MUST NOT claim confirmed
        $pendingEmails = Mail::sent(ClinicTransactionalMail::class)
            ->filter(fn (ClinicTransactionalMail $mail) => str_contains($mail->emailSubject, 'Please Confirm'));
        $this->assertCount(2, $pendingEmails);
        foreach ($pendingEmails as $pendingMail) {
            $this->assertStringContainsString('/confirm-appointment?token=', (string) $pendingMail->actionUrl);
            $this->assertSame('Confirm My Appointment', $pendingMail->actionLabel);
            $this->assertStringContainsString('NOT yet confirmed', (string) $pendingMail->footerNote);
            $this->assertStringNotContainsString('Your Appointment is Confirmed', $pendingMail->render());
        }

        // 3-day, day 0 (today), 5-day, completed, and cancelled were NOT delivered
        $this->assertNull(NotificationDelivery::where('resource_id', $appt3Days->id)->first());
        $this->assertNull(NotificationDelivery::where('resource_id', $appt0Days->id)->first());
        $this->assertNull(NotificationDelivery::where('resource_id', $appt5Days->id)->first());
        $this->assertNull(NotificationDelivery::where('resource_id', $apptCompleted->id)->first());
        $this->assertNull(NotificationDelivery::where('resource_id', $apptCancelled->id)->first());

        // Idempotency check: Running again for same reference date dispatches ZERO additional emails
        $secondRun = $service->evaluateAutomatedReminders($today);
        $this->assertEquals(0, $secondRun);
        Mail::assertSent(ClinicTransactionalMail::class, 4);
    }

    public function test_pending_to_confirmed_transition_suppresses_stale_confirmation_job_and_sends_confirmed_reminder(): void
    {
        Queue::fake();
        $service = app(AutomatedAppointmentReminderService::class);
        $today = CarbonImmutable::parse('2026-11-20', 'Asia/Manila');

        $appt = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'appointment_day' => '2026-11-27',
            'scheduling_type' => 'fixed_one_hour',
            'scheduled_start_at' => '2026-11-27 10:00:00',
            'scheduled_end_at' => '2026-11-27 11:00:00',
            'status' => 'pending_confirmation',
            'revision' => 1,
            'booked_by_user_id' => $this->dentist->id,
        ]);

        $this->assertSame(1, $service->evaluateAutomatedReminders($today));

        $queuedJob = null;
        Queue::assertPushed(SendClinicTransactionalEmailJob::class, function (SendClinicTransactionalEmailJob $job) use (&$queuedJob) {
            $queuedJob = $job;

            return true;
        });
        $this->assertNotNull($queuedJob);

        // Patient confirms appointment BEFORE background worker executes the queued confirmation request
        $appt->update([
            'status' => 'confirmed',
            'revision' => 2,
        ]);

        Mail::fake();
        $queuedJob->handle(app(SecurityAuditService::class));

        // Stale pending_confirmation job MUST NOT send outdated confirmation request
        Mail::assertNothingSent();
        $staleDelivery = NotificationDelivery::where('resource_id', $appt->id)->first();
        $this->assertSame('failed_terminal', $staleDelivery->status);
        $this->assertStringContainsString('Suppressed stale appointment notification', (string) $staleDelivery->last_error);

        // Next evaluation for v2 confirmed appointment sends confirmed 1_day_left reminder normally
        $tomorrowMinusOne = CarbonImmutable::parse('2026-11-26', 'Asia/Manila');
        $this->assertSame(1, $service->evaluateAutomatedReminders($tomorrowMinusOne));
    }

    public function test_reschedule_invalidates_prior_reminder_and_establishes_new_milestone_schedule(): void
    {
        Queue::fake();
        $service = app(AutomatedAppointmentReminderService::class);

        $appt = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->dentist->id,
            'appointment_day' => '2026-11-27',
            'scheduling_type' => 'fixed_one_hour',
            'scheduled_start_at' => '2026-11-27 10:00:00',
            'scheduled_end_at' => '2026-11-27 11:00:00',
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $this->dentist->id,
        ]);

        $this->assertSame(1, $service->evaluateAutomatedReminders(CarbonImmutable::parse('2026-11-20', 'Asia/Manila')));

        $oldJob = null;
        Queue::assertPushed(SendClinicTransactionalEmailJob::class, function (SendClinicTransactionalEmailJob $job) use (&$oldJob) {
            $oldJob = $job;

            return true;
        });

        // Clinic reschedules appointment to Dec 10 and bumps revision to 2
        $appt->update([
            'appointment_day' => '2026-12-10',
            'scheduled_start_at' => '2026-12-10 10:00:00',
            'scheduled_end_at' => '2026-12-10 11:00:00',
            'status' => 'pending_confirmation',
            'revision' => 2,
        ]);

        Mail::fake();
        $oldJob->handle(app(SecurityAuditService::class));
        Mail::assertNothingSent();

        // New schedule milestones at Dec 3 (7d) and Dec 9 (1d) fire cleanly on v2
        $this->assertSame(1, $service->evaluateAutomatedReminders(CarbonImmutable::parse('2026-12-03', 'Asia/Manila')));
        $this->assertSame(1, $service->evaluateAutomatedReminders(CarbonImmutable::parse('2026-12-09', 'Asia/Manila')));
    }

    public function test_scheduler_lock_skips_overlapping_runs_without_reference_date(): void
    {
        $lock = Cache::lock('scheduler:automated_appointment_reminders', 300);
        $this->assertTrue($lock->get());

        try {
            $dispatched = app(AutomatedAppointmentReminderService::class)->evaluateAutomatedReminders();
            $this->assertSame(0, $dispatched);
        } finally {
            $lock->release();
        }
    }
}
