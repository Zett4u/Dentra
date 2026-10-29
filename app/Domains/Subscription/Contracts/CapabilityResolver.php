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

    /**
     * Invalidate cached capabilities for a specific user.
     */
    public function invalidateUser(int $userId): void;

    /**
     * Invalidate cached capabilities for all users in a tenant.
     */
    public function invalidateTenant(int $tenantId): void;

    /**
     * Flush all capability caches.
     */
    public function clearCache(): void;
}
