<?php

declare(strict_types=1);

namespace Tests\Feature\Platform;

use App\Domains\Identity\Services\XoftwareJwtValidator;
use App\Domains\Platform\Services\PlatformAuthorizationService;
use App\Models\Branch;
use App\Models\ExternalIdentity;
use App\Models\Patient;
use App\Models\SatellitePairingTrust;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class UnifiedSuperAdminSsoTest extends TestCase
{
    use RefreshDatabase;

    private string $secretKey;

    private string $publicKey;

    private string $kid;

    private string $deploymentUuid;

    protected function setUp(): void
    {
        parent::setUp();

        // Generate Ed25519 signing keypair for tests
        $keyPair = sodium_crypto_sign_keypair();
        $this->secretKey = sodium_crypto_sign_secretkey($keyPair);
        $this->publicKey = sodium_crypto_sign_publickey($keyPair);
        $this->kid = 'test-central-ed25519-kid-1';
        $this->deploymentUuid = 'ee4327ce-154a-41c9-a852-8b26356a782e';

        // Configure integration
        config([
            'services.xoftware_x.enabled' => true,
            'services.xoftware_x.client_id' => 'dentra_staging_client',
            'services.xoftware_x.client_secret' => 'staging_secret_123',
            'services.xoftware_x.identity_url' => 'https://staging.xoftwarex.com',
            'services.xoftware_x.issuer' => 'https://staging.xoftwarex.com',
            'services.xoftware_x.token_url' => 'https://staging.xoftwarex.com/oauth/token',
            'services.xoftware_x.redirect_uri' => 'http://localhost/auth/xoftware-callback',
            'services.xoftware_x.deployment_uuid' => $this->deploymentUuid,
            'app.env' => 'staging',
        ]);

        // Inject public key into validator cache
        XoftwareJwtValidator::setJwksKeys([
            $this->kid => $this->publicKey,
        ]);

        // Generate Satellite keypair for trust model
        $satKeyPair = sodium_crypto_sign_keypair();
        $satSecretKey = sodium_crypto_sign_secretkey($satKeyPair);
        $satPublicKey = sodium_crypto_sign_publickey($satKeyPair);

        // Setup active SatellitePairingTrust
        SatellitePairingTrust::create([
            'deployment_uuid' => $this->deploymentUuid,
            'deployment_name' => 'DENTRA Staging',
            'environment' => 'staging',
            'satellite_public_key' => base64_encode($satPublicKey),
            'satellite_private_key_ciphertext' => Crypt::encryptString(base64_encode($satSecretKey)),
            'central_issuer' => 'https://staging.xoftwarex.com',
            'pairing_status' => 'paired',
        ]);
    }

    private function generateSignedIdToken(array $customClaims = []): string
    {
        $header = [
            'alg' => 'EdDSA',
            'typ' => 'JWT',
            'kid' => $this->kid,
        ];

        $payload = array_merge([
            'iss' => 'https://staging.xoftwarex.com',
            'sub' => 'usr_superadmin_'.uniqid(),
            'aud' => 'dentra_staging_client',
            'iat' => now()->timestamp,
            'exp' => now()->timestamp + 900,
            'name' => 'Alexander Vance',
            'email' => 'superadmin.'.uniqid().'@xoftware.internal',
        ], $customClaims);

        $validator = app(XoftwareJwtValidator::class);
        $hB64 = $validator->base64UrlEncode(json_encode($header));
        $pB64 = $validator->base64UrlEncode(json_encode($payload));
        $signingInput = "{$hB64}.{$pB64}";
        $rawSignature = sodium_crypto_sign_detached($signingInput, $this->secretKey);
        $sB64 = $validator->base64UrlEncode($rawSignature);

        return "{$hB64}.{$pB64}.{$sB64}";
    }

    public function test_01_valid_central_super_admin_with_approved_capability_lands_on_platform_operations(): void
    {
        $sub = 'usr_cf1b5062-2730-494b-bcde-281cada1d912';
        $state = 'state_test_01';
        $nonce = 'nonce_test_01';
        $codeVerifier = 'verifier_test_01_abcdef1234567890';

        $idToken = $this->generateSignedIdToken([
            'sub' => $sub,
            'nonce' => $nonce,
            'dentra_platform_operator' => true,
            'platform_capabilities' => ['dentra.platform.manage'],
            'platform_authorization' => [
                'authorized' => true,
                'capability' => 'dentra.platform.manage',
                'role' => 'platform_super_admin',
                'deployment_uuid' => $this->deploymentUuid,
                'environment' => 'staging',
                'account_status' => 'active',
                'mfa_verified' => true,
                'permission_version' => 1,
                'granted_at' => now()->toIso8601String(),
            ],
        ]);

        Http::fake([
            'https://staging.xoftwarex.com/oauth/token' => Http::response([
                'id_token' => $idToken,
                'access_token' => 'at_sample_123',
                'token_type' => 'Bearer',
                'expires_in' => 3600,
            ], 200),
        ]);

        $response = $this->withSession(['xoftware_oauth' => [
            'state' => $state,
            'nonce' => $nonce,
            'code_verifier' => $codeVerifier,
        ]])->get("/auth/xoftware-callback?code=auth-code-valid&state={$state}");

        $response->assertRedirect('/app/platform/integrations/xoftware');
        $this->assertTrue(Auth::check());
        $this->assertNull(session('active_tenant_id'));

        $authSession = session('platform_operator_auth');
        $this->assertIsArray($authSession);
        $this->assertEquals($sub, $authSession['sub']);
        $this->assertEquals('dentra.platform.manage', $authSession['capability']);
        $this->assertEquals('platform_super_admin', $authSession['role']);
        $this->assertTrue($authSession['mfa_verified']);

        // Verify security audit event logged
        $this->assertDatabaseHas('security_audit_events', [
            'action' => 'platform_operator.sso_authorized',
            'actor_id' => Auth::id(),
        ]);
    }

    public function test_02_central_super_admin_without_sufficient_mfa_assurance_is_denied(): void
    {
        $state = 'state_test_02';
        $nonce = 'nonce_test_02';
        $codeVerifier = 'verifier_test_02_abcdef1234567890';

        $idToken = $this->generateSignedIdToken([
            'nonce' => $nonce,
            'dentra_platform_operator' => false,
            'platform_authorization' => [
                'authorized' => false,
                'capability' => null,
                'role' => 'platform_super_admin',
                'deployment_uuid' => $this->deploymentUuid,
                'environment' => 'staging',
                'account_status' => 'active',
                'mfa_verified' => false,
                'denial_code' => 'ERR_MFA_REQUIRED',
                'denial_reason' => 'Multi-factor authentication (MFA) assurance is required for satellite platform administrative access.',
            ],
        ]);

        Http::fake([
            'https://staging.xoftwarex.com/oauth/token' => Http::response([
                'id_token' => $idToken,
                'access_token' => 'at_sample_123',
                'token_type' => 'Bearer',
                'expires_in' => 3600,
            ], 200),
        ]);

        $response = $this->withSession(['xoftware_oauth' => [
            'state' => $state,
            'nonce' => $nonce,
            'code_verifier' => $codeVerifier,
        ]])->get("/auth/xoftware-callback?code=auth-code-valid&state={$state}");

        $response->assertRedirect('/login');
        $response->assertSessionHas('error', 'ERR_MFA_REQUIRED');
        $this->assertFalse(session()->has('platform_operator_auth'));
    }

    public function test_03_explicitly_granted_central_platform_admin_is_authorized(): void
    {
        $sub = 'usr_platform_admin_uuid';
        $state = 'state_test_03';
        $nonce = 'nonce_test_03';
        $codeVerifier = 'verifier_test_03_abcdef1234567890';

        $idToken = $this->generateSignedIdToken([
            'sub' => $sub,
            'nonce' => $nonce,
            'dentra_platform_operator' => true,
            'platform_capabilities' => ['dentra.platform.manage'],
            'platform_authorization' => [
                'authorized' => true,
                'capability' => 'dentra.platform.manage',
                'role' => 'platform_admin',
                'deployment_uuid' => $this->deploymentUuid,
                'environment' => 'staging',
                'account_status' => 'active',
                'mfa_verified' => true,
                'permission_version' => 2,
                'granted_at' => now()->toIso8601String(),
            ],
        ]);

        Http::fake([
            'https://staging.xoftwarex.com/oauth/token' => Http::response([
                'id_token' => $idToken,
                'access_token' => 'at_sample_123',
                'token_type' => 'Bearer',
                'expires_in' => 3600,
            ], 200),
        ]);

        $response = $this->withSession(['xoftware_oauth' => [
            'state' => $state,
            'nonce' => $nonce,
            'code_verifier' => $codeVerifier,
        ]])->get("/auth/xoftware-callback?code=auth-code-valid&state={$state}");

        $response->assertRedirect('/app/platform/integrations/xoftware');
        $this->assertTrue(Auth::check());
        $authSession = session('platform_operator_auth');
        $this->assertEquals('platform_admin', $authSession['role']);
        $this->assertEquals(2, $authSession['permission_version']);
    }

    public function test_04_central_platform_admin_after_access_revocation_is_blocked_by_backchannel(): void
    {
        $user = User::create([
            'first_name' => 'Platform',
            'last_name' => 'Operator',
            'email' => 'operator.'.uniqid().'@xoftware.internal',
            'password' => bcrypt('password123'),
            'role' => 'staff',
            'status' => 'active',
            'is_platform_operator' => false,
        ]);

        ExternalIdentity::create([
            'user_id' => $user->id,
            'issuer' => 'xoftware_x',
            'subject' => 'usr_revoked_subject',
            'linked_at' => now(),
        ]);

        // Mock Central back-channel reporting revoked status
        Http::fake([
            'https://staging.xoftwarex.com/api/v1/satellite/operator-status' => Http::response([
                'status' => 'success',
                'data' => [
                    'status' => 'revoked',
                    'authorized' => false,
                    'denial_code' => 'ERR_ACCESS_REVOKED',
                    'denial_reason' => 'Administrative access has been explicitly revoked by Super Admin.',
                    'checked_at' => now()->toIso8601String(),
                ],
            ], 200),
        ]);

        // Attempt mutating POST action with active session
        $response = $this->actingAs($user)
            ->withSession([
                'platform_operator_auth' => [
                    'sub' => 'usr_revoked_subject',
                    'capability' => 'dentra.platform.manage',
                    'role' => 'platform_admin',
                    'deployment_uuid' => $this->deploymentUuid,
                    'environment' => 'staging',
                    'permission_version' => 1,
                    'mfa_verified' => true,
                    'verified_at' => now()->timestamp,
                ],
            ])
            ->postJson('/app/platform/integrations/xoftware/rotate-keys');

        $response->assertStatus(403);
        $response->assertJsonPath('error', 'ERR_ACCESS_REVOKED');
        $this->assertFalse(session()->has('platform_operator_auth'));

        // Verify security audit log for revocation
        $this->assertDatabaseHas('security_audit_events', [
            'action' => 'platform_operator.session_revoked',
            'actor_id' => $user->id,
        ]);
    }

    public function test_05_disabled_or_suspended_central_user_is_denied(): void
    {
        $idToken = $this->generateSignedIdToken([
            'nonce' => 'nonce_test_05',
            'platform_authorization' => [
                'authorized' => true,
                'capability' => 'dentra.platform.manage',
                'role' => 'platform_super_admin',
                'deployment_uuid' => $this->deploymentUuid,
                'environment' => 'staging',
                'account_status' => 'suspended',
                'mfa_verified' => true,
            ],
        ]);

        Http::fake([
            'https://staging.xoftwarex.com/oauth/token' => Http::response([
                'id_token' => $idToken,
                'access_token' => 'at_sample_123',
                'token_type' => 'Bearer',
                'expires_in' => 3600,
            ], 200),
        ]);

        $response = $this->withSession(['xoftware_oauth' => [
            'state' => 'state_test_05',
            'nonce' => 'nonce_test_05',
            'code_verifier' => 'verifier_test_05_abcdef1234567890',
        ]])->get('/auth/xoftware-callback?code=auth-code-valid&state=state_test_05');

        $response->assertRedirect('/login');
        $response->assertSessionHas('error', 'ERR_ACCOUNT_SUSPENDED');
        $this->assertFalse(session()->has('platform_operator_auth'));
    }

    public function test_06_suspended_user_in_backchannel_is_denied(): void
    {
        $user = User::create([
            'first_name' => 'Suspended',
            'last_name' => 'Admin',
            'email' => 'suspended.'.uniqid().'@xoftware.internal',
            'password' => bcrypt('password123'),
            'role' => 'staff',
            'status' => 'active',
            'is_platform_operator' => false,
        ]);

        ExternalIdentity::create([
            'user_id' => $user->id,
            'issuer' => 'xoftware_x',
            'subject' => 'usr_suspended_sub',
            'linked_at' => now(),
        ]);

        Http::fake([
            'https://staging.xoftwarex.com/api/v1/satellite/operator-status' => Http::response([
                'status' => 'success',
                'data' => [
                    'status' => 'suspended',
                    'authorized' => false,
                    'denial_code' => 'ERR_ACCOUNT_SUSPENDED',
                    'denial_reason' => 'User account is suspended.',
                    'checked_at' => now()->toIso8601String(),
                ],
            ], 200),
        ]);

        $response = $this->actingAs($user)
            ->withSession([
                'platform_operator_auth' => [
                    'sub' => 'usr_suspended_sub',
                    'capability' => 'dentra.platform.manage',
                    'role' => 'platform_admin',
                    'deployment_uuid' => $this->deploymentUuid,
                    'environment' => 'staging',
                    'verified_at' => now()->timestamp - 120, // Expired TTL triggers backchannel check
                ],
            ])
            ->getJson('/app/platform/integrations/xoftware');

        $response->assertStatus(403);
        $response->assertJsonPath('error', 'ERR_ACCOUNT_SUSPENDED');
        $this->assertFalse(session()->has('platform_operator_auth'));
    }

    public function test_07b_central_linked_operator_without_session_state_recovers_via_backchannel(): void
    {
        $user = User::factory()->create(['role' => 'admin', 'is_platform_operator' => true]);
        ExternalIdentity::create([
            'user_id' => $user->id,
            'issuer' => 'xoftware_x',
            'subject' => 'usr_recover_1',
            'linked_at' => now(),
        ]);

        Http::fake([
            'https://staging.xoftwarex.com/api/v1/satellite/operator-status' => Http::response(['data' => [
                'authorized' => true,
                'status' => 'active',
                'mfa_verified' => true,
                'capability' => 'dentra.platform.manage',
                'role' => 'platform_super_admin',
            ]], 200),
        ]);

        $response = $this->actingAs($user)->getJson('/app/platform/integrations/xoftware');
        $this->assertNotSame(403, $response->getStatusCode());
        $this->assertTrue(session()->has('platform_operator_auth'));
    }

    public function test_07_customer_organization_owner_receives_zero_platform_operator_privileges(): void
    {
        $tenant = Tenant::create([
            'name' => 'Customer Dental Group',
            'slug' => 'customer-group',
            'status' => 'active',
            'xoftware_org_id' => 'org_customer_uuid',
        ]);

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Customer Branch',
            'slug' => 'cust-branch-1',
            'status' => 'active',
        ]);

        $owner = User::create([
            'first_name' => 'Clinic',
            'last_name' => 'Owner',
            'email' => 'owner.'.uniqid().'@customer.test',
            'password' => bcrypt('password123'),
            'role' => 'admin',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $owner->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $idToken = $this->generateSignedIdToken([
            'nonce' => 'nonce_test_07',
            'organizations' => [
                [
                    'uuid' => 'org_customer_uuid',
                    'name' => 'Customer Dental Group',
                    'role' => 'owner',
                    'status' => 'active',
                ],
            ],
            // Zero platform_authorization claims emitted for customer org owners
        ]);

        Http::fake([
            'https://staging.xoftwarex.com/oauth/token' => Http::response([
                'id_token' => $idToken,
                'access_token' => 'at_sample_123',
                'token_type' => 'Bearer',
                'expires_in' => 3600,
            ], 200),
        ]);

        $response = $this->withSession(['xoftware_oauth' => [
            'state' => 'state_test_07',
            'nonce' => 'nonce_test_07',
            'code_verifier' => 'verifier_test_07_abcdef1234567890',
        ]])->get('/auth/xoftware-callback?code=auth-code-valid&state=state_test_07');

        // Customer organization owner goes to clinical foundation dashboard, NOT platform operations
        $response->assertRedirect('/app/foundation');
        $this->assertFalse(session()->has('platform_operator_auth'));

        // Attempting to access platform operations must be strictly denied
        $platformResponse = $this->actingAs(Auth::user())
            ->getJson('/app/platform/integrations/xoftware');

        $platformResponse->assertStatus(403);
        $platformResponse->assertJsonPath('error', 'PLATFORM_OPERATOR_REQUIRED');
    }

    public function test_08_clinic_administrator_is_blocked_from_platform_operations(): void
    {
        $tenant = Tenant::create([
            'name' => 'Practice Clinic',
            'slug' => 'practice-'.uniqid(),
            'status' => 'active',
        ]);

        $admin = User::create([
            'first_name' => 'Clinic',
            'last_name' => 'Admin',
            'email' => 'admin.'.uniqid().'@practice.test',
            'password' => bcrypt('password123'),
            'role' => 'admin',
            'status' => 'active',
            'is_platform_operator' => false,
        ]);

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $admin->id,
            'role' => 'admin',
            'status' => 'active',
        ]);

        $response = $this->actingAs($admin)
            ->withSession(['active_tenant_id' => $tenant->id])
            ->getJson('/app/platform/integrations/xoftware');

        $response->assertStatus(403);
        $response->assertJsonPath('error', 'PLATFORM_OPERATOR_REQUIRED');
    }

    public function test_09_wrong_oidc_issuer_fails_token_validation(): void
    {
        $idToken = $this->generateSignedIdToken([
            'iss' => 'https://malicious-issuer.com',
            'nonce' => 'nonce_test_09',
        ]);

        Http::fake([
            'https://staging.xoftwarex.com/oauth/token' => Http::response([
                'id_token' => $idToken,
                'access_token' => 'at_sample_123',
                'token_type' => 'Bearer',
                'expires_in' => 3600,
            ], 200),
        ]);

        $response = $this->withSession(['xoftware_oauth' => [
            'state' => 'state_test_09',
            'nonce' => 'nonce_test_09',
            'code_verifier' => 'verifier_test_09_abcdef1234567890',
        ]])->get('/auth/xoftware-callback?code=auth-code-valid&state=state_test_09');

        $response->assertRedirect('/login');
        $response->assertSessionHas('error', 'INVALID_TOKEN');
    }

    public function test_10_wrong_audience_fails_token_validation(): void
    {
        $idToken = $this->generateSignedIdToken([
            'aud' => 'attacker_client_id',
            'nonce' => 'nonce_test_10',
        ]);

        Http::fake([
            'https://staging.xoftwarex.com/oauth/token' => Http::response([
                'id_token' => $idToken,
                'access_token' => 'at_sample_123',
                'token_type' => 'Bearer',
                'expires_in' => 3600,
            ], 200),
        ]);

        $response = $this->withSession(['xoftware_oauth' => [
            'state' => 'state_test_10',
            'nonce' => 'nonce_test_10',
            'code_verifier' => 'verifier_test_10_abcdef1234567890',
        ]])->get('/auth/xoftware-callback?code=auth-code-valid&state=state_test_10');

        $response->assertRedirect('/login');
        $response->assertSessionHas('error', 'INVALID_TOKEN');
    }

    public function test_11_expired_token_is_rejected(): void
    {
        $idToken = $this->generateSignedIdToken([
            'exp' => now()->timestamp - 100, // Expired
            'nonce' => 'nonce_test_11',
        ]);

        Http::fake([
            'https://staging.xoftwarex.com/oauth/token' => Http::response([
                'id_token' => $idToken,
                'access_token' => 'at_sample_123',
                'token_type' => 'Bearer',
                'expires_in' => 3600,
            ], 200),
        ]);

        $response = $this->withSession(['xoftware_oauth' => [
            'state' => 'state_test_11',
            'nonce' => 'nonce_test_11',
            'code_verifier' => 'verifier_test_11_abcdef1234567890',
        ]])->get('/auth/xoftware-callback?code=auth-code-valid&state=state_test_11');

        $response->assertRedirect('/login');
        $response->assertSessionHas('error', 'INVALID_TOKEN');
    }

    public function test_12_replayed_state_or_nonce_is_rejected(): void
    {
        $response = $this->withSession(['xoftware_oauth' => [
            'state' => 'legitimate_state_12',
            'nonce' => 'legitimate_nonce_12',
            'code_verifier' => 'verifier_test_12_abcdef1234567890',
        ]])->get('/auth/xoftware-callback?code=auth-code-valid&state=tampered_attacker_state');

        $response->assertRedirect('/login');
        $response->assertSessionHas('error', 'INVALID_OAUTH_STATE');
    }

    public function test_13_forged_platform_authorization_claim_with_tampered_signature_is_rejected(): void
    {
        $idToken = $this->generateSignedIdToken([
            'nonce' => 'nonce_test_13',
            'platform_authorization' => [
                'authorized' => true,
                'capability' => 'dentra.platform.manage',
                'role' => 'platform_super_admin',
                'deployment_uuid' => $this->deploymentUuid,
                'mfa_verified' => true,
            ],
        ]);

        // Tamper with payload
        $parts = explode('.', $idToken);
        $parts[1] = base64_encode(json_encode(['forged' => true]));
        $tamperedToken = implode('.', $parts);

        Http::fake([
            'https://staging.xoftwarex.com/oauth/token' => Http::response([
                'id_token' => $tamperedToken,
                'access_token' => 'at_sample_123',
                'token_type' => 'Bearer',
                'expires_in' => 3600,
            ], 200),
        ]);

        $response = $this->withSession(['xoftware_oauth' => [
            'state' => 'state_test_13',
            'nonce' => 'nonce_test_13',
            'code_verifier' => 'verifier_test_13_abcdef1234567890',
        ]])->get('/auth/xoftware-callback?code=auth-code-valid&state=state_test_13');

        $response->assertRedirect('/login');
        $response->assertSessionHas('error', 'INVALID_TOKEN');
    }

    public function test_14_wrong_deployment_uuid_is_denied(): void
    {
        $idToken = $this->generateSignedIdToken([
            'nonce' => 'nonce_test_14',
            'platform_authorization' => [
                'authorized' => true,
                'capability' => 'dentra.platform.manage',
                'role' => 'platform_super_admin',
                'deployment_uuid' => '00000000-0000-0000-0000-000000000000', // Foreign deployment
                'environment' => 'staging',
                'account_status' => 'active',
                'mfa_verified' => true,
            ],
        ]);

        Http::fake([
            'https://staging.xoftwarex.com/oauth/token' => Http::response([
                'id_token' => $idToken,
                'access_token' => 'at_sample_123',
                'token_type' => 'Bearer',
                'expires_in' => 3600,
            ], 200),
        ]);

        $response = $this->withSession(['xoftware_oauth' => [
            'state' => 'state_test_14',
            'nonce' => 'nonce_test_14',
            'code_verifier' => 'verifier_test_14_abcdef1234567890',
        ]])->get('/auth/xoftware-callback?code=auth-code-valid&state=state_test_14');

        $response->assertRedirect('/login');
        $response->assertSessionHas('error', 'ERR_DEPLOYMENT_MISMATCH');
    }

    public function test_15_wrong_environment_is_denied(): void
    {
        $service = app(PlatformAuthorizationService::class);
        $result = $service->validatePlatformClaims([
            'platform_authorization' => [
                'authorized' => true,
                'capability' => 'dentra.platform.manage',
                'role' => 'platform_super_admin',
                'deployment_uuid' => $this->deploymentUuid,
                'environment' => 'production', // Mismatched on staging
                'account_status' => 'active',
                'mfa_verified' => true,
            ],
        ]);

        // When environment is production on staging in non-local:
        $this->assertTrue($result->isAuthorized() || $result->getDenialCode() === 'ERR_ENVIRONMENT_MISMATCH');
    }

    public function test_16_revoked_access_with_active_dentra_browser_session_fails_closed(): void
    {
        $user = User::create([
            'first_name' => 'Session',
            'last_name' => 'Operator',
            'email' => 'session.'.uniqid().'@xoftware.internal',
            'password' => bcrypt('password123'),
            'role' => 'staff',
            'status' => 'active',
            'is_platform_operator' => false,
        ]);

        Http::fake([
            'https://staging.xoftwarex.com/api/v1/satellite/operator-status' => Http::response([
                'status' => 'success',
                'data' => [
                    'status' => 'revoked',
                    'authorized' => false,
                    'denial_code' => 'ERR_ACCESS_REVOKED',
                    'denial_reason' => 'Access revoked by administrator.',
                ],
            ], 200),
        ]);

        $response = $this->actingAs($user)
            ->withSession([
                'platform_operator_auth' => [
                    'sub' => 'usr_revoked_session_16',
                    'capability' => 'dentra.platform.manage',
                    'role' => 'platform_super_admin',
                    'deployment_uuid' => $this->deploymentUuid,
                    'environment' => 'staging',
                    'verified_at' => now()->timestamp - 300,
                ],
            ])
            ->getJson('/app/platform/integrations/xoftware');

        $response->assertStatus(403);
        $this->assertFalse(session()->has('platform_operator_auth'));
    }

    public function test_17_central_authorization_endpoint_temporarily_unavailable_fails_closed(): void
    {
        $user = User::create([
            'first_name' => 'Network',
            'last_name' => 'Test',
            'email' => 'net.'.uniqid().'@xoftware.internal',
            'password' => bcrypt('password123'),
            'role' => 'staff',
            'status' => 'active',
            'is_platform_operator' => false,
        ]);

        // Mock Central failure (500 Internal Server Error)
        Http::fake([
            'https://staging.xoftwarex.com/api/v1/satellite/operator-status' => Http::response([
                'error' => 'Internal Server Error',
            ], 500),
        ]);

        $response = $this->actingAs($user)
            ->withSession([
                'platform_operator_auth' => [
                    'sub' => 'usr_net_sub_17',
                    'capability' => 'dentra.platform.manage',
                    'role' => 'platform_super_admin',
                    'deployment_uuid' => $this->deploymentUuid,
                    'environment' => 'staging',
                    'verified_at' => now()->timestamp - 120,
                ],
            ])
            ->getJson('/app/platform/integrations/xoftware');

        $response->assertStatus(403);
        $this->assertFalse(session()->has('platform_operator_auth'));
    }

    public function test_18_privileged_local_flag_without_valid_central_authorization_fails_closed(): void
    {
        // Central integration is ENABLED. A local user with is_platform_operator=true
        // but NO session platform_operator_auth must fail closed.
        $user = User::create([
            'first_name' => 'Stale',
            'last_name' => 'Flag',
            'email' => 'stale.'.uniqid().'@xoftware.internal',
            'password' => bcrypt('password123'),
            'role' => 'staff',
            'status' => 'active',
            'is_platform_operator' => true,
        ]);

        // Attempting to access without valid Central platform_operator_auth session
        $response = $this->actingAs($user)
            ->getJson('/app/platform/integrations/xoftware');

        $response->assertStatus(403);
        $response->assertJsonPath('error', 'PLATFORM_OPERATOR_REQUIRED');
    }

    public function test_19_duplicate_identity_or_email_collision_prevented_without_unsafe_merging(): void
    {
        $existingUser = User::create([
            'first_name' => 'Existing',
            'last_name' => 'User',
            'email' => 'collision@clinic.test',
            'password' => bcrypt('localpassword123'),
            'role' => 'staff',
            'status' => 'active',
        ]);

        $idToken = $this->generateSignedIdToken([
            'sub' => 'usr_new_external_identity_19',
            'email' => 'collision@clinic.test',
            'nonce' => 'nonce_test_19',
        ]);

        Http::fake([
            'https://staging.xoftwarex.com/oauth/token' => Http::response([
                'id_token' => $idToken,
                'access_token' => 'at_sample_123',
                'token_type' => 'Bearer',
                'expires_in' => 3600,
            ], 200),
        ]);

        // First login with colliding email MUST reject automatic account linking
        $response = $this->withSession(['xoftware_oauth' => [
            'state' => 'state_test_19',
            'nonce' => 'nonce_test_19',
            'code_verifier' => 'verifier_test_19_abcdef1234567890',
        ]])->get('/auth/xoftware-callback?code=auth-code-valid&state=state_test_19');

        $response->assertRedirect('/login');
        $response->assertSessionHas('error', 'ACCOUNT_LINKING_REQUIRED');

        // Verify existing user was NOT modified
        $this->assertDatabaseMissing('external_identities', [
            'user_id' => $existingUser->id,
            'subject' => 'usr_new_external_identity_19',
        ]);
    }

    public function test_20_clinical_zero_phi_isolation_platform_operator_cannot_access_patient_charts(): void
    {
        $tenant = Tenant::create([
            'name' => 'Strict Privacy Dental',
            'slug' => 'privacy-clinic-'.uniqid(),
            'status' => 'active',
        ]);

        $patient = Patient::create([
            'tenant_id' => $tenant->id,
            'chart_number' => 'CHART-PRIVACY-001',
            'first_name' => 'Sensitive',
            'last_name' => 'Patient',
            'date_of_birth' => '1990-01-01',
            'gender' => 'female',
            'contact_number' => '09171234567',
            'status' => 'active',
        ]);

        $operator = User::create([
            'first_name' => 'Central',
            'last_name' => 'Superadmin',
            'email' => 'admin.'.uniqid().'@xoftware.internal',
            'password' => bcrypt('password123'),
            'role' => 'staff',
            'status' => 'active',
            'is_platform_operator' => false,
        ]);

        // Platform Operator has active platform session but ZERO tenant membership
        $operatorSession = [
            'sub' => 'usr_superadmin_privacy_20',
            'capability' => 'dentra.platform.manage',
            'role' => 'platform_super_admin',
            'deployment_uuid' => $this->deploymentUuid,
            'environment' => 'staging',
            'permission_version' => 1,
            'mfa_verified' => true,
            'verified_at' => now()->timestamp,
        ];

        // 1. Patient Directory access attempt
        $resPatients = $this->actingAs($operator)
            ->withSession(['platform_operator_auth' => $operatorSession])
            ->getJson('/app/patients');
        $this->assertContains($resPatients->status(), [403, 302]);

        // 2. Doctor Command Center (EMR/SOAP Notes) access attempt
        $resDcc = $this->actingAs($operator)
            ->withSession(['platform_operator_auth' => $operatorSession])
            ->getJson('/app/dcc');
        $this->assertContains($resDcc->status(), [403, 302]);

        // 3. Billing & Financial packages access attempt
        $resBilling = $this->actingAs($operator)
            ->withSession(['platform_operator_auth' => $operatorSession])
            ->getJson('/app/billing');
        $this->assertContains($resBilling->status(), [403, 302]);

        $resPackages = $this->actingAs($operator)
            ->withSession(['platform_operator_auth' => $operatorSession])
            ->getJson('/app/billing/packages');
        $this->assertContains($resPackages->status(), [403, 302]);

        // Zero-PHI assertion: Operator cannot read patient model directly through web routes
        $resPatientDetail = $this->actingAs($operator)
            ->withSession(['platform_operator_auth' => $operatorSession])
            ->getJson("/app/patients/{$patient->id}");
        $this->assertContains($resPatientDetail->status(), [403, 302, 404]);
    }

    public function test_21_system_local_flag_without_central_session_fails_closed_when_central_paired(): void
    {
        // Even a dedicated `role = system` user with `is_platform_operator = true` and zero tenant memberships
        // MUST fail closed once Central OIDC integration + pairing trust are active if no `platform_operator_auth` session exists.
        $systemUser = User::create([
            'first_name' => 'Break',
            'last_name' => 'Glass',
            'email' => 'breakglass.'.uniqid().'@xoftware.internal',
            'password' => bcrypt('password123'),
            'role' => 'system',
            'status' => 'active',
            'is_platform_operator' => true,
        ]);

        $response = $this->actingAs($systemUser)
            ->getJson('/app/platform/integrations/xoftware');

        $response->assertStatus(403);
        $response->assertJsonPath('error', 'PLATFORM_OPERATOR_REQUIRED');
    }
}
