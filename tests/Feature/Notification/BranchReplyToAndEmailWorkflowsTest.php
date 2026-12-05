<?php

namespace Tests\Feature\Notification;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Actions\CreateAppointmentAction;
use App\Domains\Appointment\Actions\RescheduleAppointmentAction;
use App\Domains\Notification\Services\ClinicEmailIdentityResolver;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Patient\Services\PatientProfileService;
use App\Jobs\SendAppointmentConfirmationEmailJob;
use App\Jobs\SendClinicTransactionalEmailJob;
use App\Jobs\SendStaffPasswordResetEmailJob;
use App\Mail\AppointmentConfirmationMail;
use App\Mail\ClinicalReceiptMail;
use App\Mail\ClinicTransactionalMail;
use App\Models\AppointmentToken;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalFollowUp;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\NotificationDelivery;
use App\Models\Patient;
use App\Models\PatientVisit;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\WorkforceInvitation;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

class BranchReplyToAndEmailWorkflowsTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;

    private Branch $branch;

    private User $owner;

    private User $doctor;

    private Patient $patient;

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'mail.default' => 'array',
            'mail.from.address' => 'noreply@xoftwarex.com',
            'mail.from.name' => 'DENTRA V2 Staging',
            'mail.allowed_recipients' => [],
        ]);

        $this->tenant = Tenant::create([
            'name' => 'Dominguez Dental Aesthetic',
            'slug' => 'dominguez-email-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'reply_to_email' => null,
        ]);
        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'clinic-pro',
            'status' => 'active',
            'effective_from' => now()->subDay(),
            'expires_at' => now()->addYear(),
            'entitlements' => ['patients' => true, 'appointments' => true, 'emr' => true, 'clinic_billing' => true, 'queue' => true],
        ]);

        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Dominguez Dental Aesthetic Staging',
            'slug' => 'dominguez-main-' . uniqid(),
            'reply_to_email' => 'zet03tsu@gmail.com',
            'status' => 'active',
            'operating_hours' => ['timezone' => 'Asia/Manila'],
        ]);

        $this->owner = User::create([
            'first_name' => 'Zendrick',
            'last_name' => 'Owner',
            'email' => 'owner.email.' . uniqid() . '@dentra.local',
            'password' => bcrypt('password'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->owner->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->owner->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        $this->doctor = User::create([
            'first_name' => 'Dave',
            'last_name' => 'Dominguez',
            'email' => 'doc.email.' . uniqid() . '@dentra.local',
            'password' => bcrypt('password'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctor->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->doctor->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $prof = DentistProfile::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctor->id,
            'license_number' => 'PRC-E-001',
            'specialization' => 'General Dentistry',
            'status' => 'active',
        ]);
        $prof->verify($this->owner);

        DentistSchedule::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'dentist_user_id' => $this->doctor->id,
            'mon_working' => true, 'mon_start' => '08:00:00', 'mon_end' => '18:00:00',
            'tue_working' => true, 'tue_start' => '08:00:00', 'tue_end' => '18:00:00',
            'wed_working' => true, 'wed_start' => '08:00:00', 'wed_end' => '18:00:00',
            'thu_working' => true, 'thu_start' => '08:00:00', 'thu_end' => '18:00:00',
            'fri_working' => true, 'fri_start' => '08:00:00', 'fri_end' => '18:00:00',
            'sat_working' => true, 'sat_start' => '08:00:00', 'sat_end' => '18:00:00',
            'sun_working' => true, 'sun_start' => '08:00:00', 'sun_end' => '18:00:00',
            'lunch_start' => '12:00:00', 'lunch_end' => '13:00:00',
            'slot_duration_minutes' => 60,
            'appointment_buffer_minutes' => 0,
            'max_patients_per_day' => 20,
        ]);

        $crypto = app(PatientCryptoService::class);
        $encEmail = $crypto->encryptEmail('zet03tsu.patient@example.test');
        $encPhone = $crypto->encryptPhone('+639170001234');
        $this->patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'primary_branch_id' => $this->branch->id,
            'chart_number' => 'LEG-MAIL-001',
            'first_name' => 'Elena',
            'last_name' => 'Tester',
            'email' => 'zet03tsu.patient@example.test',
            'email_ciphertext' => $encEmail['ciphertext'],
            'email_lookup_hmac' => $encEmail['hmac'],
            'phone' => '+639170001234',
            'phone_ciphertext' => $encPhone['ciphertext'],
            'phone_lookup_hmac' => $encPhone['hmac'],
            'status' => 'active',
        ]);
    }

    public function test_clinic_email_identity_strips_staging_suffix_and_preserves_branch_reply_to(): void
    {
        $identity = app(ClinicEmailIdentityResolver::class)->resolve($this->tenant, $this->branch);

        $this->assertSame('Dominguez Dental Aesthetic', $identity->clinicName);
        $this->assertSame('Dominguez Dental Aesthetic', $identity->senderName);
        $this->assertSame('noreply@xoftwarex.com', $identity->senderEmail);
        $this->assertSame('zet03tsu@gmail.com', $identity->replyToEmail);
    }

    public function test_calendar_create_and_reschedule_dispatch_branch_reply_to_reschedule_copy_and_manila_time_label(): void
    {
        Mail::fake();
        Queue::fake();

        $ownerMem = TenantMembership::where('tenant_id', $this->tenant->id)->where('user_id', $this->owner->id)->firstOrFail();
        $tc = TenantContext::fromMembership($this->tenant, $this->owner, $ownerMem);
        $bc = new BranchContext($this->branch->id, $this->tenant->id, $this->branch->name, 'active', $this->owner->id, 'branch_admin', true, $this->branch);
        TenantContext::set($tc);
        BranchContext::set($bc);

        try {
            $targetDate = Carbon::now('Asia/Manila')->addDays(2);
            if ($targetDate->isSunday()) {
                $targetDate->addDay();
            }
            $day = $targetDate->toDateString();
            $appt = app(CreateAppointmentAction::class)->execute([
                'patient_id' => $this->patient->id,
                'dentist_user_id' => $this->doctor->id,
                'appointment_day' => $day,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slot' => '09:00',
                'requires_confirmation' => true,
            ], $this->owner, $tc, $bc);

            Queue::assertPushedOn('high', SendAppointmentConfirmationEmailJob::class, function ($job) use ($appt) {
                return $job->appointmentId === $appt->id && $job->isReschedule === false;
            });

            // Verify PatientProfileService formats Manila wall-clock time (not UTC 01:00 AM!)
            $profile = app(PatientProfileService::class)->getProfile($this->patient->fresh(), $this->owner, $tc, $bc);
            $this->assertSame('9:00 AM – 10:00 AM', $profile['appointments'][0]['time_label']);

            // Verify Reschedule revokes old token, queues reschedule confirmation mail with new time & branch Reply-To
            $firstTokenId = AppointmentToken::where('appointment_id', $appt->id)->value('id');
            $rescheduled = app(RescheduleAppointmentAction::class)->execute(
                $appt,
                [
                    'appointment_day' => $day,
                    'scheduling_type' => 'fixed_one_hour',
                    'selected_slot' => '14:00',
                    'requires_confirmation' => true,
                    'expected_revision' => (int) $appt->revision,
                ],
                $this->owner,
                $tc,
                $bc
            );

            $this->assertNotNull(AppointmentToken::find($firstTokenId)?->revoked_at);

            Queue::assertPushedOn('high', SendAppointmentConfirmationEmailJob::class, function ($job) use ($rescheduled) {
                return $job->appointmentId === $rescheduled->id && $job->isReschedule === true;
            });

            $activeToken = AppointmentToken::where('appointment_id', $rescheduled->id)->active()->firstOrFail();
            $mail = new AppointmentConfirmationMail(
                appointment: $rescheduled->fresh(['patient', 'branch', 'dentist', 'tenant']),
                token: $activeToken,
                rawToken: 'new-raw-token',
                patientEmail: 'zet03tsu.patient@example.test',
                replyToEmail: 'zet03tsu@gmail.com',
                isReschedule: true
            );

            $envelope = $mail->envelope();
            $this->assertSame('Rescheduled Appointment Confirmation Request — Dominguez Dental Aesthetic', $envelope->subject);
            $this->assertSame('noreply@xoftwarex.com', $envelope->from->address);
            $this->assertSame('zet03tsu@gmail.com', $envelope->replyTo[0]->address);
            $this->assertStringContainsString('2:00 PM', $mail->render());
            $this->assertStringContainsString('has been rescheduled', $mail->render());
        } finally {
            TenantContext::clear();
            BranchContext::clear();
        }
    }

    public function test_default_branch_schedule_rejects_sunday_closed_day_booking(): void
    {
        $ownerMem = TenantMembership::where('tenant_id', $this->tenant->id)->where('user_id', $this->owner->id)->firstOrFail();
        $tc = TenantContext::fromMembership($this->tenant, $this->owner, $ownerMem);
        $bc = new BranchContext($this->branch->id, $this->tenant->id, $this->branch->name, 'active', $this->owner->id, 'branch_admin', true, $this->branch);
        TenantContext::set($tc);
        BranchContext::set($bc);

        try {
            $sunday = Carbon::now('Asia/Manila')->next(Carbon::SUNDAY)->toDateString();

            try {
                app(CreateAppointmentAction::class)->execute([
                    'patient_id' => $this->patient->id,
                    'dentist_user_id' => $this->doctor->id,
                    'appointment_day' => $sunday,
                    'scheduling_type' => 'fixed_one_hour',
                    'selected_slot' => '09:00',
                ], $this->owner, $tc, $bc);
                $this->fail('Expected Sunday booking on default Mon-Sat branch schedule to be rejected.');
            } catch (\Illuminate\Http\Exceptions\HttpResponseException $e) {
                $response = $e->getResponse();
                $this->assertSame(409, $response->getStatusCode());
                $payload = json_decode((string) $response->getContent(), true);
                $this->assertSame('BRANCH_CLOSED_ON_DAY', $payload['error'] ?? null);
            }
        } finally {
            TenantContext::clear();
            BranchContext::clear();
        }
    }

    public function test_followup_invitation_password_reset_and_receipt_preserve_branch_reply_to(): void
    {
        Mail::fake();
        Queue::fake();

        $session = ['active_tenant_id' => $this->tenant->id, 'active_branch_id' => $this->branch->id];

        // 1. Follow-Up Reminder
        $followUp = ClinicalFollowUp::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'responsible_user_id' => $this->doctor->id,
            'created_by_user_id' => $this->owner->id,
            'followup_type' => 'recall',
            'recommended_due_date' => now()->addDays(5)->toDateString(),
            'status' => ClinicalFollowUp::STATUS_SCHEDULED,
        ]);

        $this->actingAs($this->owner)->withSession($session)
            ->postJson("/app/follow-ups/{$followUp->id}/remind")
            ->assertOk()
            ->assertJsonPath('success', true);

        Queue::assertPushedOn('clinical', SendClinicTransactionalEmailJob::class, function ($job) {
            return $job->replyToEmail === 'zet03tsu@gmail.com'
                && $job->branchId === $this->branch->id
                && $job->recipientEmail === 'zet03tsu.patient@example.test';
        });

        // 2. Workforce Invitation + Resend + Acceptance URL
        $inviteRes = $this->actingAs($this->owner)->withSession($session)
            ->postJson('/app/foundation/invitations', [
                'email' => 'invited.staff@example.test',
                'first_name' => 'Alice',
                'last_name' => 'Staff',
                'role' => 'staff',
                'branch_ids' => [$this->branch->id],
                'primary_branch_id' => $this->branch->id,
            ]);
        $inviteRes->assertStatus(201)->assertJsonPath('success', true);

        Queue::assertPushedOn('high', SendClinicTransactionalEmailJob::class, function ($job) {
            return $job->replyToEmail === 'zet03tsu@gmail.com'
                && $job->recipientEmail === 'invited.staff@example.test'
                && str_contains((string) $job->actionUrl, '/invitations/workforce/');
        });

        $invitationId = (int) $inviteRes->json('invitation.id');
        $resendRes = $this->actingAs($this->owner)->withSession($session)
            ->postJson("/app/foundation/invitations/{$invitationId}/resend");
        $resendRes->assertOk()->assertJsonPath('success', true);
        $this->assertSame(2, (int) WorkforceInvitation::findOrFail($invitationId)->sent_count);

        // 3. Staff Password Reset (resolves active Branch #29 Reply-To automatically)
        app(TransactionalEmailService::class)->dispatchPasswordResetEmail(
            targetUser: $this->doctor,
            resetUrl: 'https://clinicstaging.xoftwarex.com/reset-password/sample',
            requestedByLabel: 'Owner',
            tenantId: $this->tenant->id
        );
        Queue::assertPushedOn('high', SendStaffPasswordResetEmailJob::class, function ($job) {
            return $job->branchId === $this->branch->id && $job->replyToEmail === 'zet03tsu@gmail.com';
        });

        // 4. ClinicalReceiptMail renders cleanly (even in worker context with TenantContext cleared)
        $ownerMem = TenantMembership::where('tenant_id', $this->tenant->id)->where('user_id', $this->owner->id)->firstOrFail();
        TenantContext::set(TenantContext::fromMembership($this->tenant, $this->owner, $ownerMem));
        try {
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
        } finally {
            TenantContext::clear();
        }
        $receiptMail = new ClinicalReceiptMail($visit);
        $this->assertSame('zet03tsu@gmail.com', $receiptMail->envelope()->replyTo[0]->address);
        $this->assertNotEmpty($receiptMail->render());
    }

    public function test_staging_mail_allowed_recipients_safelist_blocks_real_patients_and_allows_test_mailbox(): void
    {
        $originalDefault = config('mail.default');
        $originalDeliveryMode = config('mail.delivery_mode');
        $originalAllowed = config('mail.allowed_recipients');
        $previousEnv = $this->app['env'];

        $makeMail = fn (): ClinicTransactionalMail => new ClinicTransactionalMail(
            clinicName: 'Dominguez Dental Aesthetic',
            branchName: 'Main Branch',
            emailSubject: 'Safelist Test',
            heading: 'Test',
            patientFirstName: 'Patient',
            introMessage: 'Body',
            replyToEmail: 'zet03tsu@gmail.com',
            tenantId: $this->tenant->id,
            branchId: $this->branch->id
        );

        try {
            config([
                'mail.delivery_mode' => 'allowlist',
                'mail.allowed_recipients' => ['zet03tsu@gmail.com'],
            ]);

            // Dispatch through array mailer: MessageSending blocks realpatient@gmail.com and permits zet03tsu@gmail.com
            $sentBlocked = Mail::to('realpatient@gmail.com')->send($makeMail());
            $this->assertNull($sentBlocked);

            $sentAllowed = Mail::to('zet03tsu@gmail.com')->send($makeMail());
            $this->assertNotNull($sentAllowed);

            // Even if MAIL_MAILER=smtp in staging with allowlist mode and an empty allowlist, AppServiceProvider fails closed
            config([
                'mail.delivery_mode' => 'allowlist',
                'mail.allowed_recipients' => [],
                'mail.default' => 'smtp',
            ]);
            $this->app['env'] = 'staging';
            $sentEmptyAllowlist = Mail::to('realpatient@gmail.com')->send($makeMail());
            $this->assertNull($sentEmptyAllowlist);

            // In operational mode with empty allowlist, legitimate patient transactional emails are permitted
            config([
                'mail.delivery_mode' => 'operational',
                'mail.allowed_recipients' => [],
                'mail.default' => 'array',
            ]);
            $sentOperational = Mail::to('realpatient@gmail.com')->send($makeMail());
            $this->assertNotNull($sentOperational);
        } finally {
            $this->app['env'] = $previousEnv;
            config([
                'mail.default' => $originalDefault,
                'mail.delivery_mode' => $originalDeliveryMode,
                'mail.allowed_recipients' => $originalAllowed,
            ]);
        }
    }
}
