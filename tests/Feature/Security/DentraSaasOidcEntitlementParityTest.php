<?php

declare(strict_types=1);

namespace Tests\Feature\Security;

use App\Domains\Identity\Exceptions\InvalidJwtException;
use App\Domains\Identity\Services\XoftwareJwtValidator;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Services\CentralEntitlementClient;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ExternalIdentity;
use App\Models\ProcessedWebhookEvent;
use App\Models\SatellitePairingTrust;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\WorkforceInvitation;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Redis;
use Illuminate\Support\Str;
use Tests\TestCase;

class DentraSaasOidcEntitlementParityTest extends TestCase
{
    use RefreshDatabase;

    private string $centralPublicKey;

    private string $centralSecretKey;

    private string $centralKid = 'central-parity-k1';

    private string $deploymentUuid;

    protected function setUp(): void
    {
        parent::setUp();

        $centralKp = sodium_crypto_sign_keypair();
        $this->centralSecretKey = sodium_crypto_sign_secretkey($centralKp);
        $this->centralPublicKey = sodium_crypto_sign_publickey($centralKp);
        $this->deploymentUuid = (string) Str::uuid();

        config([
            'app.url' => 'https://clinic.xoftwarex.com',
            'services.xoftware_x.enabled' => true,
            'services.xoftware_x.issuer' => 'https://xoftwarex.com',
            'services.xoftware_x.identity_url' => 'https://xoftwarex.com',
            'services.xoftware_x.billing_url' => 'https://xoftwarex.com',
            'services.xoftware_x.token_url' => 'https://xoftwarex.com/oauth/token',
            'services.xoftware_x.client_id' => 'dentra-prod-public-client',
            'services.xoftware_x.client_secret' => null,
            'services.xoftware_x.redirect_uri' => 'https://clinic.xoftwarex.com/auth/xoftware-callback',
            'services.xoftware_x.jwks_url' => '',
            'services.xoftware.webhook_secret' => 'xoftware_webhook_secret_key_32_bytes_clinic',
        ]);

        XoftwareJwtValidator::flushRemoteJwksMemoryCache();
        XoftwareJwtValidator::setJwksKeys([
            $this->centralKid => $this->centralPublicKey,
        ]);
    }

    private function signJwt(array $claims, ?string $kid = null, ?string $secretKey = null): string
    {
        $validator = new XoftwareJwtValidator;
        $header = [
            'alg' => 'EdDSA',
            'typ' => 'JWT',
            'kid' => $kid ?? $this->centralKid,
        ];

        $h = $validator->base64UrlEncode((string) json_encode($header, JSON_THROW_ON_ERROR));
        $p = $validator->base64UrlEncode((string) json_encode($claims, JSON_THROW_ON_ERROR));
        $sig = sodium_crypto_sign_detached("{$h}.{$p}", $secretKey ?? $this->centralSecretKey);

        return "{$h}.{$p}.".$validator->base64UrlEncode($sig);
    }

    private function createPairedTrust(): SatellitePairingTrust
    {
        $satKp = sodium_crypto_sign_keypair();

        return SatellitePairingTrust::create([
            'deployment_uuid' => $this->deploymentUuid,
            'deployment_name' => 'DENTRA Prod',
            'environment' => 'production',
            'satellite_public_key' => base64_encode(sodium_crypto_sign_publickey($satKp)),
            'satellite_private_key_ciphertext' => Crypt::encryptString(base64_encode(sodium_crypto_sign_secretkey($satKp))),
            'central_issuer' => 'https://xoftwarex.com',
            'central_public_key' => base64_encode($this->centralPublicKey),
            'central_signing_kid' => $this->centralKid,
            'pairing_status' => 'paired',
        ]);
    }

    private function signWebhookHeaders(string $webhookId, int $timestamp, string $rawPayload): array
    {
        $secret = (string) config('services.xoftware.webhook_secret');
        $sig = hash_hmac('sha256', "{$timestamp}.{$webhookId}.{$rawPayload}", $secret);

        return [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_ACCEPT' => 'application/json',
            'HTTP_X_WEBHOOK_ID' => $webhookId,
            'HTTP_X_WEBHOOK_TIMESTAMP' => (string) $timestamp,
            'HTTP_X_WEBHOOK_SIGNATURE' => $sig,
        ];
    }

