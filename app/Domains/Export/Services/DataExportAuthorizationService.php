<?php

namespace App\Domains\Export\Services;

use App\Domains\Export\Contracts\DataExportAuthorization;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Models\Branch;
use App\Models\DataExport;
use App\Models\Tenant;
use App\Models\User;

class DataExportAuthorizationService implements DataExportAuthorization
{
    public function __construct(
        private readonly EntitlementResolver $entitlementResolver
    ) {}

    public function canRequestExport(User $user, int $tenantId, string $scope = 'business', ?int $branchId = null): bool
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
        $membership = $user->getActiveTenantMembership($tenantId);
        if (! $membership) {
            return false;
        }

        // 4. Must hold an authorized clinic role: org_owner or admin
        $isTenantAdmin = in_array($membership->role, ['org_owner', 'admin'], true);

        // Branch-scoped export check
        if ($scope === 'branch') {
            if (! $branchId) {
                return false;
            }
            $branchExists = Branch::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('id', $branchId)
                ->exists();
            if (! $branchExists) {
                return false;
            }

            // Tenant owners and tenant admins can export any branch
            if ($isTenantAdmin) {
                // Allowed
            } else {
                // Branch admins can export their assigned branch
                $branchMembership = $user->getActiveBranchMembership($tenantId, $branchId);
                if (! $branchMembership || ! in_array($branchMembership->role, ['branch_admin', 'admin'], true)) {
                    return false;
                }
            }
        } else {
            // Complete business export is strictly restricted to org_owner or tenant admin
            if (! $isTenantAdmin) {
                return false;
            }
        }

        // 5. Subscription check: Expired Pro/Enterprise tenants can export (zero data hostage policy); Starter excludes export
        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        if (! $effectiveAccess->canExport() || ! $effectiveAccess->hasFeature('data_export')) {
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

        $isTenantAdmin = in_array($membership->role, ['org_owner', 'admin'], true);

        // Branch-scoped export download
        if ($export->scope === 'branch' && $export->branch_id) {
            if ($isTenantAdmin) {
                return true;
            }
            $branchMembership = $user->getActiveBranchMembership($tenantId, (int) $export->branch_id);
            if ($branchMembership && in_array($branchMembership->role, ['branch_admin', 'admin'], true)) {
                return true;
            }
            return false;
        }

        // Complete business export
        if (! $isTenantAdmin) {
            return false;
        }

        return true;
    }
}
