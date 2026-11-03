<?php

namespace App\Domains\Identity\Services;

use App\Domains\Identity\Exceptions\InvalidJwtException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class XoftwareJwtValidator
{
    public const ALLOWED_ALGORITHMS = ['RS256', 'ES256', 'EdDSA'];

    public const DEFAULT_ISSUER = 'https://identity.xoftware.app';

    public const CLOCK_SKEW_SECONDS = 30;

    /** @var array<string, string> Cache of kid => public_key_pem */
    private static array $jwksKeys = [];

    /**
     * Set or mock JWKS keys for testing / key rotation.
     *
     * @param  array<string, string>  $keys  [kid => pem]
     */
    public static function setJwksKeys(array $keys): void
    {
        self::$jwksKeys = $keys;
    }

    /**
     * Validate an inbound JWS/JWT token issued by Xoftware X.
     * Enforces: alg allowlist (RS256/ES256), iss, aud, kid, exp, iat, jti replay, and cryptographic signature.
     *
     * @return array<string, mixed> Decoded payload claims
     *
     * @throws InvalidJwtException
     */
    public function validate(string $jwtString, ?string $expectedAudience = null): array
    {
        $parts = explode('.', $jwtString);
        if (count($parts) !== 3) {
            throw new InvalidJwtException('Malformed JWT: must contain exactly 3 dot-separated parts.');
        }

        [$headerB64, $payloadB64, $signatureB64] = $parts;

        // 1. Decode header
        $headerJson = $this->base64UrlDecode($headerB64);
        $header = json_decode($headerJson, true);
        if (! is_array($header)) {
            throw new InvalidJwtException('Malformed JWT header.');
        }

        $alg = $header['alg'] ?? '';

        // 2. Algorithm allowlist: RS256 and ES256 ONLY
        // Permanently reject 'none' (G5-14) and 'HS256' (G5-15)
        if (strtolower($alg) === 'none') {
            throw new InvalidJwtException("Algorithm 'none' is permanently forbidden.");
        }

        if (strtoupper($alg) === 'HS256' || ! in_array($alg, self::ALLOWED_ALGORITHMS, true)) {
            throw new InvalidJwtException("Algorithm '{$alg}' is forbidden. Only RS256 and ES256 are permitted.");
        }

        // 3. Decode payload
        $payloadJson = $this->base64UrlDecode($payloadB64);
        $payload = json_decode($payloadJson, true);
        if (! is_array($payload)) {
            throw new InvalidJwtException('Malformed JWT payload.');
        }

        $now = now()->timestamp;

        // 4. Validate Issuer
        $configuredIssuer = config('services.xoftware_x.issuer') ?: config('services.xoftware_x.identity_url', self::DEFAULT_ISSUER);
        $iss = rtrim((string) ($payload['iss'] ?? ''), '/');
        $expectedIssuer = rtrim((string) $configuredIssuer, '/');
        if ($iss !== $expectedIssuer) {
            throw new InvalidJwtException("Invalid token issuer '{$iss}'. Expected '{$expectedIssuer}'.");
        }

        // 5. Validate Audience
        $aud = $payload['aud'] ?? '';
        $audList = is_array($aud) ? $aud : [$aud];

        if ($expectedAudience !== null) {
            $audMatches = in_array($expectedAudience, $audList, true);
            $expectedDisplay = $expectedAudience;
        } else {
            $allowedAudiences = array_values(array_unique(array_filter([
                config('services.xoftware_x.client_id'),
                config('app.url'),
                'https://clinic.app',
            ])));
            $audMatches = ! empty(array_intersect($audList, $allowedAudiences));
            $expectedDisplay = implode(' or ', $allowedAudiences);
        }

        if (! $audMatches) {
            $audDisplay = is_array($aud) ? implode(', ', $aud) : $aud;
            throw new InvalidJwtException("Invalid token audience '{$audDisplay}'. Expected '{$expectedDisplay}'.");
        }

        // 5b. Validate Authorized Party (azp) per OIDC Core 1.0 section 3.1.3.7
        $expectedClient = $expectedAudience ?? config('services.xoftware_x.client_id');
        $azp = $payload['azp'] ?? null;
        if (count($audList) > 1 && empty($azp)) {
            throw new InvalidJwtException("ID token with multiple audiences must contain an 'azp' claim.");
        }
        if (! empty($azp) && ! empty($expectedClient) && $azp !== $expectedClient) {
            throw new InvalidJwtException("Invalid authorized party (azp) '{$azp}'. Expected '{$expectedClient}'.");
        }

        // 6. Validate Expiration (exp) with ±30s clock skew
        $exp = (int) ($payload['exp'] ?? 0);
        if ($exp === 0 || ($now - self::CLOCK_SKEW_SECONDS) > $exp) {
            throw new InvalidJwtException('JWT has expired.');
        }

        // 7. Validate Issued-At (iat) with ±30s clock skew
        $iat = (int) ($payload['iat'] ?? 0);
        if ($iat > ($now + self::CLOCK_SKEW_SECONDS)) {
            throw new InvalidJwtException('JWT issued in the future.');
        }

        // 8. Replay protection via jti (when present)
        $jti = (string) ($payload['jti'] ?? '');
        if (! empty($jti)) {
            $jtiKey = "jwt_seen_jti:{$jti}";
            if (Cache::has($jtiKey)) {
                throw new InvalidJwtException("JWT replay detected for jti: {$jti}");
            }
        }

        // 9. Validate kid and Signature
        $kid = (string) ($header['kid'] ?? '');
        $publicKey = $this->resolvePublicKeyForKid($kid);
        if (! $publicKey) {
            throw new InvalidJwtException("Unknown key identifier (kid: '{$kid}') in JWKS.");
        }

        $dataToSign = "{$headerB64}.{$payloadB64}";
        $rawSignature = $this->base64UrlDecode($signatureB64);

        if ($alg === 'EdDSA') {
            if (! function_exists('sodium_crypto_sign_verify_detached')) {
                throw new InvalidJwtException('Sodium extension required for EdDSA verification.');
            }
            $verified = sodium_crypto_sign_verify_detached($rawSignature, $dataToSign, $publicKey);
            if (! $verified) {
                throw new InvalidJwtException('Invalid JWT signature.');
            }
        } else {
            $algo = match ($alg) {
                'RS256' => OPENSSL_ALGO_SHA256,
                'ES256' => OPENSSL_ALGO_SHA256,
                default => throw new InvalidJwtException("Unsupported algorithm: {$alg}"),
            };

            $verified = openssl_verify($dataToSign, $rawSignature, $publicKey, $algo);
            if ($verified !== 1) {
                throw new InvalidJwtException('Invalid JWT signature.');
            }
        }

        // Record jti to prevent replay (when present)
        if (! empty($jti)) {
            $ttl = max(60, $exp - $now + self::CLOCK_SKEW_SECONDS);
            Cache::put("jwt_seen_jti:{$jti}", true, $ttl);
        }

        return $payload;
    }

    private function resolvePublicKeyForKid(string $kid): ?string
    {
        if (isset(self::$jwksKeys[$kid])) {
            return self::$jwksKeys[$kid];
        }

        // Check configured static keys
        $configuredKeys = config('services.xoftware_x.jwks_keys', []);
        if (isset($configuredKeys[$kid])) {
            self::$jwksKeys[$kid] = $configuredKeys[$kid];

            return self::$jwksKeys[$kid];
        }

        // Check cache for dynamically fetched JWKS keys
        $cachedKey = Cache::get("jwks_key:{$kid}");
        if ($cachedKey) {
            self::$jwksKeys[$kid] = $cachedKey;

            return $cachedKey;
        }

        // Remote JWKS discovery & caching if configured
        $jwksUrl = config('services.xoftware_x.jwks_url');
        if (! empty($jwksUrl)) {
            try {
                $response = Http::timeout(5)->get($jwksUrl);
                if ($response->successful()) {
                    $jwks = $response->json();
                    foreach ($jwks['keys'] ?? [] as $key) {
                        $currentKid = (string) ($key['kid'] ?? '');
                        if (($key['kty'] ?? '') === 'OKP' && ($key['crv'] ?? '') === 'Ed25519' && ! empty($key['x'])) {
                            $resolvedKey = $this->base64UrlDecode((string) $key['x']);
                        } elseif (! empty($key['x5c'][0])) {
                            $resolvedKey = "-----BEGIN CERTIFICATE-----\n".chunk_split($key['x5c'][0], 64, "\n")."-----END CERTIFICATE-----\n";
                        } else {
                            $resolvedKey = null;
                        }

                        if ($resolvedKey && $currentKid !== '') {
                            Cache::put("jwks_key:{$currentKid}", $resolvedKey, 86400);
                            self::$jwksKeys[$currentKid] = $resolvedKey;
                        }
                    }

                    if (isset(self::$jwksKeys[$kid])) {
                        return self::$jwksKeys[$kid];
                    }
                }
            } catch (\Throwable $e) {
                Log::warning("JWKS remote refresh failed: {$e->getMessage()}");
            }
        }

        return null;
    }

    public function base64UrlDecode(string $input): string
    {
        $remainder = strlen($input) % 4;
        if ($remainder) {
            $padlen = 4 - $remainder;
            $input .= str_repeat('=', $padlen);
        }

        return base64_decode(strtr($input, '-_', '+/'));
    }

    public function base64UrlEncode(string $input): string
    {
        return rtrim(strtr(base64_encode($input), '+/', '-_'), '=');
    }
}
