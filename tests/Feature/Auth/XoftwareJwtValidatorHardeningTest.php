<?php

declare(strict_types=1);

namespace Tests\Feature\Auth;

use App\Domains\Identity\Exceptions\InvalidJwtException;
use App\Domains\Identity\Services\XoftwareJwtValidator;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class XoftwareJwtValidatorHardeningTest extends TestCase
{
    private string $publicKey;

    private string $secretKey;

    private string $kid = 'prod-ed25519-k1';

    protected function setUp(): void
    {
        parent::setUp();

        $kp = sodium_crypto_sign_keypair();
        $this->secretKey = sodium_crypto_sign_secretkey($kp);
        $this->publicKey = sodium_crypto_sign_publickey($kp);

        config([
            'app.url' => 'https://clinic.xoftwarex.com',
            'services.xoftware_x.issuer' => 'https://xoftwarex.com',
            'services.xoftware_x.identity_url' => 'https://xoftwarex.com',
            'services.xoftware_x.client_id' => 'dentra-prod-client',
            'services.xoftware_x.jwks_url' => '',
        ]);

        XoftwareJwtValidator::setJwksKeys([
            $this->kid => $this->publicKey,
        ]);
    }

    private function signEdDsa(array $claims, ?string $kid = null, ?string $secretKey = null, array $headerOverrides = []): string
    {
        $validator = new XoftwareJwtValidator;
        $header = array_merge([
            'alg' => 'EdDSA',
            'typ' => 'JWT',
            'kid' => $kid ?? $this->kid,
        ], $headerOverrides);

        $h = $validator->base64UrlEncode((string) json_encode($header));
        $p = $validator->base64UrlEncode((string) json_encode($claims));
        $sig = sodium_crypto_sign_detached("{$h}.{$p}", $secretKey ?? $this->secretKey);

        return "{$h}.{$p}.".$validator->base64UrlEncode($sig);
    }

    private function baseClaims(array $overrides = []): array
    {
        $now = now()->timestamp;

        return array_merge([
            'iss' => 'https://xoftwarex.com',
            'aud' => 'dentra-prod-client',
            'sub' => 'usr_prod_123',
            'iat' => $now,
            'nbf' => $now,
            'exp' => $now + 300,
            'jti' => 'jti-'.uniqid('', true),
        ], $overrides);
    }

    public function test_valid_eddsa_production_token_passes_within_clock_skew(): void
    {
        $validator = new XoftwareJwtValidator;
        $jwt = $this->signEdDsa($this->baseClaims([
            'nbf' => now()->timestamp + XoftwareJwtValidator::CLOCK_SKEW_SECONDS,
        ]));

        $claims = $validator->validate($jwt, 'dentra-prod-client');
        $this->assertSame('usr_prod_123', $claims['sub']);
        $this->assertSame('https://xoftwarex.com', $claims['iss']);
    }

    public function test_invalid_signature_is_rejected(): void
    {
        $otherKp = sodium_crypto_sign_keypair();
        $jwt = $this->signEdDsa($this->baseClaims(), secretKey: sodium_crypto_sign_secretkey($otherKp));

        $this->expectException(InvalidJwtException::class);
        $this->expectExceptionMessage('Invalid JWT signature.');
        (new XoftwareJwtValidator)->validate($jwt, 'dentra-prod-client');
    }

    public function test_wrong_issuer_and_missing_issuer_are_rejected_even_against_dead_domain(): void
    {
        $validator = new XoftwareJwtValidator;

        $deadDomainJwt = $this->signEdDsa($this->baseClaims(['iss' => 'https://identity.xoftware.app']));
        try {
            $validator->validate($deadDomainJwt, 'dentra-prod-client');
            $this->fail('Expected dead-domain issuer to fail.');
        } catch (InvalidJwtException $e) {
            $this->assertStringContainsString('Invalid token issuer', $e->getMessage());
        }

        $claims = $this->baseClaims();
        unset($claims['iss']);
        $this->expectException(InvalidJwtException::class);
        $this->expectExceptionMessage('Invalid token issuer');
        $validator->validate($this->signEdDsa($claims), 'dentra-prod-client');
    }

    public function test_missing_or_empty_issuer_configuration_fails_closed(): void
    {
        config([
            'services.xoftware_x.issuer' => '',
            'services.xoftware_x.identity_url' => '',
        ]);

        $jwt = $this->signEdDsa($this->baseClaims(['iss' => 'https://identity.xoftware.app']));

        $this->expectException(InvalidJwtException::class);
        $this->expectExceptionMessage('Missing expected JWT issuer configuration.');
        (new XoftwareJwtValidator)->validate($jwt, 'dentra-prod-client');
    }

    public function test_wrong_or_missing_audience_and_removed_stale_fallback(): void
    {
        $validator = new XoftwareJwtValidator;

        $staleFallbackJwt = $this->signEdDsa($this->baseClaims(['aud' => 'https://clinic.app']));
        try {
            $validator->validate($staleFallbackJwt);
            $this->fail('Expected https://clinic.app stale fallback audience to fail.');
        } catch (InvalidJwtException $e) {
            $this->assertStringContainsString('Invalid token audience', $e->getMessage());
        }

        $claims = $this->baseClaims();
        unset($claims['aud']);
        $this->expectException(InvalidJwtException::class);
        $this->expectExceptionMessage("Missing 'aud' claim in JWT.");
        $validator->validate($this->signEdDsa($claims), 'dentra-prod-client');
    }

    public function test_missing_audience_configuration_fails_closed(): void
    {
        config([
            'services.xoftware_x.client_id' => '',
            'app.url' => '',
        ]);

        $jwt = $this->signEdDsa($this->baseClaims(['aud' => 'https://clinic.app']));

        $this->expectException(InvalidJwtException::class);
        $this->expectExceptionMessage('Missing expected JWT audience configuration.');
        (new XoftwareJwtValidator)->validate($jwt);
    }

    public function test_expired_token_beyond_clock_skew_is_rejected(): void
    {
        $jwt = $this->signEdDsa($this->baseClaims([
            'exp' => now()->timestamp - XoftwareJwtValidator::CLOCK_SKEW_SECONDS - 1,
        ]));

        $this->expectException(InvalidJwtException::class);
        $this->expectExceptionMessage('JWT has expired.');
        (new XoftwareJwtValidator)->validate($jwt, 'dentra-prod-client');
    }

    public function test_future_nbf_beyond_clock_skew_and_malformed_nbf_are_rejected(): void
    {
        $validator = new XoftwareJwtValidator;

        $futureNbfJwt = $this->signEdDsa($this->baseClaims([
            'nbf' => now()->timestamp + XoftwareJwtValidator::CLOCK_SKEW_SECONDS + 1,
        ]));
        try {
            $validator->validate($futureNbfJwt, 'dentra-prod-client');
            $this->fail('Expected future nbf token to fail.');
        } catch (InvalidJwtException $e) {
            $this->assertSame('JWT is not yet valid (nbf).', $e->getMessage());
        }

        $badNbfJwt = $this->signEdDsa($this->baseClaims(['nbf' => 'not-a-timestamp']));
        $this->expectException(InvalidJwtException::class);
        $this->expectExceptionMessage('Invalid not-before (nbf) claim.');
        $validator->validate($badNbfJwt, 'dentra-prod-client');
    }

    public function test_invalid_or_future_iat_semantics_are_rejected(): void
    {
        $validator = new XoftwareJwtValidator;

        $futureIatJwt = $this->signEdDsa($this->baseClaims([
            'iat' => now()->timestamp + XoftwareJwtValidator::CLOCK_SKEW_SECONDS + 2,
            'exp' => now()->timestamp + 600,
        ]));
        try {
            $validator->validate($futureIatJwt, 'dentra-prod-client');
            $this->fail('Expected future iat token to fail.');
        } catch (InvalidJwtException $e) {
            $this->assertSame('JWT issued in the future.', $e->getMessage());
        }

        $invertedIatJwt = $this->signEdDsa($this->baseClaims([
            'iat' => now()->timestamp + 20,
            'exp' => now()->timestamp + 10,
        ]));
        try {
            $validator->validate($invertedIatJwt, 'dentra-prod-client');
            $this->fail('Expected iat > exp token to fail.');
        } catch (InvalidJwtException $e) {
            $this->assertSame('JWT issued-at (iat) cannot be after expiration (exp).', $e->getMessage());
        }

        $nonNumericIat = $this->signEdDsa($this->baseClaims(['iat' => -5]));
        $this->expectException(InvalidJwtException::class);
        $this->expectExceptionMessage('Invalid issued-at (iat) claim.');
        $validator->validate($nonNumericIat, 'dentra-prod-client');
    }

    public function test_unsupported_algorithms_report_accurate_allowlist_and_fail_closed(): void
    {
        $validator = new XoftwareJwtValidator;

        foreach (['none', 'HS256', 'RS512'] as $alg) {
            $jwt = $this->signEdDsa($this->baseClaims(), headerOverrides: ['alg' => $alg]);
            try {
                $validator->validate($jwt, 'dentra-prod-client');
                $this->fail("Expected alg={$alg} to fail.");
            } catch (InvalidJwtException $e) {
                if (strtolower($alg) === 'none') {
                    $this->assertSame("Algorithm 'none' is permanently forbidden.", $e->getMessage());
                } else {
                    $this->assertStringContainsString('Only RS256, ES256, and EdDSA are permitted.', $e->getMessage());
                }
            }
        }
    }

    public function test_key_rotation_and_unknown_kid_and_malformed_tokens(): void
    {
        $validator = new XoftwareJwtValidator;

        $unknownKidJwt = $this->signEdDsa($this->baseClaims(), kid: 'unknown-kid-999');
        try {
            $validator->validate($unknownKidJwt, 'dentra-prod-client');
            $this->fail('Expected unknown kid to fail.');
        } catch (InvalidJwtException $e) {
            $this->assertStringContainsString("Unknown key identifier (kid: 'unknown-kid-999')", $e->getMessage());
        }

        // Dynamic remote JWKS key rotation test
        $rotatedKp = sodium_crypto_sign_keypair();
        $rotatedKid = 'prod-ed25519-rotated-v2';
        Cache::forget("jwks_key:{$rotatedKid}");
        config(['services.xoftware_x.jwks_url' => 'https://xoftwarex.com/.well-known/jwks.json']);

        Http::fake([
            'https://xoftwarex.com/.well-known/jwks.json' => Http::response([
                'keys' => [[
                    'kty' => 'OKP',
                    'crv' => 'Ed25519',
                    'use' => 'sig',
                    'alg' => 'EdDSA',
                    'kid' => $rotatedKid,
                    'x' => $validator->base64UrlEncode(sodium_crypto_sign_publickey($rotatedKp)),
                ]],
            ], 200),
        ]);

        $rotatedJwt = $this->signEdDsa(
            $this->baseClaims(),
            kid: $rotatedKid,
            secretKey: sodium_crypto_sign_secretkey($rotatedKp)
        );
        $claims = $validator->validate($rotatedJwt, 'dentra-prod-client');
        $this->assertSame('usr_prod_123', $claims['sub']);

        $this->expectException(InvalidJwtException::class);
        $this->expectExceptionMessage('Malformed JWT: must contain exactly 3 dot-separated parts.');
        $validator->validate('not.a.valid.jwt');
    }
}
