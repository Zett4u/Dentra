<?php

namespace App\Domains\Subscription\Contracts;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Models\User;

interface CapabilityResolver
{
    /**
     * Evaluate the 7-factor capability equation:
     * Identity + Tenant Membership + [Conditional Branch Context] + Role/Permission + Resource Authorization + Entitlement + Subscription State
     */
    public function can(
        User $user,
        string $capability,
        ?TenantContext $tenantContext = null,
        ?BranchContext $branchContext = null,
        mixed $resource = null
    ): bool;

    /**
     * Resolve all permitted capabilities for the active context.
     *
     * @return array<string, bool>
     */
    public function resolveCapabilities(
        User $user,
        ?TenantContext $tenantContext = null,
        ?BranchContext $branchContext = null
    ): array;
}
