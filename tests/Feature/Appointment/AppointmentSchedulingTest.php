<?php

namespace Tests\Feature\Appointment;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Actions\CreateAppointmentAction;
use App\Domains\Appointment\Services\DentistAvailabilityService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Appointment;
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
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\Log;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class AppointmentSchedulingTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenantA;

    private Tenant $tenantB;

    private Branch $branchA1;

    private Branch $branchA2;

    private Branch $branchB;

    private User $receptionistA1;

    private User $dentistA1;

    private DentistProfile $dentistProfileA1;

    private User $dentistUnverified;

    private DentistProfile $dentistProfileUnverified;

    private User $orgAdminA;

    private User $patientUserA;

    private User $receptionistB;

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
            'max_appointments_per_hour' => 1,
        ]);

        $this->branchA2 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'BGC Satellite Branch',
            'slug' => 'bgc-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'max_appointments_per_hour' => 1,
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Cebu IT Park Branch',
            'slug' => 'ceb-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'max_appointments_per_hour' => 1,
        ]);

        // 3. Org Owner & Clinic Admin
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

        // 4. Receptionist A1 (Staff at Tenant A, Branch A1)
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

        // 5. Verified Dentist A1 (Assigned to Branch A1)
        $this->dentistA1 = User::create([
            'first_name' => 'Dentist',
            'last_name' => 'Cruz',
            'email' => 'dentist.cruz.'.uniqid().'@dentra.local',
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
            'license_number' => 'PRC-DENT-008472',
            'specialization' => 'General Dentistry & Orthodontics',
            'can_prescribe' => true,
            'can_supervise' => true,
        ]);
        $this->dentistProfileA1->verify($this->orgAdminA);

        // Dentist Schedule (Mon-Sat 09:00-17:00, lunch 12:00-13:00, Sun off)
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

        // 6. Unverified Dentist
        $this->dentistUnverified = User::create([
            'first_name' => 'Dr. Unverified',
            'last_name' => 'Lim',
            'email' => 'dr.lim.'.uniqid().'@dentra.local',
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
            'license_number' => 'PRC-DENT-PENDING',
            'specialization' => 'Periodontics',
        ]);

        // 7. Patient User
        $this->patientUserA = User::create([
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
            'email' => 'juan.'.uniqid().'@example.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'patient',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->patientUserA->id,
            'role' => 'patient',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        // 8. Staff B in Tenant B
        $this->receptionistB = User::create([
            'first_name' => 'Carlos',
            'last_name' => 'Tan',
            'email' => 'carlos.'.uniqid().'@cebu.local',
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

        // 9. Synthetic Patient in Tenant A, Branch A1
        $this->patientA1 = $this->createPatientRecord($this->tenantA, $this->branchA1, [
            'first_name' => 'Mateo',
            'last_name' => 'Santos',
        ]);

        // Synthetic Patient in Tenant B
        $this->patientB1 = $this->createPatientRecord($this->tenantB, $this->branchB, [
            'first_name' => 'Emilio',
            'last_name' => 'Aguinaldo',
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

    /**
     * Resolve a deterministic future working day (Monday - Friday) to ensure reliable test execution.
     */
    private function getFutureWorkingDay(): string
    {
        $date = Carbon::now('Asia/Manila')->addDays(3);
        while ($date->isSunday()) {
            $date->addDay();
        }

        return $date->format('Y-m-d');
    }

    public function test_unauthenticated_request_to_book_appointment_is_rejected(): void
    {
        $response = $this->postJson('/app/appointments', [
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'appointment_day' => $this->getFutureWorkingDay(),
            'selected_slot' => '09:00:00',
        ]);

        $response->assertStatus(401);
    }

    public function test_authorized_receptionist_can_book_fixed_hour_appointment(): void
    {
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
                'notes' => 'Routine dental checkup and cleaning.',
            ]);

        $response->assertStatus(201);
        $response->assertJson([
            'success' => true,
            'message' => 'Appointment created successfully.',
            'appointment' => [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA1->id,
                'appointment_day' => $day,
                'scheduled_start_at' => "{$day} 09:00:00",
                'scheduled_end_at' => "{$day} 10:00:00",
                'status' => 'confirmed',
            ],
        ]);

        $this->assertDatabaseHas('appointments', [
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 09:00:00",
            'scheduled_end_at' => "{$day} 10:00:00",
            'status' => 'confirmed',
            'booked_by_user_id' => $this->receptionistA1->id,
            'notes' => 'Routine dental checkup and cleaning.',
        ]);
    }

    public function test_verified_dentist_can_book_appointment_in_own_branch(): void
    {
        $day = $this->getFutureWorkingDay();

        $response = $this->actingAs($this->dentistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA1->id,
                'appointment_day' => $day,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slot' => '10:00:00',
            ]);

        $response->assertStatus(201);
        $response->assertJson(['success' => true]);
    }

    public function test_clinic_admin_can_book_appointment(): void
    {
        $day = $this->getFutureWorkingDay();

        $response = $this->actingAs($this->orgAdminA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA1->id,
                'appointment_day' => $day,
                'selected_slot' => '11:00:00',
            ]);

        $response->assertStatus(201);
    }

    public function test_patient_user_cannot_access_staff_appointment_booking(): void
    {
        $day = $this->getFutureWorkingDay();

        $response = $this->actingAs($this->patientUserA)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA1->id,
                'appointment_day' => $day,
                'selected_slot' => '09:00:00',
            ]);

        $response->assertStatus(403);
    }

    public function test_cross_tenant_booking_fails_with_404_preventing_existence_leak(): void
    {
        $day = $this->getFutureWorkingDay();

        // Staff from Tenant A attempts to book Patient B1 belonging to Tenant B
        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientB1->id, // Belongs to Tenant B
                'dentist_user_id' => $this->dentistA1->id,
                'appointment_day' => $day,
                'selected_slot' => '09:00:00',
            ]);

        $response->assertStatus(404);
        $response->assertJson(['error' => 'PATIENT_NOT_FOUND']);
    }

    public function test_cross_branch_booking_fails_with_403_for_branch_restricted_staff(): void
    {
        $day = $this->getFutureWorkingDay();

        // Staff A1 is assigned exclusively to Branch A1, attempts to book in Branch A2
        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA2->id) // Unassigned branch
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA1->id,
                'appointment_day' => $day,
                'selected_slot' => '09:00:00',
            ]);

        $response->assertStatus(403);
    }

    public function test_unverified_dentist_booking_is_rejected(): void
    {
        $day = $this->getFutureWorkingDay();

        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistUnverified->id,
                'appointment_day' => $day,
                'selected_slot' => '09:00:00',
            ]);

        $response->assertStatus(422);
        $response->assertJson(['error' => 'DENTIST_NOT_VERIFIED']);
    }

    public function test_suspended_dentist_booking_is_rejected(): void
    {
        $day = $this->getFutureWorkingDay();
        $this->dentistProfileA1->suspend($this->orgAdminA);

        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA1->id,
                'appointment_day' => $day,
                'selected_slot' => '09:00:00',
            ]);

        $response->assertStatus(422);
        $response->assertJson(['error' => 'DENTIST_NOT_VERIFIED']);
    }

    public function test_dentist_unassigned_to_branch_booking_is_rejected(): void
    {
        $day = $this->getFutureWorkingDay();

        // Create verified dentist assigned exclusively to Branch A2
        $dentistA2 = User::create([
            'first_name' => 'Dr. BGC',
            'last_name' => 'Specialist',
            'email' => 'dr.bgc.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $dentistA2->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA2->id,
            'user_id' => $dentistA2->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $profileA2 = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $dentistA2->id,
            'license_number' => 'PRC-BGC-1029',
            'specialization' => 'Endodontics',
        ]);
        $profileA2->verify($this->orgAdminA);

        // Attempt to book this dentist in Branch A1
        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $dentistA2->id,
                'appointment_day' => $day,
                'selected_slot' => '09:00:00',
            ]);

        $response->assertStatus(422);
        $response->assertJson(['error' => 'DENTIST_NOT_ASSIGNED_TO_BRANCH']);
    }

    public function test_past_date_booking_is_rejected_with_422(): void
    {
        $yesterday = Carbon::now('Asia/Manila')->subDay()->format('Y-m-d');

        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA1->id,
                'appointment_day' => $yesterday,
                'selected_slot' => '09:00:00',
            ]);

        $response->assertStatus(422);
        $response->assertJson(['error' => 'PAST_DATE_NOT_ALLOWED']);
    }

    public function test_expired_subscription_blocks_booking_with_403(): void
    {
        $day = $this->getFutureWorkingDay();

        MockSubscriptionProvider::setMockOverride(
            (int) $this->tenantA->id,
            new TenantEffectiveAccess(
                state: SubscriptionState::EXPIRED,
                planCode: 'trial',
                entitlements: []
            )
        );

        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA1->id,
                'appointment_day' => $day,
                'selected_slot' => '09:00:00',
            ]);

        $response->assertStatus(403);
    }

    public function test_duplicate_patient_day_booking_returns_409(): void
    {
        $day = $this->getFutureWorkingDay();

        // 1. Create first appointment for Patient A1 on $day at 09:00
        Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 09:00:00",
            'scheduled_end_at' => "{$day} 10:00:00",
            'status' => 'confirmed',
            'booked_by_user_id' => $this->receptionistA1->id,
        ]);

        // 2. Attempt to create another appointment for the SAME patient on the SAME day at 14:00
        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $this->dentistA1->id,
                'appointment_day' => $day,
                'selected_slot' => '14:00:00',
            ]);

        $response->assertStatus(409);
        $response->assertJson(['error' => 'duplicate_appointment']);
    }

    public function test_interval_overlap_conflict_returns_409(): void
    {
        $day = $this->getFutureWorkingDay();

        // 1. Existing appointment for Dentist A1 from 09:00 to 10:00
        Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 09:00:00",
            'scheduled_end_at' => "{$day} 10:00:00",
            'status' => 'confirmed',
            'booked_by_user_id' => $this->receptionistA1->id,
        ]);

        // 2. Second patient attempts to book the same dentist at 09:00
        $patient2 = $this->createPatientRecord($this->tenantA, $this->branchA1, [
            'first_name' => 'Clara',
            'last_name' => 'Ocampo',
        ]);

        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $patient2->id,
                'dentist_user_id' => $this->dentistA1->id,
                'appointment_day' => $day,
                'selected_slot' => '09:00:00',
            ]);

        $response->assertStatus(409);
        $response->assertJson(['error' => 'overlapping_appointment']);
    }

    public function test_adjacent_non_overlapping_slots_for_same_dentist_succeed(): void
    {
        $day = $this->getFutureWorkingDay();

        // 1. Existing appointment for Dentist A1 at 09:00-10:00
        Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 09:00:00",
            'scheduled_end_at' => "{$day} 10:00:00",
            'status' => 'confirmed',
            'booked_by_user_id' => $this->receptionistA1->id,
        ]);

        // 2. Second patient books adjacent slot 10:00-11:00
        $patient2 = $this->createPatientRecord($this->tenantA, $this->branchA1, [
            'first_name' => 'Rosa',
            'last_name' => 'Luna',
        ]);

        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $patient2->id,
                'dentist_user_id' => $this->dentistA1->id,
                'appointment_day' => $day,
                'selected_slot' => '10:00:00',
            ]);

        $response->assertStatus(201);
        $this->assertDatabaseHas('appointments', [
            'patient_id' => $patient2->id,
            'scheduled_start_at' => "{$day} 10:00:00",
            'scheduled_end_at' => "{$day} 11:00:00",
        ]);
    }

    public function test_dentist_availability_service_returns_slots_and_excludes_lunch_break(): void
    {
        $tenantCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->receptionistA1->id, 'staff');
        TenantContext::set($tenantCtx);

        $day = $this->getFutureWorkingDay();
        $service = app(DentistAvailabilityService::class);

        // Create an existing booking at 09:00
        Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 09:00:00",
            'scheduled_end_at' => "{$day} 10:00:00",
            'status' => 'confirmed',
        ]);

        $result = $service->getAvailableSlots($this->tenantA->id, $this->branchA1->id, $this->dentistA1->id, $day);

        $this->assertTrue($result['is_working_day']);
        $this->assertNotEmpty($result['slots']);

        $slotTimes = array_column($result['slots'], 'time');

        // Lunch break (12:00:00) must NOT be present in available slots
        $this->assertNotContains('12:00:00', $slotTimes, 'Lunch break 12:00-13:00 must be excluded from bookable slots.');

        // 09:00:00 must be marked available => false
        $slot09 = collect($result['slots'])->firstWhere('time', '09:00:00');
        $this->assertNotNull($slot09);
        $this->assertFalse($slot09['available']);
        $this->assertSame('booked', $slot09['conflict_reason']);

        // 10:00:00 must be available => true
        $slot10 = collect($result['slots'])->firstWhere('time', '10:00:00');
        $this->assertNotNull($slot10);
        $this->assertTrue($slot10['available']);
    }

    public function test_dentist_availability_service_identifies_off_duty_days(): void
    {
        // Find next Sunday (off-duty)
        $nextSunday = Carbon::now('Asia/Manila')->next(Carbon::SUNDAY)->format('Y-m-d');
        $service = app(DentistAvailabilityService::class);

        $result = $service->getAvailableSlots($this->tenantA->id, $this->branchA1->id, $this->dentistA1->id, $nextSunday);

        $this->assertFalse($result['is_working_day']);
        $this->assertSame('branch_closed', $result['reason']);
        $this->assertEmpty($result['slots']);
    }

    public function test_calendar_index_view_renders_props(): void
    {
        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->get('/app/calendar');

        $response->assertStatus(200);
        $response->assertInertia(fn ($page) => $page
            ->component('Appointments/Calendar')
            ->has('dentists')
            ->has('patients')
            ->has('appointments')
            ->where('canCreate', true)
            ->where('isReadOnly', false)
        );
    }

    public function test_calendar_slots_endpoint_returns_json_availability(): void
    {
        $day = $this->getFutureWorkingDay();

        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson("/app/calendar/slots?dentist_user_id={$this->dentistA1->id}&appointment_day={$day}");

        $response->assertStatus(200);
        $response->assertJson([
            'success' => true,
            'data' => [
                'appointment_day' => $day,
                'dentist_user_id' => $this->dentistA1->id,
                'is_working_day' => true,
            ],
        ]);
    }

    public function test_calendar_events_endpoint_returns_json_feed(): void
    {
        $day = $this->getFutureWorkingDay();

        // Create an appointment for that day
        Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 10:00:00",
            'scheduled_end_at' => "{$day} 11:00:00",
            'status' => 'confirmed',
            'booked_by_user_id' => $this->receptionistA1->id,
        ]);

        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson("/app/calendar/events?start={$day}&end={$day}&dentist_id={$this->dentistA1->id}");

        $response->assertStatus(200);
        $this->assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'));
        $this->assertStringContainsString('private', (string) $response->headers->get('Cache-Control'));
        $json = $response->json();
        $this->assertIsArray($json);
        $this->assertNotEmpty($json);
        $this->assertSame("{$day}T10:00:00", $json[0]['start']);
        $this->assertSame("{$day}T11:00:00", $json[0]['end']);
        $this->assertSame('confirmed', $json[0]['extendedProps']['status']);
    }

    public function test_concurrent_multi_worker_double_booking_prevention(): void
    {
        $day = $this->getFutureWorkingDay();

        $patient2 = $this->createPatientRecord($this->tenantA, $this->branchA1, [
            'first_name' => 'Teresa',
            'last_name' => 'Magbanua',
        ]);

        $action = app(CreateAppointmentAction::class);

        $tenantCtx = new TenantContext(
            $this->tenantA->id,
            $this->tenantA->slug,
            $this->tenantA->name,
            'active',
            $this->receptionistA1->id,
            'staff'
        );

        $branchCtx = new BranchContext(
            $this->branchA1->id,
            $this->tenantA->id,
            $this->branchA1->name,
            'active',
            $this->receptionistA1->id,
            'staff'
        );

        $data1 = [
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '14:00:00',
        ];

        $data2 = [
            'patient_id' => $patient2->id,
            'dentist_user_id' => $this->dentistA1->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '14:00:00',
        ];

        // Worker 1 books successfully
        $appt1 = $action->execute($data1, $this->receptionistA1, $tenantCtx, $branchCtx);
        $this->assertInstanceOf(Appointment::class, $appt1);

        // Worker 2 attempts overlapping slot under lock -> must be caught and rejected with 409
        try {
            $action->execute($data2, $this->receptionistA1, $tenantCtx, $branchCtx);
            $this->fail('Worker 2 booking should have failed with 409 overlapping_appointment');
        } catch (HttpResponseException $e) {
            $res = $e->getResponse();
            $this->assertSame(409, $res->getStatusCode());
            $json = json_decode($res->getContent(), true);
            $this->assertSame('overlapping_appointment', $json['error'] ?? null);
        }

        // Verify only 1 appointment exists for that time slot
        $count = Appointment::where('dentist_user_id', $this->dentistA1->id)
            ->where('scheduled_start_at', "{$day} 14:00:00")
            ->count();
        $this->assertSame(1, $count);
    }

    public function test_security_audit_event_scrubs_all_phi_plaintext(): void
    {
        $day = $this->getFutureWorkingDay();

        $action = app(CreateAppointmentAction::class);
        $tenantCtx = new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->receptionistA1->id, 'staff');
        $branchCtx = new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->receptionistA1->id, 'staff');

        $data = [
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'appointment_day' => $day,
            'scheduling_type' => 'fixed_one_hour',
            'selected_slot' => '15:00:00',
            'notes' => 'Sensitive patient clinical intake note: severe toothache and bleeding.',
        ];

        // Intercept log messages to verify PHI minimization across info audits and non-fatal warnings
        $loggedAudit = null;
        $loggedWarnings = [];
        Log::shouldReceive('info')
            ->atLeast()->once()
            ->withArgs(function ($message) use (&$loggedAudit) {
                if (str_contains($message, '[SECURITY_AUDIT]') && str_contains($message, 'appointment.created')) {
                    $loggedAudit = $message;
                }

                return true;
            });
        Log::shouldReceive('warning')
            ->zeroOrMoreTimes()
            ->withArgs(function ($message) use (&$loggedWarnings) {
                $loggedWarnings[] = (string) $message;

                return true;
            });

        $appt = $action->execute($data, $this->receptionistA1, $tenantCtx, $branchCtx);
        $this->assertInstanceOf(Appointment::class, $appt);
        $this->assertNotNull($loggedAudit, 'Security audit event must be emitted.');

        foreach ($loggedWarnings as $warningMessage) {
            $this->assertStringNotContainsString('Mateo', $warningMessage);
            $this->assertStringNotContainsString('Santos', $warningMessage);
            $this->assertStringNotContainsString('toothache', $warningMessage);
            $this->assertStringNotContainsString('bleeding', $warningMessage);
        }

        // Verify that logged audit JSON contains NO patient name, NO notes, NO email, NO phone
        $this->assertStringNotContainsString('Mateo', $loggedAudit);
        $this->assertStringNotContainsString('Santos', $loggedAudit);
        $this->assertStringNotContainsString('toothache', $loggedAudit);
        $this->assertStringNotContainsString('bleeding', $loggedAudit);

        // Verify required metadata fields exist
        $this->assertStringContainsString('"action":"appointment.created"', $loggedAudit);
        $this->assertStringContainsString('"resource_type":"appointment"', $loggedAudit);
        $this->assertStringContainsString('"resource_id":'.$appt->id, $loggedAudit);
    }

    public function test_authorized_receptionist_can_reschedule_appointment_to_new_slot(): void
    {
        $day = $this->getFutureWorkingDay();

        $appt = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 09:00:00",
            'scheduled_end_at' => "{$day} 10:00:00",
            'status' => 'confirmed',
            'booked_by_user_id' => $this->receptionistA1->id,
            'notes' => 'Original note',
        ]);

        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->patchJson("/app/appointments/{$appt->id}/reschedule", [
                'appointment_day' => $day,
                'expected_revision' => 1,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slot' => '14:00:00',
                'notes' => 'Rescheduled to afternoon slot',
            ]);

        $response->assertStatus(200);
        $response->assertJson([
            'success' => true,
            'message' => 'Appointment rescheduled successfully.',
            'appointment' => [
                'id' => $appt->id,
                'appointment_day' => $day,
                'scheduled_start_at' => "{$day} 14:00:00",
                'scheduled_end_at' => "{$day} 15:00:00",
                'notes' => 'Rescheduled to afternoon slot',
            ],
        ]);
    }

    public function test_reschedule_to_occupied_slot_returns_409_conflict(): void
    {
        $day = $this->getFutureWorkingDay();

        $patient2 = $this->createPatientRecord($this->tenantA, $this->branchA1, [
            'first_name' => 'Clara',
            'last_name' => 'Ocampo',
        ]);

        // Occupied slot at 10:00
        Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $patient2->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 10:00:00",
            'scheduled_end_at' => "{$day} 11:00:00",
            'status' => 'confirmed',
        ]);

        // Appointment at 09:00 attempting to move into 10:00
        $appt = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 09:00:00",
            'scheduled_end_at' => "{$day} 10:00:00",
            'status' => 'confirmed',
        ]);

        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->patchJson("/app/appointments/{$appt->id}/reschedule", [
                'appointment_day' => $day,
                'expected_revision' => 1,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slot' => '10:00:00',
            ]);

        $response->assertStatus(409);
        $response->assertJson(['error' => 'overlapping_appointment']);
    }

    public function test_doctor_cannot_book_appointment_for_another_dentist(): void
    {
        $day = Carbon::now()->addDays(3)->format('Y-m-d');
        if (Carbon::parse($day)->isSunday()) {
            $day = Carbon::parse($day)->addDay()->format('Y-m-d');
        }

        // Create a second dentist in Branch A1
        $dentistB = User::factory()->create(['role' => 'doctor', 'status' => 'active']);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $dentistB->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $dentistB->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $dentistB->id,
            'verification_status' => 'verified',
            'specialization' => 'Orthodontics',
            'license_number' => 'PRC-TEST-002',
        ]);

        // Dentist A attempts to book an appointment for Dentist B (prohibited per Manual p. 28)
        $response = $this->actingAs($this->dentistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/appointments', [
                'patient_id' => $this->patientA1->id,
                'dentist_user_id' => $dentistB->id,
                'appointment_day' => $day,
                'scheduling_type' => 'fixed_one_hour',
                'selected_slot' => '10:00:00',
            ]);

        $response->assertStatus(403);
        $response->assertJson(['error' => 'DOCTOR_BOOKING_ROLE_LOCKED']);
    }
}