    /**
     * WS1-01: Bounded JWKS cache TTL (<=300s) & rate-limited unknown-kid refresh.
     */
    public function test_ws1_01_jwks_cache_bounded_to_300s_and_unknown_kid_refreshes_are_rate_limited(): void
    {
        XoftwareJwtValidator::setJwksKeys([]);
        Cache::flush();

        $rotatedKp = sodium_crypto_sign_keypair();
        $rotatedPub = sodium_crypto_sign_publickey($rotatedKp);
        $rotatedSec = sodium_crypto_sign_secretkey($rotatedKp);
        $rotatedKid = 'rotated-key-v2';

        $validator = new XoftwareJwtValidator;
        config(['services.xoftware_x.jwks_url' => 'https://xoftwarex.com/.well-known/jwks.json']);

        Http::fake([
            'https://xoftwarex.com/.well-known/jwks.json' => Http::response([
                'keys' => [[
                    'kty' => 'OKP',
                    'crv' => 'Ed25519',
                    'alg' => 'EdDSA',
                    'use' => 'sig',
                    'kid' => $rotatedKid,
                    'x' => $validator->base64UrlEncode($rotatedPub),
                ]],
            ], 200),
        ]);

        // 1. Valid rotated key triggers remote discovery once and caches key
        $now = now()->timestamp;
        $validJwt = $this->signJwt([
            'iss' => 'https://xoftwarex.com',
            'aud' => 'dentra-prod-public-client',
            'sub' => 'usr_123',
            'iat' => $now,
            'nbf' => $now,
            'exp' => $now + 300,
            'jti' => (string) Str::uuid(),
        ], $rotatedKid, $rotatedSec);

        $claims = $validator->validate($validJwt, 'dentra-prod-public-client');
        $this->assertSame('usr_123', $claims['sub']);
        Http::assertSentCount(1);

        // 2. Subsequent validation uses bounded cache without calling JWKS again
        $validJwt2 = $this->signJwt([
            'iss' => 'https://xoftwarex.com',
            'aud' => 'dentra-prod-public-client',
            'sub' => 'usr_123',
            'iat' => $now,
            'nbf' => $now,
            'exp' => $now + 300,
            'jti' => (string) Str::uuid(),
        ], $rotatedKid, $rotatedSec);
        $validator->validate($validJwt2, 'dentra-prod-public-client');
        Http::assertSentCount(1);

        // 3. Repeated unknown-kid misses are rate-limited to prevent JWKS origin storms
        foreach (['attacker-kid-1', 'attacker-kid-2', 'attacker-kid-3'] as $bogusKid) {
            try {
                $badJwt = $this->signJwt([
                    'iss' => 'https://xoftwarex.com',
                    'aud' => 'dentra-prod-public-client',
                    'sub' => 'usr_123',
                    'iat' => $now,
                    'nbf' => $now,
                    'exp' => $now + 300,
                    'jti' => (string) Str::uuid(),
                ], $bogusKid, $rotatedSec);
                $validator->validate($badJwt, 'dentra-prod-public-client');
                $this->fail('Expected unknown kid to fail.');
            } catch (InvalidJwtException $e) {
                $this->assertStringContainsString($bogusKid, $e->getMessage());
            }
        }
        // Only one miss refresh occurred across the 3 unknown kids due to cooldown
        Http::assertSentCount(2);

        // 4. Advance test time past 300s TTL -> remote memory cache expires cleanly (Octane worker parity)
        Carbon::setTestNow(now()->addSeconds(XoftwareJwtValidator::JWKS_CACHE_TTL_SECONDS + 5));
        try {
            $laterNow = now()->timestamp;
            $lateJwt = $this->signJwt([
                'iss' => 'https://xoftwarex.com',
                'aud' => 'dentra-prod-public-client',
                'sub' => 'usr_123',
                'iat' => $laterNow,
                'nbf' => $laterNow,
                'exp' => $laterNow + 300,
                'jti' => (string) Str::uuid(),
            ], $rotatedKid, $rotatedSec);
            $validator->validate($lateJwt, 'dentra-prod-public-client');
        } finally {
            Carbon::setTestNow();
        }
    }

