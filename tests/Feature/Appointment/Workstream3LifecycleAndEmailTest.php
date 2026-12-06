<?php

namespace Tests\Feature\Appointment;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Actions\RescheduleAppointmentAction;
use App\Domains\Appointment\Services\AutomatedAppointmentReminderService;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Jobs\SendClinicTransactionalEmailJob;
use App\Mail\ClinicTransactionalMail;
use App\Models\Appointment;
use App\Models\AppointmentStatusHistory;
use App\Models\AppointmentToken;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\NotificationDelivery;
use App\Models\Patient;
use App\Models\PatientAvailabilityInvitation;
use App\Models\PatientDoctorAssignment;
use App\Models\ReminderInstance;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Services\Audit\SecurityAuditService;
use Carbon\Carbon;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

class Workstream3LifecycleAndEmailTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private Branch $branch;

    private Branch $otherBranch;

    private User $admin;

    private User $staff;

    private User $doctor;

    private User $otherDoctor;

    private Patient $patient;

    private PatientCryptoService $crypto;

    protected function setUp(): void
    {
        parent::setUp();

        $this->crypto = app(PatientCryptoService::class);

        $this->tenant = Tenant::create([
            'name' => 'Workstream Three Dental Center',
            'slug' => 'ws3-dental-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'clinic-pro',
            'status' => 'active',
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addYear(),
        ]);

        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Makati Main Branch',
            'slug' => 'ws3-main-'.uniqid(),
            'status' => 'active',
            'is_main' => true,
            'timezone' => 'Asia/Manila',
            'max_appointments_per_hour' => 1,
        ]);

        $this->otherBranch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'BGC Branch',
            'slug' => 'ws3-bgc-'.uniqid(),
            'status' => 'active',
            'is_main' => false,
            'timezone' => 'Asia/Manila',
        ]);

        $this->admin = $this->createStaffUser('Admin', 'User', 'admin');
        $this->staff = $this->createStaffUser('Staff', 'Coord', 'staff');
        $this->doctor = $this->createStaffUser('Maria', 'Santos', 'doctor');
        $this->otherDoctor = $this->createStaffUser('Pedro', 'Reyes', 'doctor');

        $this->attachMember($this->admin, $this->branch, 'admin', 'branch_admin');
        $this->attachMember($this->staff, $this->branch, 'staff', 'staff');
        $this->attachMember($this->doctor, $this->branch, 'doctor', 'doctor');
        $this->attachMember($this->otherDoctor, $this->otherBranch, 'doctor', 'doctor');

        foreach ([$this->doctor, $this->otherDoctor] as $doc) {
            DentistProfile::create([
                'tenant_id' => $this->tenant->id,
                'user_id' => $doc->id,
                'license_number' => 'PRC-WS3-'.$doc->id,
                'specialization' => 'General Dentistry',
                'status' => 'active',
                'chair_count' => 1,
            ])->verify($this->admin);

            DentistSchedule::create([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $doc->id === $this->doctor->id ? $this->branch->id : $this->otherBranch->id,
                'dentist_user_id' => $doc->id,
                'weekly_schedule' => [
                    'mon' => ['open' => true, 'start' => '08:00', 'end' => '18:00'],
                    'tue' => ['open' => true, 'start' => '08:00', 'end' => '18:00'],
                    'wed' => ['open' => true, 'start' => '08:00', 'end' => '18:00'],
                    'thu' => ['open' => true, 'start' => '08:00', 'end' => '18:00'],
                    'fri' => ['open' => true, 'start' => '08:00', 'end' => '18:00'],
                    'sat' => ['open' => true, 'start' => '08:00', 'end' => '17:00'],
                    'sun' => ['open' => false],
                ],
                'is_active' => true,
            ]);
        }

        $this->patient = $this->createPatientRecord('Elena', 'Reyes', 'elena.ws3@example.test');
    }

    private function createStaffUser(string $first, string $last, string $role): User
    {
        return User::create([
            'first_name' => $first,
            'last_name' => $last,
            'email' => strtolower($first).'.'.uniqid().'@dentra.local',
            'password' => bcrypt('StrongPassword123!'),
            'role' => $role,
            'status' => 'active',
        ]);
    }

    private function attachMember(User $user, Branch $branch, string $tenantRole, string $branchRole): void
    {
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $user->id,
            'role' => $tenantRole,
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $user->id,
            'role' => $branchRole,
            'status' => 'active',
        ]);
    }

    private function createPatientRecord(string $first, string $last, ?string $email): Patient
    {
        $encEmail = $email ? $this->crypto->encryptEmail($email) : null;
        $encPhone = $this->crypto->encryptPhone('09171234567');

        return Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'PT-WS3-'.rand(1000, 99999),
            'first_name' => $first,
            'last_name' => $last,
            'dob' => '1992-03-10',
            'gender' => 'female',
            'email_ciphertext' => $encEmail['ciphertext'] ?? null,
            'email_lookup_hmac' => $encEmail['hmac'] ?? null,
            'phone_ciphertext' => $encPhone['ciphertext'],
            'phone_lookup_hmac' => $encPhone['hmac'],
            'status' => 'active',
        ]);
    }

    private function actingClinic(User $user)
    {
        return $this->actingAs($user)
            ->withSession(['active_tenant_id' => $this->tenant->id])
            ->withHeader('X-Branch-Id', (string) $this->branch->id);
    }

    private function nextWorkingDay(int $daysAhead = 3): string
    {
        $dt = CarbonImmutable::now('Asia/Manila')->addDays($daysAhead);
        if ($dt->isSunday()) {
            $dt = $dt->addDay();
        }

        return $dt->toDateString();
    }

    public function test_public_booking_creates_pending_appointment_and_queues_non_confirmed_acknowledgment(): void
    {
        Mail::fake();
        Queue::fake([SendClinicTransactionalEmailJob::class]);

        $day = $this->nextWorkingDay(4);

        $res = $this->postJson("/clinic/{$this->tenant->slug}/book", [
            'branch_id' => $this->branch->id,
            'dentist_user_id' => $this->doctor->id,
            'first_name' => 'Elena',
            'last_name' => 'Reyes',
            'email' => 'elena.ws3@example.test',
            'phone' => '09171234567',
            'appointment_day' => $day,
            'preferred_time' => '10:00',
            'chief_complaint' => 'Routine cleaning',
        ]);

        $res->assertStatus(200)->assertJsonPath('success', true);

        $appt = Appointment::withoutGlobalScopes()
            ->where('tenant_id', $this->tenant->id)
            ->latest('id')
            ->firstOrFail();

        $this->assertSame('pending_confirmation', $appt->status);

        $delivery = NotificationDelivery::withoutGlobalScopes()
            ->where('resource_type', 'appointment')
            ->where('resource_id', $appt->id)
            ->where('event_type', 'appointment.request_received')
            ->first();

        $this->assertNotNull($delivery);
        $this->assertStringContainsString('Pending Confirmation', $delivery->subject_summary);

        Queue::assertPushed(SendClinicTransactionalEmailJob::class, function ($job) use ($delivery) {
            return $job->deliveryId === (int) $delivery->id
                && str_contains(strtolower($job->introMessage), 'pending confirmation')
                && ! str_contains(strtolower($job->heading), 'is confirmed');
        });
    }

    public function test_availability_review_three_decision_paths_confirm_decline_and_request_new(): void
    {
        Mail::fake();
        Queue::fake([SendClinicTransactionalEmailJob::class]);

        $day = $this->nextWorkingDay(5);
        $conflictDay = $this->nextWorkingDay(6);

        // Pre-book an existing appointment on conflictDay 10:00 to verify slot conflict revalidation on confirm
        Appointment::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->createPatientRecord('Other', 'Patient', 'other@example.test')->id,
            'dentist_user_id' => $this->doctor->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $conflictDay,
            'scheduled_start_at' => "{$conflictDay} 10:00:00",
            'scheduled_end_at' => "{$conflictDay} 11:00:00",
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $this->staff->id,
        ]);

        // 1. Staff invites patient -> receives link -> submits availability (creates NO appointment)
        $inviteRes = $this->actingClinic($this->staff)->postJson('/app/follow-ups/invite-patient', [
            'patient_id' => $this->patient->id,
        ])->assertOk();

        $invIdV1 = (int) $inviteRes->json('invitation_id');
        $rawTokenV1 = explode('/portal/availability/', (string) $inviteRes->json('url'))[1];

        $this->postJson("/portal/availability/{$rawTokenV1}", [
            'today_morning' => false,
            'preferred_dates' => [['date' => $conflictDay, 'time_of_day' => 'morning']],
            'patient_notes' => 'Morning works best.',
        ])->assertOk();

        $this->assertSame(
            1,
            Appointment::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->count(),
            'Submitting availability MUST NOT create an appointment.'
        );
        $this->assertDatabaseHas('notification_deliveries', [
            'resource_type' => 'patient_availability_invitation',
            'resource_id' => $invIdV1,
            'event_type' => 'appointment.availability_submitted',
        ]);

        // Replay submit does not create duplicate email deliveries
        $beforeSubmitCount = NotificationDelivery::withoutGlobalScopes()
            ->where('event_type', 'appointment.availability_submitted')
            ->where('resource_id', $invIdV1)
            ->count();
        $this->postJson("/portal/availability/{$rawTokenV1}", [
            'today_morning' => true,
            'patient_notes' => 'Duplicate overwrite attempt',
        ])->assertOk()->assertJsonPath('already_submitted', true);
        $this->assertSame(
            $beforeSubmitCount,
            NotificationDelivery::withoutGlobalScopes()
                ->where('event_type', 'appointment.availability_submitted')
                ->where('resource_id', $invIdV1)
                ->count()
        );

        // Verify patient appears in Schedule review queue
        $queueRes = $this->actingClinic($this->staff)->getJson('/app/follow-ups?tab=ready_to_schedule')->assertOk();
        $matched = collect($queueRes->json('appointmentFollowUps'))->firstWhere('patient_id', $this->patient->id);
        $this->assertNotNull($matched);
        $this->assertSame($invIdV1, $matched['availability_invitation_id']);

        // Action 3: Request New Availability -> preserves v1, marks v1 superseded, issues v2 link & email
        $reqNewRes = $this->actingClinic($this->staff)->postJson("/app/follow-ups/availability/{$invIdV1}/request-new", [
            'reason' => 'Selected morning slot is fully booked; please share another day.',
        ])->assertOk();

        $invIdV2 = (int) $reqNewRes->json('invitation_id');
        $rawTokenV2 = explode('/portal/availability/', (string) $reqNewRes->json('url'))[1];
        $this->assertSame(2, (int) $reqNewRes->json('version'));

        $v1Fresh = PatientAvailabilityInvitation::withoutGlobalScopes()->findOrFail($invIdV1);
        $this->assertSame(PatientAvailabilityInvitation::STATUS_SUPERSEDED, $v1Fresh->status);
        $this->assertSame('Selected morning slot is fully booked; please share another day.', $v1Fresh->decision_reason);
        $this->assertSame('Morning works best.', $v1Fresh->patient_notes);

        // Old superseded link returns 410 TOKEN_SUPERSEDED
        $this->getJson("/portal/availability/{$rawTokenV1}")->assertStatus(410)->assertJsonPath('error', 'TOKEN_SUPERSEDED');

        // Patient submits v2 -> enters Schedule queue with history intact
        $this->postJson("/portal/availability/{$rawTokenV2}", [
            'preferred_dates' => [['date' => $day, 'time_of_day' => 'afternoon']],
            'patient_notes' => 'Afternoon on new date works.',
        ])->assertOk();

        $histRes = $this->actingClinic($this->staff)->getJson("/app/follow-ups/availability/{$this->patient->id}")->assertOk();
        $this->assertSame($invIdV2, $histRes->json('invitation.id'));
        $this->assertGreaterThanOrEqual(2, count($histRes->json('invitation.history')));

        // Action 1 (conflict check): Attempting confirm on occupied slot returns 409 & creates NO appointment
        $this->actingClinic($this->staff)->postJson("/app/follow-ups/availability/{$invIdV2}/confirm", [
            'dentist_user_id' => $this->doctor->id,
            'appointment_day' => $conflictDay,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '10:00',
        ])->assertStatus(409);

        $this->assertSame(PatientAvailabilityInvitation::STATUS_SUBMITTED, PatientAvailabilityInvitation::withoutGlobalScopes()->findOrFail($invIdV2)->status);
        $this->assertNull(PatientAvailabilityInvitation::withoutGlobalScopes()->findOrFail($invIdV2)->appointment_id);

        // Action 1 (success): Valid slot creates Confirmed appointment, links appointment_id, emails confirmation
        $confirmRes = $this->actingClinic($this->staff)->postJson("/app/follow-ups/availability/{$invIdV2}/confirm", [
            'dentist_user_id' => $this->doctor->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '13:00',
            'purpose' => 'Follow-up Prophylaxis',
        ])->assertOk()->assertJsonPath('appointment.status', 'confirmed');

        $confirmedApptId = (int) $confirmRes->json('appointment.id');
        $v2Fresh = PatientAvailabilityInvitation::withoutGlobalScopes()->findOrFail($invIdV2);
        $this->assertSame(PatientAvailabilityInvitation::STATUS_REVIEWED, $v2Fresh->status);
        $this->assertSame(PatientAvailabilityInvitation::DECISION_CONFIRMED, $v2Fresh->decision_status);
        $this->assertSame($confirmedApptId, (int) $v2Fresh->appointment_id);

        $this->assertDatabaseHas('notification_deliveries', [
            'resource_type' => 'appointment',
            'resource_id' => $confirmedApptId,
            'event_type' => 'appointment.confirmed',
        ]);

        // Action 2 (Decline): Invite second patient -> submit -> decline -> creates NO appointment, sends declined email
        $p2 = $this->createPatientRecord('Carlos', 'Diaz', 'carlos.ws3@example.test');
        $invP2 = $this->actingClinic($this->staff)->postJson('/app/follow-ups/invite-patient', ['patient_id' => $p2->id])->assertOk();
        $invP2Id = (int) $invP2->json('invitation_id');
        $rawP2 = explode('/portal/availability/', (string) $invP2->json('url'))[1];

        $this->postJson("/portal/availability/{$rawP2}", ['today_afternoon' => true])->assertOk();

        $beforeCount = Appointment::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->count();
        $this->actingClinic($this->staff)->postJson("/app/follow-ups/availability/{$invP2Id}/decline", [
            'reason' => 'Doctor traveling during requested window.',
        ])->assertOk()->assertJsonPath('invitation.status', 'declined');

        $this->assertSame($beforeCount, Appointment::withoutGlobalScopes()->where('tenant_id', $this->tenant->id)->count());
        $this->assertDatabaseHas('notification_deliveries', [
            'resource_type' => 'patient_availability_invitation',
            'resource_id' => $invP2Id,
            'event_type' => 'appointment.availability_declined',
        ]);
        $this->getJson("/portal/availability/{$rawP2}")->assertStatus(410)->assertJsonPath('error', 'TOKEN_DECLINED');
    }

    public function test_rescheduling_confirmed_appointment_returns_to_pending_invalidates_reminders_and_blocks_stale_jobs(): void
    {
        Mail::fake();
        Queue::fake([SendClinicTransactionalEmailJob::class]);

        $day1 = $this->nextWorkingDay(7);
        $day2 = CarbonImmutable::parse($day1, 'Asia/Manila')->addDay();
        if ($day2->isSunday()) {
            $day2 = $day2->addDay();
        }
        $day2Str = $day2->toDateString();

        $appt = Appointment::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->doctor->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day1,
            'scheduled_start_at' => "{$day1} 09:00:00",
            'scheduled_end_at' => "{$day1} 10:00:00",
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $this->staff->id,
        ]);

        // Simulate existing scheduled reminder & stale token for revision 1
        ReminderInstance::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'appointment_id' => $appt->id,
            'appointment_version' => 1,
            'rule_id' => '1_week_left',
            'scheduled_for' => $day1,
            'status' => 'scheduled',
        ]);
        $oldToken = AppointmentToken::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'appointment_id' => $appt->id,
            'token_hash' => hash('sha256', 'old-confirm-'.uniqid()),
            'token_type' => 'confirm',
            'expires_at' => now()->addHours(24),
        ]);

        // Create a stale reminder delivery tied to v1 before reschedule
        $staleDelivery = NotificationDelivery::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'channel' => 'email',
            'event_type' => 'appointment.reminder',
            'recipient_reference' => 'el***@example.test',
            'subject_summary' => 'Old Confirmed Reminder',
            'resource_type' => 'appointment',
            'resource_id' => $appt->id,
            'idempotency_key' => hash('sha256', 'stale-v1-'.uniqid()),
            'status' => 'pending',
            'attempt_count' => 0,
        ]);

        $tc = TenantContext::fromMembership($this->tenant, $this->staff, TenantMembership::where('user_id', $this->staff->id)->firstOrFail());
        $bc = new BranchContext($this->branch->id, $this->tenant->id, $this->branch->name, 'active', $this->staff->id, 'staff', false, $this->branch);
        TenantContext::set($tc);
        BranchContext::set($bc);

        try {
            $rescheduled = app(RescheduleAppointmentAction::class)->execute(
                $appt,
                [
                    'appointment_day' => $day2Str,
                    'scheduling_type' => 'fixed_one_hour',
                    'selected_slot' => '14:00',
                    'expected_revision' => 1,
                ],
                $this->staff,
                $tc,
                $bc
            );
        } finally {
            TenantContext::clear();
            BranchContext::clear();
        }

        // 1. Returned to pending_confirmation with revision bumped
        $this->assertSame('pending_confirmation', $rescheduled->status);
        $this->assertSame(2, (int) $rescheduled->revision);

        // 2. Old token revoked & old reminder instance invalidated
        $this->assertNotNull($oldToken->fresh()->revoked_at);
        $this->assertSame(
            'invalidated',
            ReminderInstance::withoutGlobalScopes()
                ->where('appointment_id', $appt->id)
                ->where('appointment_version', 1)
                ->value('status')
        );

        // 3. AppointmentStatusHistory preserves previous and new schedule
        $hist = AppointmentStatusHistory::withoutGlobalScopes()
            ->where('appointment_id', $appt->id)
            ->latest('id')
            ->first();
        $this->assertNotNull($hist);
        $this->assertSame('confirmed', $hist->from_status);
        $this->assertSame('pending_confirmation', $hist->to_status);
        $this->assertStringContainsString($day1, (string) $hist->notes);
        $this->assertStringContainsString($day2Str, (string) $hist->notes);

        // 4. Stale v1 reminder job is suppressed and never calls Mail::send()
        $staleJob = new SendClinicTransactionalEmailJob(
            deliveryId: (int) $staleDelivery->id,
            tenantId: (int) $this->tenant->id,
            recipientEmail: 'elena.ws3@example.test',
            clinicName: $this->tenant->name,
            branchName: $this->branch->name,
            emailSubject: 'Old Confirmed Reminder',
            heading: 'Old Reminder',
            patientFirstName: 'Elena',
            introMessage: 'Old time',
            expectedAppointmentRevision: 1,
            requiredAppointmentStatus: 'confirmed'
        );
        $staleJob->handle(app(SecurityAuditService::class));

        Mail::assertNothingSent();
        $this->assertSame('failed_terminal', $staleDelivery->fresh()->status);

        // 5. Automated reminder evaluator sends 1 confirmation_requested reminder at 7 days out while pending_confirmation
        $ref7Days = CarbonImmutable::parse($day2Str, 'Asia/Manila')->subDays(7);
        $this->assertSame(1, app(AutomatedAppointmentReminderService::class)->evaluateAutomatedReminders($ref7Days));
        $v2Reminder = NotificationDelivery::where('resource_id', $appt->id)
            ->where('event_type', 'appointment.confirmation_requested')
            ->latest('id')
            ->first();
        $this->assertNotNull($v2Reminder);
    }

    public function test_email_templates_render_with_escaped_inputs_across_transactional_events(): void
    {
        $mail = new ClinicTransactionalMail(
            clinicName: 'Workstream Three Dental Center',
            branchName: 'Makati Main Branch',
            emailSubject: 'New Availability Requested',
            heading: 'Please Share Alternative Times',
            patientFirstName: '<script>alert(1)</script>',
            introMessage: 'The previously submitted times could not be accommodated.',
            details: [
                'Previous Schedule' => '2026-12-10 9:00 AM',
                'Clinic Note' => '<img src=x onerror=alert(1)>',
            ],
            actionLabel: 'Submit Alternative Times',
            actionUrl: 'https://dentra.test/portal/availability/sampletoken',
            footerNote: 'Your appointment is pending confirmation.',
            replyToEmail: 'clinic@example.test'
        );

        $html = $mail->render();
        $this->assertStringNotContainsString('<script>alert(1)</script>', $html);
        $this->assertStringNotContainsString('<img src=x onerror=alert(1)>', $html);
        $this->assertStringContainsString('&lt;script&gt;alert(1)&lt;/script&gt;', $html);
        $this->assertStringContainsString('Makati Main Branch', $html);
        $this->assertStringContainsString('Previous Schedule:', $html);
    }
}
