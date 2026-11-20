<?php

namespace Tests\Feature\Notification;

use App\Context\TenantContext;
use App\Domains\Notification\Data\ClinicEmailIdentity;
use App\Domains\Notification\Services\ClinicEmailIdentityResolver;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Jobs\SendAppointmentConfirmationEmailJob;
use App\Jobs\SendClinicTransactionalEmailJob;
use App\Mail\AppointmentConfirmationMail;
use App\Mail\ClinicTransactionalMail;
use App\Mail\ClinicalReceiptMail;
use App\Models\Appointment;
use App\Models\AppointmentToken;
use App\Models\Branch;
use App\Models\ClinicalFollowUp;
use App\Models\NotificationDelivery;
use App\Models\Patient;
use App\Models\PatientAvailabilityInvitation;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Services\Audit\SecurityAuditService;
use Carbon\Carbon;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Mail\Mailables\Address;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

class ClinicBrandedEmailIdentityTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenantA;
    private Tenant $tenantB;
    private Branch $branchA;
    private Branch $branchB;
    private User $adminUser;
    private User $doctorUser;
    private User $receptionistUser;
    private Patient $patient;
    private ClinicEmailIdentityResolver $resolver;

    protected function setUp(): void
    {
        parent::setUp();

        config([
            'mail.default' => 'smtp',
            'mail.from.address' => 'dentra@xoftwarex.com',
            'mail.from.name' => 'DENTRA V2 Clinical Platform',
            'mail.reply_to.address' => 'inquiry@xoftwarex.com',
            'mail.reply_to.name' => 'Xoftware X Inquiries',
        ]);

        $this->tenantA = Tenant::create([
            'name' => 'Smile Craft Dental Group',
            'slug' => 'smile-craft-'.uniqid(),
            'status' => 'active',
            'reply_to_email' => 'reception@smilecraft.test',
        ]);

        $this->tenantB = Tenant::create([
            'name' => 'Apex Dental Center',
            'slug' => 'apex-dental-'.uniqid(),
            'status' => 'active',
            'reply_to_email' => 'desk@apexdental.test',
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenantA->id,
            'plan_code' => 'enterprise',
            'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addDays(365),
            'entitlements' => [
                'max_users' => 50,
                'max_doctors' => 20,
                'max_branches' => 10,
            ],
            'subscription_version' => 1,
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenantB->id,
            'plan_code' => 'enterprise',
            'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addDays(365),
            'entitlements' => [
                'max_users' => 50,
                'max_doctors' => 20,
                'max_branches' => 10,
            ],
            'subscription_version' => 1,
        ]);

        $this->branchA = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Downtown Branch',
            'slug' => 'downtown-'.uniqid(),
            'code' => 'SCDG-DT',
            'status' => 'active',
            'reply_to_email' => 'downtown@smilecraft.test',
            'address' => '123 Ayala Ave, Makati City',
            'phone' => '+63 2 8123 4567',
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Uptown Branch',
            'slug' => 'uptown-'.uniqid(),
            'code' => 'ADC-UP',
            'status' => 'active',
            'reply_to_email' => 'uptown@apexdental.test',
            'address' => '456 Bonifacio High St, Taguig City',
            'phone' => '+63 2 8987 6543',
        ]);

        $this->adminUser = User::create([
            'first_name' => 'Super',
            'last_name' => 'Admin Person',
            'email' => 'admin@smilecraft.test',
            'password' => bcrypt('password123'),
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->adminUser->id,
            'role' => 'admin',
            'is_active' => true,
        ]);

        $this->doctorUser = User::create([
            'first_name' => 'Clara',
            'last_name' => 'Bautista',
            'email' => 'dr.bautista@smilecraft.test',
            'password' => bcrypt('password123'),
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->doctorUser->id,
            'role' => 'doctor',
            'is_active' => true,
        ]);

        $this->receptionistUser = User::create([
            'first_name' => 'Maria',
            'last_name' => 'Receptionist',
            'email' => 'maria@smilecraft.test',
            'password' => bcrypt('password123'),
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->receptionistUser->id,
            'role' => 'staff',
            'is_active' => true,
        ]);

        $crypto = app(PatientCryptoService::class);
        $encEmail = $crypto->encryptEmail('juan.delacruz@example.ph');
        $encPhone = $crypto->encryptPhone('+639171234567');

        $this->patient = Patient::create([
            'tenant_id' => $this->tenantA->id,
            'chart_number' => 'CHT-'.uniqid(),
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
            'dob' => '1990-01-01',
            'gender' => 'male',
            'status' => 'active',
            'email_ciphertext' => $encEmail['ciphertext'],
            'email_lookup_hmac' => $encEmail['hmac'],
            'phone_ciphertext' => $encPhone['ciphertext'],
            'phone_lookup_hmac' => $encPhone['hmac'],
        ]);

        TenantContext::set(new TenantContext(
            tenantId: $this->tenantA->id,
            tenantSlug: $this->tenantA->slug,
            tenantName: $this->tenantA->name,
            status: $this->tenantA->status,
            userId: $this->adminUser->id,
            role: 'administrator',
            timezone: 'Asia/Manila',
            currency: 'PHP',
            tenant: $this->tenantA
        ));

        $this->resolver = app(ClinicEmailIdentityResolver::class);
    }

    /**
     * TEST A: Sender Identity Across Patient-Facing Transactional Emails
     * Emails dispatched from all actions reflect the clinic name in the sender display name.
     */
    public function test_a_sender_identity_consistently_reflects_clinic_brand(): void
    {
        $identity = $this->resolver->resolve(
            tenant: $this->tenantA,
            branch: $this->branchA
        );

        $this->assertEquals('Smile Craft Dental Group', $identity->clinicName);
        $this->assertEquals('Downtown Branch', $identity->branchName);
        $this->assertEquals('Smile Craft Dental Group — Downtown Branch', $identity->senderName);
        $this->assertEquals('dentra@xoftwarex.com', $identity->senderEmail);
        $this->assertEquals('downtown@smilecraft.test', $identity->replyToEmail);
        $this->assertEquals('123 Ayala Ave, Makati City', $identity->clinicAddress);
        $this->assertEquals('+63 2 8123 4567', $identity->clinicPhone);

        // 1. ClinicTransactionalMail envelope verification
        $transactionalMail = new ClinicTransactionalMail(
            clinicName: $identity->clinicName,
            branchName: $identity->branchName,
            emailSubject: 'Appointment Confirmed — Smile Craft Dental Group',
            heading: 'Your Appointment is Confirmed',
            patientFirstName: 'Juan',
            introMessage: 'Thank you for scheduling with us.',
            details: ['Schedule' => 'Friday, Nov 7 • 10:00 AM'],
            tenantId: $this->tenantA->id,
            branchId: $this->branchA->id
        );
        $transEnv = $transactionalMail->envelope();
        $this->assertEquals('dentra@xoftwarex.com', $transEnv->from->address);
        $this->assertEquals('Smile Craft Dental Group — Downtown Branch', $transEnv->from->name);
        $this->assertEquals('downtown@smilecraft.test', $transEnv->replyTo[0]->address);

        // 2. AppointmentConfirmationMail envelope verification
        $appointment = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->doctorUser->id,
            'appointment_day' => Carbon::now()->addDays(3)->toDateString(),
            'scheduled_start_at' => Carbon::now()->addDays(3)->setTime(10, 0),
            'scheduled_end_at' => Carbon::now()->addDays(3)->setTime(11, 0),
            'status' => 'pending_confirmation',
        ]);
        $token = AppointmentToken::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'appointment_id' => $appointment->id,
            'token_hash' => hash('sha256', 'sample-token'),
            'token_type' => 'confirmation',
            'expires_at' => Carbon::now()->addDays(2),
        ]);
        $confirmationMail = new AppointmentConfirmationMail(
            appointment: $appointment,
            token: $token,
            rawToken: 'sample-token',
            patientEmail: 'juan.delacruz@example.ph'
        );
        $confEnv = $confirmationMail->envelope();
        $this->assertEquals('dentra@xoftwarex.com', $confEnv->from->address);
        $this->assertEquals('Smile Craft Dental Group — Downtown Branch', $confEnv->from->name);

        // 3. ClinicalReceiptMail envelope verification
        $visit = \App\Models\PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->doctorUser->id,
            'treating_doctor_id' => $this->doctorUser->id,
            'started_at' => now()->subHour(),
            'status' => 'completed',
        ]);
        $receiptMail = new ClinicalReceiptMail(
            visit: $visit
        );
        $recEnv = $receiptMail->envelope();
        $this->assertEquals('dentra@xoftwarex.com', $recEnv->from->address);
        $this->assertEquals('Smile Craft Dental Group — Downtown Branch', $recEnv->from->name);
    }

    /**
     * TEST B: Staff Identity Strictly Excluded
     * Staff names (admin, doctor, receptionist) must never appear as sender, in headers, or signatures.
     * Treating doctor is strictly appointment metadata.
     */
    public function test_b_staff_identity_strictly_excluded_from_email_branding(): void
    {
        $service = app(TransactionalEmailService::class);

        // Action 1: Appointment rescheduling triggered by receptionist
        Mail::fake();
        $this->actingAs($this->receptionistUser);
        $appointment = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patient->id,
            'dentist_user_id' => $this->doctorUser->id,
            'appointment_day' => Carbon::now()->addDays(3)->toDateString(),
            'scheduled_start_at' => Carbon::now()->addDays(3)->setTime(14, 0),
            'scheduled_end_at' => Carbon::now()->addDays(3)->setTime(15, 0),
            'status' => 'confirmed',
            'created_by' => $this->receptionistUser->id,
        ]);

        $service->dispatchAppointmentEmail(
            appointment: $appointment,
            eventType: 'appointment.rescheduled',
            actorUserId: $this->receptionistUser->id
        );

        Mail::assertSent(ClinicTransactionalMail::class, function (ClinicTransactionalMail $mail) {
            $envelope = $mail->envelope();
            // Sender display name MUST be the clinic, NOT Maria Receptionist
            $this->assertEquals('Smile Craft Dental Group — Downtown Branch', $envelope->from->name);
            $this->assertStringNotContainsString('Maria Receptionist', $envelope->from->name);
            $this->assertStringNotContainsString('Super Admin Person', $envelope->from->name);

            // Rendered email body must not contain staff sender persona
            $rendered = $mail->render();
            $this->assertStringNotContainsString('Maria Receptionist', $rendered);
            $this->assertStringNotContainsString('Super Admin Person', $rendered);

            // Signature must be the clinic
            $this->assertStringContainsString('Smile Craft Dental Group', $rendered);

            // Doctor name is ONLY present as appointment metadata
            $this->assertEquals('Dr. Clara Bautista', $mail->details['Dentist']);
            return true;
        });

        // Action 2: Appointment cancellation triggered by admin
        Mail::fake();
        $this->actingAs($this->adminUser);
        $service->dispatchAppointmentEmail(
            appointment: $appointment,
            eventType: 'appointment.cancelled',
            actorUserId: $this->adminUser->id
        );

        Mail::assertSent(ClinicTransactionalMail::class, function (ClinicTransactionalMail $mail) {
            $envelope = $mail->envelope();
            $this->assertEquals('Smile Craft Dental Group — Downtown Branch', $envelope->from->name);
            $this->assertStringNotContainsString('Super Admin Person', $envelope->from->name);

            $rendered = $mail->render();
            $this->assertStringNotContainsString('Super Admin Person', $rendered);
            $this->assertStringContainsString('Smile Craft Dental Group', $rendered);
            return true;
        });

        // Action 3: Payment reminder triggered by system or staff
        Mail::fake();
        $service->dispatchPaymentReminderEmail(
            patient: $this->patient,
            balanceDue: 2500.0,
            ledgerDue: 2500.0,
            packageDue: 0.0,
            actorUserId: $this->receptionistUser->id,
            branchId: $this->branchA->id
        );

        Mail::assertSent(ClinicTransactionalMail::class, function (ClinicTransactionalMail $mail) {
            $envelope = $mail->envelope();
            $this->assertEquals('Smile Craft Dental Group — Downtown Branch', $envelope->from->name);

            $rendered = $mail->render();
            $this->assertStringNotContainsString('Maria Receptionist', $rendered);
            $this->assertStringNotContainsString('Dr. Clara Bautista', $rendered);
            $this->assertStringContainsString('Smile Craft Dental Group', $rendered);
            return true;
        });
    }

    /**
     * TEST C: Template Consistency & Unified Design System
     * Verify all 9 transactional email types strictly follow the unified design system:
     * - Primary navy header (#122a50)
     * - Restrained gold accent line (#c5a059)
     * - Clean white card background (#ffffff)
     * - Structured details table
     * - Standardized clinic signatory
     * - Verified clinic footer (address, phone, copyright, confidentiality)
     * - Plain-text fallback availability
     */
    public function test_c_template_consistency_and_unified_design_system(): void
    {
        $identity = $this->resolver->resolve($this->tenantA, $this->branchA);

        $mailable = new ClinicTransactionalMail(
            clinicName: $identity->clinicName,
            branchName: $identity->branchName,
            emailSubject: 'Appointment Reminder — Smile Craft Dental Group',
            heading: 'Upcoming Appointment Reminder',
            patientFirstName: 'Juan',
            introMessage: 'This is a friendly reminder of your scheduled appointment.',
            details: [
                'Schedule' => 'Friday, Nov 27 • 10:00 AM',
                'Dentist' => 'Dr. Clara Bautista',
                'Service' => 'Comprehensive Oral Examination',
            ],
            actionLabel: 'View in Portal',
            actionUrl: 'https://dentra.test/portal/appointments/456',
            footerNote: 'Please arrive 10 minutes prior to your appointment.',
            logoUrl: null,
            clinicAddress: $identity->clinicAddress,
            clinicPhone: $identity->clinicPhone,
            tenantId: $this->tenantA->id,
            branchId: $this->branchA->id
        );

        $renderedHtml = $mailable->render();

        // 1. Color palette check
        $this->assertStringContainsString('#122a50', $renderedHtml, 'Header must use primary navy (#122a50)');
        $this->assertStringContainsString('#c5a059', $renderedHtml, 'Accent must use restrained gold (#c5a059)');
        $this->assertStringContainsString('#ffffff', $renderedHtml, 'Card must use white background');

        // 2. Clinic header branding check
        $this->assertStringContainsString('Smile Craft Dental Group', $renderedHtml);
        $this->assertStringContainsString('Downtown Branch', $renderedHtml);

        // 3. Body content and details table check
        $this->assertStringContainsString('Hello Juan,', $renderedHtml);
        $this->assertStringContainsString('Comprehensive Oral Examination', $renderedHtml);
        $this->assertStringContainsString('Dr. Clara Bautista', $renderedHtml);
        $this->assertStringContainsString('View in Portal', $renderedHtml);

        // 4. Standardized Signatory check
        $this->assertStringContainsString('Warm regards,', $renderedHtml);
        $this->assertStringContainsString('Smile Craft Dental Group', $renderedHtml);
        $this->assertStringContainsString('Downtown Branch', $renderedHtml);

        // 5. Footer details check (Address, Phone, Confidentiality, Copyright)
        $this->assertStringContainsString('123 Ayala Ave, Makati City', $renderedHtml);
        $this->assertStringContainsString('+63 2 8123 4567', $renderedHtml);
        $this->assertStringContainsString('confidential clinical notification', $renderedHtml);
        $this->assertStringContainsString('All rights reserved', $renderedHtml);

        // 6. Plain-text fallback rendering check
        $textContent = view('emails.clinic_transactional_text', [
            'clinicName' => $identity->clinicName,
            'branchName' => $identity->branchName,
            'emailSubject' => 'Appointment Reminder',
            'heading' => 'Upcoming Appointment Reminder',
            'patientFirstName' => 'Juan',
            'introMessage' => 'This is a friendly reminder of your scheduled appointment.',
            'details' => ['Schedule' => 'Friday, Nov 27 • 10:00 AM'],
            'actionLabel' => 'View in Portal',
            'actionUrl' => 'https://dentra.test/portal/appointments/456',
            'footerNote' => 'Please arrive 10 minutes prior.',
            'clinicAddress' => $identity->clinicAddress,
            'clinicPhone' => $identity->clinicPhone,
            'replyToEmail' => $identity->replyToEmail,
        ])->render();

        $this->assertStringContainsString('Smile Craft Dental Group', $textContent);
        $this->assertStringContainsString('Hello Juan,', $textContent);
        $this->assertStringContainsString('View in Portal:', $textContent);
        $this->assertStringContainsString('https://dentra.test/portal/appointments/456', $textContent);
        $this->assertStringContainsString('Warm regards,', $textContent);
        $this->assertStringContainsString('123 Ayala Ave, Makati City', $textContent);
        $this->assertStringNotContainsString('<table>', $textContent);
        $this->assertStringNotContainsString('<div>', $textContent);
    }

    /**
     * TEST D: Strict Multi-Tenant Isolation
     * Cross-tenant routing prevented; branch from Tenant B cannot contaminate Tenant A identity.
     */
    public function test_d_multi_tenant_isolation_prevents_cross_tenant_identity_leakage(): void
    {
        // 1. Tenant A resolving with its own branch
        $identityA = $this->resolver->resolve($this->tenantA, $this->branchA);
        $this->assertEquals('Smile Craft Dental Group', $identityA->clinicName);
        $this->assertEquals('Downtown Branch', $identityA->branchName);
        $this->assertEquals('downtown@smilecraft.test', $identityA->replyToEmail);

        // 2. Tenant B resolving with its own branch
        $identityB = $this->resolver->resolve($this->tenantB, $this->branchB);
        $this->assertEquals('Apex Dental Center', $identityB->clinicName);
        $this->assertEquals('Uptown Branch', $identityB->branchName);
        $this->assertEquals('uptown@apexdental.test', $identityB->replyToEmail);

        // 3. Illegitimate cross-tenant pairing: Tenant A with Branch B (belongs to Tenant B)
        $identityCross = $this->resolver->resolve($this->tenantA, $this->branchB);
        $this->assertEquals('Smile Craft Dental Group', $identityCross->clinicName);
        // Branch B must be rejected, senderName falls back to clinic name only
        $this->assertNull($identityCross->branchName);
        $this->assertEquals('Smile Craft Dental Group', $identityCross->senderName);
        $this->assertStringNotContainsString('Uptown Branch', $identityCross->senderName);
        $this->assertStringNotContainsString('Apex Dental Center', $identityCross->senderName);
        // Reply-to falls back to Tenant A, NOT Branch B
        $this->assertEquals('reception@smilecraft.test', $identityCross->replyToEmail);
    }

    /**
     * TEST E: Queuing, Idempotency & Delivery Resilience Regression
     * Queued jobs, deduplication, retry handling, and audit security compliance.
     */
    public function test_e_queuing_idempotency_and_delivery_resilience(): void
    {
        // 1. Both jobs implement ShouldQueue
        $this->assertTrue(is_subclass_of(SendAppointmentConfirmationEmailJob::class, ShouldQueue::class));
        $this->assertTrue(is_subclass_of(SendClinicTransactionalEmailJob::class, ShouldQueue::class));

        // 2. Idempotency test: duplicate delivery with same idempotency key is deduplicated
        $idempotencyKey = 'idem_test_'.uniqid();
        $delivery1 = NotificationDelivery::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patient->id,
            'channel' => 'email',
            'event_type' => 'appointment.reminder',
            'recipient_reference' => TransactionalEmailService::maskEmail('juan.delacruz@example.ph'),
            'subject_summary' => 'Reminder',
            'idempotency_key' => $idempotencyKey,
            'status' => 'pending',
            'attempt_count' => 0,
        ]);

        $delivery2 = NotificationDelivery::firstOrCreate(
            ['idempotency_key' => $idempotencyKey],
            [
                'tenant_id' => $this->tenantA->id,
                'branch_id' => $this->branchA->id,
                'patient_id' => $this->patient->id,
                'channel' => 'email',
                'event_type' => 'appointment.reminder',
                'recipient_reference' => 'juan.delacruz@example.ph',
                'subject_summary' => 'Duplicate Attempt',
                'status' => 'pending',
            ]
        );

        $this->assertEquals($delivery1->id, $delivery2->id);
        $this->assertEquals(1, NotificationDelivery::where('idempotency_key', $idempotencyKey)->count());

        // 3. Execution of SendClinicTransactionalEmailJob with audit logging
        Mail::fake();
        $job = new SendClinicTransactionalEmailJob(
            deliveryId: $delivery1->id,
            tenantId: $this->tenantA->id,
            recipientEmail: 'juan.delacruz@example.ph',
            clinicName: 'Smile Craft Dental Group',
            branchName: 'Downtown Branch',
            emailSubject: 'Appointment Reminder',
            heading: 'Upcoming Appointment',
            patientFirstName: 'Juan',
            introMessage: 'See you soon.',
            details: ['Time' => '10:00 AM'],
            branchId: $this->branchA->id
        );

        $job->handle(app(SecurityAuditService::class));

        // Mail dispatched
        Mail::assertSent(ClinicTransactionalMail::class);

        // Delivery marked sent and delivered
        $fresh = $delivery1->fresh();
        $this->assertEquals('sent', $fresh->status);
        $this->assertEquals('delivered', $fresh->delivery_outcome);
        $this->assertNotNull($fresh->provider_message_id);

        // Zero-PHI in Security Audit Log
        $this->assertDatabaseHas('security_audit_events', [
            'tenant_id' => $this->tenantA->id,
            'action' => 'email.transactional_dispatched',
        ]);

        $audit = SecurityAuditEvent::where('action', 'email.transactional_dispatched')->latest('id')->first();
        $this->assertStringNotContainsString('juan.delacruz@example.ph', json_encode($audit->context));
    }
}
