<?php

namespace Tests\Feature\Admin;

use App\Context\TenantContext;
use App\Domains\Admin\Services\ClinicAdminWorkspaceService;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class ClinicOnboardingAndBrandingTest extends TestCase
{
    use RefreshDatabase;

    private function createClinicFixture(): array
    {
        $tenant = Tenant::create([
            'name' => 'Zen Dental Clinic',
            'slug' => 'zen-dental-'.uniqid(),
            'xoftware_org_id' => 'org-zen-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        TenantSubscription::create([
            'tenant_id' => $tenant->id,
            'plan_code' => 'clinic-pro',
            'status' => SubscriptionState::ACTIVE,
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addDays(25),
            'entitlements' => [
                'max_users' => 15,
                'max_doctors' => 5,
                'max_branches' => 5,
            ],
            'subscription_version' => 1,
        ]);

        $mainBranch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Main Branch',
            'slug' => 'main-branch-'.uniqid(),
            'status' => 'active',
            'is_active' => true,
        ]);

        $owner = new User([
            'first_name' => 'Zen',
            'last_name' => 'Owner',
            'role' => 'admin',
            'status' => 'active',
            'password' => 'Secret123!',
        ]);
        $owner->setEmailAddress('owner-'.uniqid().'@zen.test');
        $owner->save();

        $ownerMembership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $owner->id,
            'role' => 'org_owner',
            'status' => 'active',
        ]);

        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $mainBranch->id,
            'user_id' => $owner->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        return [
            'tenant' => $tenant,
            'branch' => $mainBranch,
            'owner' => $owner,
            'ownerMembership' => $ownerMembership,
        ];
    }

    public function test_clinic_owner_can_upload_branding_logo(): void
    {
        Storage::fake('public');
        $fixture = $this->createClinicFixture();
        $tenant = $fixture['tenant'];
        $owner = $fixture['owner'];

        $pngBinary = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=');
        $file = UploadedFile::fake()->createWithContent('clinic_logo.png', $pngBinary);

        $response = $this->actingAs($owner)
            ->withSession([
                'tenant_id' => $tenant->id,
                'current_branch_id' => $fixture['branch']->id,
            ])
            ->postJson('/app/foundation/clinic-branding', [
                'logo' => $file,
            ]);

        $response->assertOk();
        $response->assertJson(['success' => true]);

        $tenant->refresh();
        $this->assertNotNull($tenant->clinical_preferences);
        $this->assertArrayHasKey('logo_url', $tenant->clinical_preferences);
        $this->assertStringContainsString('tenant_branding/', $tenant->clinical_preferences['logo_url']);
        $this->assertEquals($tenant->clinical_preferences['logo_url'], $tenant->logo_url);

        $this->assertDatabaseHas('security_audit_events', [
            'tenant_id' => $tenant->id,
            'actor_id' => $owner->id,
            'action' => 'clinic.branding.updated',
        ]);
    }

    public function test_clinic_branding_upload_rejects_non_image_files(): void
    {
        Storage::fake('public');
        $fixture = $this->createClinicFixture();
        $tenant = $fixture['tenant'];
        $owner = $fixture['owner'];

        $file = UploadedFile::fake()->create('malicious.pdf', 1000, 'application/pdf');

        $response = $this->actingAs($owner)
            ->withSession([
                'tenant_id' => $tenant->id,
                'current_branch_id' => $fixture['branch']->id,
            ])
            ->postJson('/app/foundation/clinic-branding', [
                'logo' => $file,
            ]);

        $response->assertStatus(422);
    }

    public function test_branch_creation_and_update_with_structured_operating_hours(): void
    {
        $fixture = $this->createClinicFixture();
        $tenant = $fixture['tenant'];
        $owner = $fixture['owner'];

        $structuredHours = [
            'monday' => ['is_open' => true, 'open_time' => '08:30', 'close_time' => '17:30', 'break_start' => '12:00', 'break_end' => '13:00'],
            'tuesday' => ['is_open' => true, 'open_time' => '08:30', 'close_time' => '17:30', 'break_start' => '12:00', 'break_end' => '13:00'],
            'wednesday' => ['is_open' => true, 'open_time' => '08:30', 'close_time' => '17:30', 'break_start' => '12:00', 'break_end' => '13:00'],
            'thursday' => ['is_open' => true, 'open_time' => '08:30', 'close_time' => '17:30', 'break_start' => '12:00', 'break_end' => '13:00'],
            'friday' => ['is_open' => true, 'open_time' => '08:30', 'close_time' => '17:30', 'break_start' => '12:00', 'break_end' => '13:00'],
            'saturday' => ['is_open' => true, 'open_time' => '09:00', 'close_time' => '14:00', 'break_start' => null, 'break_end' => null],
            'sunday' => ['is_open' => false, 'open_time' => '09:00', 'close_time' => '18:00', 'break_start' => null, 'break_end' => null],
        ];

        $response = $this->actingAs($owner)
            ->withSession([
                'tenant_id' => $tenant->id,
                'current_branch_id' => $fixture['branch']->id,
            ])
            ->postJson('/app/foundation/branches', [
                'name' => 'BGC Premier Branch',
                'address' => 'High Street BGC',
                'phone' => '+639171112222',
                'reply_to_email' => 'bgc.premier@dentra.ph',
                'operating_hours' => $structuredHours,
            ]);

        $response->assertOk();
        $response->assertJson(['success' => true]);

        $newBranch = Branch::withoutGlobalScopes()->where('tenant_id', $tenant->id)->where('name', 'BGC Premier Branch')->first();
        $this->assertNotNull($newBranch);
        $this->assertIsArray($newBranch->operating_hours);
        $this->assertTrue($newBranch->operating_hours['monday']['is_open']);
        $this->assertFalse($newBranch->operating_hours['sunday']['is_open']);
        $this->assertNotEmpty($newBranch->getOperatingHoursSummary());
    }

    public function test_branch_deactivation_is_blocked_when_active_appointments_exist(): void
    {
        $fixture = $this->createClinicFixture();
        $tenant = $fixture['tenant'];
        $branch = $fixture['branch'];
        $owner = $fixture['owner'];

        $branch2 = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Secondary Branch',
            'slug' => 'secondary-branch-'.uniqid(),
            'status' => 'active',
            'is_active' => true,
        ]);

        $patient = Patient::create([
            'tenant_id' => $tenant->id,
            'first_name' => 'Carlos',
            'last_name' => 'Test',
            'dob' => '1990-01-01',
            'gender' => 'male',
            'chart_number' => 'CHT-'.uniqid(),
            'status' => 'active',
        ]);

        $tomorrow = Carbon::now()->addDays(2)->format('Y-m-d');
        Appointment::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'patient_id' => $patient->id,
            'dentist_user_id' => $owner->id,
            'appointment_day' => $tomorrow,
            'scheduled_start_at' => "{$tomorrow} 10:00:00",
            'scheduled_end_at' => "{$tomorrow} 11:00:00",
            'status' => 'confirmed',
        ]);

        $response = $this->actingAs($owner)
            ->withSession([
                'tenant_id' => $tenant->id,
                'current_branch_id' => $branch2->id,
            ])
            ->patchJson("/app/foundation/branches/{$branch->id}", [
                'name' => $branch->name,
                'status' => 'inactive',
            ]);

        $response->assertStatus(422);
        $response->assertJsonValidationErrors(['branch']);
        $this->assertEquals('active', $branch->fresh()->status);
    }

    public function test_branch_deactivation_is_blocked_when_only_one_active_branch_remains(): void
    {
        $fixture = $this->createClinicFixture();
        $tenant = $fixture['tenant'];
        $branch = $fixture['branch'];
        $owner = $fixture['owner'];

        $response = $this->actingAs($owner)
            ->withSession([
                'tenant_id' => $tenant->id,
                'current_branch_id' => $branch->id,
            ])
            ->patchJson("/app/foundation/branches/{$branch->id}", [
                'name' => $branch->name,
                'status' => 'inactive',
            ]);

        $response->assertStatus(422);
        $response->assertJsonValidationErrors(['branch']);
        $this->assertEquals('active', $branch->fresh()->status);
    }

    public function test_branch_deactivation_succeeds_for_empty_secondary_branch(): void
    {
        $fixture = $this->createClinicFixture();
        $tenant = $fixture['tenant'];
        $branch = $fixture['branch'];
        $owner = $fixture['owner'];

        $branch2 = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Secondary Empty Branch',
            'slug' => 'secondary-empty-branch-'.uniqid(),
            'status' => 'active',
            'is_active' => true,
        ]);

        $response = $this->actingAs($owner)
            ->withSession([
                'tenant_id' => $tenant->id,
                'current_branch_id' => $branch->id,
            ])
            ->patchJson("/app/foundation/branches/{$branch2->id}", [
                'name' => $branch2->name,
                'status' => 'inactive',
            ]);

        $response->assertOk();
        $response->assertJson(['success' => true]);
        $this->assertEquals('inactive', $branch2->fresh()->status);
    }

    public function test_last_active_owner_cannot_be_revoked(): void
    {
        $fixture = $this->createClinicFixture();
        $tenant = $fixture['tenant'];
        $owner = $fixture['owner'];
        $membership = $fixture['ownerMembership'];

        $admin = new User([
            'first_name' => 'Sub',
            'last_name' => 'Admin',
            'role' => 'admin',
            'status' => 'active',
            'password' => 'Secret123!',
        ]);
        $admin->setEmailAddress('admin-'.uniqid().'@zen.test');
        $admin->save();

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $admin->id,
            'role' => 'admin',
            'status' => 'active',
        ]);

        // Attempt 1: Admin trying to revoke org_owner is blocked with 403 OWNER_PROTECTION
        $response1 = $this->actingAs($admin)
            ->withSession([
                'tenant_id' => $tenant->id,
                'current_branch_id' => $fixture['branch']->id,
            ])
            ->postJson("/app/foundation/members/{$owner->id}/revoke");

        $response1->assertStatus(403);

        // Attempt 2: Owner trying to revoke self is blocked with 403 CANNOT_REVOKE_SELF
        $response2 = $this->actingAs($owner)
            ->withSession([
                'tenant_id' => $tenant->id,
                'current_branch_id' => $fixture['branch']->id,
            ])
            ->postJson("/app/foundation/members/{$owner->id}/revoke");

        $response2->assertStatus(403);

        $this->assertEquals('active', $membership->fresh()->status);
    }

    public function test_doctor_credentials_can_be_rejected_with_reason(): void
    {
        $fixture = $this->createClinicFixture();
        $tenant = $fixture['tenant'];
        $owner = $fixture['owner'];

        $dentist = new User([
            'first_name' => 'Elena',
            'last_name' => 'Rostova',
            'role' => 'doctor',
            'status' => 'active',
            'password' => 'Secret123!',
        ]);
        $dentist->setEmailAddress('unverified-'.uniqid().'@dentist.test');
        $dentist->save();

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $dentist->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        TenantContext::set(new TenantContext($tenant->id, $tenant->slug, $tenant->name, 'active', $owner->id, 'org_owner'));

        $profile = DentistProfile::create([
            'tenant_id' => $tenant->id,
            'user_id' => $dentist->id,
            'license_number' => 'PRC-00998877',
            'specialization' => 'Orthodontics',
            'verification_status' => 'pending',
        ]);

        $response = $this->actingAs($owner)
            ->withSession([
                'tenant_id' => $tenant->id,
                'current_branch_id' => $fixture['branch']->id,
            ])
            ->postJson("/app/foundation/dentists/{$dentist->id}/reject", [
                'reason' => 'PRC License expired. Please provide updated verification documents.',
            ]);

        $response->assertOk();
        $response->assertJson(['success' => true]);

        $profile->refresh();
        $this->assertEquals('rejected', $profile->verification_status);

        $this->assertDatabaseHas('security_audit_events', [
            'tenant_id' => $tenant->id,
            'actor_id' => $owner->id,
            'action' => 'dentist_credentials.rejected',
        ]);
    }

    public function test_clinic_admin_workspace_service_calculates_onboarding_progress(): void
    {
        $fixture = $this->createClinicFixture();
        $tenant = $fixture['tenant'];

        /** @var ClinicAdminWorkspaceService $service */
        $service = app(ClinicAdminWorkspaceService::class);
        $progress = $service->getOnboardingProgress($tenant->id);

        $this->assertIsArray($progress);
        $this->assertArrayHasKey('completed_count', $progress);
        $this->assertArrayHasKey('total_steps', $progress);
        $this->assertArrayHasKey('completion_percent', $progress);
        $this->assertArrayHasKey('is_complete', $progress);
        $this->assertArrayHasKey('steps', $progress);
        $this->assertCount(7, $progress['steps']);
        $this->assertArrayHasKey('admin_setup_complete', $progress);
        $this->assertArrayHasKey('clinical_readiness_complete', $progress);

        $stepsById = collect($progress['steps'])->keyBy('id');
        $this->assertFalse($stepsById['profile']['is_completed']);
        $this->assertTrue($stepsById['schedules']['is_blocked']);
        $this->assertNotEmpty($stepsById['schedules']['blocked_reason']);
    }

    public function test_clinic_branding_rejects_svg_and_spoofed_png_files(): void
    {
        Storage::fake('public');
        $fixture = $this->createClinicFixture();
        $tenant = $fixture['tenant'];
        $owner = $fixture['owner'];

        $svgFile = UploadedFile::fake()->createWithContent(
            'clinic_logo.svg',
            '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
        );

        $svgResponse = $this->actingAs($owner)
            ->withSession([
                'tenant_id' => $tenant->id,
                'current_branch_id' => $fixture['branch']->id,
            ])
            ->postJson('/app/foundation/clinic-branding', [
                'logo' => $svgFile,
            ]);

        $svgResponse->assertStatus(422);

        $spoofedPng = UploadedFile::fake()->createWithContent(
            'spoofed_logo.png',
            'not-actually-raster-image-bytes'
        );

        $spoofedResponse = $this->actingAs($owner)
            ->withSession([
                'tenant_id' => $tenant->id,
                'current_branch_id' => $fixture['branch']->id,
            ])
            ->postJson('/app/foundation/clinic-branding', [
                'logo' => $spoofedPng,
            ]);

        $spoofedResponse->assertStatus(422);
    }

    public function test_clinic_owner_can_remove_branding_logo(): void
    {
        Storage::fake('public');
        $fixture = $this->createClinicFixture();
        $tenant = $fixture['tenant'];
        $owner = $fixture['owner'];

        $pngBinary = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=');
        $file = UploadedFile::fake()->createWithContent('clinic_logo.png', $pngBinary);

        $this->actingAs($owner)
            ->withSession([
                'tenant_id' => $tenant->id,
                'current_branch_id' => $fixture['branch']->id,
            ])
            ->postJson('/app/foundation/clinic-branding', [
                'logo' => $file,
            ])
            ->assertOk();

        $this->assertNotNull($tenant->fresh()->logo_url);

        $deleteResponse = $this->actingAs($owner)
            ->withSession([
                'tenant_id' => $tenant->id,
                'current_branch_id' => $fixture['branch']->id,
            ])
            ->deleteJson('/app/foundation/clinic-branding');

        $deleteResponse->assertOk();
        $deleteResponse->assertJson(['success' => true]);
        $this->assertNull($tenant->fresh()->logo_url);
        $this->assertArrayNotHasKey('logo_path', $tenant->fresh()->clinical_preferences ?? []);
        $this->assertTrue(
            SecurityAuditEvent::where('tenant_id', $tenant->id)
                ->where('action', 'clinic.branding.removed')
                ->exists()
        );
    }

    public function test_sole_clinic_owner_cannot_be_suspended_by_self_or_admin(): void
    {
        $fixture = $this->createClinicFixture();
        $tenant = $fixture['tenant'];
        $owner = $fixture['owner'];
        $ownerMembership = $fixture['ownerMembership'];

        $admin = new User([
            'first_name' => 'Clinic',
            'last_name' => 'Admin',
            'role' => 'admin',
            'status' => 'active',
            'password' => 'Secret123!',
        ]);
        $admin->setEmailAddress('admin-'.uniqid().'@zen.test');
        $admin->save();

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $admin->id,
            'role' => 'admin',
            'status' => 'active',
        ]);

        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $fixture['branch']->id,
            'user_id' => $admin->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        // Sole owner cannot suspend self
        $this->actingAs($owner)
            ->withSession([
                'tenant_id' => $tenant->id,
                'current_branch_id' => $fixture['branch']->id,
            ])
            ->postJson("/app/foundation/members/{$owner->id}/suspend")
            ->assertStatus(403);

        // Clinic admin cannot suspend sole owner
        $this->actingAs($admin)
            ->withSession([
                'tenant_id' => $tenant->id,
                'current_branch_id' => $fixture['branch']->id,
            ])
            ->postJson("/app/foundation/members/{$owner->id}/suspend")
            ->assertStatus(403);

        $this->assertSame('active', $ownerMembership->fresh()->status);
    }

    public function test_resolve_tenant_quotas_reads_nested_jws_limits_and_sync_metadata(): void
    {
        $fixture = $this->createClinicFixture();
        $tenant = $fixture['tenant'];

        $subscription = TenantSubscription::where('tenant_id', $tenant->id)->firstOrFail();
        $syncedAt = now()->subMinutes(2);
        $subscription->update([
            'subscription_version' => 7,
            'last_synced_at' => $syncedAt,
            'entitlements' => [
                'users' => ['limit' => 25],
                'doctors' => ['limit' => 10],
                'branches' => ['limit' => 5],
            ],
        ]);

        /** @var ClinicAdminWorkspaceService $service */
        $service = app(ClinicAdminWorkspaceService::class);
        $quotas = $service->resolveTenantQuotas($tenant->id);

        $this->assertSame(25, $quotas['max_users']);
        $this->assertSame(10, $quotas['max_doctors']);
        $this->assertSame(5, $quotas['max_branches']);
        $this->assertSame(7, $quotas['subscription_version']);
        $this->assertNotNull($quotas['last_synced_at']);
    }

    public function test_profile_completion_and_dentist_schedule_affect_onboarding_and_availability(): void
    {
        $fixture = $this->createClinicFixture();
        $tenant = $fixture['tenant'];
        $branch = $fixture['branch'];
        $owner = $fixture['owner'];

        $this->actingAs($owner)
            ->withSession([
                'tenant_id' => $tenant->id,
                'current_branch_id' => $branch->id,
            ])
            ->postJson('/app/foundation/clinical-preferences', [
                'name' => 'DENTRA QA Clinic Updated',
                'timezone' => 'Asia/Manila',
                'currency' => 'PHP',
                'reply_to_email' => 'hello@dentra.test',
                'default_clinical_chart' => 'digital_index_card',
                'operations_mode' => 'team_based',
            ])
            ->assertOk();

        $doctor = new User([
            'first_name' => 'Elena',
            'last_name' => 'Santos',
            'role' => 'doctor',
            'status' => 'active',
            'password' => 'Secret123!',
        ]);
        $doctor->setEmailAddress('doctor-'.uniqid().'@zen.test');
        $doctor->save();

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $doctor->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $doctor->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        TenantContext::set(new TenantContext($tenant->id, $tenant->slug, $tenant->name, 'active', $owner->id, 'org_owner'));

        $profile = DentistProfile::create([
            'tenant_id' => $tenant->id,
            'user_id' => $doctor->id,
            'specialization' => 'General Dentistry',
            'license_number' => 'PRC-998877',
            'can_prescribe' => true,
            'can_supervise' => false,
            'queue_status' => 'available',
        ]);
        $profile->verify($owner);

        // Invalid schedule (end before start on working day) must return 422
        $invalidPayload = [
            'branch_id' => $branch->id,
            'mon_working' => true,
            'mon_start' => '17:00',
            'mon_end' => '09:00',
            'tue_working' => false,
            'tue_start' => '09:00',
            'tue_end' => '17:00',
            'wed_working' => false,
            'wed_start' => '09:00',
            'wed_end' => '17:00',
            'thu_working' => false,
            'thu_start' => '09:00',
            'thu_end' => '17:00',
            'fri_working' => false,
            'fri_start' => '09:00',
            'fri_end' => '17:00',
            'sat_working' => false,
            'sat_start' => '09:00',
            'sat_end' => '17:00',
            'sun_working' => false,
            'sun_start' => '09:00',
            'sun_end' => '17:00',
        ];

        $this->actingAs($owner)
            ->withSession([
                'tenant_id' => $tenant->id,
                'current_branch_id' => $branch->id,
            ])
            ->postJson("/app/foundation/dentists/{$doctor->id}/schedule", $invalidPayload)
            ->assertStatus(422);

        $nextMonday = Carbon::now('Asia/Manila')->next(Carbon::MONDAY)->format('Y-m-d');
        $nextTuesday = Carbon::parse($nextMonday, 'Asia/Manila')->addDay()->format('Y-m-d');
        $leaveMonday = Carbon::parse($nextMonday, 'Asia/Manila')->addWeek()->format('Y-m-d');

        $validPayload = array_merge($invalidPayload, [
            'mon_start' => '09:00',
            'mon_end' => '17:00',
            'lunch_start' => '12:00',
            'lunch_end' => '13:00',
            'slot_duration_minutes' => 60,
            'appointment_buffer_minutes' => 10,
            'max_patients_per_day' => 12,
            'leave_dates' => [$leaveMonday],
        ]);

        $this->actingAs($owner)
            ->withSession([
                'tenant_id' => $tenant->id,
                'current_branch_id' => $branch->id,
            ])
            ->postJson("/app/foundation/dentists/{$doctor->id}/schedule", $validPayload)
            ->assertOk();

        TenantContext::set(new TenantContext($tenant->id, $tenant->slug, $tenant->name, 'active', $owner->id, 'org_owner'));

        /** @var ClinicAdminWorkspaceService $workspaceService */
        $workspaceService = app(ClinicAdminWorkspaceService::class);
        $progress = $workspaceService->getOnboardingProgress($tenant->id);
        $stepsById = collect($progress['steps'])->keyBy('id');

        $this->assertTrue($stepsById['profile']['is_completed']);
        $this->assertFalse($stepsById['schedules']['is_blocked']);
        $this->assertTrue($stepsById['schedules']['is_completed']);
        $this->assertTrue($progress['clinical_readiness_complete']);

        /** @var \App\Domains\Appointment\Services\DentistAvailabilityService $availability */
        $availability = app(\App\Domains\Appointment\Services\DentistAvailabilityService::class);

        $mondaySlots = $availability->getAvailableSlots($tenant->id, $branch->id, $doctor->id, $nextMonday);
        $this->assertTrue($mondaySlots['is_working_day']);
        $slotTimes = array_column($mondaySlots['slots'], 'time');
        $this->assertContains('09:00:00', $slotTimes);
        $this->assertContains('13:00:00', $slotTimes);
        $this->assertNotContains('12:00:00', $slotTimes);

        $tuesdaySlots = $availability->getAvailableSlots($tenant->id, $branch->id, $doctor->id, $nextTuesday);
        $this->assertFalse($tuesdaySlots['is_working_day']);
        $this->assertSame('off_duty', $tuesdaySlots['reason']);
        $this->assertSame([], $tuesdaySlots['slots']);

        $leaveSlots = $availability->getAvailableSlots($tenant->id, $branch->id, $doctor->id, $leaveMonday);
        $this->assertFalse($leaveSlots['is_working_day']);
        $this->assertSame('on_leave', $leaveSlots['reason']);
        $this->assertSame([], $leaveSlots['slots']);
    }
}
