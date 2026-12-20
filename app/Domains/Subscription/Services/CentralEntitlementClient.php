<?php

declare(strict_types=1);

namespace App\Domains\Subscription\Services;

use App\Domains\Identity\Services\XoftwareJwtValidator;
use App\Domains\Satellite\Services\SatellitePairingService;
use App\Models\SatellitePairingTrust;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use RuntimeException;

class CentralEntitlementClient
{
    public function __construct(
        private readonly XoftwareJwtValidator $jwtValidator
    ) {}

    /**
     * Query and cryptographically verify Central entitlement assertion for an organization.
     *
     * @return array{
     *     authorized: bool,
     *     commercial_status: string,
     *     plan_code: string,
     *     plan_name: string,
     *     valid_until: ?string,
     *     is_legacy: bool,
     *     entitlements: array<string, mixed>,
     *     subscription_uuid: ?string,
     *     reason: ?string
     * }
     */
    public function assertEntitlements(string $organizationUuid, bool $bypassCache = false): array
    {
        $cacheKey = "central_entitlement_assertion:{$organizationUuid}";
        if (! $bypassCache) {
            $cached = Cache::get($cacheKey);
            if (is_array($cached)) {
                return $cached;
            }
        }

        $trust = SatellitePairingTrust::current();
        if (! $trust || empty($trust->deployment_uuid) || empty($trust->central_issuer)) {
            Log::warning('CentralEntitlementClient: Satellite pairing trust is missing or incomplete.');

            return [
                'authorized' => false,
                'commercial_status' => 'unpaired',
                'plan_code' => 'none',
                'plan_name' => 'Unpaired',
                'valid_until' => null,
                'is_legacy' => false,
                'entitlements' => [],
                'subscription_uuid' => null,
                'reason' => 'ERR_SATELLITE_NOT_PAIRED',
            ];
        }

        $path = '/api/v1/satellite/entitlements/assert?organization_uuid='.urlencode($organizationUuid);

        $result = $this->requestSignedEntitlementToken(
            trust: $trust,
            path: $path,
            organizationUuid: $organizationUuid,
            expectedTokenUse: 'entitlement_assertion'
        );

        if (($result['from_offline_lease'] ?? false) === true) {
            return $result;
        }

        if ($result['authorized']) {
            Cache::forget("central_entitlement_revoked:{$organizationUuid}");
            $ttl = 300;
            if (! empty($result['valid_until'])) {
                $rem = now()->diffInSeconds(Carbon::parse($result['valid_until']), false);
                if ($rem > 0 && $rem < $ttl) {
                    $ttl = (int) $rem;
                }
            }
            Cache::put($cacheKey, $result, $ttl);
        } elseif (! empty($result['explicit_denial'])) {
            $this->revokeCachedEntitlements($organizationUuid);
        }

        return $result;
    }

    /**
     * Fetch and cryptographically verify a bounded signed offline lease from Xoftware X Central.
     *
     * @return array<string, mixed>
     */
    public function fetchOfflineLease(string $organizationUuid, int $leaseHours = 24): array
    {
        $trust = SatellitePairingTrust::current();
        if (! $trust || empty($trust->deployment_uuid) || empty($trust->central_issuer)) {
            return $this->deniedResult('unpaired', 'Unpaired', 'ERR_SATELLITE_NOT_PAIRED');
        }

        $boundedHours = max(1, min(72, $leaseHours));
        $path = '/api/v1/satellite/entitlements/lease?organization_uuid='.urlencode($organizationUuid)."&hours={$boundedHours}";

        $result = $this->requestSignedEntitlementToken(
            trust: $trust,
            path: $path,
            organizationUuid: $organizationUuid,
            expectedTokenUse: 'offline_lease',
            allowLeaseFallbackOnOutage: false
        );

        if ($result['authorized'] && ! empty($result['lease_expires_at'])) {
            $leaseExpiry = Carbon::parse((string) $result['lease_expires_at']);
            $ttlSeconds = max(0, now()->diffInSeconds($leaseExpiry, false));
            if ($ttlSeconds > 0 && $leaseExpiry->isFuture()) {
                Cache::forget("central_entitlement_revoked:{$organizationUuid}");
                Cache::put("central_entitlement_lease:{$organizationUuid}", $result, $ttlSeconds);
            }
        } elseif (! empty($result['explicit_denial'])) {
            $this->revokeCachedEntitlements($organizationUuid);
        }

        return $result;
    }

