<?php

namespace App\Policies;

use App\Models\DataExport;
use App\Models\User;

class DataExportPolicy extends BasePolicy
{
    public function view(User $user, DataExport $export): bool
    {
        $ctx = $this->verifyContext($user);
        if ($ctx === null) {
            return false;
        }

        if ($ctx->getTenantId() !== (int) $export->tenant_id) {
            return false;
        }

        return in_array($ctx->getRole(), ['org_owner', 'admin'], true);
    }

    public function download(User $user, DataExport $export): bool
    {
        $ctx = $this->verifyContext($user);
        if ($ctx === null) {
            return false;
        }

        if ($ctx->getTenantId() !== (int) $export->tenant_id) {
            return false;
        }

        if (! in_array($ctx->getRole(), ['org_owner', 'admin'], true)) {
            return false;
        }

        return $export->isCompleted() && ! $export->isExpired();
    }
}
