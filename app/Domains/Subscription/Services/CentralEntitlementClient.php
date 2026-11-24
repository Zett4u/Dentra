<?php

declare(strict_types=1);

namespace App\Domains\Subscription\Services;

use App\Domains\Identity\Services\XoftwareJwtValidator;
use App\Models\SatellitePairingTrust;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Crypt;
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
            Log::warning("CentralEntitlementClient: Satellite pairing trust is missing or incomplete.");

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

        $depUuid = $trust->deployment_uuid;
        $now = (string) time();
        $nonce = bin2hex(random_bytes(16));
        $path = '/api/v1/satellite/entitlements/assert?organization_uuid=' . urlencode($organizationUuid);
        $bodyHash = hash('sha256', '');
        $canonical = "GET\n{$path}\n{$now}\n{$nonce}\n{$bodyHash}";

        if (empty($trust->satellite_private_key_ciphertext)) {
            Log::warning("CentralEntitlementClient: Missing satellite private key for M2M signing.");

            return [
                'authorized' => false,
                'commercial_status' => 'misconfigured',
                'plan_code' => 'none',
                'plan_name' => 'Misconfigured',
                'valid_until' => null,
                'is_legacy' => false,
                'entitlements' => [],
                'subscription_uuid' => null,
                'reason' => 'ERR_PRIVATE_KEY_MISSING',
            ];
        }

        try {
            $rawSecretKey = base64_decode(Crypt::decryptString($trust->satellite_private_key_ciphertext), true);
            if ($rawSecretKey === false || ! function_exists('sodium_crypto_sign_detached')) {
                throw new RuntimeException('Sodium extension or private key decryption unavailable.');
            }
            $sig = base64_encode(sodium_crypto_sign_detached($canonical, $rawSecretKey));
        } catch (\Throwable $e) {
            Log::error("CentralEntitlementClient: Signature computation failed: {$e->getMessage()}");

            return [
                'authorized' => false,
                'commercial_status' => 'crypto_error',
                'plan_code' => 'none',
                'plan_name' => 'Crypto Error',
                'valid_until' => null,
                'is_legacy' => false,
                'entitlements' => [],
                'subscription_uuid' => null,
                'reason' => 'ERR_SIGNATURE_GENERATION_FAILED',
            ];
        }

        $headers = [
            'X-Satellite-Deployment' => $depUuid,
            'X-Satellite-Timestamp' => $now,
            'X-Satellite-Nonce' => $nonce,
            'X-Satellite-Signature' => $sig,
            'Accept' => 'application/json',
        ];

        $centralUrl = rtrim($trust->central_issuer, '/') . $path;

        try {
            $response = Http::withHeaders($headers)
                ->timeout(10)
                ->get($centralUrl);

            if (! $response->successful()) {
                Log::warning("CentralEntitlementClient: Central returned HTTP {$response->status()} for org {$organizationUuid}: {$response->body()}");

                $errCode = $response->json('error') ?? "HTTP_{$response->status()}";
                $errMsg = $response->json('message') ?? 'Central entitlement check returned an error.';

                return [
                    'authorized' => false,
                    'commercial_status' => 'denied',
                    'plan_code' => 'none',
                    'plan_name' => 'Denied',
                    'valid_until' => null,
                    'is_legacy' => false,
                    'entitlements' => [],
                    'subscription_uuid' => null,
                    'reason' => $errCode . ': ' . $errMsg,
                ];
            }

            $jwtToken = $response->json('data.token');
            if (empty($jwtToken)) {
                Log::warning("CentralEntitlementClient: Response missing signed assertion token.");

                return [
                    'authorized' => false,
                    'commercial_status' => 'invalid_response',
                    'plan_code' => 'none',
                    'plan_name' => 'Invalid Response',
                    'valid_until' => null,
                    'is_legacy' => false,
                    'entitlements' => [],
                    'subscription_uuid' => null,
                    'reason' => 'ERR_MISSING_ASSERTION_TOKEN',
                ];
            }

            // Cryptographically validate JWS
            $claims = $this->jwtValidator->validate($jwtToken, "satellite:{$depUuid}");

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

            // Extract feature capabilities, limits, and product-level plan code across top-level and nested products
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

            $result = [
                'authorized' => $isAuthorized,
                'commercial_status' => $commercialStatus,
                'payment_status' => $paymentStatus !== '' ? $paymentStatus : null,
                'subscription_version' => $subscriptionVersion,
                'plan_code' => $planCode,
                'plan_name' => $planName,
                'valid_until' => $validUntil,
                'is_legacy' => $isLegacy,
                'entitlements' => $entitlements,
                'subscription_uuid' => $subUuid,
                'reason' => $isAuthorized ? null : ($ent['authorization_reason'] ?? 'Commercial access not authorized.'),
            ];

            // Cache for 5 minutes (or until valid_until, whichever is smaller)
            $ttl = 300;
            if ($validUntil) {
                $rem = Carbon::parse($validUntil)->diffInSeconds(now());
                if ($rem > 0 && $rem < $ttl) {
                    $ttl = (int) $rem;
                }
            }
            Cache::put($cacheKey, $result, $ttl);

            return $result;
        } catch (\Throwable $e) {
            Log::error("CentralEntitlementClient: Assertion error for org {$organizationUuid}: {$e->getMessage()}");

            return [
                'authorized' => false,
                'commercial_status' => 'error',
                'plan_code' => 'none',
                'plan_name' => 'Error',
                'valid_until' => null,
                'is_legacy' => false,
                'entitlements' => [],
                'subscription_uuid' => null,
                'reason' => 'ERR_CENTRAL_EXCEPTION: ' . $e->getMessage(),
            ];
        }
    }
}

