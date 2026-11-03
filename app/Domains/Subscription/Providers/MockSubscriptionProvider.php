<?php

declare(strict_types=1);

namespace App\Domains\Subscription\Providers;

use App\Domains\Subscription\Contracts\EffectiveAccess;
use App\Models\Tenant;

class MockSubscriptionProvider extends DatabaseEntitlementResolver
{
    /**
     * @var array<int, EffectiveAccess>
     */
    private static array $mockOverrides = [];

    public function resolveForTenant(int $tenantId): EffectiveAccess
    {
        if (isset(self::$mockOverrides[$tenantId])) {
            return self::$mockOverrides[$tenantId];
        }

        return parent::resolveForTenant($tenantId);
    }

    public function resolveState(Tenant $tenant): EffectiveAccess
    {
        return $this->resolveForTenant((int) $tenant->id);
    }

    public static function setMockOverride(int $tenantId, EffectiveAccess $access): void
    {
        self::$mockOverrides[$tenantId] = $access;
    }

    public static function clearOverrides(): void
    {
        self::$mockOverrides = [];
    }
}