    /**
     * Retrieve a previously verified cached offline lease if unexpired and unrevoked.
     *
     * @return array<string, mixed>|null
     */
    public function getCachedOfflineLease(string $organizationUuid): ?array
    {
        if (Cache::has("central_entitlement_revoked:{$organizationUuid}")) {
            return null;
        }

        $cached = Cache::get("central_entitlement_lease:{$organizationUuid}");
        if (! is_array($cached) || empty($cached['authorized']) || empty($cached['lease_expires_at'])) {
            return null;
        }

        $leaseExpiry = Carbon::parse((string) $cached['lease_expires_at']);
        if ($leaseExpiry->isPast()) {
            Cache::forget("central_entitlement_lease:{$organizationUuid}");

            return null;
        }

        $cached['from_offline_lease'] = true;

        return $cached;
    }

    /**
     * Revoke cached entitlement assertions and offline leases immediately (on central denial or webhook revocation).
     */
    public function revokeCachedEntitlements(string $organizationUuid, int $revocationMarkerSeconds = 300): void
    {
        Cache::forget("central_entitlement_assertion:{$organizationUuid}");
        Cache::forget("central_entitlement_lease:{$organizationUuid}");
        Cache::put("central_entitlement_revoked:{$organizationUuid}", true, $revocationMarkerSeconds);
    }

    /**
     * Execute M2M-signed GET against Central assertion or lease endpoints with strict claim binding.
     *
     * @return array<string, mixed>
     */
    private function requestSignedEntitlementToken(
        SatellitePairingTrust $trust,
        string $path,
        string $organizationUuid,
        string $expectedTokenUse,
        bool $allowLeaseFallbackOnOutage = true
    ): array {
        $depUuid = (string) $trust->deployment_uuid;
        $now = (string) time();
        $nonce = bin2hex(random_bytes(16));
        $canonical = app(SatellitePairingService::class)->buildCanonicalRequest('GET', $path, $now, $nonce, '');

        if (empty($trust->satellite_private_key_ciphertext)) {
            Log::warning('CentralEntitlementClient: Missing satellite private key for M2M signing.');

            return $this->deniedResult('misconfigured', 'Misconfigured', 'ERR_PRIVATE_KEY_MISSING');
        }

        try {
            $rawSecretKey = base64_decode(Crypt::decryptString($trust->satellite_private_key_ciphertext), true);
            if ($rawSecretKey === false || ! function_exists('sodium_crypto_sign_detached')) {
                throw new RuntimeException('Sodium extension or private key decryption unavailable.');
            }
            $sig = base64_encode(sodium_crypto_sign_detached($canonical, $rawSecretKey));
        } catch (\Throwable $e) {
            Log::error("CentralEntitlementClient: Signature computation failed: {$e->getMessage()}");

            return $this->deniedResult('crypto_error', 'Crypto Error', 'ERR_SIGNATURE_GENERATION_FAILED');
        }

        $headers = [
            'X-Satellite-Deployment' => $depUuid,
            'X-Satellite-Timestamp' => $now,
            'X-Satellite-Nonce' => $nonce,
            'X-Satellite-Signature' => $sig,
            'Accept' => 'application/json',
        ];

        $centralUrl = rtrim((string) $trust->central_issuer, '/').$path;

        try {
            $response = Http::withHeaders($headers)
                ->timeout(10)
                ->get($centralUrl);

            if (! $response->successful()) {
                $status = $response->status();
                Log::warning("CentralEntitlementClient: Central returned HTTP {$status} for org {$organizationUuid}: {$response->body()}");

                if ($allowLeaseFallbackOnOutage && $status >= 500) {
                    $leaseFallback = $this->getCachedOfflineLease($organizationUuid);
                    if ($leaseFallback !== null) {
                        return $leaseFallback;
                    }
                }

                $errCode = $response->json('error') ?? "HTTP_{$status}";
                $errMsg = $response->json('message') ?? 'Central entitlement check returned an error.';

                return array_merge(
                    $this->deniedResult('denied', 'Denied', $errCode.': '.$errMsg),
                    ['explicit_denial' => $status >= 400 && $status < 500]
                );
            }

            $jwtToken = $response->json('data.token');
            if (empty($jwtToken)) {
                Log::warning('CentralEntitlementClient: Response missing signed assertion token.');

                return $this->deniedResult('invalid_response', 'Invalid Response', 'ERR_MISSING_ASSERTION_TOKEN');
            }

            // Cryptographically validate JWS and enforce strict token_use + org + deployment bindings
            $claims = $this->jwtValidator->validate((string) $jwtToken, "satellite:{$depUuid}");

            if ((string) ($claims['token_use'] ?? '') !== $expectedTokenUse) {
                throw new RuntimeException("ERR_INVALID_TOKEN_USE: Expected {$expectedTokenUse}.");
            }
            if ((string) ($claims['x_organization_uuid'] ?? '') !== $organizationUuid) {
                throw new RuntimeException('ERR_CROSS_TENANT_ASSERTION_MISMATCH: Token organization claim mismatch.');
            }
            if ((string) ($claims['x_deployment_uuid'] ?? '') !== $depUuid) {
                throw new RuntimeException('ERR_DEPLOYMENT_BINDING_MISMATCH: Token deployment claim mismatch.');
            }

            $parsed = $this->mapClaimsToEntitlementResult($claims);
            if (! $parsed['authorized']) {
                $parsed['explicit_denial'] = true;
            }

            return $parsed;
        } catch (\Throwable $e) {
            Log::error("CentralEntitlementClient: Assertion error for org {$organizationUuid}: {$e->getMessage()}");

            if ($allowLeaseFallbackOnOutage && $e instanceof ConnectionException) {
                $leaseFallback = $this->getCachedOfflineLease($organizationUuid);
                if ($leaseFallback !== null) {
                    return $leaseFallback;
                }
            }

            return $this->deniedResult('error', 'Error', 'ERR_CENTRAL_EXCEPTION: '.$e->getMessage());
        }
    }

