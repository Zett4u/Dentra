<?php

namespace App\Domains\Subscription\Contracts;

use App\Models\Tenant;

interface EntitlementResolver
{
    /**
     * Resolve the effective access and entitlement set for a given tenant ID.
     */
    public function resolveForTenant(int $tenantId): EffectiveAccess;

    /**
     * Resolve the active subscription state for a given Tenant model.
     */
    public function resolveState(Tenant $tenant): EffectiveAccess;
}
