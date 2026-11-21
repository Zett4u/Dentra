<?php

namespace Tests\Feature\Auth;

use App\Domains\Identity\Services\XoftwareJwtValidator;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class XoftwareSSOFlowTest extends TestCase
{
    use RefreshDatabase;

    private string $keyPair;

    private string $publicKey;

    private string $secretKey;

    private string $kid;

    protected function setUp(): void
    {
        parent::setUp();

        // Generate Ed25519 signing keypair for tests
        $keyPair = sodium_crypto_sign_keypair();
        $this->secretKey = sodium_crypto_sign_secretkey($keyPair);
        $this->publicKey = sodium_crypto_sign_publickey($keyPair);
        $this->kid = 'test-ed25519-kid-1';

        // Configure Xoftware X integration
        config([
            'services.xoftware_x.enabled' => true,
            'services.xoftware_x.client_id' => 'dentra_test_client',
            'services.xoftware_x.client_secret' => 'test_client_secret_xyz123',
            'services.xoftware_x.identity_url' => 'https://identity.xoftware.app',
            'services.xoftware_x.issuer' => 'https://identity.xoftware.app',
            'services.xoftware_x.token_url' => 'https://identity.xoftware.app/oauth/token',
            'services.xoftware_x.redirect_uri' => 'http://localhost/auth/xoftware-callback',
            'services.xoftware_x.jwks_url' => 'https://identity.xoftware.app/.well-known/jwks.json',
        ]);

        // Inject public key into validator cache
        XoftwareJwtValidator::setJwksKeys([
            $this->kid => $this->publicKey,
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
            'iss' => 'https://identity.xoftware.app',
            'sub' => 'usr_sso_test_'.uniqid(),
            'aud' => 'dentra_test_client',
            'iat' => now()->timestamp,
            'exp' => now()->timestamp + 3600,
            'name' => 'Dr. Elena Rostova',
            'email' => 'elena.rostova@clinic.test',
        ], $customClaims);

        $validator = app(XoftwareJwtValidator::class);
        $hB64 = $validator->base64UrlEncode(json_encode($header));
        $pB64 = $validator->base64UrlEncode(json_encode($payload));
        $signingInput = "{$hB64}.{$pB64}";
        $rawSignature = sodium_crypto_sign_detached($signingInput, $this->secretKey);
        $sB64 = $validator->base64UrlEncode($rawSignature);

        return "{$hB64}.{$pB64}.{$sB64}";
    }

    public function test_redirect_initiates_oauth_with_pkce_s256_state_and_nonce(): void
    {
        $response = $this->get('/auth/xoftware-redirect');

        $response->assertStatus(302);
        $targetUrl = $response->headers->get('Location');

        $this->assertStringStartsWith('https://identity.xoftware.app/oauth/authorize?', $targetUrl);
        $this->assertStringContainsString('client_id=dentra_test_client', $targetUrl);
        $this->assertStringContainsString('redirect_uri=http%3A%2F%2Flocalhost%2Fauth%2Fxoftware-callback', $targetUrl);
        $this->assertStringContainsString('response_type=code', $targetUrl);
        $this->assertStringContainsString('code_challenge_method=S256', $targetUrl);
        $this->assertStringContainsString('scope=openid+profile+email+tenant%3Acontext', $targetUrl);

        // Verify session preserved PKCE and state parameters
        $oauthSession = session('xoftware_oauth');
        $this->assertIsArray($oauthSession);
        $this->assertNotEmpty($oauthSession['state']);
        $this->assertNotEmpty($oauthSession['nonce']);
        $this->assertNotEmpty($oauthSession['code_verifier']);
    }

    public function test_callback_rejects_missing_state_or_state_mismatch(): void
    {
        $this->withSession(['xoftware_oauth' => [
            'state' => 'legitimate-server-state',
            'nonce' => 'nonce123',
            'code_verifier' => 'verifier123',
        ]]);

        $response = $this->get('/auth/xoftware-callback?code=some-code&state=tampered-state');

        $response->assertRedirect('/login');
        $response->assertSessionHas('error', 'INVALID_OAUTH_STATE');
    }

    public function test_callback_handles_error_from_identity_provider(): void
    {
        $response = $this->get('/auth/xoftware-callback?error=access_denied&error_description=User+declined');

        $response->assertRedirect('/login');
        $response->assertSessionHas('error', 'access_denied');
    }

    public function test_callback_exchanges_code_and_authorizes_doctor_to_dcc(): void
    {
        // Setup Tenant and Branch
        $tenant = Tenant::create([
            'name' => 'Manila Premier Dental',
            'slug' => 'manila-premier',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'xoftware_org_id' => 'org-manila-uuid-1',
        ]);

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Main Makati Branch',
            'slug' => 'makati-01',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        // Pre-existing clinic admin to act as authorized credential verifier
        $clinicAdmin = User::create([
            'first_name' => 'Clinic',
            'last_name' => 'Admin',
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $clinicAdmin->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $state = 'test-state-doctor';
        $nonce = 'test-nonce-doctor';
        $codeVerifier = 'verifier_doctor_1234567890_abcdefg';

        $idToken = $this->generateSignedIdToken([
            'nonce' => $nonce,
            'organizations' => [
                [
                    'uuid' => 'org-manila-uuid-1',
                    'name' => 'Manila Premier Dental',
                    'role' => 'clinic_dentist',
                    'status' => 'active',
                ],
            ],
        ]);

        // Mock Xoftware token endpoint
        Http::fake([
            'https://identity.xoftware.app/oauth/token' => Http::response([
                'id_token' => $idToken,
                'access_token' => 'xoft_at_sample_123',
                'token_type' => 'Bearer',
                'expires_in' => 3600,
            ], 200),
        ]);

        $response = $this->withSession(['xoftware_oauth' => [
            'state' => $state,
            'nonce' => $nonce,
            'code_verifier' => $codeVerifier,
        ]])->get("/auth/xoftware-callback?code=auth-code-valid&state={$state}");

        // Doctor must be redirected to Doctor Command Center
        $response->assertRedirect('/app/dcc');
        $this->assertTrue(Auth::check());
        $this->assertSame($tenant->id, session('active_tenant_id'));
        $this->assertSame($branch->id, session('active_branch_id'));
        $this->assertSame('doctor', Auth::user()->role);

        // Verify DentistProfile was created in unverified standing (no auto-verification on SSO login)
        $profile = DentistProfile::where('tenant_id', $tenant->id)->where('user_id', Auth::id())->first();
        $this->assertNotNull($profile);
        $this->assertFalse($profile->isVerified());
        $this->assertFalse($profile->canPrescribe());

        // Only explicit Clinic Admin verification after PRC license submission grants verified standing
        $profile->update(['license_number' => 'PRC-DENT-004411']);
        $profile->verify($clinicAdmin);
        $this->assertTrue($profile->fresh()->isVerified());
    }

    public function test_callback_authorizes_staff_and_redirects_to_staff_dashboard(): void
    {
        $tenant = Tenant::create([
            'name' => 'Cebu Dental Center',
            'slug' => 'cebu-dental',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'xoftware_org_id' => 'org-cebu-uuid-2',
        ]);

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'IT Park Branch',
            'slug' => 'cebu-it-01',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $state = 'test-state-staff';
        $nonce = 'test-nonce-staff';
        $codeVerifier = 'verifier_staff_1234567890_abcdefg';

        $idToken = $this->generateSignedIdToken([
            'nonce' => $nonce,
            'organizations' => [
                [
                    'uuid' => 'org-cebu-uuid-2',
                    'name' => 'Cebu Dental Center',
                    'role' => 'staff',
                    'status' => 'active',
                ],
            ],
        ]);

        Http::fake([
            'https://identity.xoftware.app/oauth/token' => Http::response([
                'id_token' => $idToken,
                'access_token' => 'xoft_at_sample_staff',
                'token_type' => 'Bearer',
                'expires_in' => 3600,
            ], 200),
        ]);

        $response = $this->withSession(['xoftware_oauth' => [
            'state' => $state,
            'nonce' => $nonce,
            'code_verifier' => $codeVerifier,
        ]])->get("/auth/xoftware-callback?code=auth-code-valid&state={$state}");

        // Staff redirected to Staff Dashboard
        $response->assertRedirect('/app/staff/dashboard');
        $this->assertTrue(Auth::check());
        $this->assertSame('staff', Auth::user()->role);
    }

    public function test_callback_fails_closed_when_user_has_no_authorized_tenant_membership(): void
    {
        $state = 'test-state-unauthorized';
        $nonce = 'test-nonce-unauthorized';
        $codeVerifier = 'verifier_unauthorized_123';

        // Token belongs to completely different organization not in DENTRA
        $idToken = $this->generateSignedIdToken([
            'nonce' => $nonce,
            'organizations' => [
                [
                    'uuid' => 'unrelated-org-uuid-999',
                    'name' => 'Unrelated Bakery LLC',
                    'role' => 'member',
                    'status' => 'active',
                ],
            ],
        ]);

        Http::fake([
            'https://identity.xoftware.app/oauth/token' => Http::response([
                'id_token' => $idToken,
                'access_token' => 'xoft_at_unauth',
                'token_type' => 'Bearer',
            ], 200),
        ]);

        $response = $this->withSession(['xoftware_oauth' => [
            'state' => $state,
            'nonce' => $nonce,
            'code_verifier' => $codeVerifier,
        ]])->get("/auth/xoftware-callback?code=auth-code-valid&state={$state}");

        // Strict Fail-Closed: Access Denied, user is NOT logged in, redirected to /login with error
        $response->assertRedirect('/login');
        $response->assertSessionHas('error', 'UNAUTHORIZED_TENANT');
        $this->assertFalse(Auth::check());
    }

    public function test_logout_terminates_session_and_redirects_to_login(): void
    {
        $user = User::create([
            'first_name' => 'Logged',
            'last_name' => 'User',
            'role' => 'staff',
            'status' => 'active',
        ]);

        $response = $this->actingAs($user)->post('/logout');

        $response->assertRedirect('/login');
        $response->assertSessionHas('notice', 'logged_out');
        $this->assertFalse(Auth::check());
    }

    public function test_doctor_login_without_admin_provisions_unverified_profile_without_fabricating_admin(): void
    {
        $tenant = Tenant::create([
            'name' => 'Solo Doctor Clinic',
            'slug' => 'solo-doc-clinic-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'xoftware_org_id' => 'org-solo-doc-'.uniqid(),
        ]);

        Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Solo Branch',
            'slug' => 'solo-01-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $state = 'test-state-solo-doc';
        $nonce = 'test-nonce-solo-doc';
        $codeVerifier = 'verifier_solo_doc_12345';

        $idToken = $this->generateSignedIdToken([
            'nonce' => $nonce,
            'organizations' => [
                [
                    'uuid' => $tenant->xoftware_org_id,
                    'name' => $tenant->name,
                    'role' => 'clinic_dentist',
                    'status' => 'active',
                ],
            ],
        ]);

        Http::fake([
            'https://identity.xoftware.app/oauth/token' => Http::response([
                'id_token' => $idToken,
                'access_token' => 'xoft_at_solo',
                'token_type' => 'Bearer',
            ], 200),
        ]);

        $response = $this->withSession(['xoftware_oauth' => [
            'state' => $state,
            'nonce' => $nonce,
            'code_verifier' => $codeVerifier,
        ]])->get("/auth/xoftware-callback?code=auth-code-valid&state={$state}");

        $response->assertRedirect('/app/dcc');
        $this->assertTrue(Auth::check());

        // Profile created in unverified standing; no admin was fabricated
        $profile = DentistProfile::where('tenant_id', $tenant->id)->where('user_id', Auth::id())->first();
        $this->assertNotNull($profile);
        $this->assertFalse($profile->isVerified());
        $this->assertSame('unverified', $profile->verification_status);

        // Assert strictly 1 user exists in tenant (the doctor only, no synthetic admin created)
        $tenantUsersCount = TenantMembership::where('tenant_id', $tenant->id)->count();
        $this->assertSame(1, $tenantUsersCount);
    }

    public function test_id_token_with_multiple_audiences_requires_valid_azp(): void
    {
        $state = 'test-state-azp';
        $nonce = 'test-nonce-azp';
        $codeVerifier = 'verifier_azp_12345';

        // Token with multiple audiences but mismatching azp
        $idToken = $this->generateSignedIdToken([
            'nonce' => $nonce,
            'aud' => ['clinic_testing_client', 'https://other-client.app'],
            'azp' => 'malicious_client_spoof',
            'organizations' => [
                [
                    'uuid' => 'org-dummy',
                    'name' => 'Dummy Clinic',
                    'role' => 'staff',
                    'status' => 'active',
                ],
            ],
        ]);

        Http::fake([
            'https://identity.xoftware.app/oauth/token' => Http::response([
                'id_token' => $idToken,
                'access_token' => 'xoft_at_azp',
                'token_type' => 'Bearer',
            ], 200),
        ]);

        $response = $this->withSession(['xoftware_oauth' => [
            'state' => $state,
            'nonce' => $nonce,
            'code_verifier' => $codeVerifier,
        ]])->get("/auth/xoftware-callback?code=auth-code-valid&state={$state}");

        $response->assertRedirect('/login');
        $response->assertSessionHas('error', 'INVALID_TOKEN');
        $this->assertFalse(Auth::check());
    }

    public function test_callback_authorizes_central_admin_and_redirects_to_foundation_dashboard(): void
    {
        $tenant = Tenant::create([
            'name' => 'Dentra Manila Center',
            'slug' => 'dentra-manila-admin-test',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'xoftware_org_id' => 'org-admin-uuid-123',
        ]);

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Flagship Branch',
            'slug' => 'flagship-01',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $state = 'test-state-admin';
        $nonce = 'test-nonce-admin';
        $codeVerifier = 'verifier_admin_12345';

        // Token with organization role = 'admin'
        $idToken = $this->generateSignedIdToken([
            'nonce' => $nonce,
            'organizations' => [
                [
                    'uuid' => 'org-admin-uuid-123',
                    'name' => 'Dentra Manila Center',
                    'role' => 'admin',
                    'status' => 'active',
                ],
            ],
        ]);

        Http::fake([
            'https://identity.xoftware.app/oauth/token' => Http::response([
                'id_token' => $idToken,
                'access_token' => 'xoft_at_admin',
                'token_type' => 'Bearer',
                'expires_in' => 3600,
            ], 200),
        ]);

        $response = $this->withSession(['xoftware_oauth' => [
            'state' => $state,
            'nonce' => $nonce,
            'code_verifier' => $codeVerifier,
        ]])->get("/auth/xoftware-callback?code=auth-code-valid&state={$state}");

        // Administrator must be redirected to /app/foundation
        $response->assertRedirect('/app/foundation');
        $this->assertTrue(Auth::check());
        $this->assertSame('admin', Auth::user()->role);

        // Verify TenantMembership and BranchMembership
        $tMembership = TenantMembership::where('tenant_id', $tenant->id)->where('user_id', Auth::id())->first();
        $this->assertNotNull($tMembership);
        $this->assertSame('admin', $tMembership->role);

        $bMembership = BranchMembership::where('tenant_id', $tenant->id)->where('user_id', Auth::id())->first();
        $this->assertNotNull($bMembership);
        $this->assertSame('branch_admin', $bMembership->role);
    }

    public function test_oidc_preserves_intended_destination_and_redirects_to_dentra_clinic_admin(): void
    {
        $tenant = Tenant::create([
            'name' => 'Dentra Makati Admin',
            'slug' => 'dentra-makati-admin-test',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'xoftware_org_id' => 'org-makati-uuid-999',
        ]);

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Makati Flagship',
            'slug' => 'makati-flagship',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        // 1. Redirect preserves redirect_to query param
        $redirectRes = $this->get('/auth/xoftware-redirect?redirect_to=/app/admin/staff');
        $redirectRes->assertStatus(302);
        $this->assertSame('/app/admin/staff', session('xoftware_oauth')['intended_url']);

        $state = session('xoftware_oauth')['state'];
        $nonce = session('xoftware_oauth')['nonce'];
        $codeVerifier = session('xoftware_oauth')['code_verifier'];

        // 2. Token with organization role = 'admin'
        $idToken = $this->generateSignedIdToken([
            'nonce' => $nonce,
            'organizations' => [
                [
                    'uuid' => 'org-makati-uuid-999',
                    'name' => 'Dentra Makati Admin',
                    'role' => 'admin',
                    'status' => 'active',
                ],
            ],
        ]);

        Http::fake([
            'https://identity.xoftware.app/oauth/token' => Http::response([
                'id_token' => $idToken,
                'access_token' => 'xoft_at_admin',
                'token_type' => 'Bearer',
                'expires_in' => 3600,
            ], 200),
        ]);

        // 3. Callback resolves user and redirects to preserved intended URL /app/admin/staff (NOT Xoftware X)
        $response = $this->withSession(['xoftware_oauth' => [
            'state' => $state,
            'nonce' => $nonce,
            'code_verifier' => $codeVerifier,
            'intended_url' => '/app/admin/staff',
        ]])->get("/auth/xoftware-callback?code=auth-code-valid&state={$state}");

        $response->assertRedirect('/app/admin/staff');
        $this->assertTrue(Auth::check());
        $this->assertSame('admin', Auth::user()->role);
        $this->assertSame((int) $tenant->id, (int) session('active_tenant_id'));
    }

    public function test_callback_fails_closed_when_user_has_unknown_role(): void
    {
        $tenant = Tenant::create([
            'name' => 'Auditing Clinic',
            'slug' => 'auditing-clinic-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'xoftware_org_id' => 'org-unknown-role-'.uniqid(),
        ]);

        Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Audit Branch',
            'slug' => 'audit-01-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $state = 'test-state-unknown-role';
        $nonce = 'test-nonce-unknown-role';
        $codeVerifier = 'verifier_unknown_role_12345';

        $idToken = $this->generateSignedIdToken([
            'nonce' => $nonce,
            'organizations' => [
                [
                    'uuid' => $tenant->xoftware_org_id,
                    'name' => $tenant->name,
                    'role' => 'external_financial_auditor', // Unsupported/unknown role
                    'status' => 'active',
                ],
            ],
        ]);

        Http::fake([
            'https://identity.xoftware.app/oauth/token' => Http::response([
                'id_token' => $idToken,
                'access_token' => 'xoft_at_unknown_role',
                'token_type' => 'Bearer',
                'expires_in' => 3600,
            ], 200),
        ]);

        $response = $this->withSession(['xoftware_oauth' => [
            'state' => $state,
            'nonce' => $nonce,
            'code_verifier' => $codeVerifier,
        ]])->get("/auth/xoftware-callback?code=auth-code-valid&state={$state}");

        // Strict Fail-Closed: Access Denied, user is NOT logged in, redirected to /login with error
        $response->assertRedirect('/login');
        $response->assertSessionHas('error', 'UNAUTHORIZED_TENANT');
        $this->assertFalse(Auth::check());
    }

    public function test_callback_never_binds_tenant_by_matching_slug_or_name_without_verified_xoftware_org_id(): void
    {
        $tenant = Tenant::create([
            'name' => 'Target Victim Clinic',
            'slug' => 'target-victim-clinic',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'xoftware_org_id' => null,
        ]);

        Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Victim Branch',
            'slug' => 'victim-01',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $state = 'test-state-slug-spoof';
        $nonce = 'test-nonce-slug-spoof';
        $codeVerifier = 'verifier_slug_spoof_12345';

        $idToken = $this->generateSignedIdToken([
            'nonce' => $nonce,
            'organizations' => [
                [
                    'uuid' => 'attacker-org-uuid-999',
                    'slug' => 'target-victim-clinic',
                    'name' => 'Target Victim Clinic',
                    'role' => 'admin',
                    'status' => 'active',
                ],
            ],
        ]);

        Http::fake([
            'https://identity.xoftware.app/oauth/token' => Http::response([
                'id_token' => $idToken,
                'access_token' => 'xoft_at_slug_spoof',
                'token_type' => 'Bearer',
            ], 200),
        ]);

        $response = $this->withSession(['xoftware_oauth' => [
            'state' => $state,
            'nonce' => $nonce,
            'code_verifier' => $codeVerifier,
        ]])->get("/auth/xoftware-callback?code=auth-code-valid&state={$state}");

        $response->assertRedirect('/login');
        $response->assertSessionHas('error', 'UNAUTHORIZED_TENANT');
        $this->assertFalse(Auth::check());
        $this->assertNull($tenant->fresh()->xoftware_org_id);
    }

    public function test_emitted_clinical_role_alone_never_grants_local_clinical_privileges(): void
    {
        $tenant = Tenant::create([
            'name' => 'Clinical Role Guard Clinic',
            'slug' => 'clinical-role-guard',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'xoftware_org_id' => 'org-clinical-role-guard-1',
        ]);

        Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Guard Branch',
            'slug' => 'guard-01',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $state = 'test-state-clinical-role';
        $nonce = 'test-nonce-clinical-role';
        $codeVerifier = 'verifier_clinical_role_12345';

        // Token emits only clinical_role without authoritative organization role
        $idToken = $this->generateSignedIdToken([
            'nonce' => $nonce,
            'organizations' => [
                [
                    'uuid' => 'org-clinical-role-guard-1',
                    'name' => 'Clinical Role Guard Clinic',
                    'clinical_role' => 'doctor',
                    'status' => 'active',
                ],
            ],
        ]);

        Http::fake([
            'https://identity.xoftware.app/oauth/token' => Http::response([
                'id_token' => $idToken,
                'access_token' => 'xoft_at_clinical_role',
                'token_type' => 'Bearer',
            ], 200),
        ]);

        $response = $this->withSession(['xoftware_oauth' => [
            'state' => $state,
            'nonce' => $nonce,
            'code_verifier' => $codeVerifier,
        ]])->get("/auth/xoftware-callback?code=auth-code-valid&state={$state}");

        $response->assertRedirect('/login');
        $response->assertSessionHas('error', 'UNAUTHORIZED_TENANT');
        $this->assertFalse(Auth::check());
    }

    public function test_public_health_endpoints_return_200_and_runtime_readiness(): void
    {
        $this->getJson('/api/v1/health')
            ->assertStatus(200)
            ->assertJsonPath('status', 'ok')
            ->assertJsonPath('checks.database', 'ok')
            ->assertJsonPath('checks.migrations', 'ok');

        $this->getJson('/health')
            ->assertStatus(200)
            ->assertJsonPath('status', 'ok');
    }
}
