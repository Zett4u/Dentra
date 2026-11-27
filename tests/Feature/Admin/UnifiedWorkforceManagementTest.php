<?php

namespace Tests\Feature\Admin;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class UnifiedWorkforceManagementTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;
    private Branch $branch;
    private User $admin;
    private User $doctor;
    private User $receptionist;
    private DentistProfile $doctorProfile;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenant = Tenant::create([
            'name' => 'Dentra Manila Dental Clinic',
            'slug' => 'dentra-manila-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'reply_to_email' => 'contact@dentra.ph',
            'operations_mode' => 'team_based',
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'pro',
            'status' => 'active',
            'effective_from' => now()->subDays(10),
            'expires_at' => now()->addDays(20),
            'max_users' => 25,
            'max_branches' => 5,
        ]);

        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Makati Flagship Branch',
            'slug' => 'makati-flagship',
            'address' => 'Ayala Ave, Makati City',
            'phone' => '+63 2 8888 1234',
            'reply_to_email' => 'makati@dentra.ph',
            'timezone' => 'Asia/Manila',
            'is_active' => true,
        ]);

        // Admin (Org Owner)
        $this->admin = User::create([
            'first_name' => 'Victoria',
            'last_name' => 'Owner',
            'email' => 'owner.' . uniqid() . '@dentra.ph',
            'password' => bcrypt('password'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->admin->id,
            'role' => 'org_owner',
            'status' => 'active',
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->admin->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        // Doctor
        $this->doctor = User::create([
            'first_name' => 'Alexander',
            'last_name' => 'Cruz',
            'email' => 'cruz.' . uniqid() . '@dentra.ph',
            'password' => bcrypt('password'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctor->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->doctor->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $this->doctorProfile = DentistProfile::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctor->id,
            'specialization' => 'General Dentistry & Orthodontics',
            'license_number' => 'PRC-0044556',
            'ptr_number' => 'PTR-2026-7788',
            'is_verified' => false,
            'verification_status' => 'pending',
            'appointment_duration_minutes' => 30,
            'appointment_buffer_minutes' => 10,
            'max_patients_per_day' => 16,
        ]);

        // Receptionist
        $this->receptionist = User::create([
            'first_name' => 'Maria',
            'last_name' => 'Receptionist',
            'email' => 'maria.' . uniqid() . '@dentra.ph',
            'password' => bcrypt('password'),
            'role' => 'staff',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->receptionist->id,
            'role' => 'staff',
            'staff_category' => 'receptionist',
            'status' => 'active',
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->receptionist->id,
            'role' => 'staff',
            'status' => 'active',
        ]);
    }

    public function test_admin_can_access_unified_workforce_management_console(): void
    {
        $response = $this->actingAs($this->admin)
            ->withSession([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branch->id,
            ])
            ->get('/app/admin/workforce');

        $response->assertOk();
        $response->assertInertia(fn (Assert $page) => $page
            ->component('Admin/Workforce')
            ->has('members')
            ->has('dentists')
            ->has('invitations')
            ->has('branches')
            ->where('initialTab', 'directory')
        );
    }

    public function test_workforce_schedules_persists_shifts_for_non_doctor_reception_staff(): void
    {
        $payload = [
            'branch_id' => $this->branch->id,
            'mon_working' => true,
            'mon_start' => '08:00:00',
            'mon_end' => '17:00:00',
            'tue_working' => true,
            'tue_start' => '08:00:00',
            'tue_end' => '17:00:00',
            'wed_working' => true,
            'wed_start' => '08:00:00',
            'wed_end' => '17:00:00',
            'thu_working' => true,
            'thu_start' => '08:00:00',
            'thu_end' => '17:00:00',
            'fri_working' => true,
            'fri_start' => '08:00:00',
            'fri_end' => '17:00:00',
            'sat_working' => false,
            'sat_start' => '08:00:00',
            'sat_end' => '17:00:00',
            'sun_working' => false,
            'sun_start' => '08:00:00',
            'sun_end' => '17:00:00',
            'lunch_start' => '12:00:00',
            'lunch_end' => '13:00:00',
        ];

        $response = $this->actingAs($this->admin)
            ->withSession([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branch->id,
            ])
            ->postJson("/app/foundation/dentists/{$this->receptionist->id}/schedule", $payload);

        $response->assertOk();
        $response->assertJson([
            'success' => true,
        ]);

        $this->assertDatabaseHas('dentist_schedules', [
            'dentist_user_id' => $this->receptionist->id,
            'branch_id' => $this->branch->id,
            'mon_working' => true,
            'mon_start' => '08:00:00',
            'mon_end' => '17:00:00',
            'lunch_start' => '12:00:00',
            'lunch_end' => '13:00:00',
        ]);
    }

    public function test_workforce_schedules_persists_shifts_and_leave_dates_for_doctors(): void
    {
        $payload = [
            'branch_id' => $this->branch->id,
            'mon_working' => true,
            'mon_start' => '09:00:00',
            'mon_end' => '18:00:00',
            'tue_working' => true,
            'tue_start' => '09:00:00',
            'tue_end' => '18:00:00',
            'wed_working' => false,
            'wed_start' => '09:00:00',
            'wed_end' => '18:00:00',
            'thu_working' => true,
            'thu_start' => '09:00:00',
            'thu_end' => '18:00:00',
            'fri_working' => true,
            'fri_start' => '09:00:00',
            'fri_end' => '18:00:00',
            'sat_working' => true,
            'sat_start' => '09:00:00',
            'sat_end' => '15:00:00',
            'sun_working' => false,
            'sun_start' => '09:00:00',
            'sun_end' => '18:00:00',
            'lunch_start' => '12:30:00',
            'lunch_end' => '13:30:00',
            'slot_duration_minutes' => 45,
            'appointment_buffer_minutes' => 15,
            'max_patients_per_day' => 12,
            'leave_dates' => ['2026-12-24', '2026-12-25'],
        ];

        $response = $this->actingAs($this->admin)
            ->withSession([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branch->id,
            ])
            ->postJson("/app/foundation/dentists/{$this->doctor->id}/schedule", $payload);

        $response->assertOk();
        $response->assertJson([
            'success' => true,
        ]);

        $this->assertDatabaseHas('dentist_schedules', [
            'dentist_user_id' => $this->doctor->id,
            'branch_id' => $this->branch->id,
            'mon_working' => true,
            'mon_start' => '09:00:00',
            'mon_end' => '18:00:00',
        ]);

        $this->doctorProfile->refresh();
        $this->assertEquals(['2026-12-24', '2026-12-25'], $this->doctorProfile->leave_dates);
        $this->assertDatabaseHas('dentist_schedules', [
            'dentist_user_id' => $this->doctor->id,
            'branch_id' => $this->branch->id,
            'slot_duration_minutes' => 45,
            'appointment_buffer_minutes' => 15,
            'max_patients_per_day' => 12,
        ]);
    }

    public function test_non_doctor_staff_cannot_have_doctor_credentials_submitted(): void
    {
        $payload = [
            'license_number' => 'PRC-9999999',
            'specialization' => 'Prosthodontics',
        ];

        $response = $this->actingAs($this->admin)
            ->withSession([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branch->id,
            ])
            ->postJson("/app/foundation/dentists/{$this->receptionist->id}/credentials", $payload);

        $response->assertStatus(403);
        $response->assertSee('CROSS_TENANT_OR_NON_DOCTOR_DENIED');
    }

    public function test_doctor_prc_verification_and_revocation_lifecycle(): void
    {
        // 1. Verify Doctor
        $verifyResponse = $this->actingAs($this->admin)
            ->withSession([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branch->id,
            ])
            ->postJson("/app/foundation/dentists/{$this->doctor->id}/verify");

        $verifyResponse->assertOk();
        $verifyResponse->assertJson(['success' => true]);

        $this->doctorProfile->refresh();
        $this->assertTrue($this->doctorProfile->isVerified());
        $this->assertEquals('verified', $this->doctorProfile->verification_status);

        // 2. Revoke Doctor Verification
        $revokeResponse = $this->actingAs($this->admin)
            ->withSession([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branch->id,
            ])
            ->postJson("/app/foundation/dentists/{$this->doctor->id}/revoke");

        $revokeResponse->assertOk();
        $revokeResponse->assertJson(['success' => true]);

        $this->doctorProfile->refresh();
        $this->assertFalse($this->doctorProfile->isVerified());
        $this->assertEquals('revoked', $this->doctorProfile->verification_status);
    }

    public function test_legacy_workforce_routes_continue_to_render_cleanly(): void
    {
        $this->actingAs($this->admin)
            ->withSession([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branch->id,
            ])
            ->get('/app/admin/staff')
            ->assertOk();

        $this->actingAs($this->admin)
            ->withSession([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branch->id,
            ])
            ->get('/app/admin/doctors')
            ->assertOk();

        $this->actingAs($this->admin)
            ->withSession([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branch->id,
            ])
            ->get('/app/admin/schedules')
            ->assertOk();

        // Phase 9.1: Legacy ?tab=doctors & ?role=doctor both consolidate into Staff Directory filtered to doctors
        $this->actingAs($this->admin)
            ->withSession([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branch->id,
            ])
            ->get('/app/admin/workforce?tab=doctors')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Admin/Workforce')
                ->where('initialTab', 'directory')
                ->where('initialRoleFilter', 'doctor')
            );

        $this->actingAs($this->admin)
            ->withSession([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branch->id,
            ])
            ->get('/app/admin/workforce?role=doctor')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Admin/Workforce')
                ->where('initialTab', 'directory')
                ->where('initialRoleFilter', 'doctor')
            );
    }

    public function test_revoking_doctor_standing_preserves_employment_status(): void
    {
        $this->actingAs($this->admin)
            ->withSession([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branch->id,
            ])
            ->postJson("/app/foundation/dentists/{$this->doctor->id}/verify")
            ->assertOk();

        $this->actingAs($this->admin)
            ->withSession([
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branch->id,
            ])
            ->postJson("/app/foundation/dentists/{$this->doctor->id}/revoke")
            ->assertOk();

        $this->doctor->refresh();
        $this->doctorProfile->refresh();
        $this->assertEquals('active', $this->doctor->status);
        $this->assertEquals('revoked', $this->doctorProfile->verification_status);
        $this->assertDatabaseHas('tenant_memberships', [
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctor->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
    }
}
