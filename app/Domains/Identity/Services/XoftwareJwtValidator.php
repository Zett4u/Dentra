<?php

namespace App\Domains\Identity\Services;

use App\Domains\Identity\Exceptions\InvalidJwtException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class XoftwareJwtValidator
{
    public const ALLOWED_ALGORITHMS = ['RS256', 'ES256', 'EdDSA'];

    public const CLOCK_SKEW_SECONDS = 30;

    public const JWKS_CACHE_TTL_SECONDS = 300;

    public const JWKS_UNKNOWN_KID_COOLDOWN_SECONDS = 15;

    /** @var array<string, string> Cache of kid => public_key_pem_or_raw */
    private static array $jwksKeys = [];

    /** @var array<string, int|null> Per-kid expiry epoch (null = pinned config/test key) */
    private static array $jwksKeysExpiresAt = [];

    /**
     * Set or mock JWKS keys for testing / key rotation.
     *
     * @param  array<string, string>  $keys  [kid => pem]
     */
    public static function setJwksKeys(array $keys): void
    {
        self::$jwksKeys = $keys;
        self::$jwksKeysExpiresAt = array_fill_keys(array_keys($keys), null);
    }

    /**
     * Evict only remotely fetched in-memory JWKS keys (safe between Octane requests/rotations).
     */
    public static function flushRemoteJwksMemoryCache(): void
    {
        foreach (self::$jwksKeysExpiresAt as $kid => $expiresAt) {
            if ($expiresAt !== null) {
                unset(self::$jwksKeys[$kid], self::$jwksKeysExpiresAt[$kid]);
            }
        }
    }

    /**
     * Validate an inbound JWS/JWT token issued by Xoftware X.
     * Enforces: alg allowlist (RS256/ES256/EdDSA), iss, aud, kid, exp, nbf, iat, jti replay, and cryptographic signature.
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

        $alg = (string) ($header['alg'] ?? '');

        // 2. Algorithm allowlist: RS256, ES256, EdDSA ONLY
        // Permanently reject 'none' (G5-14) and 'HS256' (G5-15)
        if (strtolower($alg) === 'none') {
            throw new InvalidJwtException("Algorithm 'none' is permanently forbidden.");
        }

        if (strtoupper($alg) === 'HS256' || ! in_array($alg, self::ALLOWED_ALGORITHMS, true)) {
            throw new InvalidJwtException("Algorithm '{$alg}' is forbidden. Only RS256, ES256, and EdDSA are permitted.");
        }

        // 3. Decode payload
        $payloadJson = $this->base64UrlDecode($payloadB64);
        $payload = json_decode($payloadJson, true);
        if (! is_array($payload)) {
            throw new InvalidJwtException('Malformed JWT payload.');
        }

        $now = now()->timestamp;

        // 4. Validate Issuer strictly against configured authority (no dead-domain fallback)
        $configuredIssuer = trim((string) (config('services.xoftware_x.issuer') ?: config('services.xoftware_x.identity_url', '')));
        $expectedIssuer = rtrim($configuredIssuer, '/');
        if ($expectedIssuer === '') {
            throw new InvalidJwtException('Missing expected JWT issuer configuration.');
        }

        $iss = rtrim((string) ($payload['iss'] ?? ''), '/');
        if ($iss === '' || ! hash_equals($expectedIssuer, $iss)) {
            throw new InvalidJwtException("Invalid token issuer '{$iss}'. Expected '{$expectedIssuer}'.");
        }

        // 5. Validate Audience strictly against configured DENTRA client/app URL (no stale fallback)
        $aud = $payload['aud'] ?? null;
        $audList = is_array($aud)
            ? array_values(array_filter(array_map('strval', $aud), static fn (string $v): bool => $v !== ''))
            : (is_string($aud) && $aud !== '' ? [$aud] : []);

        if ($audList === []) {
            throw new InvalidJwtException("Missing 'aud' claim in JWT.");
        }

        if ($expectedAudience !== null) {
            $expectedAudience = trim($expectedAudience);
            if ($expectedAudience === '') {
                throw new InvalidJwtException('Missing expected JWT audience configuration.');
            }
            $audMatches = in_array($expectedAudience, $audList, true);
            $expectedDisplay = $expectedAudience;
        } else {
            $allowedAudiences = array_values(array_unique(array_filter(array_map(
                static fn (mixed $v): string => trim((string) $v),
                [
                    config('services.xoftware_x.client_id'),
                    config('app.url'),
                ]
            ), static fn (string $v): bool => $v !== '')));

            if ($allowedAudiences === []) {
                throw new InvalidJwtException('Missing expected JWT audience configuration.');
            }

            $audMatches = ! empty(array_intersect($audList, $allowedAudiences));
            $expectedDisplay = implode(' or ', $allowedAudiences);
        }

        if (! $audMatches) {
            $audDisplay = is_array($aud) ? implode(', ', $aud) : (string) $aud;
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

        // 6. Validate Expiration (exp) with documented ±30s clock skew policy
        if (! isset($payload['exp']) || ! is_numeric($payload['exp']) || (int) $payload['exp'] <= 0) {
            throw new InvalidJwtException('JWT has expired.');
        }
        $exp = (int) $payload['exp'];
        if (($now - self::CLOCK_SKEW_SECONDS) > $exp) {
            throw new InvalidJwtException('JWT has expired.');
        }

        // 7. Validate Not-Before (nbf) with documented ±30s clock skew policy
        if (array_key_exists('nbf', $payload) && $payload['nbf'] !== null) {
            if (! is_numeric($payload['nbf']) || (int) $payload['nbf'] <= 0) {
                throw new InvalidJwtException('Invalid not-before (nbf) claim.');
            }
            $nbf = (int) $payload['nbf'];
            if ($nbf > ($now + self::CLOCK_SKEW_SECONDS)) {
                throw new InvalidJwtException('JWT is not yet valid (nbf).');
            }
        }

        // 8. Validate Issued-At (iat) semantics with documented ±30s clock skew policy
        if (array_key_exists('iat', $payload) && $payload['iat'] !== null) {
            if (! is_numeric($payload['iat']) || (int) $payload['iat'] <= 0) {
                throw new InvalidJwtException('Invalid issued-at (iat) claim.');
            }
            $iat = (int) $payload['iat'];
            if ($iat > ($now + self::CLOCK_SKEW_SECONDS)) {
                throw new InvalidJwtException('JWT issued in the future.');
            }
            if ($iat > $exp) {
                throw new InvalidJwtException('JWT issued-at (iat) cannot be after expiration (exp).');
            }
        }

        // 8. Extract jti; atomic replay claim is executed AFTER signature verification
        //    so forged tokens cannot poison the cache and concurrent valid tokens race atomically.
        $jti = (string) ($payload['jti'] ?? '');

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

        // Atomic replay protection via Cache::add() — fail-closed on cache errors
        if (! empty($jti)) {
            $ttl = max(60, $exp - $now + self::CLOCK_SKEW_SECONDS);
            $jtiKey = "jwt_seen_jti:{$jti}";
            try {
                $claimed = Cache::add($jtiKey, true, $ttl);
            } catch (\Throwable $e) {
                throw new InvalidJwtException('JWT replay protection store unavailable (fail-closed).');
            }
            if (! $claimed) {
                throw new InvalidJwtException("JWT replay detected for jti: {$jti}");
            }
        }

        return $payload;
    }

    private function resolvePublicKeyForKid(string $kid): ?string
    {
        $now = time();

        if (isset(self::$jwksKeys[$kid])) {
            $expiresAt = self::$jwksKeysExpiresAt[$kid] ?? null;
            if ($expiresAt === null || $expiresAt > $now) {
                return self::$jwksKeys[$kid];
            }

            unset(self::$jwksKeys[$kid], self::$jwksKeysExpiresAt[$kid]);
        }

        // Check configured static keys
        $configuredKeys = config('services.xoftware_x.jwks_keys', []);
        if (isset($configuredKeys[$kid])) {
            self::$jwksKeys[$kid] = $configuredKeys[$kid];
            self::$jwksKeysExpiresAt[$kid] = null;

            return self::$jwksKeys[$kid];
        }

        // Check cache for dynamically fetched JWKS keys (bounded <= 300s)
        $cachedKey = Cache::get("jwks_key:{$kid}");
        if ($cachedKey) {
            self::$jwksKeys[$kid] = $cachedKey;
            self::$jwksKeysExpiresAt[$kid] = $now + self::JWKS_CACHE_TTL_SECONDS;

            return $cachedKey;
        }

        // Remote JWKS discovery & rate-limited refresh for unknown kids
        $jwksUrl = trim((string) config('services.xoftware_x.jwks_url', ''));
        if ($jwksUrl !== '') {
            $cooldownKey = 'jwks_refresh_cooldown:'.sha1($jwksUrl);
            if (Cache::has($cooldownKey)) {
                return null;
            }

            try {
                $response = Http::timeout(5)->get($jwksUrl);
                if ($response->successful()) {
                    $jwks = $response->json();
                    $freshKids = [];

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
                            $freshKids[] = $currentKid;
                            Cache::put("jwks_key:{$currentKid}", $resolvedKey, self::JWKS_CACHE_TTL_SECONDS);
                            self::$jwksKeys[$currentKid] = $resolvedKey;
                            self::$jwksKeysExpiresAt[$currentKid] = $now + self::JWKS_CACHE_TTL_SECONDS;
                        }
                    }

                    // Drop retired remote keys in Octane worker memory if the authoritative JWKS omitted them
                    foreach (self::$jwksKeysExpiresAt as $existingKid => $existingExpiry) {
                        if ($existingExpiry !== null && ! in_array($existingKid, $freshKids, true)) {
                            unset(self::$jwksKeys[$existingKid], self::$jwksKeysExpiresAt[$existingKid]);
                        }
                    }

                    if (isset(self::$jwksKeys[$kid])) {
                        return self::$jwksKeys[$kid];
                    }
                }

                // Rate-limit repeated refreshes for unknown kids or upstream JWKS errors
                Cache::put($cooldownKey, true, self::JWKS_UNKNOWN_KID_COOLDOWN_SECONDS);
            } catch (\Throwable $e) {
                Cache::put($cooldownKey, true, self::JWKS_UNKNOWN_KID_COOLDOWN_SECONDS);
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

        $decoded = base64_decode(strtr($input, '-_', '+/'), true);

        return $decoded === false ? '' : $decoded;
    }

    public function base64UrlEncode(string $input): string
    {
        return rtrim(strtr(base64_encode($input), '+/', '-_'), '=');
    }
}
