<?php

namespace Tests\Feature\Frontend;

use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class FrontendFoundationTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private function createClinicMember(string $role = 'staff'): array
    {
        $tenant = Tenant::create([
            'name' => 'Dentra Ortigas Dental Clinic',
            'slug' => 'dentra-ortigas-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Ortigas Main Branch',
            'slug' => 'ort-01-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $user = User::create([
            'first_name' => 'Staff',
            'last_name' => ucfirst($role),
            'role' => $role === 'org_owner' ? 'admin' : $role,
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
            'role' => $role,
            'status' => 'active',
            'joined_at' => now(),
        ]);

        if ($role !== 'patient') {
            $branchRole = in_array($role, ['org_owner', 'admin', 'branch_admin'], true) ? 'branch_admin' : $role;
            BranchMembership::create([
                'tenant_id' => $tenant->id,
                'branch_id' => $branch->id,
                'user_id' => $user->id,
                'role' => $branchRole,
                'status' => 'active',
            ]);
        }

        return [$user, $tenant, $branch];
    }

    public function test_unauthenticated_requests_to_frontend_routes_redirect_to_login(): void
    {
        $this->get('http://app.localhost/')->assertRedirect('/login');
        $this->get('/app')->assertRedirect('/login');
        $this->get('/app/foundation')->assertRedirect('/login');
        $this->get('/app/patients-shell')->assertRedirect('/login');
    }

    public function test_root_route_redirects_authenticated_staff_to_staff_dashboard(): void
    {
        [$user, $tenant] = $this->createClinicMember('staff');

        $this->actingAs($user)
            ->withSession(['active_tenant_id' => $tenant->id])
            ->get('http://app.localhost/')
            ->assertRedirect('/app/staff/dashboard');
    }

    public function test_root_route_redirects_authenticated_doctor_to_doctor_command_center(): void
    {
        [$user, $tenant] = $this->createClinicMember('doctor');

        $this->actingAs($user)
            ->withSession(['active_tenant_id' => $tenant->id])
            ->get('http://app.localhost/')
            ->assertRedirect('/app/dcc');
    }

    public function test_root_route_redirects_authenticated_admin_to_foundation_dashboard(): void
    {
        [$user, $tenant] = $this->createClinicMember('org_owner');

        $this->actingAs($user)
            ->withSession(['active_tenant_id' => $tenant->id])
            ->get('http://app.localhost/')
            ->assertRedirect('/app/foundation');
    }

    public function test_root_route_redirects_mobile_staff_to_mobile_home(): void
    {
        [$user, $tenant] = $this->createClinicMember('staff');

        $this->actingAs($user)
            ->withSession(['active_tenant_id' => $tenant->id])
            ->withHeaders(['User-Agent' => 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'])
            ->get('http://app.localhost/')
            ->assertRedirect('/app/home');
    }

    public function test_root_route_redirects_mobile_doctor_to_mobile_home(): void
    {
        [$user, $tenant] = $this->createClinicMember('doctor');

        $this->actingAs($user)
            ->withSession(['active_tenant_id' => $tenant->id])
            ->withHeaders(['User-Agent' => 'Mozilla/5.0 (Linux; Android 13; SM-S901B) AppleWebKit/537.36 Chrome/112.0.0.0 Mobile Safari/537.36'])
            ->get('http://app.localhost/')
            ->assertRedirect('/app/home');
    }

    public function test_root_route_redirects_mobile_admin_to_mobile_home(): void
    {
        [$user, $tenant] = $this->createClinicMember('org_owner');

        $this->actingAs($user)
            ->withSession(['active_tenant_id' => $tenant->id])
            ->withHeaders(['User-Agent' => 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'])
            ->get('http://app.localhost/')
            ->assertRedirect('/app/home');
    }

    public function test_app_index_route_redirects_authenticated_users(): void
    {
        [$user, $tenant] = $this->createClinicMember('doctor');

        $this->actingAs($user)
            ->withSession(['active_tenant_id' => $tenant->id])
            ->get('/app')
            ->assertRedirect('/app/dcc');
    }

    public function test_public_login_inertia_page_never_exposes_authenticated_or_tenant_props(): void
    {
        $response = $this->get('/login');
        $response->assertStatus(200);

        $page = $response->viewData('page');
        $this->assertIsArray($page);
        $this->assertSame('Auth/LoginNotice', $page['component']);
        $this->assertNull($page['props']['auth']);
        $this->assertNull($page['props']['tenant']);
        $this->assertNull($page['props']['branch']);
        $this->assertSame([], $page['props']['capabilities']);
        $this->assertNull($page['props']['navigation']);
        $this->assertArrayNotHasKey('patients', $page['props']);
    }

    public function test_authenticated_member_renders_foundation_poc_with_server_resolved_context_and_no_patient_data_in_shared_props(): void
    {
        [$user, $tenant, $branch] = $this->createClinicMember('staff');

        $response = $this->actingAs($user)
            ->withSession(['active_tenant_id' => $tenant->id])
            ->get('/app/foundation');

        $response->assertStatus(200);
        $response->assertHeader('Cache-Control', 'must-revalidate, no-cache, no-store, private');

        $page = $response->viewData('page');
        $this->assertSame('Foundation/Index', $page['component']);
        $this->assertSame($user->id, $page['props']['auth']['user']['id']);
        $this->assertSame($tenant->id, $page['props']['tenant']['id']);
        $this->assertSame('staff', $page['props']['tenant']['role']);
        $this->assertSame($branch->id, $page['props']['branch']['id']);
        $this->assertTrue($page['props']['capabilities']['patients.view']);
        $this->assertTrue($page['props']['capabilities']['patients.create']);
        $this->assertArrayNotHasKey('patients', $page['props']);
    }

    public function test_authenticated_member_with_patients_view_capability_can_access_patient_registry_shell(): void
    {
        [$user, $tenant] = $this->createClinicMember('staff');

        $response = $this->actingAs($user)
            ->withSession(['active_tenant_id' => $tenant->id])
            ->get('/app/patients-shell');

        $response->assertStatus(200);

        $page = $response->viewData('page');
        $this->assertSame('Patients/RegistryShell', $page['component']);
        $this->assertFalse($page['props']['shellMetadata']['isSyntheticShell']);
        $this->assertTrue($page['props']['shellMetadata']['persistenceEnabled']);
        $this->assertSame('S1-06.1', $page['props']['shellMetadata']['phase']);
        $this->assertTrue($page['props']['permissions']['canViewPatients']);
        $this->assertTrue($page['props']['permissions']['canCreatePatient']);
        $this->assertTrue($page['props']['permissions']['canViewMedicalAlerts']);
    }

    public function test_user_without_tenant_membership_is_denied_access_to_frontend_routes(): void
    {
        $orphanUser = User::create([
            'first_name' => 'Orphan',
            'last_name' => 'User',
            'role' => 'staff',
            'status' => 'active',
        ]);

        $this->actingAs($orphanUser)
            ->get('/app/foundation')
            ->assertStatus(403);

        $this->actingAs($orphanUser)
            ->get('/app/patients-shell')
            ->assertStatus(403);
    }

    public function test_user_whose_role_lacks_patients_view_capability_is_denied_access_to_patient_registry_shell(): void
    {
        [$user, $tenant] = $this->createClinicMember('patient');

        $this->actingAs($user)
            ->withSession(['active_tenant_id' => $tenant->id])
            ->get('/app/patients-shell')
            ->assertStatus(403);
    }

    public function test_dev_session_login_helper_is_strictly_blocked_when_debug_is_false(): void
    {
        config(['app.debug' => false]);

        $this->post('/dev/session-login', ['role' => 'receptionist'])
            ->assertStatus(404);
    }

    public function test_dev_session_login_redirects_staff_to_staff_dashboard_on_desktop(): void
    {
        config(['app.debug' => true]);

        $response = $this->post('/dev/session-login', ['role' => 'staff']);
        $response->assertRedirect('/app/staff/dashboard');
    }

    public function test_dev_session_login_redirects_staff_to_mobile_home_on_mobile(): void
    {
        config(['app.debug' => true]);

        $response = $this->withHeaders(['User-Agent' => 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) Mobile/15E148'])
            ->post('/dev/session-login', ['role' => 'staff']);
        $response->assertRedirect('/app/home');
    }

    public function test_dev_session_login_redirects_doctor_to_dcc_on_desktop(): void
    {
        config(['app.debug' => true]);

        $response = $this->post('/dev/session-login', ['role' => 'doctor']);
        $response->assertRedirect('/app/dcc');
    }
}
