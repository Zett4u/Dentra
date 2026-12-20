<?php

declare(strict_types=1);

namespace Tests\Feature\Security;

use App\Domains\Identity\Services\XoftwareJwtValidator;
use App\Domains\Subscription\Services\CentralEntitlementClient;
use App\Models\SatellitePairingTrust;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * CR-2026-12-20-01 regression suite.
 *
 * Ensures cached offline leases may ONLY be used on genuine transport outages
 * (ConnectionException / HTTP 5xx) and NEVER on JWT/identity/claims/auth failures.
 */
class CentralEntitlementClientFailClosedTest extends TestCase
{
    use RefreshDatabase;

    private string $centralPubB64;

    private string $centralPriv;

    private string $centralKid = 'central-ed25519-cr01';

    private string $deploymentUuid;

    private string $orgUuid;

    private string $centralIssuer = 'https://central.example.test';

    protected function setUp(): void
    {
        parent::setUp();

        Cache::flush();

        $centralKp = sodium_crypto_sign_keypair();
        $this->centralPriv = sodium_crypto_sign_secretkey($centralKp);
        $centralPub = sodium_crypto_sign_publickey($centralKp);
        $this->centralPubB64 = base64_encode($centralPub);

        $satKp = sodium_crypto_sign_keypair();
        $satPubB64 = base64_encode(sodium_crypto_sign_publickey($satKp));
        $satPrivB64 = base64_encode(sodium_crypto_sign_secretkey($satKp));

        $this->deploymentUuid = (string) Str::uuid();
        $this->orgUuid = (string) Str::uuid();

        SatellitePairingTrust::create([
            'deployment_uuid' => $this->deploymentUuid,
            'deployment_name' => 'DENTRA CR-01 Test Satellite',
            'environment' => 'testing',
            'satellite_public_key' => $satPubB64,
            'satellite_private_key_ciphertext' => Crypt::encryptString($satPrivB64),
            'central_issuer' => $this->centralIssuer,
            'central_public_key' => $this->centralPubB64,
            'central_signing_kid' => $this->centralKid,
            'pairing_status' => 'paired',
        ]);

        config([
            'services.xoftware_x.issuer' => $this->centralIssuer,
            'services.xoftware_x.identity_url' => $this->centralIssuer,
            'services.xoftware_x.jwks_url' => '',
            'services.xoftware_x.enabled' => true,
        ]);

        XoftwareJwtValidator::setJwksKeys([
            $this->centralKid => $centralPub,
        ]);
    }

    protected function tearDown(): void
    {
        XoftwareJwtValidator::setJwksKeys([]);
        parent::tearDown();
    }

    private function seedCachedLease(int $hoursFromNow = 24): void
    {
        Cache::put("central_entitlement_lease:{$this->orgUuid}", [
            'authorized' => true,
            'commercial_status' => 'active',
            'payment_status' => 'paid',
            'subscription_version' => 1,
            'plan_code' => 'clinic-pro',
            'plan_name' => 'Clinic Pro',
            'valid_until' => now()->addMonth()->toIso8601String(),
            'lease_expires_at' => now()->addHours($hoursFromNow)->toIso8601String(),
            'token_use' => 'offline_lease',
            'is_legacy' => false,
            'entitlements' => ['emr' => true],
            'subscription_uuid' => (string) Str::uuid(),
            'reason' => null,
        ], max(60, abs($hoursFromNow) * 3600 + 300));
    }

    private function signAssertion(array $claimOverrides = [], ?string $privKey = null): string
    {
        $validator = new XoftwareJwtValidator;
        $now = now()->timestamp;

        $header = [
            'alg' => 'EdDSA',
            'typ' => 'JWT',
            'kid' => $this->centralKid,
        ];

        $claims = array_merge([
            'iss' => $this->centralIssuer,
            'aud' => "satellite:{$this->deploymentUuid}",
            'sub' => "org_{$this->orgUuid}",
            'jti' => (string) Str::uuid(),
            'iat' => $now,
            'nbf' => $now,
            'exp' => $now + 300,
            'token_use' => 'entitlement_assertion',
            'x_deployment_uuid' => $this->deploymentUuid,
            'x_organization_uuid' => $this->orgUuid,
            'x_ent' => [
                'is_authorized' => true,
                'commercial_status' => 'active',
                'subscription_version' => 2,
                'plan_code' => 'clinic-pro',
                'plan_name' => 'Clinic Pro',
                'valid_until' => now()->addMonth()->toIso8601String(),
                'features' => ['emr' => true],
            ],
        ], $claimOverrides);

        $h = $validator->base64UrlEncode((string) json_encode($header, JSON_THROW_ON_ERROR));
        $p = $validator->base64UrlEncode((string) json_encode($claims, JSON_THROW_ON_ERROR));
        $sig = sodium_crypto_sign_detached("{$h}.{$p}", $privKey ?? $this->centralPriv);

        return "{$h}.{$p}.".$validator->base64UrlEncode($sig);
    }

    private function client(): CentralEntitlementClient
    {
        return app(CentralEntitlementClient::class);
    }

