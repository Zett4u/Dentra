<?php

namespace Tests\Feature\Appointment;

use App\Context\TenantContext;
use App\Domains\Appointment\Services\AutomatedAppointmentReminderService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\NotificationDelivery;
use App\Models\Patient;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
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

    public function test_dispatches_automated_emails_for_one_week_and_one_day_confirmed_appointments_only(): void
    {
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

        // Non-confirmed pending appointment 1 day away -> MUST NOT dispatch automated reminder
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

        // Completed appointment -> 2026-11-27 (should NOT trigger)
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

        $dispatched = $service->evaluateAutomatedReminders($today);

        // Exactly 2 confirmed milestone appointments dispatched (7 days and 1 day)
        $this->assertEquals(2, $dispatched);

        $del1Week = NotificationDelivery::where('resource_id', $appt1WeekConfirmed->id)->first();
        $this->assertNotNull($del1Week);
        $this->assertEquals('appointment.reminder', $del1Week->event_type);
        $this->assertStringContainsString('in 1 Week', $del1Week->subject_summary);

        $del1Day = NotificationDelivery::where('resource_id', $appt1DayConfirmed->id)->first();
        $this->assertNotNull($del1Day);
        $this->assertEquals('appointment.reminder', $del1Day->event_type);
        $this->assertStringContainsString('Tomorrow', $del1Day->subject_summary);

        // Pending, 3-day, day 0 (today), 5-day, and completed were NOT delivered
        $this->assertNull(NotificationDelivery::where('resource_id', $appt1DayPending->id)->first());
        $this->assertNull(NotificationDelivery::where('resource_id', $appt3Days->id)->first());
        $this->assertNull(NotificationDelivery::where('resource_id', $appt0Days->id)->first());
        $this->assertNull(NotificationDelivery::where('resource_id', $appt5Days->id)->first());
        $this->assertNull(NotificationDelivery::where('resource_id', $apptCompleted->id)->first());

        // Idempotency check: Running again for same reference date dispatches ZERO additional emails
        $secondRun = $service->evaluateAutomatedReminders($today);
        $this->assertEquals(0, $secondRun);
    }
}