    /**
     * WS1-02: Secret-less PKCE S256 & multi-tab xoftware_oauth_states[$state] in exchangeCode().
     */
    public function test_ws1_02_exchange_code_supports_secretless_pkce_and_multitab_state_lookup(): void
    {
        $orgUuid = (string) Str::uuid();
        $tenant = Tenant::create([
            'name' => 'Dominguez Test Clinic',
            'slug' => 'dom-test-'.uniqid(),
            'status' => 'active',
            'xoftware_org_id' => $orgUuid,
        ]);
        TenantSubscription::create([
            'tenant_id' => $tenant->id,
            'status' => SubscriptionState::ACTIVE,
            'plan_code' => 'clinic-pro',
            'subscription_version' => 2,
            'effective_from' => now()->subDay(),
            'expires_at' => now()->addMonth(),
            'entitlements' => ['appointments', 'patients', 'emr', 'clinic_billing'],
            'last_synced_at' => now(),
        ]);

        $userUuid = (string) Str::uuid();
        $user = User::create([
            'first_name' => 'Owner',
            'last_name' => 'Pkce',
            'email' => 'owner.pkce@dentra.test',
            'role' => 'admin',
            'status' => 'active',
        ]);
        ExternalIdentity::create([
            'user_id' => $user->id,
            'issuer' => 'xoftware_x',
            'subject' => "usr_{$userUuid}",
            'linked_at' => now(),
        ]);
        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $now = now()->timestamp;
        $idTokenTab1 = $this->signJwt([
            'iss' => 'https://xoftwarex.com',
            'aud' => 'dentra-prod-public-client',
            'azp' => 'dentra-prod-public-client',
            'sub' => "usr_{$userUuid}",
            'email' => 'owner.pkce@dentra.test',
            'nonce' => 'nonce-tab-1',
            'iat' => $now,
            'nbf' => $now,
            'exp' => $now + 300,
            'jti' => (string) Str::uuid(),
            'organizations' => [[
                'uuid' => $orgUuid,
                'name' => 'Dominguez Test Clinic',
                'role' => 'owner',
                'status' => 'active',
            ]],
        ]);

        Http::fake([
            'https://xoftwarex.com/oauth/token' => function ($request) use ($idTokenTab1) {
                // Public PKCE client must NOT require client_secret and must forward code_verifier
                $data = $request->data();
                $this->assertArrayNotHasKey('client_secret', $data);
                $this->assertSame('verifier-tab-1', $data['code_verifier'] ?? null);
                $this->assertSame('dentra-prod-public-client', $data['client_id'] ?? null);

                return Http::response([
                    'access_token' => 'acc_pkce_1',
                    'id_token' => $idTokenTab1,
                ], 200);
            },
        ]);

        // Two concurrent tabs stored in xoftware_oauth_states; single slot xoftware_oauth holds tab-2!
        $session = [
            'xoftware_oauth_states' => [
                'state-tab-1' => [
                    'state' => 'state-tab-1',
                    'nonce' => 'nonce-tab-1',
                    'code_verifier' => 'verifier-tab-1',
                ],
                'state-tab-2' => [
                    'state' => 'state-tab-2',
                    'nonce' => 'nonce-tab-2',
                    'code_verifier' => 'verifier-tab-2',
                ],
            ],
            'xoftware_oauth' => [
                'state' => 'state-tab-2',
                'nonce' => 'nonce-tab-2',
                'code_verifier' => 'verifier-tab-2',
            ],
        ];

        $res = $this->withSession($session)->postJson('/auth/xoftware-callback', [
            'code' => 'auth-code-tab-1',
            'state' => 'state-tab-1',
        ]);

        $res->assertStatus(200)
            ->assertJsonStructure(['token', 'user' => ['id', 'name', 'email'], 'is_new']);

        // Sibling tab state-tab-2 remains preserved while consumed state-tab-1 cannot be replayed
        $this->assertArrayHasKey('state-tab-2', session('xoftware_oauth_states', []));
        $this->assertArrayNotHasKey('state-tab-1', session('xoftware_oauth_states', []));

        $replay = $this->postJson('/auth/xoftware-callback', [
            'code' => 'auth-code-tab-1',
            'state' => 'state-tab-1',
        ]);
        $replay->assertStatus(400)->assertJsonPath('error', 'INVALID_OAUTH_STATE');
    }

