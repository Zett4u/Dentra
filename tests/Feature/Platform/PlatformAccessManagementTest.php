<?php

declare(strict_types=1);

namespace Tests\Feature\Platform;

use App\Models\Branch;
use App\Models\ExternalIdentity;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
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

        // Standard send (for legacy local-auth user without Central identity)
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
            ->assertJsonPath('authority', 'local_legacy')
            ->assertJsonMissing(['token', 'reset_url'])
            ->assertJsonStructure(['success', 'authority', 'email', 'expires_in_minutes', 'message']);

        // Force resend creates fresh token internally without leaking raw token or URL
        $response2 = $this->actingAs($operator)
            ->withSession([
                'dentra_operator_active' => true,
                'dentra_operator_user_id' => $operator->id,
            ])
            ->postJson("/app/platform/accounts/{$targetUser->id}/send-reset-link", [
                'force' => true,
            ]);

        $response2->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonMissing(['token', 'reset_url']);
    }

    public function test_central_authenticated_user_enforces_xoftware_x_identity_authority_boundary(): void
    {
        $operator = $this->createPlatformOperator();
        $tenant = Tenant::factory()->create();
        $centralUser = $this->createStandardUser($tenant, 'admin');

        ExternalIdentity::create([
            'user_id' => $centralUser->id,
            'issuer' => 'xoftware_x',
            'subject' => 'usr_' . Str::uuid()->toString(),
            'email_at_link' => $centralUser->email,
        ]);

        $oldPasswordHash = $centralUser->password;

        // 1. Direct local password override MUST be rejected fail-closed
        $overrideResponse = $this->actingAs($operator)
            ->withSession([
                'dentra_operator_active' => true,
                'dentra_operator_user_id' => $operator->id,
            ])
            ->postJson("/app/platform/accounts/{$centralUser->id}/reset-password", [
                'password' => 'AttemptedLocalOverride123!',
                'require_password_change' => true,
                'revoke_sessions' => true,
            ]);

        $overrideResponse->assertStatus(422)
            ->assertJsonPath('code', 'CENTRAL_IDENTITY_GOVERNED');

        $centralUser->refresh();
        $this->assertSame($oldPasswordHash, $centralUser->password);

        // 2. Force resend MUST be rejected because Central M2M endpoint is unavailable
        $forceResponse = $this->actingAs($operator)
            ->withSession([
                'dentra_operator_active' => true,
                'dentra_operator_user_id' => $operator->id,
            ])
            ->postJson("/app/platform/accounts/{$centralUser->id}/send-reset-link", [
                'force' => true,
            ]);

        $forceResponse->assertStatus(422)
            ->assertJsonPath('code', 'CENTRAL_API_UNAVAILABLE');

        // 3. Standard recovery delegates to Central /api/v1/auth/forgot-password without exposing tokens
        Http::fake([
            '*/api/v1/auth/forgot-password' => Http::response(['message' => 'Reset link dispatched'], 200),
        ]);

        $recoveryResponse = $this->actingAs($operator)
            ->withSession([
                'dentra_operator_active' => true,
                'dentra_operator_user_id' => $operator->id,
            ])
            ->postJson("/app/platform/accounts/{$centralUser->id}/send-reset-link", [
                'force' => false,
            ]);

        $recoveryResponse->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('authority', 'xoftware_x')
            ->assertJsonMissing(['token', 'reset_url']);

        // 4. Local MFA reset MUST be rejected for Central identities
        $mfaResponse = $this->actingAs($operator)
            ->withSession([
                'dentra_operator_active' => true,
                'dentra_operator_user_id' => $operator->id,
            ])
            ->postJson("/app/platform/accounts/{$centralUser->id}/reset-mfa");

        $mfaResponse->assertStatus(422)
            ->assertJsonPath('code', 'CENTRAL_MFA_GOVERNED');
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