    public function test_1_valid_offline_lease_with_connection_failure_uses_cached_lease(): void
    {
        $this->seedCachedLease(24);
        Http::fake(fn () => throw new ConnectionException('Connection refused'));

        $res = $this->client()->assertEntitlements($this->orgUuid, true);

        $this->assertTrue($res['authorized']);
        $this->assertTrue($res['from_offline_lease'] ?? false);
        $this->assertSame('clinic-pro', $res['plan_code']);
    }

    public function test_2_valid_offline_lease_with_invalid_issuer_fails_closed(): void
    {
        $this->seedCachedLease(24);
        $jwt = $this->signAssertion(['iss' => 'https://evil.example.test']);
        Http::fake(['*' => Http::response(['data' => ['token' => $jwt]], 200)]);

        $res = $this->client()->assertEntitlements($this->orgUuid, true);

        $this->assertFalse($res['authorized']);
        $this->assertFalse($res['from_offline_lease'] ?? false);
        $this->assertStringContainsString('ERR_CENTRAL_EXCEPTION', (string) $res['reason']);
    }

    public function test_3_valid_offline_lease_with_invalid_signature_fails_closed(): void
    {
        $this->seedCachedLease(24);
        $attackerKp = sodium_crypto_sign_keypair();
        $jwt = $this->signAssertion([], sodium_crypto_sign_secretkey($attackerKp));
        Http::fake(['*' => Http::response(['data' => ['token' => $jwt]], 200)]);

        $res = $this->client()->assertEntitlements($this->orgUuid, true);

        $this->assertFalse($res['authorized']);
        $this->assertFalse($res['from_offline_lease'] ?? false);
        $this->assertStringContainsString('ERR_CENTRAL_EXCEPTION', (string) $res['reason']);
    }

    public function test_4_valid_offline_lease_with_expired_token_fails_closed(): void
    {
        $this->seedCachedLease(24);
        $jwt = $this->signAssertion([
            'iat' => now()->subHours(2)->timestamp,
            'nbf' => now()->subHours(2)->timestamp,
            'exp' => now()->subHour()->timestamp,
        ]);
        Http::fake(['*' => Http::response(['data' => ['token' => $jwt]], 200)]);

        $res = $this->client()->assertEntitlements($this->orgUuid, true);

        $this->assertFalse($res['authorized']);
        $this->assertFalse($res['from_offline_lease'] ?? false);
        $this->assertStringContainsString('ERR_CENTRAL_EXCEPTION', (string) $res['reason']);
    }

    public function test_5_valid_offline_lease_with_invalid_audience_or_claims_fails_closed(): void
    {
        $this->seedCachedLease(24);

        // Wrong audience
        $badAud = $this->signAssertion(['aud' => 'satellite:wrong-deployment']);
        Http::fake(['*' => Http::response(['data' => ['token' => $badAud]], 200)]);
        $resAud = $this->client()->assertEntitlements($this->orgUuid, true);
        $this->assertFalse($resAud['authorized']);
        $this->assertFalse($resAud['from_offline_lease'] ?? false);

        // Wrong org claim
        $badOrg = $this->signAssertion(['x_organization_uuid' => (string) Str::uuid()]);
        Http::fake(['*' => Http::response(['data' => ['token' => $badOrg]], 200)]);
        $resOrg = $this->client()->assertEntitlements($this->orgUuid, true);
        $this->assertFalse($resOrg['authorized']);
        $this->assertFalse($resOrg['from_offline_lease'] ?? false);

        // Wrong token_use claim
        $badUse = $this->signAssertion(['token_use' => 'offline_lease']);
        Http::fake(['*' => Http::response(['data' => ['token' => $badUse]], 200)]);
        $resUse = $this->client()->assertEntitlements($this->orgUuid, true);
        $this->assertFalse($resUse['authorized']);
        $this->assertFalse($resUse['from_offline_lease'] ?? false);
    }

    public function test_6_expired_offline_lease_with_connection_failure_fails_closed(): void
    {
        $this->seedCachedLease(-2);
        Http::fake(fn () => throw new ConnectionException('Connection timed out'));

        $res = $this->client()->assertEntitlements($this->orgUuid, true);

        $this->assertFalse($res['authorized']);
        $this->assertFalse($res['from_offline_lease'] ?? false);
    }

    public function test_7_no_cached_lease_with_connection_failure_fails_closed(): void
    {
        Http::fake(fn () => throw new ConnectionException('Network unreachable'));

        $res = $this->client()->assertEntitlements($this->orgUuid, true);

        $this->assertFalse($res['authorized']);
        $this->assertFalse($res['from_offline_lease'] ?? false);
        $this->assertStringContainsString('ERR_CENTRAL_EXCEPTION', (string) $res['reason']);
    }

    public function test_8_valid_central_entitlement_response_succeeds_without_lease_fallback(): void
    {
        $this->seedCachedLease(24);
        $jwt = $this->signAssertion();
        Http::fake(['*' => Http::response(['data' => ['token' => $jwt]], 200)]);

        $res = $this->client()->assertEntitlements($this->orgUuid, true);

        $this->assertTrue($res['authorized']);
        $this->assertFalse($res['from_offline_lease'] ?? false);
        $this->assertSame(2, $res['subscription_version']);
        $this->assertSame('entitlement_assertion', $res['token_use']);
    }
}
