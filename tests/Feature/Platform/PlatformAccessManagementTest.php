<?php

declare(strict_types=1);

namespace Tests\Feature\Platform;

use App\Models\Branch;
use App\Models\ExternalIdentity;
use App\Models\SatellitePairingTrust;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Str;
use Tests\TestCase;

class PlatformAccessManagementTest extends TestCase
{
    use DatabaseTransactions;

    private string $deploymentUuid;

    protected function setUp(): void
    {
        parent::setUp();

        $this->deploymentUuid = 'dep_test_pam_'.uniqid();

        $keypair = sodium_crypto_sign_keypair();
        $satSecretKey = sodium_crypto_sign_secretkey($keypair);
        $satPublicKey = sodium_crypto_sign_publickey($keypair);

        SatellitePairingTrust::create([
            'deployment_uuid' => $this->deploymentUuid,
            'deployment_name' => 'Test PAM Deployment',
            'pairing_status' => 'paired',
            'environment' => 'staging',
            'central_issuer' => 'https://identity.xoftware.app',
            'central_signing_kid' => 'kid:test-pam-1',
            'satellite_public_key' => base64_encode($satPublicKey),
            'satellite_private_key_ciphertext' => Crypt::encryptString(base64_encode($satSecretKey)),
            'paired_at' => now(),
        ]);

        Http::fake([
            '*/api/v1/satellite/operator-status*' => Http::response([
                'data' => [
                    'authorized' => true,
                    'status' => 'active',
                    'mfa_verified' => true,
                    'capability' => 'dentra.platform.manage',
                    'role' => 'platform_super_admin',
                    'deployment_uuid' => $this->deploymentUuid,
                    'environment' => 'testing',
                    'permission_version' => 1,
                ],
            ], 200),
        ]);
    }

    private function operatorSession(): array
    {
        return [
            'platform_operator_auth' => [
                'sub' => 'usr_superadmin_sub',
                'capability' => 'dentra.platform.manage',
                'role' => 'platform_super_admin',
                'deployment_uuid' => $this->deploymentUuid,
                'environment' => 'staging',
                'mfa_verified' => true,
                'verified_at' => now()->timestamp,
            ],
        ];
    }

    private function createTenant(): Tenant
    {
        return Tenant::create([
            'name' => 'Smile Center ' . uniqid(),
            'slug' => 'smile-' . uniqid(),
            'status' => 'active',
        ]);
    }

