<?php

declare(strict_types=1);

namespace Tests\Feature\Platform;

use App\Models\Branch;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Str;
use Tests\TestCase;

class PlatformAccessManagementTest extends TestCase
{
    private function createPlatformOperator(): User
    {
        return User::factory()->create([
            'is_platform_operator' => true,
            'role' => 'admin',
            'status' => 'active',
        ]);
    }

    private function createStandardUser(Tenant $tenant, string $role = 'doctor'): User
    {
        $user = User::factory()->create([
            'is_platform_operator' => false,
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

        return $user;
    }

    public function test_platform_operator_can_directly_reset_user_password(): void
    {
        $operator = $this->createPlatformOperator();
        $tenant = Tenant::factory()->create();
        $targetUser = $this->createStandardUser($tenant, 'doctor');

        $oldPasswordHash = $targetUser->password;

        $response = $this->actingAs($operator)
            ->withSession([
                'dentra_operator_active' => true,
                'dentra_operator_user_id' => $operator->id,
            ])
            ->postJson("/app/platform/accounts/{$targetUser->id}/reset-password", [
                'password' => 'NewSecurePassword123!',
                'require_password_change' => true,
                'revoke_sessions' => true,
            ]);

        $response->assertOk()
            ->assertJsonPath('success', true);

        $targetUser->refresh();
        $this->assertTrue(Hash::check('NewSecurePassword123!', $targetUser->password));
        $this->assertNotEquals($oldPasswordHash, $targetUser->password);

        $this->assertDatabaseHas('security_audit_events', [
            'actor_type' => 'platform_operator',
            'actor_id' => $operator->id,
            'action' => 'platform.account.password_override',
            'resource_id' => (string) $targetUser->id,
        ]);
    }

    public function test_password_must_be_at_least_8_characters(): void
    {
        $operator = $this->createPlatformOperator();
        $tenant = Tenant::factory()->create();
        $targetUser = $this->createStandardUser($tenant);

        $response = $this->actingAs($operator)
            ->withSession([
                'dentra_operator_active' => true,
                'dentra_operator_user_id' => $operator->id,
            ])
            ->postJson("/app/platform/accounts/{$targetUser->id}/reset-password", [
                'password' => 'short',
            ]);

        $response->assertStatus(422);
    }

    public function test_platform_operator_can_send_and_force_resend_password_reset_email(): void
    {
        $operator = $this->createPlatformOperator();
        $tenant = Tenant::factory()->create();
        $targetUser = $this->createStandardUser($tenant);

        // Standard send
        $response = $this->actingAs($operator)
            ->withSession([
                'dentra_operator_active' => true,
                'dentra_operator_user_id' => $operator->id,
            ])
            ->postJson("/app/platform/accounts/{$targetUser->id}/send-reset-link", [
                'force' => false,
            ]);

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonStructure(['success', 'token', 'reset_url', 'email', 'expires_in_minutes']);

        $token1 = $response->json('token');
        $this->assertNotEmpty($token1);

        // Force resend creates fresh token
        $response2 = $this->actingAs($operator)
            ->withSession([
                'dentra_operator_active' => true,
                'dentra_operator_user_id' => $operator->id,
            ])
            ->postJson("/app/platform/accounts/{$targetUser->id}/send-reset-link", [
                'force' => true,
            ]);

        $response2->assertOk()
            ->assertJsonPath('success', true);

        $token2 = $response2->json('token');
        $this->assertNotEmpty($token2);
    }

    public function test_platform_operator_can_revoke_user_sessions(): void
    {
        $operator = $this->createPlatformOperator();
        $tenant = Tenant::factory()->create();
        $targetUser = $this->createStandardUser($tenant);

        $oldRememberToken = $targetUser->remember_token;

        $response = $this->actingAs($operator)
            ->withSession([
                'dentra_operator_active' => true,
                'dentra_operator_user_id' => $operator->id,
            ])
            ->postJson("/app/platform/accounts/{$targetUser->id}/revoke-sessions");

        $response->assertOk()
            ->assertJsonPath('success', true);

        $targetUser->refresh();
        $this->assertNotEquals($oldRememberToken, $targetUser->remember_token);

        $this->assertDatabaseHas('security_audit_events', [
            'actor_type' => 'platform_operator',
            'actor_id' => $operator->id,
            'action' => 'platform.account.sessions_revoked',
            'resource_id' => (string) $targetUser->id,
        ]);
    }

    public function test_platform_operator_can_update_workforce_role_and_primary_branch(): void
    {
        $operator = $this->createPlatformOperator();
        $tenant = Tenant::factory()->create();
        $branch = Branch::factory()->create(['tenant_id' => $tenant->id]);
        $targetUser = $this->createStandardUser($tenant, 'staff');

        $response = $this->actingAs($operator)
            ->withSession([
                'dentra_operator_active' => true,
                'dentra_operator_user_id' => $operator->id,
            ])
            ->patchJson("/app/platform/accounts/{$targetUser->id}/role", [
                'tenant_id' => $tenant->id,
                'role' => 'admin',
                'staff_category' => 'clinic_manager',
                'primary_branch_id' => $branch->id,
            ]);

        $response->assertOk()
            ->assertJsonPath('success', true);

        $membership = TenantMembership::where('tenant_id', $tenant->id)->where('user_id', $targetUser->id)->first();
        $this->assertNotNull($membership);
        $this->assertEquals('admin', $membership->role);
        $this->assertEquals('clinic_manager', $membership->staff_category);
        $this->assertEquals($branch->id, $membership->primary_branch_id);
    }

    public function test_platform_operator_can_retrieve_user_access_details(): void
    {
        $operator = $this->createPlatformOperator();
        $tenant = Tenant::factory()->create();
        $targetUser = $this->createStandardUser($tenant);

        $response = $this->actingAs($operator)
            ->withSession([
                'dentra_operator_active' => true,
                'dentra_operator_user_id' => $operator->id,
            ])
            ->getJson("/app/platform/accounts/{$targetUser->id}/details");

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('user.id', $targetUser->id)
            ->assertJsonStructure(['success', 'user' => ['id', 'name', 'email', 'status', 'role', 'memberships', 'recent_audits']]);
    }

    public function test_non_platform_user_is_denied(): void
    {
        $tenant = Tenant::factory()->create();
        $nonOperator = $this->createStandardUser($tenant, 'admin');
        $targetUser = $this->createStandardUser($tenant, 'doctor');

        $response = $this->actingAs($nonOperator)
            ->postJson("/app/platform/accounts/{$targetUser->id}/reset-password", [
                'password' => 'NewSecurePassword123!',
            ]);

        $response->assertForbidden();
    }

    public function test_user_can_reset_password_with_valid_token(): void
    {
        $tenant = Tenant::factory()->create();
        $user = $this->createStandardUser($tenant);

        $token = Password::broker()->createToken($user);

        $response = $this->post('/reset-password', [
            'token' => $token,
            'email' => $user->email,
            'password' => 'BrandNewPassword123!',
            'password_confirmation' => 'BrandNewPassword123!',
        ]);

        $response->assertRedirect('/login');

        $user->refresh();
        $this->assertTrue(Hash::check('BrandNewPassword123!', $user->password));

        // Token should be consumed and deleted
        $this->assertFalse(Password::broker()->tokenExists($user, $token));
    }
}

