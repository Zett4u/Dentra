<?php

namespace Tests\Feature\Auth;

use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class DirectLoginAndLogoutTest extends TestCase
{
    use RefreshDatabase;

    private function createClinicUser(string $email, string $password, string $role = 'doctor'): array
    {
        $tenant = Tenant::create([
            'name' => 'Dentra Dental Clinic',
            'slug' => 'dentra-clinic-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Main Branch',
            'slug' => 'main-01-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $user = User::create([
            'first_name' => 'Dr.',
            'last_name' => ucfirst($role),
            'email' => $email,
            'password' => Hash::make($password),
            'role' => $role,
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
            'role' => $role,
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $user->id,
            'role' => $role,
            'status' => 'active',
        ]);

        return compact('tenant', 'branch', 'user');
    }

    public function test_workforce_can_login_directly_with_email_and_password(): void
    {
        $this->createClinicUser('doctor@clinic.com', 'SecurePass123!', 'doctor');

        $response = $this->post('/login', [
            'email' => 'doctor@clinic.com',
            'password' => 'SecurePass123!',
        ]);

        $response->assertRedirect(route('app.dcc.index'));
        $this->assertAuthenticated();
    }

    public function test_staff_direct_login_redirects_to_staff_dashboard(): void
    {
        $this->createClinicUser('staff@clinic.com', 'SecurePass123!', 'staff');

        $response = $this->post('/login', [
            'email' => 'staff@clinic.com',
            'password' => 'SecurePass123!',
        ]);

        $response->assertRedirect(route('app.staff.dashboard'));
        $this->assertAuthenticated();
    }

    public function test_direct_login_fails_with_invalid_credentials(): void
    {
        $this->createClinicUser('doctor@clinic.com', 'SecurePass123!', 'doctor');

        $response = $this->post('/login', [
            'email' => 'doctor@clinic.com',
            'password' => 'WrongPassword!',
        ]);

        $response->assertSessionHas('error', 'INVALID_CREDENTIALS');
        $this->assertGuest();
    }

    public function test_logout_terminates_session_and_redirects_to_login_with_notice(): void
    {
        $ctx = $this->createClinicUser('doctor@clinic.com', 'SecurePass123!', 'doctor');
        $this->actingAs($ctx['user']);

        $response = $this->post('/logout');

        $response->assertRedirect(route('login'));
        $this->assertGuest();
    }

    public function test_authenticated_responses_include_strict_non_cacheable_headers(): void
    {
        $ctx = $this->createClinicUser('doctor@clinic.com', 'SecurePass123!', 'doctor');
        $this->actingAs($ctx['user']);

        session([
            'active_tenant_id' => $ctx['tenant']->id,
            'active_branch_id' => $ctx['branch']->id,
        ]);

        $response = $this->get('/app/dcc');

        $response->assertHeader('Cache-Control', 'must-revalidate, no-cache, no-store, private');
        $response->assertHeader('Pragma', 'no-cache');
    }
}