    /**
     * WS1-03: Bounded /entitlements/lease consumption, strict claim binding, and immediate 4xx revocation.
     */
    public function test_ws1_03_bounded_offline_lease_and_claim_validation(): void
    {
        $trust = $this->createPairedTrust();
        $orgUuid = (string) Str::uuid();
        $now = now()->timestamp;

        $leaseJwt = $this->signJwt([
            'iss' => 'https://xoftwarex.com',
            'aud' => "satellite:{$this->deploymentUuid}",
            'sub' => "org_{$orgUuid}",
            'token_use' => 'offline_lease',
            'lease_type' => 'bounded_offline_lease',
            'x_deployment_uuid' => $this->deploymentUuid,
            'x_organization_uuid' => $orgUuid,
            'iat' => $now,
            'nbf' => $now,
            'exp' => $now + 3600,
            'jti' => (string) Str::uuid(),
            'x_ent' => [
                'is_authorized' => true,
                'commercial_status' => 'active',
                'plan_code' => 'clinic-pro',
                'plan_name' => 'Clinic Professional',
                'valid_until' => now()->addDays(30)->toIso8601String(),
                'subscription_version' => 4,
                'features' => ['appointments' => true, 'patients' => true, 'emr' => true],
            ],
        ]);

        // Mismatched organization UUID token must fail closed
        $wrongOrgJwt = $this->signJwt([
            'iss' => 'https://xoftwarex.com',
            'aud' => "satellite:{$this->deploymentUuid}",
            'sub' => 'org_other',
            'token_use' => 'entitlement_assertion',
            'x_deployment_uuid' => $this->deploymentUuid,
            'x_organization_uuid' => (string) Str::uuid(),
            'iat' => $now,
            'nbf' => $now,
            'exp' => $now + 300,
            'jti' => (string) Str::uuid(),
            'x_ent' => ['is_authorized' => true, 'commercial_status' => 'active', 'plan_code' => 'clinic-pro'],
        ]);

        Http::fake([
            'https://xoftwarex.com/api/v1/satellite/entitlements/lease*' => Http::response([
                'status' => 'authorized',
                'data' => ['token' => $leaseJwt],
            ], 200),
            'https://xoftwarex.com/api/v1/satellite/entitlements/assert*' => Http::sequence()
                ->push(['status' => 'authorized', 'data' => ['token' => $wrongOrgJwt]], 200)
                ->push('Service Unavailable', 503)
                ->push(['error' => 'CROSS_TENANT_ACCESS_DENIED', 'message' => 'Revoked'], 403),
        ]);

        $client = app(CentralEntitlementClient::class);

        // 1. Fetch and cache bounded offline lease (verify signature uses canonically sorted query params)
        $lease = $client->fetchOfflineLease($orgUuid, 24);
        $this->assertTrue($lease['authorized']);
        $this->assertSame('offline_lease', $lease['token_use']);

        $leaseRequest = Http::recorded()->first()[0];
        $expectedCanonical = "GET\n/api/v1/satellite/entitlements/lease?hours=24&organization_uuid=".rawurlencode($orgUuid)
            ."\n".$leaseRequest->header('X-Satellite-Timestamp')[0]
            ."\n".$leaseRequest->header('X-Satellite-Nonce')[0]
            ."\n".hash('sha256', '');
        $this->assertTrue(
            sodium_crypto_sign_verify_detached(
                base64_decode($leaseRequest->header('X-Satellite-Signature')[0], true),
                $expectedCanonical,
                base64_decode($trust->satellite_public_key, true)
            ),
            'Lease request signature must match canonically sorted query parameters (hours before organization_uuid).'
        );

        // 2. Assert with mismatched x_organization_uuid must be rejected (no lease bypass on claim mismatch!)
        $mismatchResult = $client->assertEntitlements($orgUuid, bypassCache: true);
        $this->assertFalse($mismatchResult['authorized']);
        $this->assertStringContainsString('ERR_CROSS_TENANT_ASSERTION_MISMATCH', (string) $mismatchResult['reason']);

        // 3. Transient 503 outage falls back cleanly to valid unexpired cached offline lease
        $outageResult = $client->assertEntitlements($orgUuid, bypassCache: true);
        $this->assertTrue($outageResult['authorized']);
        $this->assertTrue($outageResult['from_offline_lease'] ?? false);
        $this->assertSame('clinic-pro', $outageResult['plan_code']);

        // 4. Explicit 403 denial immediately revokes cached offline lease and fails closed
        $deniedResult = $client->assertEntitlements($orgUuid, bypassCache: true);
        $this->assertFalse($deniedResult['authorized']);
        $this->assertNull($client->getCachedOfflineLease($orgUuid));
    }

