<?php

namespace App\Policies;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Models\User;

abstract class BasePolicy
{
    /**
     * Fail-closed base verification of caller's authentication and active tenant context.
     */
    protected function verifyContext(User $user, ?TenantContext $tenantContext = null): ?TenantContext
    {
        // Tier 1: Authentication
        if ($user->status !== 'active') {
            return null; // Deny
        }

        // Tier 2: Tenant Context
        $ctx = $tenantContext ?? TenantContext::current();
        if ($ctx === null) {
            return null; // Deny
        }

        if ($ctx->getStatus() === 'closed') {
            return null; // Deny
        }

        // Ensure user belongs to the active tenant
        $membership = $user->getActiveTenantMembership($ctx->getTenantId());
        if ($membership === null) {
            return null; // Deny
        }

        return $ctx;
    }

    /**
     * Verify branch context isolation for branch-scoped resources.
     */
    protected function verifyBranchContext(User $user, int $resourceBranchId, ?BranchContext $branchContext = null): bool
    {
        $branchCtx = $branchContext ?? BranchContext::current();
        if ($branchCtx === null) {
            return false; // Deny
        }

        if ($branchCtx->isOrgAdminBypass()) {
            return true; // Org Admin bypass within tenant
        }

        return $branchCtx->getBranchId() === $resourceBranchId;
    }
}