    private function createBranch(Tenant $tenant): Branch
    {
        return Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Main Branch ' . uniqid(),
            'slug' => 'branch-' . uniqid(),
            'status' => 'active',
        ]);
    }

    private function createPlatformOperator(): User
    {
        $op = User::create([
            'first_name' => 'Platform',
            'last_name' => 'Operator',
            'email' => 'operator.'.uniqid().'@xoftware.internal',
            'password' => bcrypt('password123'),
            'role' => 'system',
            'status' => 'active',
            'is_platform_operator' => true,
        ]);

        ExternalIdentity::create([
            'user_id' => $op->id,
            'issuer' => 'xoftware_x',
            'subject' => 'usr_superadmin_sub',
            'status' => 'active',
            'linked_at' => now(),
        ]);

        return $op;
    }

    private function createStandardUser(Tenant $tenant, string $role = 'doctor'): User
    {
        $user = User::create([
            'first_name' => 'Standard',
            'last_name' => 'User',
            'email' => 'user.'.uniqid().'@clinic.test',
            'password' => bcrypt('password123'),
            'role' => $role,
            'status' => 'active',
            'is_platform_operator' => false,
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
        $tenant = $this->createTenant();
        $targetUser = $this->createStandardUser($tenant, 'doctor');

        $oldPasswordHash = $targetUser->password;

        $response = $this->actingAs($operator)
            ->withSession($this->operatorSession())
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
        $tenant = $this->createTenant();
        $targetUser = $this->createStandardUser($tenant);

        $response = $this->actingAs($operator)
            ->withSession($this->operatorSession())
            ->postJson("/app/platform/accounts/{$targetUser->id}/reset-password", [
                'password' => 'short',
            ]);

        $response->assertStatus(422);
    }

    public function test_platform_operator_can_send_and_force_resend_password_reset_email(): void
    {
        $operator = $this->createPlatformOperator();
        $tenant = $this->createTenant();
        $targetUser = $this->createStandardUser($tenant);

        // Standard send (for legacy local-auth user without Central identity)
        $response = $this->actingAs($operator)
            ->withSession($this->operatorSession())
            ->postJson("/app/platform/accounts/{$targetUser->id}/send-reset-link", [
                'force' => false,
            ]);

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('identity_authority', 'local_legacy')
            ->assertJsonMissing(['token', 'reset_url'])
            ->assertJsonStructure(['success', 'identity_authority', 'email', 'expires_in_minutes', 'message']);

        // Force resend creates fresh token internally without leaking raw token or URL
        $response2 = $this->actingAs($operator)
            ->withSession($this->operatorSession())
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
        $tenant = $this->createTenant();
        $centralUser = $this->createStandardUser($tenant, 'admin');

        ExternalIdentity::create([
            'user_id' => $centralUser->id,
            'issuer' => 'xoftware_x',
            'subject' => 'usr_' . Str::uuid()->toString(),
            'email_at_link' => $centralUser->email,
            'linked_at' => now(),
        ]);

        $oldPasswordHash = $centralUser->password;

        // 1. Direct local password override MUST be rejected fail-closed
        $overrideResponse = $this->actingAs($operator)
            ->withSession($this->operatorSession())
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
            ->withSession($this->operatorSession())
            ->postJson("/app/platform/accounts/{$centralUser->id}/send-reset-link", [
                'force' => true,
            ]);

        $forceResponse->assertStatus(422)
            ->assertJsonPath('code', 'CENTRAL_API_UNAVAILABLE');

        // 3. Standard recovery delegates to Central /api/v1/auth/forgot-password without exposing tokens
        Http::fake([
            '*/api/v1/satellite/operator-status*' => Http::response([
                'data' => [
                    'authorized' => true,
                    'status' => 'active',
                    'mfa_verified' => true,
                    'capability' => 'dentra.platform.manage',
                    'role' => 'platform_super_admin',
                    'deployment_uuid' => $this->deploymentUuid,
                    'environment' => 'testing',
                    'permission_version' => 1,
                ],
            ], 200),
            '*/api/v1/auth/forgot-password' => Http::response(['message' => 'Reset link dispatched'], 200),
        ]);

        $recoveryResponse = $this->actingAs($operator)
            ->withSession($this->operatorSession())
            ->postJson("/app/platform/accounts/{$centralUser->id}/send-reset-link", [
                'force' => false,
            ]);

        $recoveryResponse->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('identity_authority', 'xoftware_x')
            ->assertJsonMissing(['token', 'reset_url']);

        // 4. Local MFA reset MUST be rejected for Central identities
        $mfaResponse = $this->actingAs($operator)
            ->withSession($this->operatorSession())
            ->postJson("/app/platform/accounts/{$centralUser->id}/reset-mfa");

        $mfaResponse->assertStatus(422)
            ->assertJsonPath('code', 'CENTRAL_MFA_GOVERNED');
    }

    public function test_platform_operator_can_revoke_user_sessions(): void
    {
        $operator = $this->createPlatformOperator();
        $tenant = $this->createTenant();
        $targetUser = $this->createStandardUser($tenant);

        $oldRememberToken = $targetUser->remember_token;

        $response = $this->actingAs($operator)
            ->withSession($this->operatorSession())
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
        $tenant = $this->createTenant();
        $branch = $this->createBranch($tenant);
        $targetUser = $this->createStandardUser($tenant, 'staff');

        $response = $this->actingAs($operator)
            ->withSession($this->operatorSession())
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
        $tenant = $this->createTenant();
        $targetUser = $this->createStandardUser($tenant);

        $response = $this->actingAs($operator)
            ->withSession($this->operatorSession())
            ->getJson("/app/platform/accounts/{$targetUser->id}/details");

        $response->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('user.id', $targetUser->id)
            ->assertJsonStructure(['success', 'user' => ['id', 'name', 'email', 'status', 'role', 'memberships', 'recent_audits']]);
    }

    public function test_non_platform_user_is_denied(): void
    {
        $tenant = $this->createTenant();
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
        $tenant = $this->createTenant();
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