    /**
     * WS1-04: Durable webhook ordering and organization.member.* / ownership / invitation sync.
     */
    public function test_ws1_04_webhook_claims_idempotency_first_and_syncs_member_revocation_and_roles(): void
    {
        try {
            Redis::connection()->flushdb();
        } catch (\Throwable) {
        }

        $orgUuid = (string) Str::uuid();
        $tenantA = Tenant::create([
            'name' => 'Clinic A',
            'slug' => 'clinic-a-'.uniqid(),
            'status' => 'active',
            'xoftware_org_id' => $orgUuid,
        ]);
        $tenantB = Tenant::create([
            'name' => 'Clinic B Unrelated',
            'slug' => 'clinic-b-'.uniqid(),
            'status' => 'active',
            'xoftware_org_id' => (string) Str::uuid(),
        ]);
        $branchA = Branch::create([
            'tenant_id' => $tenantA->id,
            'name' => 'Main Branch',
            'slug' => 'main-a-'.uniqid(),
            'status' => 'active',
        ]);

        $memberUuid = (string) Str::uuid();
        $member = User::create([
            'first_name' => 'Staff',
            'last_name' => 'Member',
            'email' => 'member.sync@dentra.test',
            'role' => 'staff',
            'status' => 'active',
        ]);
        ExternalIdentity::create([
            'user_id' => $member->id,
            'issuer' => 'xoftware_x',
            'subject' => "usr_{$memberUuid}",
            'linked_at' => now(),
        ]);
        TenantMembership::create([
            'tenant_id' => $tenantA->id,
            'user_id' => $member->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        // Member also belongs to Tenant B -> must NOT be revoked when removed from Tenant A!
        TenantMembership::create([
            'tenant_id' => $tenantB->id,
            'user_id' => $member->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $tenantA->id,
            'branch_id' => $branchA->id,
            'user_id' => $member->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $invitation = WorkforceInvitation::create([
            'tenant_id' => $tenantA->id,
            'invited_by_user_id' => $member->id,
            'central_invitation_uuid' => 'inv-central-001',
            'email_ciphertext' => 'enc',
            'email_lookup_hmac' => hash_hmac('sha256', 'inv@dentra.test', 'key'),
            'email_masked' => 'in***@dentra.test',
            'first_name' => 'Invited',
            'last_name' => 'Doc',
            'role' => 'doctor',
            'status' => 'pending',
            'token_hash' => hash('sha256', 'tok'),
            'expires_at' => now()->addDays(3),
        ]);

        $ts = time();

        // 1. Role update
        $wh1 = 'wh_role_'.Str::uuid();
        $p1 = json_encode([
            'event_type' => 'organization.member.role_updated',
            'organization_uuid' => $orgUuid,
            'user_uuid' => $memberUuid,
            'new_role' => 'admin',
        ], JSON_THROW_ON_ERROR);
        $this->call('POST', '/api/v1/webhooks/xoftware', [], [], [], $this->signWebhookHeaders($wh1, $ts, $p1), $p1)
            ->assertStatus(200)
            ->assertJsonPath('status', 'processed');

        $this->assertSame('admin', TenantMembership::where('tenant_id', $tenantA->id)->where('user_id', $member->id)->value('role'));

        // 2. Suspend member in Tenant A
        $wh2 = 'wh_susp_'.Str::uuid();
        $p2 = json_encode([
            'event_type' => 'organization.member.suspended',
            'organization_uuid' => $orgUuid,
            'user_uuid' => $memberUuid,
            'suspension_reason' => 'Central suspension test',
        ], JSON_THROW_ON_ERROR);
        $this->call('POST', '/api/v1/webhooks/xoftware', [], [], [], $this->signWebhookHeaders($wh2, $ts, $p2), $p2)
            ->assertStatus(200);

        $this->assertSame('suspended', TenantMembership::where('tenant_id', $tenantA->id)->where('user_id', $member->id)->value('status'));
        $this->assertSame('inactive', BranchMembership::where('tenant_id', $tenantA->id)->where('user_id', $member->id)->value('status'));
        $this->assertSame('active', TenantMembership::where('tenant_id', $tenantB->id)->where('user_id', $member->id)->value('status'));

        // 3. Remove member -> marks inactive + revoked_at on Tenant A only
        $wh3 = 'wh_rem_'.Str::uuid();
        $p3 = json_encode([
            'event_type' => 'organization.member.removed',
            'organization_uuid' => $orgUuid,
            'user_uuid' => $memberUuid,
        ], JSON_THROW_ON_ERROR);
        $this->call('POST', '/api/v1/webhooks/xoftware', [], [], [], $this->signWebhookHeaders($wh3, $ts, $p3), $p3)
            ->assertStatus(200);

        $remMembership = TenantMembership::where('tenant_id', $tenantA->id)->where('user_id', $member->id)->firstOrFail();
        $this->assertSame('inactive', $remMembership->status);
        $this->assertNotNull($remMembership->revoked_at);

        // 4. Invitation revoked webhook sync
        $wh4 = 'wh_inv_'.Str::uuid();
        $p4 = json_encode([
            'event_type' => 'organization.invitation.revoked',
            'organization_uuid' => $orgUuid,
            'invitation_uuid' => 'inv-central-001',
        ], JSON_THROW_ON_ERROR);
        $this->call('POST', '/api/v1/webhooks/xoftware', [], [], [], $this->signWebhookHeaders($wh4, $ts, $p4), $p4)
            ->assertStatus(200);
        $this->assertSame('revoked', $invitation->fresh()->status);

        // 5. Duplicate subscription auto-provision webhook already recorded in ProcessedWebhookEvent must NOT create duplicate tenant
        $newOrgUuid = (string) Str::uuid();
        $dupWhId = 'wh_dup_prov_'.Str::uuid();
        $p5 = json_encode([
            'event_type' => 'subscription.created',
            'organization_uuid' => $newOrgUuid,
            'organization_name' => 'Duplicate Blocked Clinic',
            'status' => 'active',
            'plan_code' => 'clinic-pro',
        ], JSON_THROW_ON_ERROR);
        ProcessedWebhookEvent::create([
            'webhook_id' => $dupWhId,
            'source' => 'xoftware_x',
            'event_type' => 'subscription.created',
            'payload_hash' => hash('sha256', $p5),
            'status' => 'processed',
            'processed_at' => now(),
        ]);

        $this->call('POST', '/api/v1/webhooks/xoftware', [], [], [], $this->signWebhookHeaders($dupWhId, $ts, $p5), $p5)
            ->assertStatus(200)
            ->assertJsonPath('status', 'acknowledged');
        $this->assertNull(Tenant::where('xoftware_org_id', $newOrgUuid)->first());
    }

    /**
     * WS1-05: Empty entitlements array and unsubscribed tenants deny by default.
     */
    public function test_ws1_05_deny_by_default_without_subscription_or_empty_entitlements(): void
    {
        $tenant = Tenant::create([
            'name' => 'Zero Sub Clinic',
            'slug' => 'zero-sub-'.uniqid(),
            'status' => 'active',
        ]);

        $resolver = app(EntitlementResolver::class);
        $access = $resolver->resolveForTenant((int) $tenant->id);

        $this->assertFalse($access->isOperational());
        $this->assertFalse($access->hasFeature('appointments'));
        $this->assertFalse($access->hasFeature('emr'));
        $this->assertFalse($access->hasFeature('clinic_billing'));

        // Empty entitlements array even on ACTIVE state must deny rather than bypass
        $emptyActive = new TenantEffectiveAccess(
            state: SubscriptionState::ACTIVE,
            planCode: 'clinic-pro',
            entitlements: []
        );
        $this->assertFalse($emptyActive->hasFeature('emr'));
        $this->assertFalse($emptyActive->hasFeature('appointments'));
    }
}
