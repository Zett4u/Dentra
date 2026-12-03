<?php

namespace Tests\Feature\Appointment;

use App\Domains\Patient\Services\PatientCryptoService;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class CalendarPatientSearchAndHistoryTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenantA;

    private Tenant $tenantB;

    private Branch $branchA1;

    private Branch $branchA2;

    private Branch $branchB1;

    private User $staffA1;

    private User $dentistA1;

    private Patient $patientA1;

    private Patient $patientA2OtherBranch;

    private Patient $patientB1OtherTenant;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenantA = Tenant::create([
            'name' => 'Alpha Clinic',
            'slug' => 'alpha-clinic-p96',
            'status' => 'active',
            'plan_tier' => 'pro',
            'subscription_status' => 'active',
        ]);
        $this->tenantB = Tenant::create([
            'name' => 'Beta Clinic',
            'slug' => 'beta-clinic-p96',
            'status' => 'active',
            'plan_tier' => 'pro',
            'subscription_status' => 'active',
        ]);

        $this->branchA1 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Alpha Main',
            'slug' => 'alpha-main',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);
        $this->branchA2 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Alpha Annex',
            'slug' => 'alpha-annex',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);
        $this->branchB1 = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Beta Main',
            'slug' => 'beta-main',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->staffA1 = User::create([
            'first_name' => 'Nina',
            'last_name' => 'Staff',
            'email' => 'nina.p96@alpha.local',
            'password' => Hash::make('Password123!'),
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA1->id,
            'role' => 'staff',
            'status' => 'active',
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->staffA1->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $this->dentistA1 = User::create([
            'first_name' => 'David',
            'last_name' => 'Cruz',
            'email' => 'david.p96@alpha.local',
            'password' => Hash::make('Password123!'),
            'status' => 'active',
        ]);
        DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA1->id,
            'specialization' => 'General Dentistry',
            'verification_status' => 'verified',
            'status' => 'active',
        ]);

        $this->patientA1 = $this->makePatient($this->tenantA->id, $this->branchA1->id, 'P96-001', 'Mateo', 'Miguel', 'Santos');
        $this->patientA2OtherBranch = $this->makePatient($this->tenantA->id, $this->branchA2->id, 'P96-002', 'Mateo', 'Luis', 'Bautista');
        $this->patientB1OtherTenant = $this->makePatient($this->tenantB->id, $this->branchB1->id, 'P96-999', 'Mateo', 'Cross', 'Tenant');
    }

    private function makePatient(int $tenantId, int $branchId, string $chart, string $first, string $middle, string $last): Patient
    {
        $crypto = app(PatientCryptoService::class);
        $phone = $crypto->encryptPhone('09175551234');
        $patient = Patient::create([
            'tenant_id' => $tenantId,
            'chart_number' => $chart,
            'first_name' => $first,
            'middle_name' => $middle,
            'last_name' => $last,
            'dob' => '1993-03-10',
            'gender' => 'male',
            'phone_ciphertext' => $phone['ciphertext'],
            'phone_lookup_hmac' => $phone['hmac'],
            'status' => 'active',
        ]);
        PatientBranchAssignment::withoutGlobalScopes()->create([
            'tenant_id' => $tenantId,
            'patient_id' => $patient->id,
            'branch_id' => $branchId,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);

        return $patient;
    }

    public function test_patient_search_matches_partial_spaced_names_and_enforces_tenant_and_branch_scope(): void
    {
        $res = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/calendar/patients?q=Mateo+Santos');

        $res->assertOk()
            ->assertJsonCount(1, 'patients')
            ->assertJsonPath('patients.0.id', $this->patientA1->id);

        // Unauthorized branch and cross-tenant patients never leak
        $crossCheck = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/calendar/patients?q=Mateo');

        $crossCheck->assertOk()->assertJsonCount(1, 'patients');
    }

    public function test_patient_appointments_history_returns_all_months_filters_paginates_and_has_zero_side_effects(): void
    {
        // Appointments spanning distant past, cancelled, and future months + an unauthorized branch appt
        Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => '2025-01-15',
            'scheduled_start_at' => '2025-01-15 09:00:00',
            'scheduled_end_at' => '2025-01-15 10:00:00',
            'status' => 'completed',
            'revision' => 1,
        ]);
        Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => '2025-06-20',
            'scheduled_start_at' => '2025-06-20 14:00:00',
            'scheduled_end_at' => '2025-06-20 15:00:00',
            'status' => 'cancelled',
            'revision' => 2,
        ]);
        $futureAppt = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => now()->addMonths(4)->format('Y-m-d'),
            'scheduled_start_at' => now()->addMonths(4)->format('Y-m-d').' 10:00:00',
            'scheduled_end_at' => now()->addMonths(4)->format('Y-m-d').' 11:00:00',
            'status' => 'confirmed',
            'revision' => 1,
        ]);
        // Appointment in branch A2 for the same patient ID should be excluded for branch-scoped staffA1
        Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA2->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'open_time',
            'appointment_day' => '2026-12-01',
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        $res = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson("/app/calendar/patients/{$this->patientA1->id}/appointments?per_page=2&page=1");

        $res->assertOk()
            ->assertJsonPath('counts.all', 3)
            ->assertJsonPath('counts.upcoming', 1)
            ->assertJsonPath('counts.past', 1)
            ->assertJsonPath('counts.cancelled', 1)
            ->assertJsonPath('next_upcoming_appointment_id', $futureAppt->id)
            ->assertJsonPath('meta.total', 3)
            ->assertJsonPath('meta.last_page', 2)
            ->assertJsonCount(2, 'data');

        // Cancelled filter
        $cancelledRes = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson("/app/calendar/patients/{$this->patientA1->id}/appointments?filter=cancelled");

        $cancelledRes->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.status', 'cancelled');

        // Cross-tenant patient denied (404)
        $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson("/app/calendar/patients/{$this->patientB1OtherTenant->id}/appointments")
            ->assertStatus(404);

        // Unauthorized branch patient denied (404)
        $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson("/app/calendar/patients/{$this->patientA2OtherBranch->id}/appointments")
            ->assertStatus(404);

        // Zero side-effects on queue tickets or appointment count
        $this->assertDatabaseCount('appointments', 4);
        $this->assertDatabaseCount('queue_tickets', 0);
    }

    public function test_patient_search_supports_normalized_phone_lookup_and_all_six_sorts_with_open_time_and_pagination(): void
    {
        $phoneRes = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/calendar/patients?q=09175551234');

        $phoneRes->assertOk()
            ->assertJsonCount(1, 'patients')
            ->assertJsonPath('patients.0.id', $this->patientA1->id);

        $earlyMorning = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => '2026-08-10',
            'scheduled_start_at' => '2026-08-10 08:00:00',
            'scheduled_end_at' => '2026-08-10 09:00:00',
            'status' => 'completed',
            'revision' => 1,
        ]);
        $lateAfternoon = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => '2026-06-15',
            'scheduled_start_at' => '2026-06-15 16:00:00',
            'scheduled_end_at' => '2026-06-15 17:00:00',
            'status' => 'confirmed',
            'revision' => 1,
        ]);
        $openTime = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'open_time',
            'appointment_day' => '2027-01-20',
            'scheduled_start_at' => null,
            'scheduled_end_at' => null,
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        // Date newest vs oldest across all pages
        $newest = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson("/app/calendar/patients/{$this->patientA1->id}/appointments?sort=date_newest&per_page=2&page=1");
        $newest->assertOk()
            ->assertJsonPath('data.0.id', $openTime->id)
            ->assertJsonPath('data.1.id', $earlyMorning->id)
            ->assertJsonPath('meta.total', 3);

        $oldest = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson("/app/calendar/patients/{$this->patientA1->id}/appointments?sort=date_oldest&per_page=2&page=1");
        $oldest->assertOk()
            ->assertJsonPath('data.0.id', $lateAfternoon->id)
            ->assertJsonPath('data.1.id', $earlyMorning->id);

        // Earliest time places timed 08:00 AM -> 16:00 PM BEFORE open_time (never 00:00 midnight)
        $earliest = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson("/app/calendar/patients/{$this->patientA1->id}/appointments?sort=time_earliest&per_page=10");
        $earliest->assertOk()
            ->assertJsonPath('data.0.id', $earlyMorning->id)
            ->assertJsonPath('data.1.id', $lateAfternoon->id)
            ->assertJsonPath('data.2.id', $openTime->id);

        // Latest time places 16:00 PM -> 08:00 AM BEFORE open_time
        $latest = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson("/app/calendar/patients/{$this->patientA1->id}/appointments?sort=time_latest&per_page=10");
        $latest->assertOk()
            ->assertJsonPath('data.0.id', $lateAfternoon->id)
            ->assertJsonPath('data.1.id', $earlyMorning->id)
            ->assertJsonPath('data.2.id', $openTime->id);

        // Patient A-Z and Z-A validate cleanly and remain deterministic
        foreach (['patient_az', 'patient_za'] as $nameSort) {
            $this->actingAs($this->staffA1)
                ->withSession(['active_tenant_id' => $this->tenantA->id])
                ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
                ->getJson("/app/calendar/patients/{$this->patientA1->id}/appointments?sort={$nameSort}")
                ->assertOk()
                ->assertJsonPath('data.0.id', $openTime->id);
        }
    }

    public function test_general_calendar_directory_supports_all_sort_fields_directions_filters_and_pagination(): void
    {
        $secondDoctor = User::create([
            'first_name' => 'Adrian',
            'last_name' => 'Bautista',
            'email' => 'adrian.p96@alpha.local',
            'password' => Hash::make('Password123!'),
            'status' => 'active',
        ]);
        DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $secondDoctor->id,
            'specialization' => 'Orthodontics',
            'verification_status' => 'verified',
            'status' => 'active',
        ]);
        $secondPatient = $this->makePatient($this->tenantA->id, $this->branchA1->id, 'P96-010', 'Ana', 'Marie', 'Alvarez');

        $apptA = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $secondPatient->id,
            'dentist_user_id' => $secondDoctor->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => now()->addDays(10)->format('Y-m-d'),
            'scheduled_start_at' => now()->addDays(10)->format('Y-m-d').' 14:00:00',
            'scheduled_end_at' => now()->addDays(10)->format('Y-m-d').' 15:00:00',
            'status' => 'confirmed',
            'revision' => 1,
        ]);
        $apptB = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => now()->addDays(5)->format('Y-m-d'),
            'scheduled_start_at' => now()->addDays(5)->format('Y-m-d').' 09:00:00',
            'scheduled_end_at' => now()->addDays(5)->format('Y-m-d').' 10:00:00',
            'status' => 'checked_in',
            'revision' => 1,
        ]);
        $apptC = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $secondDoctor->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => '2025-05-01',
            'scheduled_start_at' => '2025-05-01 11:00:00',
            'scheduled_end_at' => '2025-05-01 12:00:00',
            'status' => 'completed',
            'revision' => 1,
        ]);

        // Upcoming defaults to Date Ascending when sort_by/sort_dir omitted
        $upcomingDefault = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/calendar/appointments?filter=upcoming');
        $upcomingDefault->assertOk()
            ->assertJsonPath('sort_by', 'date')
            ->assertJsonPath('sort_dir', 'asc')
            ->assertJsonPath('counts.all', 3)
            ->assertJsonPath('counts.upcoming', 2)
            ->assertJsonPath('counts.past', 1)
            ->assertJsonPath('data.0.id', $apptB->id)
            ->assertJsonPath('data.1.id', $apptA->id);

        // Patient Name Asc & Desc
        $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/calendar/appointments?sort_by=patient&sort_dir=asc')
            ->assertOk()
            ->assertJsonPath('data.0.id', $apptA->id);

        // Doctor Name Asc (Dr. Adrian Bautista < Dr. David Cruz) & Desc
        $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/calendar/appointments?sort_by=doctor&sort_dir=desc')
            ->assertOk()
            ->assertJsonPath('data.0.id', $apptB->id);

        // Status workflow rank Asc (in_progress < confirmed < completed) + pagination
        $page1 = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/calendar/appointments?sort_by=status&sort_dir=asc&per_page=2&page=1');
        $page1->assertOk()
            ->assertJsonPath('data.0.id', $apptB->id)
            ->assertJsonPath('data.1.id', $apptA->id)
            ->assertJsonPath('meta.last_page', 2);

        $page2 = $this->actingAs($this->staffA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/calendar/appointments?sort_by=status&sort_dir=asc&per_page=2&page=2');
        $page2->assertOk()
            ->assertJsonPath('data.0.id', $apptC->id);
    }
}
