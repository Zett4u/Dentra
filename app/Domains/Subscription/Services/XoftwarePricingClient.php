<?php

declare(strict_types=1);

namespace App\Domains\Subscription\Services;

use App\Models\SatellitePairingTrust;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class XoftwarePricingClient
{
    public const CACHE_KEY = 'xoftware_x_published_plans:clinic';

    public const CACHE_TTL_SECONDS = 900; // 15 minutes

    public const STALE_CACHE_TTL_SECONDS = 86400; // 24 hours

    /**
     * Retrieve authoritative commercial subscription plans published in Xoftware X.
     *
     * @return array{
     *     plans: array<int, array<string, mixed>>,
     *     is_live: bool,
     *     source: string,
     *     synced_at: string
     * }
     */
    public function getPublishedPlans(bool $bypassCache = false, bool $allowRemoteFetch = true): array
    {
        if (! $bypassCache) {
            $cached = Cache::get(self::CACHE_KEY);
            if (is_array($cached) && ! empty($cached['plans'])) {
                return $cached;
            }
        }

        $centralBaseUrl = $this->resolveCentralBaseUrl();
        if ($centralBaseUrl === '') {
            $staleCache = Cache::get(self::CACHE_KEY.':stale');
            if (is_array($staleCache) && ! empty($staleCache['plans'])) {
                $staleCache['is_live'] = false;
                $staleCache['stale'] = true;

                return $staleCache;
            }

            return [
                'plans' => [],
                'is_live' => false,
                'unavailable' => true,
                'source' => 'unconfigured',
                'synced_at' => now()->toIso8601String(),
            ];
        }

        $endpoint = rtrim($centralBaseUrl, '/').'/api/v1/plans?system=clinic';

        if (! $allowRemoteFetch) {
            $staleCache = Cache::get(self::CACHE_KEY.':stale');
            if (is_array($staleCache) && ! empty($staleCache['plans'])) {
                $staleCache['is_live'] = false;
                $staleCache['stale'] = true;

                return $staleCache;
            }

            return [
                'plans' => [],
                'is_live' => false,
                'unavailable' => true,
                'source' => $endpoint.' (uncached)',
                'synced_at' => now()->toIso8601String(),
            ];
        }

        try {
            $response = Http::timeout(5)
                ->retry(1, 100)
                ->get($endpoint);

            if ($response->successful()) {
                $rawPlans = $response->json('data') ?? [];
                if (is_array($rawPlans) && ! empty($rawPlans)) {
                    $transformed = $this->transformPlans($rawPlans, $centralBaseUrl);

                    $payload = [
                        'plans' => $transformed,
                        'is_live' => true,
                        'source' => $endpoint,
                        'synced_at' => now()->toIso8601String(),
                    ];

                    Cache::put(self::CACHE_KEY, $payload, self::CACHE_TTL_SECONDS);
                    Cache::put(self::CACHE_KEY.':stale', $payload, self::STALE_CACHE_TTL_SECONDS);

                    return $payload;
                }
            }

            Log::warning('XoftwarePricingClient: Central returned non-success or empty plans', [
                'status' => $response->status(),
                'body' => $response->body(),
                'endpoint' => $endpoint,
            ]);
        } catch (\Throwable $e) {
            Log::warning('XoftwarePricingClient: Communication failure with Xoftware X Central: '.$e->getMessage(), [
                'endpoint' => $endpoint,
            ]);
        }

        // Graceful fallback structure: if cached copy exists from an earlier successful fetch, return it with is_live=false
        $staleCache = Cache::get(self::CACHE_KEY.':stale');
        if (is_array($staleCache) && ! empty($staleCache['plans'])) {
            $staleCache['is_live'] = false;
            $staleCache['stale'] = true;

            return $staleCache;
        }

        // Fail closed rather than fabricating synthetic fallback plan pricing when Central is unreachable
        return [
            'plans' => [],
            'is_live' => false,
            'unavailable' => true,
            'source' => $endpoint.' (unavailable)',
            'synced_at' => now()->toIso8601String(),
        ];
    }

    /**
     * Resolve the Central Control Plane / billing base URL with strict HTTPS enforcement in production.
     */
    public function resolveCentralBaseUrl(): string
    {
        $trust = SatellitePairingTrust::current();
        $candidates = [
            $trust?->central_issuer,
            config('services.xoftware_x.billing_url'),
            config('services.xoftware_x.identity_url'),
            config('services.xoftware_x.issuer'),
        ];

        $isProduction = app()->environment('production');

        foreach ($candidates as $candidate) {
            $url = rtrim(trim((string) ($candidate ?? '')), '/');
            if ($url === '') {
                continue;
            }

            $scheme = strtolower((string) parse_url($url, PHP_URL_SCHEME));
            if ($isProduction && $scheme !== 'https') {
                Log::warning('XoftwarePricingClient: Rejected non-HTTPS Central URL in production.', ['url' => $url]);

                continue;
            }

            if (in_array($scheme, ['http', 'https'], true)) {
                return $url;
            }
        }

        return '';
    }

    /**
     * Transform raw Xoftware X PublicPlanResource records into Dentra Corporate presentation models.
     *
     * @param  array<int, array<string, mixed>>  $rawPlans
     * @return array<int, array<string, mixed>>
     */
    private function transformPlans(array $rawPlans, string $centralBaseUrl): array
    {
        $plans = [];

        foreach ($rawPlans as $raw) {
            $code = (string) ($raw['code'] ?? '');
            $name = (string) ($raw['name'] ?? 'Plan');
            $tier = (string) ($raw['tier'] ?? 'standard');
            $priceMonthly = (string) ($raw['formatted_price'] ?? '₱0.00');
            $priceYearly = (string) ($raw['formatted_annual_price'] ?? '₱0.00');
            $isPopular = (bool) ($raw['is_popular'] ?? false);
            $limits = is_array($raw['limits'] ?? null) ? $raw['limits'] : [];

            $features = [];
            if (! empty($raw['features']) && is_array($raw['features'])) {
                $features = array_values($raw['features']);
            } elseif (! empty($raw['capabilities']) && is_array($raw['capabilities'])) {
                $features = array_values($raw['capabilities']);
            }

            // Ensure limits are highlighted explicitly in features
            if (isset($limits['users'])) {
                array_unshift($features, "Up to {$limits['users']} authorized staff accounts");
            }
            if (isset($limits['patients'])) {
                $features[] = "Up to {$limits['patients']} active patient records";
            }

            $badge = match ($tier) {
                'starter' => 'Single Practice',
                'professional' => 'Most Popular',
                'enterprise' => 'Multi-Branch Fleet',
                default => strtoupper($tier),
            };

            $description = (string) ($raw['description'] ?? '');
            if (empty($description)) {
                $description = match ($code) {
                    'clinic-starter' => 'For independent dental practices establishing automated appointment queues and digital clinical records.',
                    'clinic-pro' => 'For growing practices requiring full chairside EMR, vector anatomical odontograms, and billing workflows.',
                    default => 'Comprehensive dental operations plan powered by Xoftware X.',
                };
            }

            $ctaLabel = match ($code) {
                'clinic-starter' => 'Get Started with Starter',
                'clinic-pro' => 'Request Clinic Pro Demo',
                default => 'Subscribe Now',
            };

            $plans[] = [
                'id' => $code ?: (string) ($raw['id'] ?? 'plan'),
                'uuid' => (string) ($raw['uuid'] ?? ''),
                'name' => $name,
                'tier' => $tier,
                'badge' => $badge,
                'description' => $description,
                'priceMonthly' => $priceMonthly,
                'priceYearly' => $priceYearly,
                'rawPriceMonthly' => (float) ($raw['price_monthly'] ?? 0),
                'rawPriceYearly' => (float) ($raw['price_yearly'] ?? 0),
                'currency' => (string) ($raw['currency'] ?? 'PHP'),
                'billingPeriod' => 'per month',
                'features' => array_unique($features),
                'limits' => $limits,
                'popular' => $isPopular,
                'ctaLabel' => $ctaLabel,
                'billingCycles' => $raw['billing_cycles'] ?? [],
                'checkoutEligible' => (bool) ($raw['checkout_eligible'] ?? true),
                'targetUrl' => isset($raw['call_to_action']['target_url'])
                    ? rtrim($centralBaseUrl, '/').$raw['call_to_action']['target_url']
                    : null,
            ];
        }

        // Append Enterprise consultation tier if not explicitly present in catalog
        $hasEnterprise = collect($plans)->contains(fn ($p) => ($p['tier'] ?? '') === 'enterprise' || ($p['id'] ?? '') === 'clinic-enterprise');
        if (! $hasEnterprise) {
            $plans[] = [
                'id' => 'clinic-enterprise',
                'uuid' => 'enterprise-custom',
                'name' => 'Custom Enterprise',
                'tier' => 'enterprise',
                'badge' => 'Multi-Branch Group',
                'description' => 'For dental hospital networks and multi-branch practices requiring custom deployment, centralized governance, and high-volume operations.',
                'priceMonthly' => 'Custom',
                'priceYearly' => 'Tailored Contract',
                'rawPriceMonthly' => 0,
                'rawPriceYearly' => 0,
                'currency' => 'PHP',
                'billingPeriod' => 'annual SLA',
                'features' => [
                    'Unlimited staff & attending dentists',
                    'Unlimited patient records across all branches',
                    'Dedicated database cluster / VPC option',
                    'Centralized multi-clinic ledger & BI export',
                    'Custom EHR legacy data migration',
                    'Dedicated Clinical Solutions Engineer (24/7 SLA)',
                ],
                'limits' => [
                    'users' => 'unlimited',
                    'patients' => 'unlimited',
                    'branches' => 'unlimited',
                ],
                'popular' => false,
                'ctaLabel' => 'Request Enterprise Consultation',
                'billingCycles' => [],
                'checkoutEligible' => false,
                'targetUrl' => null,
            ];
        }

        // Cache as stale backup for resilient fault-tolerance
        Cache::put(self::CACHE_KEY.':stale', [
            'plans' => $plans,
            'is_live' => true,
            'source' => $centralBaseUrl,
            'synced_at' => now()->toIso8601String(),
        ], 86400 * 7); // 7 days stale retention

        return $plans;
    }
}
