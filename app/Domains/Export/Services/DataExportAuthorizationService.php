<?php

namespace App\Domains\Export\Services;

use App\Domains\Export\Contracts\DataExportAuthorization;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Models\DataExport;
use App\Models\Tenant;
use App\Models\User;

class DataExportAuthorizationService implements DataExportAuthorization
{
    public function __construct(
        private readonly EntitlementResolver $entitlementResolver
    ) {}

    public function canRequestExport(User $user, int $tenantId): bool
    {
        // 1. User must be active
        if ($user->status !== 'active') {
            return false;
        }

        // 2. Tenant must exist and not be closed
        $tenant = Tenant::find($tenantId);
        if (! $tenant || $tenant->isClosed()) {
            return false;
        }

        // 3. User must have verified active membership in THIS clinic tenant
        // INVARIANT: Xoftware X Organization != Clinic Tenant != Clinic Tenant org_owner
        $membership = $user->getActiveTenantMembership($tenantId);
        if (! $membership) {
            return false;
        }

        // 4. Must hold an authorized clinic role: org_owner or admin
        if (! in_array($membership->role, ['org_owner', 'admin'], true)) {
            return false;
        }

        // 5. Subscription check: Expired tenants CAN still export (zero data hostage policy)
        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        if (! $effectiveAccess->canExport()) {
            return false;
        }

        return true;
    }

    public function canDownloadExport(User $user, DataExport $export): bool
    {
        if ($user->status !== 'active') {
            return false;
        }

        // Export must belong to an active/valid tenant
        $tenantId = (int) $export->tenant_id;
        $membership = $user->getActiveTenantMembership($tenantId);
        if (! $membership) {
            return false;
        }

        // Role check
        if (! in_array($membership->role, ['org_owner', 'admin'], true)) {
            return false;
        }

        // Status check
        if (! $export->isCompleted() || $export->isExpired()) {
            return false;
        }

        return true;
    }
}
