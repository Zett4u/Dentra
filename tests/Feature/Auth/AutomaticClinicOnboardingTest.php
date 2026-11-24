<?php

declare(strict_types=1);

namespace Tests\Feature\Auth;

use App\Domains\Identity\Services\XoftwareJwtValidator;
use App\Domains\Subscription\Services\CentralEntitlementClient;
use App\Models\SatellitePairingTrust;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\TestCase;

class AutomaticClinicOnboardingTest extends TestCase
{
    use RefreshDatabase;

    private string $keyPair;
    private string $publicKey;
    private string $secretKey;
    private string $kid;
    private string $deploymentUuid;

    protected function setUp(): void
    {
        parent::setUp();

        $keyPair = sodium_crypto_sign_keypair();
        $this->secretKey = sodium_crypto_sign_secretkey($keyPair);
        $this->publicKey = sodium_crypto_sign_publickey($keyPair);
        $this->kid = 'central-ed25519-key-1';
        $this->deploymentUuid = 'dep_' . Str::uuid();

        config([
            'services.xoftware_x.enabled' => true,
            'services.xoftware_x.client_id' => 'dentra_test_client',
            'services.xoftware_x.client_secret' => 'test_secret_123',
            'services.xoftware_x.identity_url' => 'https://identity.xoftware.app',
            'services.xoftware_x.issuer' => 'https://identity.xoftware.app',
            'services.xoftware_x.token_url' => 'https://identity.xoftware.app/oauth/token',
            'services.xoftware_x.redirect_uri' => 'http://localhost/auth/xoftware-callback',
        ]);

        // Mock JWKS for central token validation
        XoftwareJwtValidator::setJwksKeys([
            $this->kid => $this->publicKey,
        ]);

        // Establish paired Satellite trust
        SatellitePairingTrust::create([
            'deployment_uuid' => $this->deploymentUuid,
            'deployment_name' => 'Test Satellite Deployment',
            'central_issuer' => 'https://identity.xoftware.app',
            'satellite_public_key' => base64_encode($this->publicKey),
            'satellite_private_key_ciphertext' => Crypt::encryptString(base64_encode($this->secretKey)),
            'central_public_key' => base64_encode($this->publicKey),
            'pairing_status' => 'paired',
            'paired_at' => now(),
        ]);
    }

    private function generateSignedCentralJwt(array $payload, string $aud): string
    {
        $header = [
            'alg' => 'EdDSA',
            'typ' => 'JWT',
            'kid' => $this->kid,
        ];

        $payload = array_merge([
            'iss' => 'https://identity.xoftware.app',
            'aud' => $aud,
            'iat' => now()->timestamp,
            'exp' => now()->timestamp + 300,
        ], $payload);

        $validator = app(XoftwareJwtValidator::class);
        $hB64 = $validator->base64UrlEncode(json_encode($header));
        $pB64 = $validator->base64UrlEncode(json_encode($payload));
        $signingInput = "{$hB64}.{$pB64}";
        $rawSignature = sodium_crypto_sign_detached($signingInput, $this->secretKey);
        $sB64 = $validator->base64UrlEncode($rawSignature);

        return "{$signingInput}.{$sB64}";
    }

    public function test_first_time_organization_owner_is_automatically_provisioned_and_logged_in_as_org_owner(): void
    {
        $orgUuid = (string) Str::uuid();
        $userSub = 'usr_' . Str::uuid();

        // 1. Mock Central Entitlement Assertion response
        $assertionPayload = [
            'sub' => "org_{$orgUuid}",
            'token_use' => 'entitlement_assertion',
            'x_organization_uuid' => $orgUuid,
            'x_deployment_uuid' => $this->deploymentUuid,
            'x_ent' => [
                'organization_uuid' => $orgUuid,
                'commercial_status' => 'active',
                'is_authorized' => true,
                'plan_code' => 'clinic-pro',
                'plan_name' => 'Clinic Professional',
                'valid_until' => now()->addDays(45)->toIso8601String(),
                'is_legacy' => true,
                'products' => [
                    [
                        'product_code' => 'clinic-software',
                        'features' => ['patients' => true, 'appointments' => true, 'emr' => true, 'clinic_billing' => true],
                        'limits' => ['users' => ['limit' => 25], 'patients' => ['limit' => 5000]],
                    ],
                ],
            ],
        ];

        $signedAssertion = $this->generateSignedCentralJwt($assertionPayload, "satellite:{$this->deploymentUuid}");

        Http::fake([
            'https://identity.xoftware.app/oauth/token' => Http::response([
                'access_token' => 'access_tok_xyz',
                'id_token' => $this->generateSignedCentralJwt([
                    'sub' => $userSub,
                    'name' => 'Zendrick Gango',
                    'email' => 'zendrick03gango@gmail.com',
                    'nonce' => 'test-nonce-123',
                    'organizations' => [
                        [
                            'id' => 15,
                            'uuid' => $orgUuid,
                            'name' => 'Zen Dental Group',
                            'role' => 'owner',
                            'status' => 'active',
                        ],
                    ],
                ], 'dentra_test_client'),
            ], 200),
            'https://identity.xoftware.app/api/v1/satellite/entitlements/assert*' => Http::response([
                'status' => 'authorized',
                'data' => [
                    'token' => $signedAssertion,
                ],
            ], 200),
        ]);

        // 2. Perform SSO Callback
        $session = [
            'xoftware_oauth' => [
                'state' => 'test-state-xyz',
                'nonce' => 'test-nonce-123',
                'code_verifier' => 'test-code-verifier-abc',
            ],
        ];

        $response = $this->withSession($session)
            ->get('/auth/xoftware-callback?code=valid-code-123&state=test-state-xyz');

        // 3. Verify owner is redirected to /app/foundation (Admin Dashboard)
        $response->assertRedirect('/app/foundation');

        // 4. Verify Tenant was created
        $tenant = Tenant::where('xoftware_org_id', $orgUuid)->first();
        $this->assertNotNull($tenant);
        $this->assertEquals('Zen Dental Group', $tenant->name);
        $this->assertEquals('active', $tenant->status);

        // 5. Verify TenantSubscription was created with active clinic-pro plan
        $subscription = TenantSubscription::where('tenant_id', $tenant->id)->first();
        $this->assertNotNull($subscription);
        $this->assertEquals('clinic-pro', $subscription->plan_code);
        $this->assertTrue($subscription->status->allowsOperationalWrites());

        // 6. Verify TenantMembership was established as org_owner
        $user = User::withoutGlobalScopes()->where('email_lookup_hmac', app(\App\Services\Crypto\CryptoService::class)->computeLookupHmac('zendrick03gango@gmail.com', 'EMAIL_LOOKUP_KEY_V1'))->first();
        $this->assertNotNull($user);
        $this->assertEquals('admin', $user->role);
        $this->assertFalse((bool) $user->is_platform_operator);

        $membership = TenantMembership::where('tenant_id', $tenant->id)->where('user_id', $user->id)->first();
        $this->assertNotNull($membership);
        $this->assertEquals('org_owner', $membership->role);
        $this->assertEquals('clinic_owner', $membership->staff_category);
        $this->assertEquals('active', $membership->status);
    }

