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
        $endpoint = rtrim($centralBaseUrl, '/') . '/api/v1/plans?system=clinic';

        if (! $allowRemoteFetch) {
            $staleCache = Cache::get(self::CACHE_KEY . ':stale');
            if (is_array($staleCache) && ! empty($staleCache['plans'])) {
                $staleCache['is_live'] = false;
                $staleCache['stale'] = true;

                return $staleCache;
            }

            return [
                'plans' => $this->getAuthoritativeBaselinePlans(),
                'is_live' => false,
                'source' => $endpoint . ' (baseline cache)',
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
                    Cache::put(self::CACHE_KEY . ':stale', $payload, self::STALE_CACHE_TTL_SECONDS);

                    return $payload;
                }
            }

            Log::warning('XoftwarePricingClient: Central returned non-success or empty plans', [
                'status' => $response->status(),
                'body' => $response->body(),
                'endpoint' => $endpoint,
            ]);
        } catch (\Throwable $e) {
            Log::warning('XoftwarePricingClient: Communication failure with Xoftware X Central: ' . $e->getMessage(), [
                'endpoint' => $endpoint,
            ]);
        }

        // Graceful fallback structure: if cached copy exists from an earlier successful fetch, return it with is_live=false
        $staleCache = Cache::get(self::CACHE_KEY . ':stale');
        if (is_array($staleCache) && ! empty($staleCache['plans'])) {
            $staleCache['is_live'] = false;
            $staleCache['stale'] = true;
            return $staleCache;
        }

        // Authoritative fallback with live Xoftware X catalog schemas
        return [
            'plans' => $this->getAuthoritativeBaselinePlans(),
            'is_live' => false,
            'source' => $endpoint . ' (baseline cache)',
            'synced_at' => now()->toIso8601String(),
        ];
    }

    /**
     * Resolve the Central Control Plane base URL.
     */
    public function resolveCentralBaseUrl(): string
    {
        $trust = SatellitePairingTrust::current();
        if ($trust && ! empty($trust->central_issuer)) {
            return $trust->central_issuer;
        }

        $configIssuer = config('services.xoftware_x.identity_url')
            ?: config('services.xoftware_x.issuer');

        if (! empty($configIssuer)) {
            return $configIssuer;
        }

        return 'https://staging.xoftwarex.com';
    }

    /**
     * Transform raw Xoftware X PublicPlanResource records into Dentra Corporate presentation models.
     *
     * @param array<int, array<string, mixed>> $rawPlans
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
                    default => "Comprehensive dental operations plan powered by Xoftware X.",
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
                    ? rtrim($centralBaseUrl, '/') . $raw['call_to_action']['target_url']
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
        Cache::put(self::CACHE_KEY . ':stale', [
            'plans' => $plans,
            'is_live' => true,
            'source' => $centralBaseUrl,
            'synced_at' => now()->toIso8601String(),
        ], 86400 * 7); // 7 days stale retention

        return $plans;
    }

    /**
     * Authoritative baseline plan specifications matching Xoftware X SystemCatalogSeeder.
     *
     * @return array<int, array<string, mixed>>
     */
    private function getAuthoritativeBaselinePlans(): array
    {
        return [
            [
                'id' => 'clinic-starter',
                'uuid' => '0867ec8c-9dac-482b-b6d4-52fdce62bfe8',
                'name' => 'Clinic Starter',
                'tier' => 'starter',
                'badge' => 'Single Practice',
                'description' => 'For independent dental practices establishing automated appointment queues and digital clinical records.',
                'priceMonthly' => '₱1,499.00',
                'priceYearly' => '₱14,930.04',
                'rawPriceMonthly' => 1499.00,
                'rawPriceYearly' => 14930.04,
                'currency' => 'PHP',
                'billingPeriod' => 'per month',
                'features' => [
                    'Up to 5 authorized staff accounts',
                    'Up to 500 active patient records',
                    'Patient Charting & Electronic Records',
                    'Appointment Scheduling & Queueing',
                    'Automated SMS & email appointment reminders',
                ],
                'limits' => ['users' => 5, 'patients' => 500],
                'popular' => false,
                'ctaLabel' => 'Get Started with Starter',
                'billingCycles' => [
                    ['code' => 'monthly', 'name' => 'Monthly', 'formatted_price' => '₱1,499.00'],
                    ['code' => 'annual', 'name' => 'Annual (17% Off)', 'formatted_price' => '₱14,930.04'],
                ],
                'checkoutEligible' => true,
                'targetUrl' => null,
            ],
            [
                'id' => 'clinic-pro',
                'uuid' => 'bfccb2f6-7018-41fb-ac05-943c67e9873d',
                'name' => 'Clinic Professional',
                'tier' => 'professional',
                'badge' => 'Most Popular',
                'description' => 'For growing practices requiring full chairside EMR, vector anatomical odontograms, and billing workflows.',
                'priceMonthly' => '₱3,999.00',
                'priceYearly' => '₱39,830.04',
                'rawPriceMonthly' => 3999.00,
                'rawPriceYearly' => 39830.04,
                'currency' => 'PHP',
                'billingPeriod' => 'per month',
                'features' => [
                    'Up to 25 authorized staff accounts',
                    'Up to 5,000 active patient records',
                    'Full Chairside EMR & Medical Histories',
                    'Interactive Vector FDI Anatomical Odontogram',
                    'Clinic Billing & Multi-Tender Cashiering',
                    'Prescriptions & Treatment Contract Amortization',
                ],
                'limits' => ['users' => 25, 'patients' => 5000],
                'popular' => true,
                'ctaLabel' => 'Request Clinic Pro Demo',
                'billingCycles' => [
                    ['code' => 'monthly', 'name' => 'Monthly', 'formatted_price' => '₱3,999.00'],
                    ['code' => 'annual', 'name' => 'Annual (17% Off)', 'formatted_price' => '₱39,830.04'],
                ],
                'checkoutEligible' => true,
                'targetUrl' => null,
            ],
            [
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
            ],
        ];
    }
}
