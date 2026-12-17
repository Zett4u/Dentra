<?php

namespace Tests\Feature\Security;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Services\AppointmentTokenService;
use App\Domains\Billing\Actions\CreateInvoiceFromVisitAction;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Platform\Services\PlatformAccountManagementService;
use App\Domains\Platform\Services\PlatformAuthorizationResult;
use App\Domains\Platform\Services\PlatformAuthorizationService;
use App\Domains\Reminder\Services\ActionTokenService;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalFollowUp;
use App\Models\ClinicalFollowupLog;
use App\Models\DentistProfile;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\LedgerEditLog;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use App\Models\WorkforceInvitation;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Mockery;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class Stage7SecurityAndPublicRegressionTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenant;

    private Branch $branchA;

    private User $owner;

    private User $doctorA;

    private User $doctorB;

    private User $staffA;

    private Patient $patientA;

    private PatientCryptoService $crypto;

    protected function setUp(): void
    {
        parent::setUp();

        MockSubscriptionProvider::clearOverrides();
        $this->crypto = app(PatientCryptoService::class);

        $this->tenant = Tenant::create([
            'name' => 'Stage 7 QA Dental Clinic',
            'slug' => 'stage7-qa-clinic-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchA = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Main Clinical Branch',
            'slug' => 'main-branch-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'address' => '100 Ayala Ave, Makati',
        ]);

        $this->owner = $this->createUserWithMemberships('org_owner', 'branch_admin', $this->branchA);
        $this->doctorA = $this->createUserWithMemberships('doctor', 'doctor', $this->branchA, verifiedDoctor: true);
        $this->doctorB = $this->createUserWithMemberships('doctor', 'doctor', $this->branchA, verifiedDoctor: true);
        $this->staffA = $this->createUserWithMemberships('staff', 'staff', $this->branchA);

        $this->setContext($this->staffA, $this->branchA);
        $this->patientA = $this->createPatient('Clara', 'Vega', 'clara.vega@example.test', $this->branchA);
    }

    protected function tearDown(): void
    {
        MockSubscriptionProvider::clearOverrides();
        TenantContext::clear();
        BranchContext::clear();
        parent::tearDown();
    }

    private function createUserWithMemberships(
        string $tenantRole,
        string $branchRole,
        Branch $branch,
        bool $verifiedDoctor = false
    ): User {
        $user = User::create([
            'first_name' => ucfirst($tenantRole),
            'last_name' => 'Tester' . rand(100, 999),
            'email' => $tenantRole . '.' . uniqid() . '@stage7.test',
            'password' => bcrypt('Password123!'),
            'role' => $tenantRole === 'org_owner' ? 'admin' : $tenantRole,
            'status' => 'active',
        ]);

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

        if ($verifiedDoctor) {
            $profile = DentistProfile::create([
                'tenant_id' => $this->tenant->id,
                'user_id' => $user->id,
                'primary_branch_id' => $branch->id,
                'specialization' => 'General Dentistry',
                'license_number' => 'PRC-' . rand(100000, 999999),
                'status' => 'active',
                'queue_status' => 'available',
            ]);
            $profile->verify($this->owner);
        }

        return $user;
    }

    private function createPatient(string $first, string $last, string $email, Branch $branch): Patient
    {
        $phoneEnc = $this->crypto->encryptPhone('+63917' . rand(1000000, 9999999));
        $emailEnc = $this->crypto->encryptEmail($email);

        $patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'primary_branch_id' => $branch->id,
            'chart_number' => 'PT-S7-' . uniqid(),
            'first_name' => $first,
            'last_name' => $last,
            'dob' => '1991-06-20',
            'gender' => 'female',
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenant->id,
            'patient_id' => $patient->id,
            'branch_id' => $branch->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);

        return $patient;
    }

    private function setContext(User $user, Branch $branch, ?string $role = null): void
    {
        $membership = TenantMembership::where('tenant_id', $this->tenant->id)
            ->where('user_id', $user->id)
            ->first();
        $resolvedRole = $role ?? ($membership?->role ?? $user->role);

        TenantContext::set(new TenantContext(
            tenantId: $this->tenant->id,
            tenantSlug: $this->tenant->slug,
            tenantName: $this->tenant->name,
            status: 'active',
            userId: $user->id,
            role: $resolvedRole,
            timezone: 'Asia/Manila',
            currency: 'PHP',
            tenant: $this->tenant
        ));

        BranchContext::set(new BranchContext(
            branchId: $branch->id,
            tenantId: $this->tenant->id,
            branchName: $branch->name,
            status: 'active',
            userId: $user->id,
            role: $resolvedRole,
            isOrgAdminBypass: in_array($resolvedRole, ['org_owner', 'admin'], true),
            branch: $branch
        ));
    }

    private function sessionFor(User $user, Branch $branch): array
    {
        return [
            'active_tenant_id' => $this->tenant->id,
            'active_branch_id' => $branch->id,
            'auth_role' => $user->role,
        ];
    }

    /**
     * SEC-S7-P0-01: Provider webhook rejects unconfigured/unsigned payloads and fails closed
     * with 404 when tenant cannot be resolved (never falls back to tenant 1).
     */
    public function test_sec_s7_p0_01_provider_webhook_requires_signature_and_fails_closed_without_tenant_fallback(): void
    {
        // 1. Unconfigured secret fails closed with 403
        config()->set('services.provider_webhooks.secret', null);
        config()->set('services.provider_webhooks.generic.secret', null);

        $unconfiguredRes = $this->postJson('/api/v1/webhooks/provider/sms/generic', [
            'provider_message_id' => 'msg-unconfigured-001',
            'event_type' => 'bounced',
            'recipient' => '+639171234567',
        ]);
        $unconfiguredRes->assertStatus(403)
            ->assertJsonPath('error', 'PROVIDER_WEBHOOK_UNCONFIGURED');

        // 2. Configured secret without signature fails closed with 401
        $secret = 'stage7-provider-webhook-secret-xyz';
        config()->set('services.provider_webhooks.generic.secret', $secret);

        $unsignedRes = $this->postJson('/api/v1/webhooks/provider/sms/generic', [
            'provider_message_id' => 'msg-unsigned-001',
            'event_type' => 'bounced',
        ]);
        $unsignedRes->assertStatus(401)
            ->assertJsonPath('error', 'MISSING_WEBHOOK_SIGNATURE');

        // 3. Invalid HMAC signature fails closed with 401
        $invalidSigRes = $this->withHeaders([
            'X-Provider-Signature' => 'sha256=deadbeef',
        ])->postJson('/api/v1/webhooks/provider/sms/generic', [
            'provider_message_id' => 'msg-forged-001',
            'event_type' => 'bounced',
        ]);
        $invalidSigRes->assertStatus(401)
            ->assertJsonPath('error', 'INVALID_WEBHOOK_SIGNATURE');

        // 4. Valid HMAC signature for unknown provider_account_id/message fails closed with 404 (NEVER Tenant 1 fallback)
        $payload = json_encode([
            'provider_account_id' => 'acct-nonexistent-999',
            'provider_message_id' => 'msg-unknown-tenant-999',
            'event_type' => 'unsubscribed',
            'recipient' => '+639171234567',
        ], JSON_THROW_ON_ERROR);
        $ts = (string) time();
        $validSig = 'sha256=' . hash_hmac('sha256', "{$ts}.{$payload}", $secret);

        $unresolvedRes = $this->call(
            'POST',
            '/api/v1/webhooks/provider/sms/generic',
            [],
            [],
            [],
            [
                'CONTENT_TYPE' => 'application/json',
                'HTTP_ACCEPT' => 'application/json',
                'HTTP_X_PROVIDER_TIMESTAMP' => $ts,
                'HTTP_X_PROVIDER_SIGNATURE' => $validSig,
            ],
            $payload
        );
        $unresolvedRes->assertStatus(404)
            ->assertJsonPath('error', 'PROVIDER_TENANT_UNRESOLVED');

        $this->assertDatabaseMissing('provider_delivery_events', [
            'provider_message_id' => 'msg-unknown-tenant-999',
        ]);
    }

    /**
     * SEC-S7-P0-02: Reminder action token ignores forged current_version and rejects replay atomically.
     */
    public function test_sec_s7_p0_02_reminder_action_token_uses_db_revision_and_blocks_replay(): void
    {
        $today = CarbonImmutable::now('Asia/Manila')->addDay()->toDateString();
        $appointment = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'dentist_user_id' => $this->doctorA->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $today,
            'scheduled_start_at' => "{$today} 10:00:00",
            'scheduled_end_at' => "{$today} 11:00:00",
            'status' => 'pending_confirmation',
            'revision' => 2,
            'booked_by_user_id' => $this->staffA->id,
        ]);

        $tokenService = app(ActionTokenService::class);

        // Stale v1 token must fail even if caller forges current_version=1
        $staleToken = $tokenService->generateToken($this->tenant->id, $appointment->id, 1, 'confirm');
        $staleRes = $this->postJson("/api/v1/actions/{$staleToken}", [
            'current_version' => 1,
        ]);
        $staleRes->assertStatus(422)
            ->assertJsonPath('status', 'error');

        // Fresh v2 token succeeds once, then replay fails atomically
        $freshToken = $tokenService->generateToken($this->tenant->id, $appointment->id, 2, 'confirm');
        $firstRes = $this->postJson("/api/v1/actions/{$freshToken}", [
            'current_version' => 999, // ignored — DB revision=2 is authoritative
        ]);
        $firstRes->assertOk()
            ->assertJsonPath('status', 'success')
            ->assertJsonPath('action', 'confirm');

        $replayRes = $this->postJson("/api/v1/actions/{$freshToken}");
        $replayRes->assertStatus(422)
            ->assertJsonPath('status', 'error');
    }

    /**
     * SEC-S7-P0-03: Doctor cannot impersonate another doctor's dentist_user_id on queue actions or status updates.
     */
    public function test_sec_s7_p0_03_doctor_cannot_impersonate_another_doctor_in_queue_or_status(): void
    {
        $today = CarbonImmutable::now('Asia/Manila')->toDateString();

        $waitingTicket = QueueTicket::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'dentist_user_id' => $this->doctorB->id,
            'queue_code' => 'Q-IMP-01',
            'queue_number' => 1,
            'queue_type' => 'fixed_one_hour',
            'queue_date' => $today,
            'status' => 'waiting',
            'check_in_time' => now(),
            'checked_in_by_user_id' => $this->staffA->id,
        ]);

        $walkInTicket = QueueTicket::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'dentist_user_id' => null,
            'queue_code' => 'W-IMP-02',
            'queue_number' => 2,
            'queue_type' => 'walk_in',
            'queue_date' => $today,
            'status' => 'waiting',
            'check_in_time' => now(),
            'checked_in_by_user_id' => $this->staffA->id,
        ]);

        $this->actingAs($this->doctorA)->withSession($this->sessionFor($this->doctorA, $this->branchA));

        $this->postJson('/app/queue/call-next', [
            'dentist_user_id' => $this->doctorB->id,
        ])->assertStatus(403);

        $this->postJson("/app/queue/tickets/{$waitingTicket->id}/call", [
            'dentist_user_id' => $this->doctorB->id,
        ])->assertStatus(403);

        $this->postJson("/app/queue/tickets/{$walkInTicket->id}/accept-walkin", [
            'dentist_user_id' => $this->doctorB->id,
        ])->assertStatus(403);

        $this->patchJson('/app/dentists/status', [
            'dentist_user_id' => $this->doctorB->id,
            'status' => 'break_time',
        ])->assertStatus(403);
    }

    /**
     * SEC-S7-P0-04: Queue cancel rejects unauthorized caller; clinic-starter blocked on queue writes & startVisit.
     */
    public function test_sec_s7_p0_04_queue_cancel_requires_capability_and_starter_plan_blocked_on_queue_and_start_visit(): void
    {
        $today = CarbonImmutable::now('Asia/Manila')->toDateString();

        $ticket = QueueTicket::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'dentist_user_id' => $this->doctorA->id,
            'queue_code' => 'Q-CAN-01',
            'queue_number' => 10,
            'queue_type' => 'fixed_one_hour',
            'queue_date' => $today,
            'status' => 'waiting',
            'check_in_time' => now(),
            'checked_in_by_user_id' => $this->staffA->id,
        ]);

        // 1. Doctor without queue.manage cannot cancel a queue ticket
        $this->actingAs($this->doctorA)
            ->withSession($this->sessionFor($this->doctorA, $this->branchA))
            ->postJson("/app/queue/tickets/{$ticket->id}/cancel", ['reason' => 'Unauthorized attempt'])
            ->assertStatus(403);

        // 1b. Team-based doctor without queue.manage gets 403 trying to create a walk-in ticket
        //     or check in another doctor's scheduled appointment via POST /app/queue/tickets
        $otherDoctorAppt = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'dentist_user_id' => $this->doctorB->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $today,
            'scheduled_start_at' => "{$today} 11:00:00",
            'scheduled_end_at' => "{$today} 12:00:00",
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $this->staffA->id,
        ]);

        $this->actingAs($this->doctorA)
            ->withSession($this->sessionFor($this->doctorA, $this->branchA))
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA->id,
                'is_walk_in' => true,
                'queue_type' => 'walk_in',
            ])
            ->assertStatus(403);

        $this->actingAs($this->doctorA)
            ->withSession($this->sessionFor($this->doctorA, $this->branchA))
            ->postJson('/app/queue/tickets', [
                'patient_id' => $this->patientA->id,
                'appointment_id' => $otherDoctorAppt->id,
                'dentist_user_id' => $this->doctorB->id,
                'queue_type' => 'fixed_one_hour',
            ])
            ->assertStatus(403);

        // 2. clinic-starter plan is blocked (403 PLAN_UPGRADE_REQUIRED) on queue write & startVisit
        MockSubscriptionProvider::setMockOverride(
            $this->tenant->id,
            new TenantEffectiveAccess(
                SubscriptionState::ACTIVE,
                'clinic-starter',
                ['patients' => true, 'appointments' => true]
            )
        );

        $this->actingAs($this->staffA)
            ->withSession($this->sessionFor($this->staffA, $this->branchA))
            ->postJson("/app/queue/tickets/{$ticket->id}/cancel", ['reason' => 'Starter plan test'])
            ->assertStatus(403);

        $appointment = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'dentist_user_id' => $this->doctorA->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $today,
            'scheduled_start_at' => "{$today} 14:00:00",
            'scheduled_end_at' => "{$today} 15:00:00",
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $this->staffA->id,
        ]);

        $this->actingAs($this->doctorA)
            ->withSession($this->sessionFor($this->doctorA, $this->branchA))
            ->postJson("/app/appointments/{$appointment->id}/start-visit")
            ->assertStatus(403);
    }

    /**
     * BE-DB-P0-01: PlatformAccountManagementService::inviteWorkforceUser() persists valid token_hash,
     * branch_ids, primary_branch_id, and email_lookup_hmac without SQL 500.
     */
    public function test_be_db_p0_01_platform_invite_workforce_user_populates_required_schema_fields(): void
    {
        Queue::fake();
        Mail::fake();

        $operator = User::create([
            'first_name' => 'Platform',
            'last_name' => 'Operator',
            'email' => 'platform.op.' . uniqid() . '@xoftwarex.test',
            'password' => bcrypt('Password123!'),
            'role' => 'system',
            'is_platform_operator' => true,
            'status' => 'active',
        ]);

        $service = app(PlatformAccountManagementService::class);
        $inviteEmail = 'new.dentist.' . uniqid() . '@clinic.test';

        $invitation = $service->inviteWorkforceUser([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'email' => $inviteEmail,
            'first_name' => 'Marco',
            'last_name' => 'Cruz',
            'role' => 'doctor',
            'staff_category' => 'dentist',
        ], $operator);

        $this->assertInstanceOf(WorkforceInvitation::class, $invitation);
        $this->assertNotEmpty($invitation->token_hash);
        $this->assertSame(64, strlen((string) $invitation->token_hash));
        $this->assertSame([$this->branchA->id], $invitation->branch_ids);
        $this->assertSame($this->branchA->id, (int) $invitation->primary_branch_id);
        $this->assertSame(WorkforceInvitation::computeEmailHmac($inviteEmail), $invitation->email_lookup_hmac);
        $this->assertSame('pending', $invitation->status);
    }

    /**
     * BE-DB-P0-03: voidInvoice resets visit_treatment_ledgers.paid_amount to 0.00 with LedgerEditLog,
     * and CreateInvoiceFromVisitAction refuses to overwrite/delete items of a settled invoice.
     */
    public function test_be_db_p0_03_void_invoice_resets_ledger_paid_amount_and_settled_invoice_items_are_immutable(): void
    {
        $visit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->doctorA->id,
            'treating_doctor_id' => $this->doctorA->id,
            'visit_type' => 'consultation',
            'chief_complaint' => 'Routine prophylaxis',
            'status' => 'completed',
            'started_at' => now()->subHour(),
            'completed_at' => now(),
        ]);

        $ledger = VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'visit_id' => $visit->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->doctorA->id,
            'ledger_date' => now()->toDateString(),
            'tooth_number' => '11',
            'finding' => 'Oral Prophylaxis',
            'fee' => 1500.00,
            'discount_amount' => 0.00,
            'paid_amount' => 1500.00,
            'sort_order' => 1,
            'is_deleted' => false,
        ]);

        $this->setContext($this->owner, $this->branchA, 'org_owner');
        $action = app(CreateInvoiceFromVisitAction::class);

        $invoice = $action->execute($visit, $this->owner);
        $this->assertEquals('paid', $invoice->payment_status);
        $this->assertEquals(1500.00, (float) $invoice->amount_paid);
        $originalItemIds = InvoiceItem::where('invoice_id', $invoice->id)->pluck('id')->all();
        $this->assertCount(1, $originalItemIds);

        // Re-running CreateInvoiceFromVisitAction on a settled invoice must NOT delete or overwrite InvoiceItem rows
        $ledger->update(['fee' => 9999.00]);
        $secondResult = $action->execute($visit, $this->owner);
        $this->assertSame($invoice->id, $secondResult->id);
        $this->assertSame($originalItemIds, InvoiceItem::where('invoice_id', $invoice->id)->pluck('id')->all());
        $this->assertEquals(1500.00, (float) $secondResult->fresh()->total_amount);

        // Restore fee and void/refund invoice as org_owner
        $ledger->update(['fee' => 1500.00]);
        $voidRes = $this->actingAs($this->owner)
            ->withSession($this->sessionFor($this->owner, $this->branchA))
            ->postJson("/app/billing/invoices/{$invoice->id}/void", [
                'reason' => 'Billing correction requested by patient',
                'action_type' => 'refund',
            ]);
        $voidRes->assertOk();

        // Restore tenant context cleared by HTTP middleware teardown before querying tenant-scoped models
        $this->setContext($this->owner, $this->branchA, 'org_owner');

        // visit_treatment_ledgers.paid_amount must be reset to 0.00 and logged in LedgerEditLog
        $this->assertEquals(0.00, (float) $ledger->fresh()->paid_amount);
        $this->assertTrue(
            LedgerEditLog::where('tenant_id', $this->tenant->id)
                ->where('visit_id', $visit->id)
                ->where('field_changed', 'paid_amount')
                ->exists()
        );

        // Regenerating invoice after void must produce an UNPAID invoice (no phantom paid invoice)
        $this->setContext($this->owner, $this->branchA, 'org_owner');
        $regenerated = $action->execute($visit, $this->owner);
        $this->assertNotSame($invoice->id, $regenerated->id);
        $this->assertSame('unpaid', $regenerated->payment_status);
        $this->assertEquals(0.00, (float) $regenerated->amount_paid);
        $this->assertEquals(1500.00, (float) $regenerated->balance_due);
    }

    /**
     * SEC-S7-P1-02: PatientDirectoryController::activityFeed() and AuditTrailController::index()
     * redact clinical findings/notes for non-clinical staff lacking clinical_records.read.
     */
    public function test_sec_s7_p1_02_activity_feed_and_audit_trail_redact_clinical_phi_for_non_clinicians(): void
    {
        $visit = PatientVisit::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->doctorA->id,
            'treating_doctor_id' => $this->doctorA->id,
            'visit_type' => 'consultation',
            'chief_complaint' => 'CONFIDENTIAL_PULPITIS_SYMPTOM',
            'clinical_summary' => 'CONFIDENTIAL_ENDODONTIC_SUMMARY',
            'status' => 'completed',
            'started_at' => now()->subHour(),
            'completed_at' => now(),
        ]);

        $ledger = VisitTreatmentLedger::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'visit_id' => $visit->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->doctorA->id,
            'ledger_date' => now()->toDateString(),
            'tooth_number' => '36',
            'finding' => 'CONFIDENTIAL_PERIAPICAL_ABSCESS',
            'fee' => 2500.00,
            'discount_amount' => 0.00,
            'paid_amount' => 0.00,
            'sort_order' => 1,
            'is_deleted' => false,
        ]);

        LedgerEditLog::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'visit_id' => $visit->id,
            'patient_id' => $this->patientA->id,
            'ledger_id' => $ledger->id,
            'doctor_id' => $this->doctorA->id,
            'edited_by_user_id' => $this->doctorA->id,
            'field_changed' => 'finding',
            'old_value' => 'CONFIDENTIAL_OLD_DIAGNOSIS',
            'new_value' => 'CONFIDENTIAL_NEW_DIAGNOSIS',
            'edit_reason' => 'CONFIDENTIAL_CLINICAL_REASON',
        ]);

        $followUp = ClinicalFollowUp::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'source_visit_id' => $visit->id,
            'responsible_user_id' => $this->doctorA->id,
            'created_by_user_id' => $this->doctorA->id,
            'followup_type' => ClinicalFollowUp::TYPE_POST_TREATMENT,
            'recommended_due_date' => now()->addDays(7)->toDateString(),
            'status' => ClinicalFollowUp::STATUS_SCHEDULED,
        ]);

        ClinicalFollowupLog::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'clinical_follow_up_id' => $followUp->id,
            'actor_user_id' => $this->doctorA->id,
            'action' => 'status_changed',
            'from_status' => 'scheduled',
            'to_status' => 'contacted',
            'notes' => 'CONFIDENTIAL_FOLLOWUP_CLINICAL_NOTE',
            'created_at' => now(),
        ]);

        // 1. Staff without clinical_records.read calling /app/patients/activity-feed
        $feedRes = $this->actingAs($this->staffA)
            ->withSession($this->sessionFor($this->staffA, $this->branchA))
            ->getJson('/app/patients/activity-feed');
        $feedRes->assertOk();
        $feedRaw = $feedRes->getContent();
        $this->assertStringNotContainsString('CONFIDENTIAL_PERIAPICAL_ABSCESS', $feedRaw);
        $this->assertStringNotContainsString('CONFIDENTIAL_ENDODONTIC_SUMMARY', $feedRaw);
        $this->assertStringNotContainsString('CONFIDENTIAL_PULPITIS_SYMPTOM', $feedRaw);
        $this->assertStringContainsString('Clinical details restricted', $feedRaw);

        // 2. Non-clinical owner calling /app/audit-logs (JSON) must see redacted clinical diffs & followup notes
        $auditRes = $this->actingAs($this->owner)
            ->withSession($this->sessionFor($this->owner, $this->branchA))
            ->getJson('/app/audit-logs');
        $auditRes->assertOk();
        $auditRaw = $auditRes->getContent();
        $this->assertStringNotContainsString('CONFIDENTIAL_OLD_DIAGNOSIS', $auditRaw);
        $this->assertStringNotContainsString('CONFIDENTIAL_NEW_DIAGNOSIS', $auditRaw);
        $this->assertStringNotContainsString('CONFIDENTIAL_CLINICAL_REASON', $auditRaw);
        $this->assertStringNotContainsString('CONFIDENTIAL_FOLLOWUP_CLINICAL_NOTE', $auditRaw);
        $this->assertStringContainsString('[REDACTED_CLINICAL_PHI]', $auditRaw);
    }

    /**
     * SEC-S7-P1-03: EnsurePlatformOperator enforces Central backchannel re-verification on PATCH
     * even within the 60s verification cache window.
     */
    public function test_sec_s7_p1_03_ensure_platform_operator_revalidates_backchannel_on_patch(): void
    {
        $operator = User::create([
            'first_name' => 'Revoked',
            'last_name' => 'Operator',
            'email' => 'revoked.op.' . uniqid() . '@xoftwarex.test',
            'password' => bcrypt('Password123!'),
            'role' => 'system',
            'is_platform_operator' => true,
            'status' => 'active',
        ]);

        $mockAuth = Mockery::mock(PlatformAuthorizationService::class);
        $mockAuth->shouldReceive('verifyBackchannelStatus')
            ->once()
            ->with('sub-revoked-op', 'dep-uuid-1')
            ->andReturn(PlatformAuthorizationResult::denied(
                'ERR_ACCESS_REVOKED',
                'Revoked at Central.'
            ));
        $mockAuth->shouldReceive('revokeOperatorSession')->once();
        $this->app->instance(PlatformAuthorizationService::class, $mockAuth);

        $patchRes = $this->actingAs($operator)
            ->withSession([
                'platform_operator_auth' => [
                    'sub' => 'sub-revoked-op',
                    'deployment_uuid' => 'dep-uuid-1',
                    'verified_at' => now()->timestamp, // Fresh (<60s), MUST still re-verify on PATCH!
                    'role' => 'platform_admin',
                ],
            ])
            ->patchJson("/app/platform/clinics/{$this->tenant->id}/status", [
                'status' => 'suspended',
            ]);

        $patchRes->assertStatus(403);
    }

    /**
     * SEC-S7-P1-05: updateMember() blocks self-edit of operational_preset and branch_capabilities.
     */
    public function test_sec_s7_p1_05_update_member_blocks_self_edit_of_preset_and_branch_capabilities(): void
    {
        $this->actingAs($this->owner)
            ->withSession($this->sessionFor($this->owner, $this->branchA));

        $presetRes = $this->patchJson("/app/foundation/members/{$this->owner->id}", [
            'operational_preset' => 'all_in_one',
        ]);
        $presetRes->assertStatus(403);

        $branchCapRes = $this->patchJson("/app/foundation/members/{$this->owner->id}", [
            'branch_capabilities' => [
                [
                    'branch_id' => $this->branchA->id,
                    'operational_preset' => 'all_in_one',
                    'capability_overrides' => ['clinical_records.write' => true],
                ],
            ],
        ]);
        $branchCapRes->assertStatus(403);
    }

    /**
     * SEC-S7-P2-03 & FE-PUB-02: GET / redirects to /login; /login forwards success flash and session
     * loginHint (without raw email in URL); GET /invitations/workforce/{token} JSON returns email_masked.
     */
    public function test_sec_s7_p2_03_and_fe_pub_02_public_auth_gateway_and_masked_invitation_contracts(): void
    {
        // 1. Unauthenticated app domain root (and /app) redirects to /login
        $this->get('http://app.localhost/')->assertRedirect('/login');

        // 2. /login renders Auth/LoginNotice with session success + loginHint, ignoring arbitrary error_description query
        $loginRes = $this->withSession([
            'success' => 'Your password has been reset successfully.',
            'login_hint' => 'dr.clara@clinic.test',
        ])->get('/login?error_description=InjectedPhishingBanner');

        $loginRes->assertOk();
        $page = $loginRes->viewData('page');
        $this->assertSame('Auth/LoginNotice', $page['component']);
        $this->assertSame('Your password has been reset successfully.', $page['props']['success']);
        $this->assertSame('dr.clara@clinic.test', $page['props']['loginHint']);
        $this->assertNull($page['props']['errorDescription']);

        // 3. GET /invitations/workforce/{token} JSON returns email_masked (never raw email)
        $rawToken = bin2hex(random_bytes(24));
        $inviteEmail = 'secret.invitee@clinic.test';
        WorkforceInvitation::create([
            'tenant_id' => $this->tenant->id,
            'invited_by_user_id' => $this->owner->id,
            'email' => $inviteEmail,
            'email_lookup_hmac' => WorkforceInvitation::computeEmailHmac($inviteEmail),
            'first_name' => 'Secret',
            'last_name' => 'Invitee',
            'role' => 'staff',
            'staff_category' => 'receptionist',
            'branch_ids' => [$this->branchA->id],
            'primary_branch_id' => $this->branchA->id,
            'token_hash' => hash('sha256', $rawToken),
            'status' => 'pending',
            'expires_at' => now()->addDays(5),
        ]);

        $jsonRes = $this->getJson("/invitations/workforce/{$rawToken}");
        $jsonRes->assertOk()
            ->assertJsonPath('valid', true)
            ->assertJsonPath('email_masked', 'se***e@clinic.test')
            ->assertJsonMissing(['email' => $inviteEmail]);

        // Browser redirect must flash login_hint in session, NEVER expose raw email in query string
        $redirectRes = $this->get("/invitations/workforce/{$rawToken}");
        $redirectRes->assertRedirect('/login?notice=workforce_invitation_ready');
        $redirectRes->assertSessionHas('login_hint', $inviteEmail);
        $this->assertStringNotContainsString($inviteEmail, (string) $redirectRes->headers->get('Location'));
    }

    /**
     * SEC-S7-P2-04: PublicQueueDisplayController restores/clears static TenantContext & BranchContext
     * after rendering and after 404 exceptions.
     */
    public function test_sec_s7_p2_04_public_queue_display_clears_static_context_after_render_and_exception(): void
    {
        TenantContext::clear();
        BranchContext::clear();

        $okRes = $this->getJson("/display/{$this->tenant->slug}/{$this->branchA->slug}/state");
        $okRes->assertOk();
        $this->assertNull(TenantContext::current());
        $this->assertNull(BranchContext::current());

        // Missing branch triggers ModelNotFoundException after TenantContext::set() — finally block must clear it
        $notFoundRes = $this->getJson("/display/{$this->tenant->slug}/nonexistent-branch-slug/state");
        $notFoundRes->assertStatus(404);
        $this->assertNull(TenantContext::current());
        $this->assertNull(BranchContext::current());
    }

    /**
     * BE-DB-P1-09 & SEC-S7-P2-02: Invalid confirmation token hides real clinic name ('Dental Clinic'),
     * and valid confirmation never leaks internal appointment.notes.
     */
    public function test_sec_s7_p2_02_and_be_db_p1_09_confirmation_hides_clinic_on_invalid_token_and_never_leaks_notes(): void
    {
        // 1. Invalid token returns generic 'Dental Clinic'
        $invalidRes = $this->get('/confirm-appointment?token=totally-invalid-token-stage7');
        $invalidRes->assertOk();
        $invalidPage = $invalidRes->viewData('page');
        $this->assertSame('Appointments/PatientConfirmation', $invalidPage['component']);
        $this->assertSame('Dental Clinic', $invalidPage['props']['clinicName']);
        $this->assertStringNotContainsString($this->tenant->name, json_encode($invalidPage['props']));

        // 2. Valid token with empty purpose and sensitive internal notes never leaks notes
        $futureDay = CarbonImmutable::now('Asia/Manila')->addDays(3)->toDateString();
        $appointment = Appointment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'dentist_user_id' => $this->doctorA->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $futureDay,
            'scheduled_start_at' => "{$futureDay} 09:00:00",
            'scheduled_end_at' => "{$futureDay} 10:00:00",
            'status' => 'pending_confirmation',
            'purpose' => null,
            'notes' => 'INTERNAL_STAFF_SENSITIVE_NOTE_DO_NOT_EXPOSE',
            'revision' => 1,
            'booked_by_user_id' => $this->staffA->id,
        ]);

        $issued = app(AppointmentTokenService::class)->createConfirmationToken($appointment);
        $validRes = $this->get('/confirm-appointment?token=' . urlencode($issued['raw_token']));
        $validRes->assertOk();
        $validPage = $validRes->viewData('page');
        $this->assertSame('confirm', $validPage['props']['viewState']);
        $this->assertSame('Dental Consultation & Assessment', $validPage['props']['appointment']['purpose']);
        $this->assertStringNotContainsString('INTERNAL_STAFF_SENSITIVE_NOTE_DO_NOT_EXPOSE', json_encode($validPage['props']));
    }

    /**
     * SEC-S7-P3-04: Unauthenticated /health returns 200 with status and checks without leaking environment.
     */
    public function test_sec_s7_p3_04_unauthenticated_health_omits_environment_leak(): void
    {
        $res = $this->getJson('/health');
        $res->assertOk()
            ->assertJsonStructure([
                'status',
                'service',
                'timestamp',
                'checks' => ['database', 'migrations', 'cache_queue'],
            ])
            ->assertJsonMissingPath('environment');
    }
}
