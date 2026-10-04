<?php

namespace App\Policies;

use App\Models\Tenant;
use App\Models\User;

class TenantPolicy extends BasePolicy
{
    public function view(User $user, Tenant $tenant): bool
    {
        $ctx = $this->verifyContext($user);
        if ($ctx === null) {
            return false;
        }

        // Tier 5: Resource tenant match
        return $ctx->getTenantId() === (int) $tenant->id;
    }

    public function update(User $user, Tenant $tenant): bool
    {
        $ctx = $this->verifyContext($user);
        if ($ctx === null) {
            return false;
        }

        if ($ctx->getTenantId() !== (int) $tenant->id) {
            return false;
        }

        // Tier 4: Only org_owner and admin can manage tenant settings
        return in_array($ctx->getRole(), ['org_owner', 'admin'], true);
    }
}
