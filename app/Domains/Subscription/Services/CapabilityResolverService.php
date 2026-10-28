<?php

namespace App\Domains\Subscription\Services;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\Patient;
use App\Models\PatientPortalDelegation;
use App\Models\User;
use Illuminate\Support\Facades\Cache;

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
        'patients.archive',
        'patients.restore',
        'patients.link_user',
        'patients.unlink_user',
        'households.manage',
        'portal_delegations.grant',
        'portal_delegations.revoke',
        'appointments.create',
        'appointments.create_portal',
        'queue.manage',
        'visits.open',
        'visits.complete',
        'clinical_records.write',
        'clinical_notes.write',
        'odontogram.write',
        'xrays.upload',
        'treatment_plans.create',
        'treatment_plans.approve',
        'billing.write',
        'billing.process_payment',
        'billing.void_invoice',
        'services.manage',
        'settings.manage',
        'users.manage',
        'branches.manage',
        'reminders.manage',
    ];

    /**
     * Clinical capabilities strictly reserved for verified dentists in the treating practice.
     */
    protected const CLINICAL_CAPABILITIES = [
        'clinical_records.read',
        'clinical_records.write',
        'clinical_notes.read',
        'clinical_notes.write',
        'odontogram.read',
        'odontogram.write',
        'xrays.view',
        'xrays.upload',
        'treatment_plans.create',
        'treatment_plans.approve',
        'visits.open',
        'visits.complete',
    ];

    /**
     * Baseline role permission mappings per approved Gate 0 / Gate 2 / S1-03 matrix.
     */
    protected const ROLE_PERMISSIONS = [
        'view_own_profile' => ['patient', 'staff', 'doctor', 'admin', 'org_owner'],
        'patients.view' => ['staff', 'doctor', 'admin', 'org_owner', 'patient'],
        'patients.list' => ['staff', 'doctor', 'admin', 'org_owner'],
        'patients.create' => ['staff', 'doctor', 'admin', 'org_owner'],
        'patients.edit' => ['staff', 'doctor', 'admin', 'org_owner', 'patient'],
        'patients.archive' => ['admin', 'org_owner'],
        'patients.restore' => ['admin', 'org_owner'],
        'patients.link_user' => ['admin', 'org_owner'],
        'patients.unlink_user' => ['admin', 'org_owner'],
        'households.view' => ['staff', 'doctor', 'admin', 'org_owner', 'patient'],
        'households.manage' => ['staff', 'admin', 'org_owner'],
        'portal_delegations.grant' => ['admin', 'org_owner'],
        'portal_delegations.revoke' => ['admin', 'org_owner'],
        'appointments.view_own' => ['patient'],
        'appointments.create_portal' => ['patient'],
        'appointments.create' => ['staff', 'doctor', 'admin'],
        'queue.view' => ['staff', 'doctor', 'admin'],
        'queue.manage' => ['staff', 'doctor', 'admin'],
        'visits.open' => ['doctor'],
        'visits.complete' => ['doctor'],
        'clinical_records.write' => ['doctor'],
        'clinical_records.read' => ['doctor'],
        'clinical_records.read_limited' => ['staff'],
        'clinical_records.read_own' => ['patient'],
        'clinical_notes.read' => ['doctor'],
        'clinical_notes.write' => ['doctor'],
        'odontogram.read' => ['doctor'],
        'odontogram.write' => ['doctor'],
        'xrays.view' => ['doctor'],
        'xrays.upload' => ['doctor'],
        'treatment_plans.create' => ['doctor'],
        'treatment_plans.approve' => ['doctor'],
        'billing.write' => ['staff', 'admin', 'org_owner'],
        'billing.view' => ['staff', 'doctor', 'admin', 'org_owner'],
        'billing.view_own' => ['patient'],
        'billing.process_payment' => ['staff', 'admin', 'org_owner'],
        'billing.void_invoice' => ['admin', 'org_owner'],
        'services.manage' => ['admin', 'org_owner'],
        'settings.manage' => ['admin', 'org_owner'],
        'reports.view' => ['staff', 'doctor', 'admin', 'org_owner'],
        'users.manage' => ['admin', 'org_owner'],
        'branches.manage' => ['org_owner'],
        'data.export' => ['admin', 'org_owner'],
        'reminders.manage' => ['staff', 'admin', 'org_owner'],
        'reminders.sms' => ['staff', 'admin', 'org_owner'],
        'reminders.email' => ['staff', 'admin', 'org_owner'],
        'reminders.messenger' => ['staff', 'admin', 'org_owner'],
        'notifications.view' => ['patient', 'staff', 'doctor', 'admin', 'org_owner'],
    ];

    public function can(
        User $user,
        string $capability,
        ?TenantContext $tenantContext = null,
        ?BranchContext $branchContext = null,
        mixed $resource = null
    ): bool {
        // --- Factor 1: Identity & Operator Check ---
        if ($user->status !== 'active') {
            return false;
        }

        // Platform administrator (system) is strictly segregated to operator plane.
        // Zero access to clinical records, notes, odontograms, x-rays, or patient profiles.
        if ($user->role === 'system') {
            if (
                str_starts_with($capability, 'clinical_') ||
                str_starts_with($capability, 'clinical_notes.') ||
                str_starts_with($capability, 'odontogram.') ||
                str_starts_with($capability, 'xrays.') ||
                str_starts_with($capability, 'treatment_plans.') ||
                str_starts_with($capability, 'visits.') ||
                str_starts_with($capability, 'patients.') ||
                str_starts_with($capability, 'patient_portal.') ||
                str_starts_with($capability, 'appointments.') ||
                str_starts_with($capability, 'households.')
            ) {
                return false;
            }
        }

        // --- Factor 2: Tenant Membership ---
        $tenantCtx = $tenantContext ?? TenantContext::current();
        if ($tenantCtx === null) {
            return false;
        }

        if ($tenantCtx->getStatus() === 'closed') {
            return false;
        }

        if ($tenantCtx->getStatus() === 'suspended' && $capability !== 'data.export') {
            return false;
        }

        // Verify active tenant membership directly from local database if memberships exist for this user
        if ($user->tenantMemberships()->exists()) {
            $membership = $user->getActiveTenantMembership($tenantCtx->getTenantId());
            if ($membership === null) {
                return false;
            }
            $userRole = $membership->role;
        } else {
            $userRole = $tenantCtx->getRole();
        }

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

            // Doctor and Staff must hold active branch membership in this branch if branch memberships are tracked for this tenant
            if (in_array($userRole, ['doctor', 'staff'], true) && ! $branchCtx->isOrgAdminBypass()) {
                if (BranchMembership::withoutGlobalScopes()->where('tenant_id', $tenantCtx->getTenantId())->exists()) {
                    $branchMembership = $user->getActiveBranchMembership($tenantCtx->getTenantId(), $branchCtx->getBranchId());
                    if ($branchMembership === null) {
                        return false;
                    }
                }
            }
        }

        // Special Path: patient_portal.delegated_view (Section 6.1.1 - Formalized Capability Path)
        if ($capability === 'patient_portal.delegated_view') {
            return $this->resolveDelegatedView($user, $tenantCtx, $resource);
        }

        // --- Factor 4: Role / Permission ---
        $allowedRoles = self::ROLE_PERMISSIONS[$capability] ?? [];
        if (! in_array($userRole, $allowedRoles, true)) {
            return false;
        }

        // Clinical capabilities require a verified, active DentistProfile in this tenant
        if (in_array($capability, self::CLINICAL_CAPABILITIES, true)) {
            if (! $user->isVerifiedDentist($tenantCtx->getTenantId())) {
                return false;
            }
        }

        // --- Factor 5: Resource Authorization ---
        if ($resource !== null) {
            if (! $this->authorizeResource($user, $capability, $resource, $tenantCtx, $branchCtx)) {
                return false;
            }
        }

        // --- Factor 6 & 7: Entitlement & Subscription State ---
        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantCtx->getTenantId());
        $subState = $effectiveAccess->getSubscriptionState();

        // Section 14, Item 16: patients.list in EXPIRED subscription state is BLOCKED
        if ($capability === 'patients.list' && ($subState === SubscriptionState::EXPIRED || $subState === SubscriptionState::CANCELLED)) {
            return false;
        }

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

    public function invalidateUser(int $userId): void
    {
        Cache::increment("cap_u_ver:{$userId}");
    }

    public function invalidateTenant(int $tenantId): void
    {
        Cache::increment("cap_t_ver:{$tenantId}");
    }

    public function clearCache(): void
    {
        Cache::flush();
    }

    public function resolveCapabilities(
        User $user,
        ?TenantContext $tenantContext = null,
        ?BranchContext $branchContext = null
    ): array {
        $tenantCtx = $tenantContext ?? TenantContext::current();
        if ($tenantCtx === null) {
            return [];
        }

        $branchCtx = $branchContext ?? BranchContext::current();
        $branchId = $branchCtx?->getBranchId() ?? 0;
        $tenantId = $tenantCtx->getTenantId();
        $userId = (int) $user->id;

        $tVer = (int) Cache::get("cap_t_ver:{$tenantId}", 1);
        $uVer = (int) Cache::get("cap_u_ver:{$userId}", 1);
        $cacheKey = "user_caps:t{$tenantId}_u{$userId}_b{$branchId}:tv{$tVer}_uv{$uVer}";

        return Cache::remember($cacheKey, 300, function () use ($user, $tenantCtx, $branchCtx) {
            $capabilities = [];
            foreach (array_keys(self::ROLE_PERMISSIONS) as $capability) {
                $capabilities[$capability] = $this->can($user, $capability, $tenantCtx, $branchCtx);
            }

            return $capabilities;
        });
    }

    protected function authorizeResource(
        User $user,
        string $capability,
        mixed $resource,
        TenantContext $tenantCtx,
        ?BranchContext $branchCtx = null
    ): bool {
        // Enforce tenant boundary on resource
        if (is_object($resource) && isset($resource->tenant_id)) {
            if ((int) $resource->tenant_id !== $tenantCtx->getTenantId()) {
                return false;
            }
        }

        // Check ownership for patient-scoped resources
        if (in_array($capability, ['clinical_records.read_own', 'appointments.view_own', 'billing.view_own'], true)) {
            if (is_object($resource)) {
                return isset($resource->user_id) && (int) $resource->user_id === (int) $user->id;
            }

            return false;
        }

        // Section 6.1: Patient self-access (patients.view and patients.edit for own record)
        if (in_array($capability, ['patients.view', 'patients.edit'], true)) {
            if ($tenantCtx->getRole() === 'patient') {
                if (is_object($resource) && isset($resource->user_id)) {
                    return (int) $resource->user_id === (int) $user->id;
                }

                return false;
            }
        }

        // Branch-scoped patient record check for doctor/staff
        if ($resource instanceof Patient && $branchCtx !== null && ! $branchCtx->isOrgAdminBypass()) {
            if (in_array($tenantCtx->getRole(), ['doctor', 'staff'], true)) {
                if ($resource->branchAssignments()->withoutGlobalScopes()->exists()) {
                    $hasBranch = $resource->branchAssignments()
                        ->withoutGlobalScopes()
                        ->where('branch_id', $branchCtx->getBranchId())
                        ->exists();
                    if (! $hasBranch) {
                        return false;
                    }
                }
            }
        }

        return true;
    }

    /**
     * Resolve guardian delegated view capability (Section 6.1.1).
     *
     * Queries patient_portal_delegations for an active, unexpired delegation granting
     * guardian access to the dependent patient within the resolved tenant.
     */
    protected function resolveDelegatedView(User $user, TenantContext $tenantCtx, mixed $resource): bool
    {
        if ($resource === null) {
            return false;
        }

        $dependentPatientId = is_object($resource) && isset($resource->id)
            ? (int) $resource->id
            : (int) $resource;

        if ($dependentPatientId <= 0) {
            return false;
        }

        return PatientPortalDelegation::withoutGlobalScopes()
            ->where('guardian_user_id', $user->id)
            ->where('dependent_patient_id', $dependentPatientId)
            ->where('tenant_id', $tenantCtx->getTenantId())
            ->where('status', 'active')
            ->whereNull('revoked_at')
            ->where(function ($query) {
                $query->whereNull('expires_at')
                    ->orWhere('expires_at', '>', now());
            })
            ->exists();
    }
}
