<?php

namespace Tests\Feature\Admin;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Clinical\Actions\InitializeClinicalEncounterAction;
use App\Domains\Export\Contracts\TenantDataExport;
use App\Domains\Navigation\Services\NavigationCapabilityModel;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DataExport;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientVisit;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class OperationsModeAndSubscriptionPortabilityTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;
    private Branch $branch;
    private User $owner;
    private TenantMembership $ownerMembership;
    private BranchMembership $ownerBranchMembership;
    private User $admin;
    private TenantMembership $adminMembership;
    private BranchMembership $adminBranchMembership;
    private User $reception;
    private TenantMembership $receptionMembership;
    private BranchMembership $receptionBranchMembership;
    private User $doctor;
    private TenantMembership $doctorMembership;
    private BranchMembership $doctorBranchMembership;
    private Patient $patient;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');

        $this->tenant = Tenant::create([
            'name' => 'Apex Dental Center',
            'slug' => 'apex-dental-' . uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'operations_mode' => 'team_based',
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenant->id,
            'plan_code' => 'pro',
            'status' => 'active',
            'effective_from' => now()->subMonth(),
            'expires_at' => now()->addMonth(),
            'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations']
        ]);

        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Main BGC Branch',
            'slug' => 'main-bgc-' . uniqid(),
            'address' => '7th Ave, BGC, Taguig',
            'phone' => '+63 917 123 4567',
            'reply_to_email' => 'bgc@apexdental.com',
            'timezone' => 'Asia/Manila',
            'status' => 'active',
            'is_active' => true,
        ]);

        // 1. Owner
        $this->owner = User::create([
            'first_name' => 'Apex',
            'last_name' => 'Owner',
            'name' => 'Dr. Apex Owner',
            'email' => 'owner.' . uniqid() . '@apexdental.com',
            'password' => bcrypt('Password123!'),
            'role' => 'admin',
            'status' => 'active',
            'is_active' => true,
        ]);
        $this->ownerMembership = TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->owner->id,
            'role' => 'org_owner',
            'status' => 'active',
        ]);
        $this->ownerBranchMembership = BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->owner->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        // 2. Admin
        $this->admin = User::create([
            'first_name' => 'Alex',
            'last_name' => 'Admin',
            'name' => 'Admin Alex',
            'email' => 'alex.' . uniqid() . '@apexdental.com',
            'password' => bcrypt('Password123!'),
            'role' => 'admin',
            'status' => 'active',
            'is_active' => true,
        ]);
        $this->adminMembership = TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->admin->id,
            'role' => 'admin',
            'status' => 'active',
        ]);
        $this->adminBranchMembership = BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->admin->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        // 3. Reception
        $this->reception = User::create([
            'first_name' => 'Sarah',
            'last_name' => 'Staff',
            'name' => 'Staff Sarah',
            'email' => 'sarah.' . uniqid() . '@apexdental.com',
            'password' => bcrypt('Password123!'),
            'role' => 'staff',
            'status' => 'active',
            'is_active' => true,
        ]);
        $this->receptionMembership = TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->reception->id,
            'role' => 'staff',
            'status' => 'active',
        ]);
        $this->receptionBranchMembership = BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->reception->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        // 4. Doctor
        $this->doctor = User::create([
            'first_name' => 'Daniel',
            'last_name' => 'Doctor',
            'name' => 'Dr. Daniel',
            'email' => 'daniel.' . uniqid() . '@apexdental.com',
            'password' => bcrypt('Password123!'),
            'role' => 'doctor',
            'status' => 'active',
            'is_active' => true,
        ]);
        $this->doctorMembership = TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctor->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $this->doctorBranchMembership = BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->doctor->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $doctorProfile = DentistProfile::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctor->id,
            'primary_branch_id' => $this->branch->id,
            'license_number' => 'PRC-TEST-001',
            'specialization' => 'General Dentistry',
            'can_prescribe' => true,
            'status' => 'active',
            'queue_status' => 'available',
        ]);
        $doctorProfile->verify($this->admin);

        // Sample Patient
        $this->patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'PT-APEX-' . uniqid(),
            'first_name' => 'Maria',
            'last_name' => 'Santos',
            'dob' => '1992-05-14',
            'gender' => 'female',
            'status' => 'active',
            'is_active' => true,
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'is_primary' => true,
            'status' => 'active',
            'assigned_at' => now(),
        ]);

        TenantContext::set(TenantContext::fromMembership($this->tenant, $this->admin, $this->adminMembership));
        BranchContext::set(BranchContext::fromMembership($this->branch, $this->admin, $this->adminBranchMembership));
    }

    protected function tearDown(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        parent::tearDown();
    }

    public function test_clinic_settings_page_and_update_without_reply_to_or_chart_selector(): void
    {
        $this->actingAs($this->admin);

        // GET preferences page
        $response = $this->get('/app/admin/settings');
        $response->assertStatus(200);

        // Update settings - only clean practice fields and operations_mode
        $updateResponse = $this->postJson('/app/foundation/preferences', [
            'name' => 'Apex Dental Updated',
            'currency' => 'PHP',
            'timezone' => 'Asia/Manila',
            'operations_mode' => 'solo_practice',
        ]);

        $updateResponse->assertStatus(200);
        $this->tenant->refresh();
        $this->assertSame('Apex Dental Updated', $this->tenant->name);
        $this->assertSame('solo_practice', $this->tenant->operations_mode);
    }

    public function test_team_based_mode_hides_reception_and_dcc_from_admin_navigation(): void
    {
        $this->tenant->update(['operations_mode' => 'team_based']);
        $this->tenant->refresh();

        $navService = app(NavigationCapabilityModel::class);
        $tenantCtx = TenantContext::fromMembership($this->tenant, $this->admin, $this->adminMembership);
        $branchCtx = BranchContext::fromMembership($this->branch, $this->admin, $this->adminBranchMembership);

        // In Team-Based mode, administrator navigation hides reception and dcc
        $adminAccess = $navService->buildEffectiveAccess($this->admin, $tenantCtx, $branchCtx);
        $this->assertFalse($adminAccess['modules']['reception'] ?? true, 'Admin must not see reception module in team_based mode');
        $this->assertFalse($adminAccess['modules']['dcc'] ?? true, 'Admin must not see DCC module in team_based mode');

        // Staff sees reception
        $staffTenantCtx = TenantContext::fromMembership($this->tenant, $this->reception, $this->receptionMembership);
        $staffBranchCtx = BranchContext::fromMembership($this->branch, $this->reception, $this->receptionBranchMembership);
        $staffAccess = $navService->buildEffectiveAccess($this->reception, $staffTenantCtx, $staffBranchCtx);
        $this->assertTrue($staffAccess['modules']['reception'] ?? false, 'Staff must see reception module');
        $this->assertFalse($staffAccess['modules']['dcc'] ?? false, 'Staff must not see DCC');

        // Doctor sees DCC
        $docTenantCtx = TenantContext::fromMembership($this->tenant, $this->doctor, $this->doctorMembership);
        $docBranchCtx = BranchContext::fromMembership($this->branch, $this->doctor, $this->doctorBranchMembership);
        $docAccess = $navService->buildEffectiveAccess($this->doctor, $docTenantCtx, $docBranchCtx);
        $this->assertTrue($docAccess['modules']['dcc'] ?? false, 'Doctor must see DCC');
    }

    public function test_solo_practice_mode_grants_admin_operational_override(): void
    {
        $this->tenant->update(['operations_mode' => 'solo_practice']);
        $this->tenant->refresh();

        $navService = app(NavigationCapabilityModel::class);
        $tenantCtx = TenantContext::fromMembership($this->tenant, $this->admin, $this->adminMembership);
        $branchCtx = BranchContext::fromMembership($this->branch, $this->admin, $this->adminBranchMembership);

        // In Solo Practice mode, admin receives operational access to both Reception and DCC
        $adminAccess = $navService->buildEffectiveAccess($this->admin, $tenantCtx, $branchCtx);
        $this->assertTrue($adminAccess['modules']['reception'] ?? false, 'Solo admin must see reception');
        $this->assertTrue($adminAccess['modules']['dcc'] ?? false, 'Solo admin must see DCC');

        // Admin can initialize a clinical encounter without an external doctor profile
        $visit = PatientVisit::withoutGlobalScopes()->create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'patient_id' => $this->patient->id,
            'doctor_id' => $this->admin->id,
            'treating_doctor_id' => $this->admin->id,
            'status' => 'open',
            'started_at' => now(),
        ]);

        $initAction = app(InitializeClinicalEncounterAction::class);
        $encounter = $initAction->execute((int) $visit->id, $this->admin);

        $this->assertIsArray($encounter);
        $this->assertSame('digital_index_card', $encounter['default_clinical_chart']);
        $this->assertSame($this->patient->id, $encounter['patient']['id']);
    }

    public function test_expired_subscription_blocks_operational_mutations_with_read_only_error(): void
    {
        // Expire subscription
        TenantSubscription::where('tenant_id', $this->tenant->id)->update([
            'status' => 'expired',
            'expires_at' => now()->subDay(),
        ]);

        $this->actingAs($this->admin);

        // GET requests remain accessible (view-only)
        $viewResponse = $this->get('/app/patients');
        $viewResponse->assertStatus(200);

        // POST/mutation requests must be blocked with 403 SUBSCRIPTION_EXPIRED_READ_ONLY
        $mutationResponse = $this->postJson('/app/patients', [
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
            'date_of_birth' => '1990-01-01',
            'gender' => 'male',
        ]);

        $mutationResponse->assertStatus(403);
        $this->assertStringContainsString('SUBSCRIPTION_EXPIRED_READ_ONLY', (string) $mutationResponse->getContent());
    }

    public function test_complete_business_export_and_branch_scoped_export_generation(): void
    {
        $exportService = app(TenantDataExport::class);
        $tenantCtx = TenantContext::fromMembership($this->tenant, $this->owner, $this->ownerMembership);

        // 1. Business-level export
        $businessExport = $exportService->requestExport(
            user: $this->owner,
            tenantContext: $tenantCtx,
            scope: 'business',
            branchId: null
        );
        $exportService->processExport($businessExport);
        $businessExport->refresh();

        $this->assertSame('business', $businessExport->scope);
        $this->assertNull($businessExport->branch_id);
        $this->assertSame('completed', $businessExport->status);
        $this->assertNotEmpty($businessExport->checksum);
        $this->assertNotNull($businessExport->manifest);
        $this->assertTrue(Storage::disk('local')->exists($businessExport->archive_path));

        // 2. Branch-scoped export
        $branchExport = $exportService->requestExport(
            user: $this->admin,
            tenantContext: $tenantCtx,
            scope: 'branch',
            branchId: $this->branch->id
        );
        $exportService->processExport($branchExport);
        $branchExport->refresh();

        $this->assertSame('branch', $branchExport->scope);
        $this->assertSame($this->branch->id, $branchExport->branch_id);
        $this->assertSame('completed', $branchExport->status);
        $this->assertNotEmpty($branchExport->checksum);
        $this->assertTrue(Storage::disk('local')->exists($branchExport->archive_path));
    }

    public function test_export_remains_available_even_when_subscription_is_expired(): void
    {
        // Expire subscription
        TenantSubscription::where('tenant_id', $this->tenant->id)->update([
            'status' => 'expired',
            'expires_at' => now()->subDays(5),
        ]);

        $this->actingAs($this->owner);

        // Owner can still request an export
        $response = $this->postJson('/app/foundation/exports', [
            'scope' => 'business',
        ]);

        $response->assertStatus(200);
        $response->assertJsonPath('export.status', 'completed');
        $exportId = $response->json('export.id');

        // Owner can download the export
        $downloadResponse = $this->get("/app/foundation/exports/{$exportId}/download");
        $downloadResponse->assertStatus(200);
        $this->assertNotEmpty($downloadResponse->getContent());
    }

    public function test_staff_cannot_request_or_download_business_export(): void
    {
        $this->actingAs($this->reception);

        $response = $this->postJson('/app/foundation/exports', [
            'scope' => 'business',
        ]);

        $response->assertStatus(403);
    }
}