    public function test_owner_with_no_commercial_entitlement_receives_truthful_subscription_required_denial(): void
    {
        $orgUuid = (string) Str::uuid();
        $userSub = 'usr_' . Str::uuid();

        Http::fake([
            'https://identity.xoftware.app/oauth/token' => Http::response([
                'access_token' => 'access_tok_xyz',
                'id_token' => $this->generateSignedCentralJwt([
                    'sub' => $userSub,
                    'name' => 'Unpaid Owner',
                    'email' => 'unpaid@example.com',
                    'nonce' => 'test-nonce-unpaid',
                    'organizations' => [
                        [
                            'id' => 99,
                            'uuid' => $orgUuid,
                            'name' => 'Unpaid Clinic Org',
                            'role' => 'owner',
                            'status' => 'active',
                        ],
                    ],
                ], 'dentra_test_client'),
            ], 200),
            'https://identity.xoftware.app/api/v1/satellite/entitlements/assert*' => Http::response([
                'error' => 'CROSS_TENANT_ACCESS_DENIED',
                'message' => 'This satellite deployment is not authorized to access entitlements for the specified organization.',
            ], 403),
        ]);

        $session = [
            'xoftware_oauth' => [
                'state' => 'test-state-unpaid',
                'nonce' => 'test-nonce-unpaid',
                'code_verifier' => 'test-code-verifier-unpaid',
            ],
        ];

        $response = $this->withSession($session)
            ->get('/auth/xoftware-callback?code=unpaid-code&state=test-state-unpaid');

        // Verify fail-closed redirection with specific denial code
        $response->assertRedirect('/login');
        $response->assertSessionHas('error', 'ERR_NO_CLINIC_ENTITLEMENT');
        $response->assertSessionHas('error_description');

        // Verify NO tenant was provisioned
        $this->assertNull(Tenant::where('xoftware_org_id', $orgUuid)->first());
    }

    public function test_provisioning_is_strictly_idempotent_and_reuses_existing_tenant(): void
    {
        $orgUuid = (string) Str::uuid();
        $user = User::create([
            'first_name' => 'Owner',
            'last_name' => 'Existing',
            'email' => 'existing.owner.'.uniqid().'@example.com',
            'password' => bcrypt('password123'),
            'role' => 'staff',
            'status' => 'active',
        ]);

        // Pre-create existing tenant
        $existingTenant = Tenant::create([
            'name' => 'Existing Zen Clinic',
            'slug' => 'existing-zen-clinic',
            'status' => 'active',
            'xoftware_org_id' => $orgUuid,
        ]);

        $provisioningService = app(\App\Domains\Tenant\Services\TenantProvisioningService::class);
        $result1 = $provisioningService->provisionFromCentralAssertion(
            organizationUuid: $orgUuid,
            organizationName: 'Existing Zen Clinic',
            ownerUser: $user,
            assertionData: [
                'authorized' => true,
                'commercial_status' => 'active',
                'plan_code' => 'clinic-pro',
                'valid_until' => now()->addYear()->toIso8601String(),
                'entitlements' => ['patients' => true],
            ]
        );

        $this->assertFalse($result1['is_new']);
        $this->assertEquals($existingTenant->id, $result1['tenant']->id);

        // Run second time (concurrent/repeated provisioning)
        $result2 = $provisioningService->provisionFromCentralAssertion(
            organizationUuid: $orgUuid,
            organizationName: 'Existing Zen Clinic',
            ownerUser: $user,
            assertionData: [
                'authorized' => true,
                'commercial_status' => 'active',
                'plan_code' => 'clinic-pro',
                'valid_until' => now()->addYear()->toIso8601String(),
                'entitlements' => ['patients' => true],
            ]
        );

        $this->assertFalse($result2['is_new']);
        $this->assertEquals($existingTenant->id, $result2['tenant']->id);
        $this->assertEquals(1, Tenant::where('xoftware_org_id', $orgUuid)->count());
        $this->assertEquals(1, TenantMembership::where('tenant_id', $existingTenant->id)->where('user_id', $user->id)->count());
    }
}