    /**
     * @param  array<string, mixed>  $claims
     * @return array<string, mixed>
     */
    private function mapClaimsToEntitlementResult(array $claims): array
    {
        $ent = $claims['x_ent'] ?? [];
        $isAuthorized = (bool) ($ent['is_authorized'] ?? false);
        $commercialStatus = strtolower(trim((string) ($ent['commercial_status'] ?? 'unknown')));
        $paymentStatus = strtolower(trim((string) ($ent['payment_status'] ?? '')));
        $subscriptionVersion = isset($ent['subscription_version']) && is_numeric($ent['subscription_version'])
            ? (int) $ent['subscription_version']
            : (isset($ent['version']) && is_numeric($ent['version']) ? (int) $ent['version'] : null);

        if (
            in_array($commercialStatus, ['unpaid', 'pending_payment', 'incomplete', 'payment_failed', 'none', 'free'], true)
            || in_array($paymentStatus, ['unpaid', 'pending', 'pending_payment', 'failed', 'incomplete', 'payment_failed'], true)
        ) {
            $isAuthorized = false;
        }

        $features = [];
        $limits = [];
        $productPlanCode = null;
        $productPlanName = null;

        if (! empty($ent['products']) && is_array($ent['products'])) {
            foreach ($ent['products'] as $prod) {
                if ($productPlanCode === null && ! empty($prod['plan_code'])) {
                    $productPlanCode = (string) $prod['plan_code'];
                } elseif ($productPlanCode === null && ! empty($prod['plan_slug'])) {
                    $productPlanCode = (string) $prod['plan_slug'];
                } elseif ($productPlanCode === null && ! empty($prod['tier'])) {
                    $productPlanCode = (string) $prod['tier'];
                }
                if ($productPlanName === null && ! empty($prod['plan_name'])) {
                    $productPlanName = (string) $prod['plan_name'];
                }
                if (! empty($prod['features']) && is_array($prod['features'])) {
                    $features = array_merge($features, $prod['features']);
                }
                if (! empty($prod['capabilities']) && is_array($prod['capabilities'])) {
                    $features = array_merge($features, $prod['capabilities']);
                }
                if (! empty($prod['entitlements']) && is_array($prod['entitlements'])) {
                    $features = array_merge($features, $prod['entitlements']);
                }
                if (! empty($prod['limits']) && is_array($prod['limits'])) {
                    $limits = array_merge($limits, $prod['limits']);
                }
                if (! empty($prod['quotas']) && is_array($prod['quotas'])) {
                    $limits = array_merge($limits, $prod['quotas']);
                }
            }
        }

        foreach (['features', 'capabilities', 'entitlements'] as $topFeatureKey) {
            if (! empty($ent[$topFeatureKey]) && is_array($ent[$topFeatureKey])) {
                $features = array_merge($features, $ent[$topFeatureKey]);
            }
        }

        foreach (['limits', 'quotas'] as $topLimitKey) {
            if (! empty($ent[$topLimitKey]) && is_array($ent[$topLimitKey])) {
                $limits = array_merge($limits, $ent[$topLimitKey]);
            }
        }

        $entitlements = array_merge($features, $limits);

        $rawPlanCode = $ent['plan_code']
            ?? $ent['plan_slug']
            ?? $ent['tier']
            ?? $ent['plan']
            ?? $productPlanCode
            ?? null;

        $planName = (string) ($ent['plan_name'] ?? $productPlanName ?? 'Clinic');

        if (empty($rawPlanCode)) {
            $lowerPlanName = strtolower($planName);
            $hasProFeature = in_array('emr', $entitlements, true)
                || in_array('clinic_billing', $entitlements, true)
                || ! empty($entitlements['emr'])
                || ! empty($entitlements['clinic_billing']);

            if (! $isAuthorized || in_array($commercialStatus, ['unpaid', 'pending_payment', 'incomplete', 'payment_failed', 'none', 'free'], true)) {
                $planCode = 'none';
            } elseif ($commercialStatus === 'trial') {
                $planCode = 'trial';
            } elseif (str_contains($lowerPlanName, 'enterprise')) {
                $planCode = 'clinic-enterprise';
            } elseif (str_contains($lowerPlanName, 'pro') || $hasProFeature) {
                $planCode = 'clinic-pro';
            } else {
                $planCode = 'clinic-starter';
            }
        } else {
            $planCode = (string) $rawPlanCode;
        }

        $validUntil = $ent['valid_until'] ?? $ent['expires_at'] ?? null;
        $isLegacy = (bool) ($ent['is_legacy'] ?? false);
        $subUuid = $ent['subscription_uuid'] ?? $ent['subscription_id'] ?? null;
        $leaseExpiresAt = isset($claims['exp']) && is_numeric($claims['exp'])
            ? Carbon::createFromTimestamp((int) $claims['exp'])->toIso8601String()
            : $validUntil;

        return [
            'authorized' => $isAuthorized,
            'commercial_status' => $commercialStatus,
            'payment_status' => $paymentStatus !== '' ? $paymentStatus : null,
            'subscription_version' => $subscriptionVersion,
            'plan_code' => $planCode,
            'plan_name' => $planName,
            'valid_until' => $validUntil,
            'lease_expires_at' => $leaseExpiresAt,
            'token_use' => (string) ($claims['token_use'] ?? ''),
            'is_legacy' => $isLegacy,
            'entitlements' => $entitlements,
            'subscription_uuid' => $subUuid,
            'reason' => $isAuthorized ? null : ($ent['authorization_reason'] ?? 'Commercial access not authorized.'),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function deniedResult(string $commercialStatus, string $planName, string $reason): array
    {
        return [
            'authorized' => false,
            'commercial_status' => $commercialStatus,
            'plan_code' => 'none',
            'plan_name' => $planName,
            'valid_until' => null,
            'is_legacy' => false,
            'entitlements' => [],
            'subscription_uuid' => null,
            'reason' => $reason,
        ];
    }
}
