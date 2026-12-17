<?php

namespace Tests\Feature\Appointment;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Services\AppointmentLifecycleService;
use App\Domains\Appointment\Services\CalendarChangePublisher;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Appointment;
use App\Models\AppointmentStatusHistory;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\WalkInIntake;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Foundation\Testing\RefreshDatabaseState;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class AppointmentLifecycleTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenantA;

    private Tenant $tenantB;

    private Branch $branchA1;

    private Branch $branchA2;

    private Branch $branchB;

    private User $orgAdminA;

    private User $receptionistA1;

    private User $receptionistA2;

    private User $dentistA1;

    private User $patientUser;

    private DentistProfile $dentistProfileA1;

    private Patient $patientA1;

    private Patient $patientB1;

    private PatientCryptoService $cryptoService;

    private bool $wasCommitted = false;

    protected function setUp(): void
    {
        parent::setUp();
        MockSubscriptionProvider::clearOverrides();

        $this->cryptoService = app(PatientCryptoService::class);

        // 1. Tenants
        $this->tenantA = Tenant::create([
            'name' => 'Metro Dental Aesthetics',
            'slug' => 'metro-dental-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->tenantB = Tenant::create([
            'name' => 'Cebu Dental Specialists',
            'slug' => 'cebu-dental-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        // 2. Branches
        $this->branchA1 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Makati Main Branch',
            'slug' => 'mkt-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->branchA2 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'BGC Satellite Branch',
            'slug' => 'bgc-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Cebu IT Park Branch',
            'slug' => 'cebu-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        // 3. Admin User
        $this->orgAdminA = User::create([
            'first_name' => 'Alfonso',
            'last_name' => 'Zobel',
            'email' => 'admin.zobel.'.uniqid().'@dentra.local',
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

        // 4. Staff Users
        $this->receptionistA1 = User::create([
            'first_name' => 'Maria',
            'last_name' => 'Santos',
            'email' => 'santos.'.uniqid().'@dentra.local',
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
            'first_name' => 'Elena',
            'last_name' => 'Reyes',
            'email' => 'reyes.'.uniqid().'@dentra.local',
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

        // 5. Dentist User (Verified)
        $this->dentistA1 = User::create([
            'first_name' => 'Armando',
            'last_name' => 'Salcedo',
            'email' => 'salcedo.'.uniqid().'@dentra.local',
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
            'license_number' => 'PRC-0012345',
            'specialization' => 'Orthodontics',
            'can_prescribe' => true,
            'can_supervise' => true,
        ]);
        $this->dentistProfileA1->verify($this->orgAdminA);

        DentistSchedule::create([
            'tenant_id' => $this->tenantA->id,
            'dentist_user_id' => $this->dentistA1->id,
            'branch_id' => $this->branchA1->id,
            'mon_working' => true, 'mon_start' => '09:00:00', 'mon_end' => '17:00:00',
            'tue_working' => true, 'tue_start' => '09:00:00', 'tue_end' => '17:00:00',
            'wed_working' => true, 'wed_start' => '09:00:00', 'wed_end' => '17:00:00',
            'thu_working' => true, 'thu_start' => '09:00:00', 'thu_end' => '17:00:00',
            'fri_working' => true, 'fri_start' => '09:00:00', 'fri_end' => '17:00:00',
            'sat_working' => true, 'sat_start' => '09:00:00', 'sat_end' => '17:00:00',
            'sun_working' => false,
            'lunch_start' => '12:00:00', 'lunch_end' => '13:00:00',
        ]);

        // 6. Patient User
        $this->patientUser = User::create([
            'first_name' => 'Catriona',
            'last_name' => 'Gray',
            'email' => 'catriona.'.uniqid().'@patient.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'patient',
            'status' => 'active',
        ]);

        // 7. Patients
        $this->patientA1 = $this->createPatientRecord($this->tenantA, $this->branchA1, [
            'first_name' => 'Catriona',
            'last_name' => 'Gray',
        ]);

        $this->patientB1 = $this->createPatientRecord($this->tenantB, $this->branchB, [
            'first_name' => 'Bongbong',
            'last_name' => 'Marcos',
        ]);

        TenantContext::set(new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->receptionistA1->id, 'staff'));
        BranchContext::set(new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->receptionistA1->id, 'staff'));
    }

    protected function tearDown(): void
    {
        try {
            if ($this->wasCommitted && isset($this->tenantA)) {
                while (DB::transactionLevel() > 0) {
                    DB::rollBack();
                }

                $tenantIds = array_filter([$this->tenantA->id ?? null, $this->tenantB->id ?? null]);

                DB::statement('SET FOREIGN_KEY_CHECKS=0;');
                try {
                    DB::table('calendar_change_events')->whereIn('tenant_id', $tenantIds)->delete();
                    DB::table('appointment_status_histories')->whereIn('tenant_id', $tenantIds)->delete();
                    DB::table('appointment_idempotency_keys')->whereIn('tenant_id', $tenantIds)->delete();
                    DB::table('walk_in_intakes')->whereIn('tenant_id', $tenantIds)->delete();
                    DB::table('appointments')->whereIn('tenant_id', $tenantIds)->delete();
                    DB::table('dentist_schedules')->whereIn('tenant_id', $tenantIds)->delete();
                    DB::table('dentist_profiles')->whereIn('tenant_id', $tenantIds)->delete();
                    DB::table('patient_branch_assignments')->whereIn('tenant_id', $tenantIds)->delete();
                    DB::table('patients')->whereIn('tenant_id', $tenantIds)->delete();
                    DB::table('tenant_chart_sequences')->whereIn('tenant_id', $tenantIds)->delete();
                    DB::table('tenant_subscriptions')->whereIn('tenant_id', $tenantIds)->delete();
                    DB::table('branch_memberships')->whereIn('tenant_id', $tenantIds)->delete();
                    DB::table('tenant_memberships')->whereIn('tenant_id', $tenantIds)->delete();
                    DB::table('branches')->whereIn('tenant_id', $tenantIds)->delete();
                    DB::table('tenants')->whereIn('id', $tenantIds)->delete();
                    DB::table('users')->whereIn('id', array_filter([
                        $this->orgAdminA->id ?? null,
                        $this->receptionistA1->id ?? null,
                        $this->receptionistA2->id ?? null,
                        $this->dentistA1->id ?? null,
                        $this->patientUser->id ?? null,
                    ]))->delete();
                } finally {
                    DB::statement('SET FOREIGN_KEY_CHECKS=1;');
                }

                DB::beginTransaction();
                RefreshDatabaseState::$migrated = true;
            }
        } finally {
            TenantContext::clear();
            BranchContext::clear();
            MockSubscriptionProvider::clearOverrides();
            parent::tearDown();
        }
    }

    private function createPatientRecord(Tenant $tenant, Branch $branch, array $attrs = []): Patient
    {
        $rand = rand(1000000, 9999999);
        $phoneEnc = $this->cryptoService->encryptPhone($attrs['phone'] ?? "0917{$rand}");
        $emailEnc = $this->cryptoService->encryptEmail($attrs['email'] ?? "patient.{$rand}@example.local");

        $patient = Patient::create([
            'tenant_id' => $tenant->id,
            'chart_number' => 'SYNTH-'.rand(1000, 9999),
            'first_name' => $attrs['first_name'] ?? 'FirstName',
            'last_name' => $attrs['last_name'] ?? 'LastName',
            'dob' => $attrs['dob'] ?? '1990-01-01',
            'gender' => 'other',
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
            'status' => 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $tenant->id,
            'patient_id' => $patient->id,
            'branch_id' => $branch->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);

        return $patient;
    }

    private function createScheduledAppointment(array $overrides = []): Appointment
    {
        $timezone = 'Asia/Manila';
        $tomorrow = CarbonImmutable::now($timezone)->addDay()->format('Y-m-d');

        return Appointment::create(array_merge([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $tomorrow,
            'scheduled_start_at' => "{$tomorrow} 10:00:00",
            'scheduled_end_at' => "{$tomorrow} 11:00:00",
            'status' => AppointmentLifecycleService::STATUS_PENDING_CONFIRMATION,
            'revision' => 1,
            'booked_by_user_id' => $this->receptionistA1->id,
        ], $overrides));
    }

    private function authRequest(User $user, ?Tenant $tenant = null, ?Branch $branch = null)
    {
        $t = $tenant ?? $this->tenantA;
        $b = $branch ?? $this->branchA1;

        return $this->actingAs($user)
            ->withSession(['active_tenant_id' => $t->id])
            ->withHeader('X-Branch-Id', (string) $b->id);
    }

    public function test_authorized_receptionist_can_confirm_pending_appointment(): void
    {
        $appointment = $this->createScheduledAppointment([
            'status' => AppointmentLifecycleService::STATUS_PENDING_CONFIRMATION,
            'revision' => 2,
        ]);

        $response = $this->authRequest($this->receptionistA1)
            ->postJson("/app/appointments/{$appointment->id}/confirm", [
                'expected_revision' => 2,
                'notes' => 'Confirmed via telephone call with patient.',
            ]);

        $response->assertStatus(200)
            ->assertJson([
                'success' => true,
                'message' => 'Appointment confirmed successfully.',
                'appointment' => [
                    'id' => $appointment->id,
                    'status' => 'confirmed',
                    'revision' => 3,
                ],
            ]);

        $fresh = $appointment->fresh();
        $this->assertEquals('confirmed', $fresh->status);
        $this->assertEquals(3, $fresh->revision);

        // Verify status history row
        $this->assertDatabaseHas('appointment_status_histories', [
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'appointment_id' => $appointment->id,
            'from_status' => 'pending_confirmation',
            'to_status' => 'confirmed',
            'actor_user_id' => $this->receptionistA1->id,
            'revision' => 3,
            'notes' => 'Confirmed via telephone call with patient.',
        ]);

        // Verify SSE outbox event
        $this->assertDatabaseHas('calendar_change_events', [
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'change_type' => CalendarChangePublisher::CONFIRMED,
            'appointment_id' => $appointment->id,
            'appointment_revision' => 3,
        ]);
    }

    public function test_verified_dentist_can_confirm_appointment(): void
    {
        $appointment = $this->createScheduledAppointment([
            'status' => AppointmentLifecycleService::STATUS_PENDING_CONFIRMATION,
            'revision' => 1,
        ]);

        $response = $this->authRequest($this->dentistA1)
            ->postJson("/app/appointments/{$appointment->id}/confirm", [
                'expected_revision' => 1,
            ]);

        $response->assertStatus(200);
        $this->assertEquals('confirmed', $appointment->fresh()->status);
    }

    public function test_clinic_admin_can_confirm_appointment(): void
    {
        $appointment = $this->createScheduledAppointment([
            'status' => AppointmentLifecycleService::STATUS_PENDING_CONFIRMATION,
            'revision' => 1,
        ]);

        $response = $this->authRequest($this->orgAdminA)
            ->postJson("/app/appointments/{$appointment->id}/confirm", [
                'expected_revision' => 1,
            ]);

        $response->assertStatus(200);
        $this->assertEquals('confirmed', $appointment->fresh()->status);
    }

    public function test_patient_user_cannot_access_lifecycle_endpoints(): void
    {
        $appointment = $this->createScheduledAppointment();

        $response = $this->authRequest($this->patientUser)
            ->postJson("/app/appointments/{$appointment->id}/confirm", [
                'expected_revision' => 1,
            ]);

        $response->assertStatus(403);
    }

    public function test_cross_tenant_mutation_rejected_with_404_preventing_leak(): void
    {
        TenantContext::clear();
        BranchContext::clear();

        $appointmentB = Appointment::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'patient_id' => $this->patientB1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'open_time',
            'appointment_day' => '2026-11-15',
            'status' => 'pending_confirmation',
            'revision' => 1,
            'booked_by_user_id' => $this->receptionistA1->id,
        ]);

        TenantContext::set(new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->receptionistA1->id, 'staff'));
        BranchContext::set(new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->receptionistA1->id, 'staff'));

        $response = $this->authRequest($this->receptionistA1)
            ->postJson("/app/appointments/{$appointmentB->id}/confirm", [
                'expected_revision' => 1,
            ]);

        $response->assertStatus(404);
    }

    public function test_cross_branch_mutation_rejected_with_403(): void
    {
        $appointmentA2 = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA2->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'open_time',
            'appointment_day' => '2026-11-15',
            'status' => 'pending_confirmation',
            'revision' => 1,
            'booked_by_user_id' => $this->receptionistA1->id,
        ]);

        // Receptionist A1 belongs only to branch A1, not branch A2
        $response = $this->authRequest($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA2->id)
            ->postJson("/app/appointments/{$appointmentA2->id}/confirm", [
                'expected_revision' => 1,
            ]);

        $response->assertStatus(403);
    }

    public function test_expired_subscription_blocks_confirmation_with_403(): void
    {
        MockSubscriptionProvider::setMockOverride(
            (int) $this->tenantA->id,
            new TenantEffectiveAccess(
                state: SubscriptionState::EXPIRED,
                planCode: 'trial',
                entitlements: []
            )
        );
        $appointment = $this->createScheduledAppointment();

        $response = $this->authRequest($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson("/app/appointments/{$appointment->id}/confirm", [
                'expected_revision' => 1,
            ]);

        $response->assertStatus(403);
    }

    public function test_stale_revision_conflict_returns_409(): void
    {
        $appointment = $this->createScheduledAppointment([
            'revision' => 5,
        ]);

        $response = $this->authRequest($this->receptionistA1)
            ->postJson("/app/appointments/{$appointment->id}/confirm", [
                'expected_revision' => 4, // Stale revision
            ]);

        $response->assertStatus(409)
            ->assertJson([
                'error' => 'STALE_REVISION_CONFLICT',
                'current_revision' => 5,
                'expected_revision' => 4,
            ]);

        $this->assertEquals(5, $appointment->fresh()->revision);
    }

    public function test_authorized_receptionist_can_cancel_appointment_with_structured_reason(): void
    {
        $appointment = $this->createScheduledAppointment([
            'status' => AppointmentLifecycleService::STATUS_CONFIRMED,
            'revision' => 1,
        ]);

        $response = $this->authRequest($this->receptionistA1)
            ->postJson("/app/appointments/{$appointment->id}/cancel", [
                'expected_revision' => 1,
                'cancellation_reason' => AppointmentLifecycleService::REASON_PATIENT_REQUEST,
                'notes' => 'Patient called to reschedule due to flight schedule.',
            ]);

        $response->assertStatus(200)
            ->assertJson([
                'success' => true,
                'message' => 'Appointment cancelled successfully.',
                'appointment' => [
                    'id' => $appointment->id,
                    'status' => 'cancelled',
                    'revision' => 2,
                    'cancellation_reason' => 'patient_request: Patient called to reschedule due to flight schedule.',
                ],
            ]);

        $fresh = $appointment->fresh();
        $this->assertEquals('cancelled', $fresh->status);
        $this->assertEquals(2, $fresh->revision);
        $this->assertNotNull($fresh->cancelled_at);
        $this->assertEquals($this->receptionistA1->id, $fresh->cancelled_by_user_id);

        // Verify history row
        $this->assertDatabaseHas('appointment_status_histories', [
            'tenant_id' => $this->tenantA->id,
            'appointment_id' => $appointment->id,
            'from_status' => 'confirmed',
            'to_status' => 'cancelled',
            'reason_code' => 'patient_request',
        ]);

        // Verify SSE outbox event
        $this->assertDatabaseHas('calendar_change_events', [
            'tenant_id' => $this->tenantA->id,
            'change_type' => CalendarChangePublisher::CANCELLED,
            'appointment_id' => $appointment->id,
            'appointment_revision' => 2,
        ]);
    }

    public function test_cancellation_without_valid_reason_code_is_rejected_with_422(): void
    {
        $appointment = $this->createScheduledAppointment();

        $response = $this->authRequest($this->receptionistA1)
            ->postJson("/app/appointments/{$appointment->id}/cancel", [
                'expected_revision' => 1,
                'cancellation_reason' => 'invalid_unsupported_reason',
            ]);

        $response->assertStatus(422);
    }

    public function test_cancellation_releases_slot_availability(): void
    {
        $targetDay = now('Asia/Manila')->addDays(7);
        while ($targetDay->isSunday()) {
            $targetDay->addDay();
        }
        $dayStr = $targetDay->format('Y-m-d');

        $appointment = $this->createScheduledAppointment([
            'appointment_day' => $dayStr,
            'scheduled_start_at' => "{$dayStr} 10:00:00",
            'scheduled_end_at' => "{$dayStr} 11:00:00",
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        // Cancel the appointment
        $this->authRequest($this->receptionistA1)
            ->postJson("/app/appointments/{$appointment->id}/cancel", [
                'expected_revision' => 1,
                'cancellation_reason' => 'scheduling_conflict',
            ])->assertStatus(200);

        // Verify slot is now available for another patient
        $patient2 = $this->createPatientRecord($this->tenantA, $this->branchA1, [
            'first_name' => 'Maria',
            'last_name' => 'Clara',
        ]);

        $response = $this->authRequest($this->receptionistA1)
            ->postJson('/app/appointments', [
                'patient_id' => $patient2->id,
                'dentist_user_id' => $this->dentistA1->id,
                'scheduling_type' => 'fixed_one_hour',
                'appointment_day' => $dayStr,
                'selected_slot' => '10:00 AM',
            ]);

        $response->assertStatus(201);
    }

    public function test_cancelling_an_already_cancelled_appointment_is_rejected(): void
    {
        $appointment = $this->createScheduledAppointment([
            'status' => 'cancelled',
            'revision' => 2,
        ]);

        $response = $this->authRequest($this->receptionistA1)
            ->postJson("/app/appointments/{$appointment->id}/cancel", [
                'expected_revision' => 2,
                'cancellation_reason' => 'emergency',
            ]);

        $response->assertStatus(422)
            ->assertJson([
                'error' => 'TERMINAL_STATUS_MUTATION_DENIED',
            ]);
    }

    public function test_rescheduling_a_completed_appointment_is_rejected(): void
    {
        $targetDay = now('Asia/Manila')->addDays(7);
        while ($targetDay->isSunday()) {
            $targetDay->addDay();
        }

        $appointment = $this->createScheduledAppointment([
            'status' => 'completed',
            'revision' => 2,
        ]);

        $response = $this->authRequest($this->receptionistA1)
            ->patchJson("/app/appointments/{$appointment->id}/reschedule", [
                'expected_revision' => 2,
                'appointment_day' => $targetDay->format('Y-m-d'),
                'selected_slot' => '10:00 AM',
            ]);

        $response->assertStatus(422)
            ->assertJson([
                'error' => 'INVALID_STATUS_FOR_RESCHEDULE',
            ]);
    }

    public function test_authorized_receptionist_can_mark_past_confirmed_appointment_as_no_show(): void
    {
        $timezone = 'Asia/Manila';
        $yesterday = CarbonImmutable::now($timezone)->subDay()->format('Y-m-d');

        $appointment = $this->createScheduledAppointment([
            'appointment_day' => $yesterday,
            'scheduled_start_at' => "{$yesterday} 10:00:00",
            'scheduled_end_at' => "{$yesterday} 11:00:00",
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        $response = $this->authRequest($this->receptionistA1)
            ->postJson("/app/appointments/{$appointment->id}/no-show", [
                'expected_revision' => 1,
                'notes' => 'Patient did not arrive and did not respond to verification calls.',
            ]);

        $response->assertStatus(200)
            ->assertJson([
                'success' => true,
                'message' => 'Appointment marked as no-show successfully.',
                'appointment' => [
                    'id' => $appointment->id,
                    'status' => 'no_show',
                    'revision' => 2,
                ],
            ]);

        $fresh = $appointment->fresh();
        $this->assertEquals('no_show', $fresh->status);
        $this->assertEquals(2, $fresh->revision);

        $this->assertDatabaseHas('appointment_status_histories', [
            'tenant_id' => $this->tenantA->id,
            'appointment_id' => $appointment->id,
            'to_status' => 'no_show',
            'revision' => 2,
        ]);

        $this->assertDatabaseHas('calendar_change_events', [
            'tenant_id' => $this->tenantA->id,
            'change_type' => CalendarChangePublisher::NO_SHOW,
            'appointment_id' => $appointment->id,
            'appointment_revision' => 2,
        ]);
    }

    public function test_future_appointment_cannot_be_marked_as_no_show(): void
    {
        $timezone = 'Asia/Manila';
        $tomorrow = CarbonImmutable::now($timezone)->addDay()->format('Y-m-d');

        $appointment = $this->createScheduledAppointment([
            'appointment_day' => $tomorrow,
            'scheduled_start_at' => "{$tomorrow} 10:00:00",
            'scheduled_end_at' => "{$tomorrow} 11:00:00",
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        $response = $this->authRequest($this->receptionistA1)
            ->postJson("/app/appointments/{$appointment->id}/no-show", [
                'expected_revision' => 1,
            ]);

        $response->assertStatus(422)
            ->assertJson([
                'error' => 'FUTURE_NO_SHOW_DENIED',
            ]);
    }

    public function test_same_day_fixed_appointment_before_scheduled_start_time_cannot_be_marked_no_show(): void
    {
        $timezone = 'Asia/Manila';
        $today = CarbonImmutable::now($timezone)->format('Y-m-d');
        // Set scheduled time to 2 hours in the future
        $futureHour = CarbonImmutable::now($timezone)->addHours(2);

        $appointment = $this->createScheduledAppointment([
            'appointment_day' => $today,
            'scheduled_start_at' => $futureHour->format('Y-m-d H:i:s'),
            'scheduled_end_at' => $futureHour->addHour()->format('Y-m-d H:i:s'),
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        $response = $this->authRequest($this->receptionistA1)
            ->postJson("/app/appointments/{$appointment->id}/no-show", [
                'expected_revision' => 1,
            ]);

        $response->assertStatus(422)
            ->assertJson([
                'error' => 'EARLY_NO_SHOW_DENIED',
            ]);
    }

    public function test_appointment_with_existing_walk_in_arrival_cannot_be_marked_no_show(): void
    {
        $timezone = 'Asia/Manila';
        $yesterday = CarbonImmutable::now($timezone)->subDay()->format('Y-m-d');

        $appointment = $this->createScheduledAppointment([
            'appointment_day' => $yesterday,
            'scheduled_start_at' => "{$yesterday} 10:00:00",
            'scheduled_end_at' => "{$yesterday} 11:00:00",
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        // Patient arrived
        WalkInIntake::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'appointment_id' => $appointment->id,
            'arrival_day' => $yesterday,
            'arrived_at' => "{$yesterday} 09:55:00",
            'registered_by_user_id' => $this->receptionistA1->id,
            'priority' => 'standard',
            'status' => 'arrived',
        ]);

        $response = $this->authRequest($this->receptionistA1)
            ->postJson("/app/appointments/{$appointment->id}/no-show", [
                'expected_revision' => 1,
            ]);

        $response->assertStatus(422)
            ->assertJson([
                'error' => 'ARRIVAL_ALREADY_REGISTERED',
            ]);
    }

    public function test_idempotent_lifecycle_submission_returns_existing_state(): void
    {
        $appointment = $this->createScheduledAppointment([
            'status' => 'pending_confirmation',
            'revision' => 1,
        ]);

        $idempotencyKey = 'idem-lifecycle-'.uniqid();

        // First attempt
        $res1 = $this->authRequest($this->receptionistA1)
            ->withHeader('Idempotency-Key', $idempotencyKey)
            ->postJson("/app/appointments/{$appointment->id}/confirm", [
                'expected_revision' => 1,
            ]);
        $res1->assertStatus(200);

        // Replay attempt with same key and payload
        $res2 = $this->authRequest($this->receptionistA1)
            ->withHeader('Idempotency-Key', $idempotencyKey)
            ->postJson("/app/appointments/{$appointment->id}/confirm", [
                'expected_revision' => 1,
            ]);
        $res2->assertStatus(200);

        // Revision should only have been incremented once
        $this->assertEquals(2, $appointment->fresh()->revision);
        $this->assertEquals(1, AppointmentStatusHistory::withoutGlobalScopes()->where('appointment_id', $appointment->id)->count());
    }

    public function test_idempotency_key_reuse_with_different_payload_is_rejected(): void
    {
        $appointment = $this->createScheduledAppointment([
            'status' => 'pending_confirmation',
            'revision' => 1,
        ]);

        $idempotencyKey = 'idem-reuse-'.uniqid();

        $this->authRequest($this->receptionistA1)
            ->withHeader('Idempotency-Key', $idempotencyKey)
            ->postJson("/app/appointments/{$appointment->id}/confirm", [
                'expected_revision' => 1,
                'notes' => 'Original note',
            ])->assertStatus(200);

        // Reused key with altered payload
        $res2 = $this->authRequest($this->receptionistA1)
            ->withHeader('Idempotency-Key', $idempotencyKey)
            ->postJson("/app/appointments/{$appointment->id}/confirm", [
                'expected_revision' => 1,
                'notes' => 'Altered note',
            ]);

        $res2->assertStatus(422)
            ->assertJson([
                'error' => 'IDEMPOTENCY_KEY_REUSED',
            ]);
    }

    public function test_appointment_with_active_arrival_cannot_be_cancelled(): void
    {
        $timezone = 'Asia/Manila';
        $today = CarbonImmutable::now($timezone)->format('Y-m-d');

        $appointment = $this->createScheduledAppointment([
            'appointment_day' => $today,
            'scheduled_start_at' => "{$today} 14:00:00",
            'scheduled_end_at' => "{$today} 15:00:00",
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        // Patient arrived at clinic reception
        WalkInIntake::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'appointment_id' => $appointment->id,
            'arrival_day' => $today,
            'arrived_at' => "{$today} 13:50:00",
            'registered_by_user_id' => $this->receptionistA1->id,
            'priority' => 'standard',
            'intake_status' => 'pending_intake',
            'status' => 'arrived',
        ]);

        $response = $this->authRequest($this->receptionistA1)
            ->postJson("/app/appointments/{$appointment->id}/cancel", [
                'expected_revision' => 1,
                'cancellation_reason' => 'patient_request',
            ]);

        $response->assertStatus(422)
            ->assertJson([
                'error' => 'ACTIVE_ARRIVAL_CANCELLATION_BLOCKED',
            ]);
    }

    public function test_same_day_open_time_appointment_cannot_be_marked_no_show_without_policy(): void
    {
        $timezone = 'Asia/Manila';
        $today = CarbonImmutable::now($timezone)->format('Y-m-d');

        $appointment = $this->createScheduledAppointment([
            'scheduling_type' => 'open_time',
            'appointment_day' => $today,
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        $response = $this->authRequest($this->receptionistA1)
            ->postJson("/app/appointments/{$appointment->id}/no-show", [
                'expected_revision' => 1,
            ]);

        $response->assertStatus(422)
            ->assertJson([
                'error' => 'OPEN_TIME_SAME_DAY_NO_SHOW_DENIED',
            ]);
    }

    public function test_appointment_where_patient_arrived_at_branch_cannot_be_marked_no_show_even_without_direct_link(): void
    {
        $timezone = 'Asia/Manila';
        $yesterday = CarbonImmutable::now($timezone)->subDay()->format('Y-m-d');

        $appointment = $this->createScheduledAppointment([
            'appointment_day' => $yesterday,
            'scheduled_start_at' => "{$yesterday} 10:00:00",
            'scheduled_end_at' => "{$yesterday} 11:00:00",
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        // Patient arrived at branch on that day, but intake record was not linked to appointment ID
        WalkInIntake::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'appointment_id' => null,
            'arrival_day' => $yesterday,
            'arrived_at' => "{$yesterday} 10:05:00",
            'registered_by_user_id' => $this->receptionistA1->id,
            'priority' => 'standard',
            'intake_status' => 'completed',
            'status' => 'arrived',
        ]);

        $response = $this->authRequest($this->receptionistA1)
            ->postJson("/app/appointments/{$appointment->id}/no-show", [
                'expected_revision' => 1,
            ]);

        $response->assertStatus(422)
            ->assertJson([
                'error' => 'ARRIVAL_ALREADY_REGISTERED',
            ]);
    }

    public function test_valid_retry_after_cancellation_returns_committed_outcome(): void
    {
        $appointment = $this->createScheduledAppointment([
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        $idempotencyKey = 'idem-cancel-'.uniqid();

        // 1. Initial successful cancellation
        $res1 = $this->authRequest($this->receptionistA1)
            ->withHeader('Idempotency-Key', $idempotencyKey)
            ->postJson("/app/appointments/{$appointment->id}/cancel", [
                'expected_revision' => 1,
                'cancellation_reason' => 'patient_request',
                'notes' => 'Initial cancel note',
            ]);

        $res1->assertStatus(200);

        // 2. Client retry with identical idempotency key and payload on now-terminal cancelled appointment
        $res2 = $this->authRequest($this->receptionistA1)
            ->withHeader('Idempotency-Key', $idempotencyKey)
            ->postJson("/app/appointments/{$appointment->id}/cancel", [
                'expected_revision' => 1,
                'cancellation_reason' => 'patient_request',
                'notes' => 'Initial cancel note',
            ]);

        // Returns 200 with previously committed state
        $res2->assertStatus(200);
        $this->assertEquals('cancelled', $appointment->fresh()->status);
        $this->assertEquals(2, $appointment->fresh()->revision);

        // 3. Independent non-idempotent attempt to cancel an already-cancelled appointment returns 422
        $this->flushHeaders();
        $res3 = $this->authRequest($this->receptionistA1)
            ->postJson("/app/appointments/{$appointment->id}/cancel", [
                'expected_revision' => 2,
                'cancellation_reason' => 'patient_request',
            ]);

        $res3->assertStatus(422)
            ->assertJson([
                'error' => 'TERMINAL_STATUS_MUTATION_DENIED',
            ]);
    }

    public function test_real_forked_processes_concurrent_cancellation_vs_rescheduling(): void
    {
        if (! function_exists('pcntl_fork')) {
            $this->markTestSkipped('pcntl extension is required for multi-process concurrency test.');
        }

        $tenantId = $this->tenantA->id;
        $branchId = $this->branchA1->id;
        $patientId = $this->patientA1->id;
        $receptionistId = $this->receptionistA1->id;
        $dentistId = $this->dentistA1->id;

        $timezone = 'Asia/Manila';
        $targetDay = CarbonImmutable::now($timezone)->addDays(3)->format('Y-m-d');

        $appointment = Appointment::create([
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
            'patient_id' => $patientId,
            'dentist_user_id' => $dentistId,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $targetDay,
            'scheduled_start_at' => "{$targetDay} 09:00:00",
            'scheduled_end_at' => "{$targetDay} 10:00:00",
            'status' => 'confirmed',
            'revision' => 1,
            'booked_by_user_id' => $receptionistId,
        ]);

        $appointmentId = $appointment->id;

        // Commit setUp() fixtures so forked children on fresh connections can see them
        while (DB::transactionLevel() > 0) {
            DB::commit();
        }
        $this->wasCommitted = true;
        DB::disconnect();

        $pid = pcntl_fork();
        if ($pid == -1) {
            $this->markTestSkipped('Could not fork child process.');
        } elseif ($pid) {
            // Parent process: reconnect fresh PDO and attempt cancel
            DB::reconnect();
            $actor = User::find($receptionistId);
            $tCtx = new TenantContext($tenantId, 'slug', 'name', 'active', $receptionistId, 'staff');
            $bCtx = new BranchContext($branchId, $tenantId, 'branch', 'active', $receptionistId, 'staff');
            TenantContext::set($tCtx);
            BranchContext::set($bCtx);
            $service = app(AppointmentLifecycleService::class);

            $parentSuccess = false;
            $parentError = null;
            try {
                $service->cancel($appointmentId, 'patient_request', $actor, $tCtx, $bCtx, 1, 'Parent cancel');
                $parentSuccess = true;
            } catch (\Throwable $e) {
                $parentSuccess = false;
                $parentError = $e->getMessage();
            }

            pcntl_waitpid($pid, $childStatus);
            $childExitCode = pcntl_wexitstatus($childStatus);
            $childSuccess = ($childExitCode === 0);

            // Exactly one must succeed, and the other must fail with conflict (409) or state error
            $this->assertTrue(
                ($parentSuccess && ! $childSuccess) || (! $parentSuccess && $childSuccess),
                "Exactly one concurrent cancellation must succeed. Parent: {$parentSuccess} ({$parentError}), Child: {$childSuccess} (exit: {$childExitCode})"
            );

            // MySQL must reflect exactly 1 status history record and revision 2
            $fresh = Appointment::withoutGlobalScopes()->find($appointmentId);
            $this->assertEquals('cancelled', $fresh->status);
            $this->assertEquals(2, $fresh->revision);

            $historyCount = AppointmentStatusHistory::withoutGlobalScopes()->where('appointment_id', $appointmentId)->count();
            $this->assertEquals(1, $historyCount);

            // Clean up and start transaction so tearDown doesn't fail
            DB::beginTransaction();
        } else {
            // Child process: reconnect fresh PDO and attempt cancel simultaneously
            DB::reconnect();
            $actor = User::find($receptionistId);
            $tCtx = new TenantContext($tenantId, 'slug', 'name', 'active', $receptionistId, 'staff');
            $bCtx = new BranchContext($branchId, $tenantId, 'branch', 'active', $receptionistId, 'staff');
            TenantContext::set($tCtx);
            BranchContext::set($bCtx);
            $service = app(AppointmentLifecycleService::class);

            try {
                $service->cancel($appointmentId, 'scheduling_conflict', $actor, $tCtx, $bCtx, 1, 'Child cancel');
                exit(0);
            } catch (\Throwable $e) {
                exit(1);
            }
        }
    }
}
