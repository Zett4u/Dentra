<?php

namespace App\Policies;

use App\Models\Branch;
use App\Models\User;

class BranchPolicy extends BasePolicy
{
    public function view(User $user, Branch $branch): bool
    {
        $ctx = $this->verifyContext($user);
        if ($ctx === null) {
            return false;
        }

        // Branch must belong to caller's tenant
        if ($ctx->getTenantId() !== (int) $branch->tenant_id) {
            return false;
        }

        // Org admins can view any branch within their tenant
        if ($ctx->isAdmin()) {
            return true;
        }

        // Staff/Doctor must have active membership in this branch
        return $user->getActiveBranchMembership($ctx->getTenantId(), (int) $branch->id) !== null;
    }

    public function manage(User $user, Branch $branch): bool
    {
        $ctx = $this->verifyContext($user);
        if ($ctx === null) {
            return false;
        }

        if ($ctx->getTenantId() !== (int) $branch->tenant_id) {
            return false;
        }

        // Only org_owner can manage branches per approved matrix
        return $ctx->isOrgOwner();
    }
}
