<?php

namespace App\Domains\Billing\Actions;

use App\Context\TenantContext;
use App\Models\ClinicPackage;

class ArchiveClinicPackageAction
{
    /**
     * Archive a clinic package. Active patient enrollments are preserved, but no new enrollments can use it.
     */
    public function execute(ClinicPackage $package): ClinicPackage
    {
        $tenantId = (int) TenantContext::require()->getTenantId();

        if ((int)$package->tenant_id !== (int)$tenantId) {
            throw new \RuntimeException('Tenant authorization mismatch.');
        }

        $package->status = 'ARCHIVED';
        $package->save();

        return $package;
    }
}

