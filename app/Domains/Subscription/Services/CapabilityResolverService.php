<?php

namespace App\Domains\Subscription\Services;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Models\User;

class CapabilityResolverService implements CapabilityResolver
{
    public function __construct(
        private readonly EntitlementResolver $entitlementResolver
    ) {}

    /**
     * Define which capabilities require operational write access.
     */
    protected const WRITE_CAPABILITIES = [
        'patients.create',
        'patients.edit',
        'appointments.create',
        'appointments.create_portal',
        'queue.manage',
        'visits.open',
        'visits.complete',
        'clinical_records.write',
        'billing.write',
        'billing.process_payment',
        'billing.void_invoice',
        'services.manage',
        'settings.manage',
        'users.manage',
        'branches.manage',
    ];

    /**
     * Baseline role permission mappings per approved Gate 0 Part 7.5 matrix.
     */
    protected const ROLE_PERMISSIONS = [
        'view_own_profile' => ['patient', 'staff', 'doctor', 'admin', 'org_owner'],
        'patients.view' => ['staff', 'doctor', 'admin', 'org_owner'],
        'patients.create' => ['staff', 'doctor', 'admin', 'org_owner'],
        'patients.edit' => ['staff', 'doctor', 'admin', 'org_owner'],
        'appointments.view_own' => ['patient'],
        'appointments.create_portal' => ['patient'],
        'appointments.create' => ['staff', 'doctor', 'admin'],
        'queue.view' => ['staff', 'doctor', 'admin'],
        'queue.manage' => ['staff', 'doctor', 'admin'],
        'visits.open' => ['doctor'],
        'visits.complete' => ['doctor'],
        'clinical_records.write' => ['doctor'],
        'clinical_records.read' => ['doctor', 'admin'],
        'clinical_records.read_limited' => ['staff'],
        'clinical_records.read_own' => ['patient'],
        'billing.write' => ['staff', 'doctor', 'admin'],
        'billing.view' => ['staff', 'doctor', 'admin', 'org_owner'],
        'billing.view_own' => ['patient'],
        'billing.process_payment' => ['staff', 'doctor', 'admin'],
        'billing.void_invoice' => ['staff', 'doctor', 'admin', 'org_owner'],
        'services.manage' => ['admin', 'org_owner'],
        'settings.manage' => ['admin', 'org_owner'],
        'reports.view' => ['staff', 'doctor', 'admin', 'org_owner'],
        'users.manage' => ['admin', 'org_owner'],
        'branches.manage' => ['org_owner'],
        'data.export' => ['admin', 'org_owner'],
    ];

    public function can(
        User $user,
        string $capability,
        ?TenantContext $tenantContext = null,
        ?BranchContext $branchContext = null,
        mixed $resource = null
    ): bool {
        // --- Factor 1: Identity ---
        if ($user->status !== 'active') {
            return false;
        }

        // --- Factor 2: Tenant Membership ---
        $tenantCtx = $tenantContext ?? TenantContext::current();
        if ($tenantCtx === null) {
            return false;
        }

        if ($tenantCtx->getStatus() === 'closed') {
            return false;
        }

        $userRole = $tenantCtx->getRole();
        if (empty($userRole)) {
            return false;
        }

        // --- Factor 3: Conditional Branch Context ---
        $branchCtx = $branchContext ?? BranchContext::current();
        if ($branchCtx !== null) {
            if ($branchCtx->getTenantId() !== $tenantCtx->getTenantId()) {
                return false; // Cross-tenant branch mismatch
            }

            if (! $branchCtx->isOrgAdminBypass() && $branchCtx->getStatus() !== 'active') {
                return false;
            }
        }

        // --- Factor 4: Role / Permission ---
        $allowedRoles = self::ROLE_PERMISSIONS[$capability] ?? [];
        if (! in_array($userRole, $allowedRoles, true)) {
            return false;
        }

        // --- Factor 5: Resource Authorization ---
        if ($resource !== null) {
            if (! $this->authorizeResource($user, $capability, $resource, $tenantCtx)) {
                return false;
            }
        }

        // --- Factor 6 & 7: Entitlement & Subscription State ---
        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantCtx->getTenantId());
        $subState = $effectiveAccess->getSubscriptionState();

        // Expired or cancelled: Block write operations
        if (in_array($capability, self::WRITE_CAPABILITIES, true)) {
            if (! $subState->allowsOperationalWrites()) {
                return false;
            }
        }

        // Data export is explicitly permitted for admins/owners even when expired
        if ($capability === 'data.export') {
            return $subState->allowsDataExport();
        }

        return true;
    }

    public function resolveCapabilities(
        User $user,
        ?TenantContext $tenantContext = null,
        ?BranchContext $branchContext = null
    ): array {
        $capabilities = [];
        foreach (array_keys(self::ROLE_PERMISSIONS) as $capability) {
            $capabilities[$capability] = $this->can($user, $capability, $tenantContext, $branchContext);
        }

        return $capabilities;
    }

    protected function authorizeResource(User $user, string $capability, mixed $resource, TenantContext $tenantCtx): bool
    {
        // Enforce tenant boundary on resource
        if (is_object($resource) && isset($resource->tenant_id)) {
            if ((int) $resource->tenant_id !== $tenantCtx->getTenantId()) {
                return false;
            }
        }

        // Check ownership for patient-scoped resources
        if (in_array($capability, ['clinical_records.read_own', 'appointments.view_own', 'billing.view_own'], true)) {
            if (is_object($resource) && isset($resource->user_id)) {
                return (int) $resource->user_id === (int) $user->id;
            }
        }

        return true;
    }
}
