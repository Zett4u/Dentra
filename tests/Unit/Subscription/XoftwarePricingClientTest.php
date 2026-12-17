<?php

declare(strict_types=1);

namespace Tests\Unit\Subscription;

use App\Domains\Subscription\Services\XoftwarePricingClient;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class XoftwarePricingClientTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        Cache::forget(XoftwarePricingClient::CACHE_KEY);
        Cache::forget(XoftwarePricingClient::CACHE_KEY.':stale');
    }

    public function test_fetches_and_transforms_published_plans_from_xoftware_x(): void
    {
        Http::fake([
            '*/api/v1/plans?system=clinic' => Http::response([
                'data' => [
                    [
                        'id' => 1,
                        'uuid' => 'plan-uuid-starter',
                        'code' => 'clinic-starter',
                        'name' => 'Clinic Starter',
                        'tier' => 'starter',
                        'description' => 'For independent dental practices.',
                        'formatted_price' => '₱1,499.00',
                        'formatted_annual_price' => '₱14,930.04',
                        'price_monthly' => 1499,
                        'price_yearly' => 14930.04,
                        'currency' => 'PHP',
                        'is_popular' => false,
                        'features' => ['Patient records', 'Basic appointments'],
                        'limits' => ['users' => 5, 'patients' => 500],
                        'billing_cycles' => [
                            ['code' => 'monthly', 'formatted_price' => '₱1,499.00'],
                            ['code' => 'annual', 'formatted_price' => '₱14,930.04'],
                        ],
                    ],
                    [
                        'id' => 2,
                        'uuid' => 'plan-uuid-pro',
                        'code' => 'clinic-pro',
                        'name' => 'Clinic Professional',
                        'tier' => 'professional',
                        'description' => 'For growing multi-chair clinics.',
                        'formatted_price' => '₱3,999.00',
                        'formatted_annual_price' => '₱39,830.04',
                        'price_monthly' => 3999,
                        'price_yearly' => 39830.04,
                        'currency' => 'PHP',
                        'is_popular' => true,
                        'features' => ['Full EMR', 'Billing & Claims'],
                        'limits' => ['users' => 25, 'patients' => 5000],
                    ],
                ],
            ], 200),
        ]);

        $client = new XoftwarePricingClient;
        $result = $client->getPublishedPlans(bypassCache: true);

        $this->assertTrue($result['is_live']);
        $this->assertCount(3, $result['plans']); // Starter, Pro, + Custom Enterprise

        $starter = collect($result['plans'])->firstWhere('id', 'clinic-starter');
        $this->assertNotNull($starter);
        $this->assertSame('Clinic Starter', $starter['name']);
        $this->assertSame('₱1,499.00', $starter['priceMonthly']);
        $this->assertSame('₱14,930.04', $starter['priceYearly']);
        $this->assertFalse($starter['popular']);

        $pro = collect($result['plans'])->firstWhere('id', 'clinic-pro');
        $this->assertNotNull($pro);
        $this->assertSame('Clinic Professional', $pro['name']);
        $this->assertSame('₱3,999.00', $pro['priceMonthly']);
        $this->assertSame('₱39,830.04', $pro['priceYearly']);
        $this->assertTrue($pro['popular']);

        $enterprise = collect($result['plans'])->firstWhere('id', 'clinic-enterprise');
        $this->assertNotNull($enterprise);
        $this->assertSame('Custom Enterprise', $enterprise['name']);
        $this->assertSame('Custom', $enterprise['priceMonthly']);
    }

    public function test_caches_plans_to_prevent_duplicate_requests(): void
    {
        Http::fake([
            '*/api/v1/plans?system=clinic' => Http::response([
                'data' => [
                    [
                        'id' => 1,
                        'code' => 'clinic-starter',
                        'name' => 'Clinic Starter',
                        'formatted_price' => '₱1,499.00',
                    ],
                ],
            ], 200),
        ]);

        $client = new XoftwarePricingClient;
        $first = $client->getPublishedPlans();
        $this->assertTrue($first['is_live']);

        // Second call should come from cache
        $second = $client->getPublishedPlans();
        $this->assertSame($first['synced_at'], $second['synced_at']);

        Http::assertSentCount(1);
    }

    public function test_gracefully_falls_back_when_central_is_unreachable(): void
    {
        Http::fake([
            '*/api/v1/plans?system=clinic' => Http::response('Gateway Timeout', 504),
        ]);

        $client = new XoftwarePricingClient;
        $result = $client->getPublishedPlans(bypassCache: true);

        $this->assertFalse($result['is_live']);
        $this->assertTrue($result['unavailable'] ?? false);
        $this->assertSame([], $result['plans']);
    }

    public function test_rejects_unconfigured_or_non_https_urls_in_production_and_never_falls_back_to_staging(): void
    {
        config([
            'services.xoftware_x.issuer' => null,
            'services.xoftware_x.identity_url' => null,
            'services.xoftware_x.billing_url' => null,
        ]);

        $client = new XoftwarePricingClient;
        $this->assertSame('', $client->resolveCentralBaseUrl());

        app()->detectEnvironment(fn () => 'production');
        config([
            'services.xoftware_x.billing_url' => 'http://xoftwarex.com',
            'services.xoftware_x.identity_url' => 'http://xoftwarex.com',
        ]);
        $this->assertSame('', $client->resolveCentralBaseUrl());

        config([
            'services.xoftware_x.billing_url' => 'https://xoftwarex.com',
        ]);
        $this->assertSame('https://xoftwarex.com', $client->resolveCentralBaseUrl());
    }
}
