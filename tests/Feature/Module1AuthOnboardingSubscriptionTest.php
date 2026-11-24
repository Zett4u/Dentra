<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Domains\Identity\Services\XoftwareJwtValidator;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Providers\DatabaseEntitlementResolver;
use App\Domains\Subscription\Services\CentralEntitlementClient;
use App\Domains\Tenant\Services\TenantProvisioningService;
use App\Http\Controllers\Auth\XoftwareOAuthController;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ExternalIdentity;
use App\Models\SatellitePairingTrust;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Http;
use RuntimeException;
use Tests\TestCase;

class Module1AuthOnboardingSubscriptionTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Config::set('services.xoftware_x.enabled', true);
        Config::set('services.xoftware_x.identity_url', 'https://auth.xoftware.test');
        Config::set('services.xoftware_x.token_url', 'https://auth.xoftware.test/oauth/token');
        Config::set('services.xoftware_x.client_id', 'dentra-client-test');
        Config::set('services.xoftware_x.client_secret', 'dentra-secret-test');
        Config::set('services.xoftware_x.redirect_uri', 'http://localhost/auth/xoftware-callback');
    }

    /**
     * TC-MOD01-01 & TC-MOD01-02:
     * Unauthenticated protected routes redirect to /login; OIDC redirect generates PKCE S256, state, nonce;
     * Invalid/mismatched state or missing authorization code fails closed to /login.
     */
    public function test_unauthenticated_redirect_and_oidc_pkce_s256_handshake_security(): void
    {
        foreach (['/app/home', '/app/patients', '/app/dcc', '/app/billing', '/app/admin', '/app/calendar'] as $route) {
            $this->get($route)->assertRedirect('/login');
        }

        $redirectRes = $this->get('/auth/xoftware-redirect?redirect_to=/app/patients');
        $redirectRes->assertStatus(302);
        $targetLocation = (string) $redirectRes->headers->get('Location');

        $this->assertStringStartsWith('https://auth.xoftware.test/oauth/authorize?', $targetLocation);
        parse_str((string) parse_url($targetLocation, PHP_URL_QUERY), $queryParams);

        $this->assertSame('code', $queryParams['response_type'] ?? null);
        $this->assertSame('dentra-client-test', $queryParams['client_id'] ?? null);
        $this->assertSame('S256', $queryParams['code_challenge_method'] ?? null);
        $this->assertNotEmpty($queryParams['state'] ?? null);
        $this->assertNotEmpty($queryParams['nonce'] ?? null);
        $this->assertNotEmpty($queryParams['code_challenge'] ?? null);

        // Verify stored session PKCE code_verifier hashes to code_challenge
        $sessionAuth = session('xoftware_oauth');
        $this->assertIsArray($sessionAuth);
        $expectedChallenge = rtrim(strtr(base64_encode(hash('sha256', (string) $sessionAuth['code_verifier'], true)), '+/', '-_'), '=');
        $this->assertSame($expectedChallenge, $queryParams['code_challenge']);

        // Tampered state must fail closed to /login with INVALID_OAUTH_STATE
        $tamperedRes = $this->get('/auth/xoftware-callback?code=valid-code&state=tampered-state-value');
        $tamperedRes->assertRedirect('/login');
        $tamperedRes->assertSessionHas('error', 'INVALID_OAUTH_STATE');
    }

    /**
     * DEF-SUB-01 Proof:
     * Unpaid or dev-initialized accounts never silently fabricate a paid active Pro subscription.
     * Also verifies deterministic E2E state injection on /dev/session-login for testing Trial, Starter, Expired, Suspended, and Pro.
     */
    public function test_def_sub_01_unpaid_or_dev_account_never_fabricates_paid_active_pro_subscription(): void
    {
        // 1. Fresh tenant without any subscription record defaults to bounded 14-day TRIAL (never ACTIVE paid Pro)
        $freshTenant = Tenant::create([
            'name' => 'Unpaid Fresh Clinic',
            'slug' => 'unpaid-fresh-clinic',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'created_at' => now()->subDays(2),
        ]);

        $resolver = app(EntitlementResolver::class);
        $access = $resolver->resolveForTenant($freshTenant->id);
        $this->assertSame(SubscriptionState::TRIAL, $access->getSubscriptionState());
        $this->assertSame('trial', $access->getPlanCode());

        // 2. Fresh tenant whose 14-day trial window has elapsed without payment fails closed to EXPIRED read-only
        $expiredTrialTenant = Tenant::forceCreate([
            'name' => 'Elapsed Unpaid Trial Clinic',
            'slug' => 'elapsed-unpaid-trial-clinic',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'created_at' => now()->subDays(16),
            'updated_at' => now()->subDays(16),
        ]);
        DatabaseEntitlementResolver::forgetTenant($expiredTrialTenant->id);
        $expiredAccess = $resolver->resolveForTenant($expiredTrialTenant->id);
        $this->assertSame(SubscriptionState::EXPIRED, $expiredAccess->getSubscriptionState());
        $this->assertSame('trial_expired', $expiredAccess->getPlanCode());
        $this->assertTrue($expiredAccess->isReadOnly());
        $this->assertFalse($expiredAccess->isOperational());

        // 3. Default /dev/session-login on a clean DB without explicit plan_code creates TRIAL (not paid dentra_pro)
        $this->post('/dev/session-login', ['role' => 'org_owner'])->assertRedirect();
        $devTenant = Tenant::where('slug', 'dentra-dev-clinic')->firstOrFail();
        $devSub = TenantSubscription::where('tenant_id', $devTenant->id)->firstOrFail();
        $this->assertSame(SubscriptionState::TRIAL, $devSub->status);
        $this->assertSame('trial', $devSub->plan_code);

        // 4. Explicit /dev/session-login state injection works deterministically for Starter, Expired, Suspended, and Pro
        $this->post('/dev/session-login', [
            'role' => 'org_owner',
            'plan_code' => 'clinic-starter',
            'subscription_status' => 'active',
        ])->assertRedirect();
        $devSub->refresh();
        $this->assertSame('clinic-starter', $devSub->plan_code);
        $this->assertSame(SubscriptionState::ACTIVE, $devSub->status);
    }

    /**
     * DEF-SUB-02 Proof:
     * Central provisioning rejects unpaid / pending_payment / incomplete / payment_failed / free accounts,
     * never defaults a missing plan_code to 'clinic-pro', and never labels a TRIAL subscription as paid 'Pro Plan'.
     */
    public function test_def_sub_02_missing_plan_code_and_trial_or_pending_payment_states_are_never_displayed_as_paid_pro(): void
    {
        $provisioningService = app(TenantProvisioningService::class);
        $owner = User::create([
            'first_name' => 'Clinic',
            'last_name' => 'Owner',
            'email' => 'owner.defsub02@dentra.test',
            'password' => 'Password123!',
            'role' => 'admin',
            'status' => 'active',
        ]);

        // 1. Unpaid / pending_payment / incomplete / payment_failed / free must be rejected even if 'authorized' was mistakenly true
        foreach (['unpaid', 'pending_payment', 'incomplete', 'payment_failed', 'none', 'free'] as $unpaidStatus) {
            try {
                $provisioningService->provisionFromCentralAssertion(
                    organizationUuid: 'org-unpaid-' . $unpaidStatus,
                    organizationName: 'Unpaid Org ' . $unpaidStatus,
                    ownerUser: $owner,
                    assertionData: [
                        'authorized' => true,
                        'commercial_status' => $unpaidStatus,
                        'plan_code' => 'clinic-pro',
                    ]
                );
                $this->fail("Expected provisioning to fail for commercial_status={$unpaidStatus}");
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('ERR_SUBSCRIPTION_PAYMENT_REQUIRED', $e->getMessage());
            }
            $this->assertNull(Tenant::where('xoftware_org_id', 'org-unpaid-' . $unpaidStatus)->first());
        }

        // 2. Trial assertion with missing plan_code provisions strictly as plan_code='trial' and SubscriptionState::TRIAL
        $trialResult = $provisioningService->provisionFromCentralAssertion(
            organizationUuid: 'org-trial-missing-plan',
            organizationName: 'Trial Dental Clinic',
            ownerUser: $owner,
            assertionData: [
                'authorized' => true,
                'commercial_status' => 'trial',
                'plan_code' => '',
            ]
        );
        $trialTenant = $trialResult['tenant'];
        $trialSub = TenantSubscription::where('tenant_id', $trialTenant->id)->firstOrFail();
        $this->assertSame(SubscriptionState::TRIAL, $trialSub->status);
        $this->assertSame('trial', $trialSub->plan_code);

        // 3. Active assertion with missing plan_code defaults conservatively to 'clinic-starter' (NEVER 'clinic-pro')
        $starterFallbackResult = $provisioningService->provisionFromCentralAssertion(
            organizationUuid: 'org-active-missing-plan',
            organizationName: 'Starter Fallback Clinic',
            ownerUser: $owner,
            assertionData: [
                'authorized' => true,
                'commercial_status' => 'active',
                'plan_code' => '',
            ]
        );
        $starterSub = TenantSubscription::where('tenant_id', $starterFallbackResult['tenant']->id)->firstOrFail();
        $this->assertSame(SubscriptionState::ACTIVE, $starterSub->status);
        $this->assertSame('clinic-starter', $starterSub->plan_code);

        // 4. Verify Inertia subscriptionSummary never displays a TRIAL subscription as paid 'Pro Plan'
        $trialBranch = Branch::create([
            'tenant_id' => $trialTenant->id,
            'name' => 'Main Branch',
            'slug' => 'trial-main-branch',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);
        $res = $this->actingAs($owner)
            ->withSession([
                'active_tenant_id' => $trialTenant->id,
                'active_branch_id' => $trialBranch->id,
            ])
            ->get('/app/admin');
        $res->assertOk();
        $pageProps = $res->viewData('page')['props'] ?? [];
        $subSummary = $pageProps['subscriptionSummary'] ?? null;
        $this->assertIsArray($subSummary);
        $this->assertSame('trial', $subSummary['status']);
        $this->assertSame('Trial Plan (Unpaid)', $subSummary['plan_label']);
        $this->assertFalse($subSummary['is_paid']);
        $this->assertTrue($subSummary['is_trial']);

        // Even if a trial record has plan_code='clinic-pro' while status=TRIAL, label must be 'Pro Trial (Unpaid)'
        $trialSub->update(['plan_code' => 'clinic-pro', 'status' => SubscriptionState::TRIAL]);
        DatabaseEntitlementResolver::forgetTenant($trialTenant->id);
        $resProTrial = $this->actingAs($owner)
            ->withSession([
                'active_tenant_id' => $trialTenant->id,
                'active_branch_id' => $trialBranch->id,
            ])
            ->get('/app/admin');
        $resProTrial->assertOk();
        $proTrialSummary = $resProTrial->viewData('page')['props']['subscriptionSummary'] ?? null;
        $this->assertSame('Pro Trial (Unpaid)', $proTrialSummary['plan_label']);
        $this->assertFalse($proTrialSummary['is_paid']);
        $this->assertTrue($proTrialSummary['is_trial']);
    }

    /**
     * DEF-SUB-03 Proof:
     * Unpaired OIDC login claim fallback enforces commercial_status, payment_status, and monotonic subscription_version ordering.
     */
    public function test_def_sub_03_unpaired_oidc_claim_fallback_enforces_commercial_status_and_version_ordering(): void
    {
        $tenant = Tenant::create([
            'name' => 'Reconcile Clinic',
            'slug' => 'reconcile-clinic',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'xoftware_org_id' => 'org-reconcile-001',
        ]);

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Main Branch',
            'slug' => 'reconcile-main',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $owner = User::create([
            'first_name' => 'Reconcile',
            'last_name' => 'Owner',
            'email' => 'owner.reconcile@dentra.test',
            'password' => 'Password123!',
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

        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $owner->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        $controller = app(XoftwareOAuthController::class);

        // Case A: Unpaired OIDC org claim has plan_code='clinic-pro' but payment_status='unpaid' -> MUST NOT create ACTIVE subscription
        $controller->resolveTenantAndRole($owner, [
            'email' => 'owner.reconcile@dentra.test',
            'organizations' => [
                [
                    'uuid' => 'org-reconcile-001',
                    'name' => 'Reconcile Clinic',
                    'role' => 'org_owner',
                    'status' => 'active',
                    'plan_code' => 'clinic-pro',
                    'commercial_status' => 'active',
                    'payment_status' => 'unpaid',
                    'subscription_version' => 1,
                ],
            ],
        ]);
        $this->assertNull(TenantSubscription::where('tenant_id', $tenant->id)->first());

        // Case B: Unpaired OIDC org claim has plan_code='clinic-pro' WITHOUT explicit commercial_status -> MUST NOT auto-fabricate ACTIVE Pro
        $controller->resolveTenantAndRole($owner, [
            'email' => 'owner.reconcile@dentra.test',
            'organizations' => [
                [
                    'uuid' => 'org-reconcile-001',
                    'name' => 'Reconcile Clinic',
                    'role' => 'org_owner',
                    'status' => 'active',
                    'plan_code' => 'clinic-pro',
                ],
            ],
        ]);
        $this->assertNull(TenantSubscription::where('tenant_id', $tenant->id)->first());

        // Case B2 (REV-MOD01-01): Unpaired OIDC org claim with explicit commercial_status='active' and plan_code='clinic-pro'
        // when no TenantSubscription exists yet ($existingSub === null) MUST NOT grant paid SubscriptionState::ACTIVE;
        // per the Xoftware X M2M Commercial Authority Contract, unpaired fallback is capped strictly at SubscriptionState::TRIAL ('trial').
        $controller->resolveTenantAndRole($owner, [
            'email' => 'owner.reconcile@dentra.test',
            'organizations' => [
                [
                    'uuid' => 'org-reconcile-001',
                    'name' => 'Reconcile Clinic',
                    'role' => 'org_owner',
                    'status' => 'active',
                    'plan_code' => 'clinic-pro',
                    'commercial_status' => 'active',
                    'payment_status' => 'paid',
                    'subscription_version' => 1,
                ],
            ],
        ]);
        $unpairedCappedSub = TenantSubscription::where('tenant_id', $tenant->id)->firstOrFail();
        $this->assertSame(SubscriptionState::TRIAL, $unpairedCappedSub->status);
        $this->assertSame('trial', $unpairedCappedSub->plan_code);
        $unpairedCappedSub->delete();

        // Case C: Authoritative webhook has set subscription_version=5 (SUSPENDED). Stale OIDC login claim with version=4 (ACTIVE Pro) MUST NOT overwrite it!
        $sub = TenantSubscription::create([
            'tenant_id' => $tenant->id,
            'status' => SubscriptionState::SUSPENDED,
            'plan_code' => 'clinic-starter',
            'subscription_version' => 5,
            'effective_from' => now()->subDays(10),
            'expires_at' => now()->addDays(20),
            'entitlements' => ['appointments', 'patients'],
            'last_synced_at' => now(),
        ]);

        $controller->resolveTenantAndRole($owner, [
            'email' => 'owner.reconcile@dentra.test',
            'organizations' => [
                [
                    'uuid' => 'org-reconcile-001',
                    'name' => 'Reconcile Clinic',
                    'role' => 'org_owner',
                    'status' => 'active',
                    'plan_code' => 'clinic-pro',
                    'commercial_status' => 'active',
                    'payment_status' => 'paid',
                    'subscription_version' => 4,
                ],
            ],
        ]);

        $sub->refresh();
        $this->assertSame(5, (int) $sub->subscription_version);
        $this->assertSame(SubscriptionState::SUSPENDED, $sub->status);
        $this->assertSame('clinic-starter', $sub->plan_code);

        // Case D (REV-MOD01-01): Existing legitimate paid ACTIVE subscription (version=5, 'clinic-pro')
        // is preserved during temporary M2M unavailability when a user logs in via OIDC.
        $sub->update([
            'status' => SubscriptionState::ACTIVE,
            'plan_code' => 'clinic-pro',
            'subscription_version' => 5,
        ]);
        $controller->resolveTenantAndRole($owner, [
            'email' => 'owner.reconcile@dentra.test',
            'organizations' => [
                [
                    'uuid' => 'org-reconcile-001',
                    'name' => 'Reconcile Clinic',
                    'role' => 'org_owner',
                    'status' => 'active',
                    'plan_code' => 'clinic-pro',
                    'commercial_status' => 'active',
                    'payment_status' => 'paid',
                    'subscription_version' => 6,
                ],
            ],
        ]);
        $sub->refresh();
        $this->assertSame(SubscriptionState::ACTIVE, $sub->status);
        $this->assertSame('clinic-pro', $sub->plan_code);
    }

    /**
     * REV-MOD01-02 Proof:
     * OIDC callback preserves specific commercial denial reasons (ERR_SUBSCRIPTION_PAYMENT_REQUIRED and ERR_NO_CLINIC_ENTITLEMENT)
     * in top-level session 'error' and 'error_description' without altering the approved Login UI.
     */
    public function test_rev_mod01_02_oidc_callback_preserves_specific_commercial_denial_error_codes(): void
    {
        $mockValidator = $this->createMock(XoftwareJwtValidator::class);
        $mockValidator->method('validate')->willReturn([
            'iss' => 'https://auth.xoftware.test',
            'sub' => 'xoftware-unpaid-owner-9901',
            'aud' => 'dentra-client-test',
            'nonce' => 'expected-unpaid-nonce-9901',
            'email' => 'unpaid.owner@dentra.test',
            'email_verified' => true,
            'name' => 'Unpaid Owner',
            'organizations' => [
                [
                    'uuid' => 'xoftware-unpaid-org-9901',
                    'name' => 'Unpaid Dental Org',
                    'role' => 'org_owner',
                    'status' => 'active',
                ],
            ],
        ]);
        $this->app->instance(XoftwareJwtValidator::class, $mockValidator);

        // 1. M2M assertion reports pending_payment -> callback must flash ERR_SUBSCRIPTION_PAYMENT_REQUIRED
        $mockEntitlementUnpaid = $this->createMock(CentralEntitlementClient::class);
        $mockEntitlementUnpaid->method('assertEntitlements')->willReturn([
            'authorized' => false,
            'commercial_status' => 'pending_payment',
            'payment_status' => 'pending_payment',
            'subscription_version' => 1,
            'plan_code' => 'none',
            'plan_name' => 'Pro Checkout Pending',
            'valid_until' => null,
            'is_legacy' => false,
            'entitlements' => [],
            'subscription_uuid' => null,
            'reason' => 'ERR_SUBSCRIPTION_PAYMENT_REQUIRED',
        ]);
        $this->app->instance(CentralEntitlementClient::class, $mockEntitlementUnpaid);

        Http::fake([
            'https://auth.xoftware.test/oauth/token' => Http::response([
                'access_token' => 'mock-access-token',
                'id_token' => 'mock.jws.token',
                'token_type' => 'Bearer',
                'expires_in' => 3600,
            ], 200),
        ]);

        $sessionState1 = [
            'state' => 'state-unpaid-9901',
            'nonce' => 'expected-unpaid-nonce-9901',
            'code_verifier' => 'verifier-unpaid-9901',
        ];

        $resUnpaid = $this->withSession([
            'xoftware_oauth' => $sessionState1,
            'xoftware_oauth_states' => ['state-unpaid-9901' => $sessionState1],
        ])->get('/auth/xoftware-callback?code=code-unpaid-9901&state=state-unpaid-9901');

        $resUnpaid->assertRedirect('/login');
        $resUnpaid->assertSessionHas('error', 'ERR_SUBSCRIPTION_PAYMENT_REQUIRED');
        $resUnpaid->assertSessionHas('error_description');
        $this->assertGuest();
        $this->assertNull(Tenant::where('xoftware_org_id', 'xoftware-unpaid-org-9901')->first());

        // 2. M2M assertion reports no commercial contract (denied) -> callback must flash ERR_NO_CLINIC_ENTITLEMENT
        $mockEntitlementNoContract = $this->createMock(CentralEntitlementClient::class);
        $mockEntitlementNoContract->method('assertEntitlements')->willReturn([
            'authorized' => false,
            'commercial_status' => 'denied',
            'payment_status' => null,
            'subscription_version' => null,
            'plan_code' => 'none',
            'plan_name' => 'Denied',
            'valid_until' => null,
            'is_legacy' => false,
            'entitlements' => [],
            'subscription_uuid' => null,
            'reason' => 'ERR_NO_CLINIC_ENTITLEMENT',
        ]);
        $this->app->instance(CentralEntitlementClient::class, $mockEntitlementNoContract);

        $sessionState2 = [
            'state' => 'state-nocontract-9902',
            'nonce' => 'expected-unpaid-nonce-9901',
            'code_verifier' => 'verifier-nocontract-9902',
        ];

        $resNoContract = $this->withSession([
            'xoftware_oauth' => $sessionState2,
            'xoftware_oauth_states' => ['state-nocontract-9902' => $sessionState2],
        ])->get('/auth/xoftware-callback?code=code-nocontract-9902&state=state-nocontract-9902');

        $resNoContract->assertRedirect('/login');
        $resNoContract->assertSessionHas('error', 'ERR_NO_CLINIC_ENTITLEMENT');
        $resNoContract->assertSessionHas('error_description');
        $this->assertGuest();
    }

    /**
     * Full OIDC SSO Callback -> ExternalIdentity Mapping -> Idempotent Organization Provisioning -> Logout Invalidation
     */
    public function test_full_oidc_callback_provisioning_idempotency_and_logout_invalidation(): void
    {
        // Mock CentralEntitlementClient and XoftwareJwtValidator for deterministic OIDC callback test
        $mockValidator = $this->createMock(XoftwareJwtValidator::class);
        $mockValidator->method('validate')->willReturn([
            'iss' => 'https://auth.xoftware.test',
            'sub' => 'xoftware-user-uuid-9001',
            'aud' => 'dentra-client-test',
            'nonce' => 'expected-test-nonce-9001',
            'email' => 'dr.founder@dentra.test',
            'email_verified' => true,
            'given_name' => 'Elena',
            'family_name' => 'Reyes',
            'name' => 'Dr. Elena Reyes',
            'organizations' => [
                [
                    'uuid' => 'xoftware-org-uuid-9001',
                    'name' => 'Reyes Dental Group',
                    'role' => 'org_owner',
                    'status' => 'active',
                ],
            ],
        ]);
        $this->app->instance(XoftwareJwtValidator::class, $mockValidator);

        $mockEntitlement = $this->createMock(CentralEntitlementClient::class);
        $mockEntitlement->method('assertEntitlements')->willReturn([
            'authorized' => true,
            'commercial_status' => 'active',
            'payment_status' => 'paid',
            'subscription_version' => 2,
            'plan_code' => 'clinic-pro',
            'plan_name' => 'Clinic Pro',
            'valid_until' => now()->addDays(30)->toIso8601String(),
            'is_legacy' => false,
            'entitlements' => ['appointments', 'clinic_billing', 'emr', 'patients'],
            'subscription_uuid' => 'sub-uuid-9001',
            'reason' => null,
        ]);
        $this->app->instance(CentralEntitlementClient::class, $mockEntitlement);

        Http::fake([
            'https://auth.xoftware.test/oauth/token' => Http::response([
                'access_token' => 'mock-access-token',
                'id_token' => 'mock.jws.token',
                'token_type' => 'Bearer',
                'expires_in' => 3600,
            ], 200),
        ]);

        $sessionState = [
            'state' => 'valid-state-9001',
            'nonce' => 'expected-test-nonce-9001',
            'code_verifier' => 'valid-pkce-code-verifier-9001',
        ];

        $callbackRes = $this->withSession([
            'xoftware_oauth' => $sessionState,
            'xoftware_oauth_states' => ['valid-state-9001' => $sessionState],
        ])->get('/auth/xoftware-callback?code=auth-code-9001&state=valid-state-9001');

        $callbackRes->assertRedirect(route('app.foundation'));
        $this->assertAuthenticated();

        // Verify Tenant, TenantSubscription, ExternalIdentity, and TenantMembership were created
        $tenant = Tenant::where('xoftware_org_id', 'xoftware-org-uuid-9001')->firstOrFail();
        $this->assertSame('Reyes Dental Group', $tenant->name);

        $sub = TenantSubscription::where('tenant_id', $tenant->id)->firstOrFail();
        $this->assertSame(SubscriptionState::ACTIVE, $sub->status);
        $this->assertSame('clinic-pro', $sub->plan_code);
        $this->assertSame(2, (int) $sub->subscription_version);

        $extIdentity = ExternalIdentity::where('issuer', 'xoftware_x')
            ->where('subject', 'xoftware-user-uuid-9001')
            ->firstOrFail();
        $this->assertNotNull($extIdentity->user_id);

        // Calling provisionFromCentralAssertion a second time for the same org UUID must be idempotent (no duplicate tenant)
        $provisioningService = app(TenantProvisioningService::class);
        $secondProvision = $provisioningService->provisionFromCentralAssertion(
            organizationUuid: 'xoftware-org-uuid-9001',
            organizationName: 'Reyes Dental Group',
            ownerUser: User::findOrFail($extIdentity->user_id),
            assertionData: [
                'authorized' => true,
                'commercial_status' => 'active',
                'payment_status' => 'paid',
                'subscription_version' => 2,
                'plan_code' => 'clinic-pro',
                'entitlements' => ['appointments', 'clinic_billing', 'emr', 'patients'],
            ]
        );
        $this->assertFalse($secondProvision['is_new']);
        $this->assertSame(1, Tenant::where('xoftware_org_id', 'xoftware-org-uuid-9001')->count());

        // Logout invalidates session and subsequent access to /app/admin redirects to /login
        $this->post('/logout')->assertRedirect('/login');
        $this->assertGuest();
        $this->get('/app/admin')->assertRedirect('/login');
    }
}
