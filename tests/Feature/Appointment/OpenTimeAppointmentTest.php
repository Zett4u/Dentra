<?php

namespace Tests\Feature\Appointment;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Services\DentistAvailabilityService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class OpenTimeAppointmentTest extends TestCase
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

    private User $dentistA1;

    private DentistProfile $dentistProfileA1;

    private User $dentistUnverified;

    private DentistProfile $dentistProfileUnverified;

    private Patient $patientA1;

    private Patient $patientB1;

    private PatientCryptoService $cryptoService;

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

        // 3. Org Admin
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

        // 4. Receptionist User (Staff)
        $this->receptionistA1 = User::create([
            'first_name' => 'Maria',
            'last_name' => 'Santos',
            'email' => 'maria.'.uniqid().'@dentra.local',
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
            'branch_id' => $this->branchA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'working_days' => ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
            'work_start' => '09:00:00',
            'work_end' => '17:00:00',
            'lunch_start' => '12:00:00',
            'lunch_end' => '13:00:00',
            'slot_duration_minutes' => 60,
        ]);

        // 6. Unverified Dentist
        $this->dentistUnverified = User::create([
            'first_name' => 'Pedro',
            'last_name' => 'Penduko',
            'email' => 'penduko.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistUnverified->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->dentistUnverified->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $this->dentistProfileUnverified = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistUnverified->id,
            'license_number' => 'PRC-9999999',
            'specialization' => 'General',
        ]);

        // 7. Patients
        $this->patientA1 = $this->createPatientRecord($this->tenantA, $this->branchA1, [
            'first_name' => 'Corazon',
            'last_name' => 'Cojuangco',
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

    private function getFutureDate(string $dayName = 'Wednesday'): string
    {
        return Carbon::now('Asia/Manila')->next($dayName)->format('Y-m-d');
    }

    public function test_authorized_receptionist_can_create_open_time_appointment(): void
    {
        $futureDay = $this->getFutureDate('Wednesday');

        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA1->id,
                'appointment_day' => $futureDay,
                'scheduling_type' => 'open_time',
                'notes' => 'Orthodontic follow-up, open time arrival',
            ]);

        $response->assertStatus(201)
            ->assertJson([
                'success' => true,
                'message' => 'Appointment created successfully.',
            ]);

        $this->assertDatabaseHas('appointments', [
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'open_time',
            'appointment_day' => $futureDay,
            'scheduled_start_at' => null,
            'scheduled_end_at' => null,
            'status' => 'confirmed',
        ]);

        // Outbox event logged for SSE synchronization
        $this->assertDatabaseHas('calendar_change_events', [
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'change_type' => 'appointment.created',
            'change_date' => $futureDay,
            'dentist_user_id' => $this->dentistA1->id,
        ]);
    }

    public function test_open_time_does_not_block_hourly_slot_availability(): void
    {
        $futureDay = $this->getFutureDate('Wednesday');

        // Pre-create patient2 while TenantContext is set from setUp()
        $patient2 = $this->createPatientRecord($this->tenantA, $this->branchA1, [
            'first_name' => 'Gregoria',
            'last_name' => 'De Jesus',
        ]);

        // Create an open-time appointment for patientA1
        $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA1->id,
                'appointment_day' => $futureDay,
                'scheduling_type' => 'open_time',
            ])
            ->assertStatus(201);

        // Query available slots via DentistAvailabilityService with explicit contexts
        TenantContext::set(new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->receptionistA1->id, 'staff'));
        BranchContext::set(new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->receptionistA1->id, 'staff'));

        $availService = app(DentistAvailabilityService::class);
        $availData = $availService->getAvailableSlots(
            (int) $this->tenantA->id,
            (int) $this->branchA1->id,
            (int) $this->dentistA1->id,
            $futureDay
        );
        $slots = $availData['slots'] ?? [];

        // Verify that 09:00:00 slot remains available!
        $slot9am = collect($slots)->firstWhere('time', '09:00:00');
        $this->assertNotNull($slot9am);
        $this->assertTrue($slot9am['available'], 'Slot 09:00:00 must remain available when only open-time visit exists');

        // Another patient can book 09:00:00 fixed slot without conflict
        $bookResponse = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $patient2->id,
                'dentist_user_id' => $this->dentistA1->id,
                'appointment_day' => $futureDay,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slot' => '09:00:00',
            ]);

        $bookResponse->assertStatus(201);
    }

    public function test_duplicate_open_time_for_same_patient_on_same_day_rejected_with_409(): void
    {
        $futureDay = $this->getFutureDate('Wednesday');

        // First booking succeeds
        $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA1->id,
                'appointment_day' => $futureDay,
                'scheduling_type' => 'open_time',
            ])
            ->assertStatus(201);

        // Second booking for same patient on same day must be rejected with 409
        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA1->id,
                'appointment_day' => $futureDay,
                'scheduling_type' => 'open_time',
            ]);

        $response->assertStatus(409)
            ->assertJson([
                'error' => 'duplicate_appointment',
            ]);
    }

    public function test_cross_tenant_open_time_booking_rejected_with_404(): void
    {
        $futureDay = $this->getFutureDate('Wednesday');

        // Try booking patient from Tenant B in Tenant A context
        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientB1->id,
                'dentist_user_id' => $this->dentistA1->id,
                'appointment_day' => $futureDay,
                'scheduling_type' => 'open_time',
            ]);

        $response->assertStatus(404)
            ->assertJson([
                'error' => 'PATIENT_NOT_FOUND',
            ]);
    }

    public function test_unverified_dentist_open_time_booking_rejected_with_422(): void
    {
        $futureDay = $this->getFutureDate('Wednesday');

        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistUnverified->id,
                'appointment_day' => $futureDay,
                'scheduling_type' => 'open_time',
            ]);

        $response->assertStatus(422)
            ->assertJson([
                'error' => 'DENTIST_NOT_VERIFIED',
            ]);
    }

    public function test_past_date_open_time_booking_rejected_with_422(): void
    {
        $pastDay = Carbon::now('Asia/Manila')->subDays(2)->format('Y-m-d');

        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA1->id,
                'appointment_day' => $pastDay,
                'scheduling_type' => 'open_time',
            ]);

        $response->assertStatus(422)
            ->assertJson([
                'error' => 'PAST_DATE_NOT_ALLOWED',
            ]);
    }

    public function test_expired_subscription_blocks_open_time_with_403(): void
    {
        MockSubscriptionProvider::setMockOverride(
            (int) $this->tenantA->id,
            new TenantEffectiveAccess(
                state: SubscriptionState::EXPIRED,
                planCode: 'trial',
                entitlements: []
            )
        );

        $futureDay = $this->getFutureDate('Wednesday');

        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA1->id,
                'appointment_day' => $futureDay,
                'scheduling_type' => 'open_time',
            ]);

        $response->assertStatus(403);
    }
}
