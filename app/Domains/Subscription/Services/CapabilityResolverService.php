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
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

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
        'appointments.reschedule',
        'appointments.manage_status',
        'appointments.cancel',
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
        'appointments.view' => ['staff', 'doctor', 'admin', 'org_owner'],
        'appointments.view_own' => ['patient'],
        'appointments.create_portal' => ['patient'],
        'appointments.create' => ['staff', 'doctor', 'admin', 'org_owner'],
        // S1-07.1C development default mirrors create; clinic policy for who may reschedule is PENDING.
        'appointments.reschedule' => ['staff', 'doctor', 'admin', 'org_owner'],
        'appointments.manage_status' => ['staff', 'doctor', 'admin', 'org_owner'],
        'appointments.cancel' => ['staff', 'doctor', 'admin', 'org_owner'],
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

        if ($user->exists && ! User::withoutGlobalScopes()->whereKey($user->id)->where('status', 'active')->whereNull('deleted_at')->exists()) {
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

        $dbTenantStatus = Tenant::withoutGlobalScopes()->whereKey($tenantCtx->getTenantId())->value('status');

        if ($tenantCtx->getStatus() === 'closed' || $dbTenantStatus === 'closed') {
            return false;
        }

        if (($tenantCtx->getStatus() === 'suspended' || $dbTenantStatus === 'suspended') && $capability !== 'data.export') {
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

        // Patient portal identity (L5) is strictly segregated from staff/doctor/admin standing (L2)
        if ($user->role === 'patient' && $userRole !== 'patient') {
            return false;
        }

        // --- Factor 3: Conditional Branch Context ---
        $branchCtx = $branchContext ?? BranchContext::current();
        $tenantTracksBranches = BranchMembership::withoutGlobalScopes()->where('tenant_id', $tenantCtx->getTenantId())->exists();

        if ($branchCtx !== null) {
            if ($branchCtx->getTenantId() !== $tenantCtx->getTenantId()) {
                return false; // Cross-tenant branch mismatch
            }

            // Organization admin branch bypass can never grant or bypass branch checks for clinical capabilities
            if (in_array($capability, self::CLINICAL_CAPABILITIES, true) && $branchCtx->isOrgAdminBypass()) {
                return false;
            }

            $dbBranchStatus = Branch::withoutGlobalScopes()
                ->where('tenant_id', $tenantCtx->getTenantId())
                ->whereKey($branchCtx->getBranchId())
                ->value('status');

            if (! $branchCtx->isOrgAdminBypass() && ($branchCtx->getStatus() !== 'active' || ($dbBranchStatus !== null && $dbBranchStatus !== 'active'))) {
                return false;
            }

            // Doctor and Staff must hold active branch membership in this branch if branch memberships are tracked for this tenant
            if (in_array($userRole, ['doctor', 'staff'], true) && ! $branchCtx->isOrgAdminBypass()) {
                if ($tenantTracksBranches) {
                    $branchMembership = $user->getActiveBranchMembership($tenantCtx->getTenantId(), $branchCtx->getBranchId());
                    if ($branchMembership === null) {
                        return false;
                    }
                }
            }
        } elseif (in_array($userRole, ['doctor', 'staff'], true) && $tenantTracksBranches) {
            // Unassigned staff/doctors with zero active branch memberships in a branch-tracked tenant fail closed
            $hasAnyActiveBranch = $user->branchMemberships()
                ->where('tenant_id', $tenantCtx->getTenantId())
                ->where('status', 'active')
                ->exists();
            if (! $hasAnyActiveBranch) {
                return false;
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
            if (! $this->authorizeResource($user, $capability, $resource, $tenantCtx, $branchCtx, $userRole)) {
                return false;
            }
        }

        // --- Factor 6 & 7: Entitlement & Subscription State ---
        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantCtx->getTenantId());
        $subState = $effectiveAccess->getSubscriptionState();

        // Section 14, Item 16: patients.list in EXPIRED, SUSPENDED, or CANCELLED subscription state is BLOCKED
        if ($capability === 'patients.list' && ($subState === SubscriptionState::EXPIRED || $subState === SubscriptionState::CANCELLED || $subState === SubscriptionState::SUSPENDED)) {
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
        $this->incrementVersionKey("cap_u_ver:{$userId}");
    }

    public function invalidateTenant(int $tenantId): void
    {
        $this->incrementVersionKey("cap_t_ver:{$tenantId}");
    }

    public function clearCache(): void
    {
        try {
            Cache::flush();
        } catch (\Throwable) {
            // Ignore flush errors during cache backend outage
        }
    }

    protected function incrementVersionKey(string $key): void
    {
        $this->incrementVersionKeyNow($key);

        try {
            if (DB::transactionLevel() > 0) {
                DB::afterCommit(function () use ($key): void {
                    $this->incrementVersionKeyNow($key);
                });
            }
        } catch (\Throwable) {
            // Ignore transaction hook registration failures when DB is unavailable
        }
    }

    protected function incrementVersionKeyNow(string $key): void
    {
        try {
            if (! Cache::add($key, 2, 86400 * 30)) {
                $newVal = Cache::increment($key);
                if ($newVal === false || ! is_numeric($newVal)) {
                    $current = (int) Cache::get($key, 1);
                    Cache::put($key, $current + 1, 86400 * 30);
                }
            }
        } catch (\Throwable) {
            // Cache outage is handled fail-closed on capability resolution
        }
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

        try {
            $tVer = (int) Cache::get("cap_t_ver:{$tenantId}", 1);
            $uVer = (int) Cache::get("cap_u_ver:{$userId}", 1);
            $cacheKey = "user_caps:t{$tenantId}_u{$userId}_b{$branchId}:tv{$tVer}_uv{$uVer}";
            $standingHash = $this->computeStandingFingerprint($user, $tenantCtx, $branchCtx);
            $cacheKey = "user_caps:t{$tenantId}_u{$userId}_b{$branchId}:tv{$tVer}_uv{$uVer}_sf{$standingHash}";

            $capabilities = Cache::remember($cacheKey, 300, function () use ($user, $tenantCtx, $branchCtx) {
                $resolved = [];
                foreach (array_keys(self::ROLE_PERMISSIONS) as $capability) {
                    $resolved[$capability] = $this->can($user, $capability, $tenantCtx, $branchCtx);
                }

                return $resolved;
            });

            // Fail-closed defense-in-depth for high-risk clinical capabilities:
            // Verify live dentist standing so expired credentials or cross-worker revocations cannot retain clinical access
            $isLiveVerifiedDentist = null;
            foreach (self::CLINICAL_CAPABILITIES as $clinicalCap) {
                if (! empty($capabilities[$clinicalCap])) {
                    $isLiveVerifiedDentist ??= $user->isVerifiedDentist($tenantId);
                    if (! $isLiveVerifiedDentist) {
                        $capabilities[$clinicalCap] = false;
                    }
                }
            }

            return $capabilities;
        } catch (\Throwable) {
            // Fail-closed on cache outage: deny all high-risk clinical and operational write capabilities
            $capabilities = [];
            foreach (array_keys(self::ROLE_PERMISSIONS) as $capability) {
                if (
                    in_array($capability, self::CLINICAL_CAPABILITIES, true) ||
                    in_array($capability, self::WRITE_CAPABILITIES, true)
                ) {
                    $capabilities[$capability] = false;
                } else {
                    $capabilities[$capability] = $this->can($user, $capability, $tenantCtx, $branchCtx);
                }
            }

            return $capabilities;
        }
    }

    /**
     * Compute a lightweight authoritative standing fingerprint from live database state
     * and active transaction depth. Ensures query-builder bulk updates (which bypass Eloquent
     * model events) and rolled-back transactions never serve stale or uncommitted privileges.
     */
    protected function computeStandingFingerprint(
        User $user,
        TenantContext $tenantCtx,
        ?BranchContext $branchCtx = null
    ): string {
        $tenantId = $tenantCtx->getTenantId();
        $branchId = $branchCtx?->getBranchId() ?? 0;
        $userId = (int) $user->id;

        $dbUser = User::withoutGlobalScopes()
            ->whereKey($userId)
            ->first(['status', 'role', 'deleted_at']);

        $userState = $dbUser
            ? sprintf('%s:%s:%s', $dbUser->status, $dbUser->role, $dbUser->deleted_at !== null ? 'del' : 'ok')
            : sprintf('mem:%s:%s', $user->status, $user->role);

        $dbTenantStatus = (string) Tenant::withoutGlobalScopes()->whereKey($tenantId)->value('status');
        $tenantState = sprintf('%s:%s', $tenantCtx->getStatus(), $dbTenantStatus);

        $activeMembership = $user->getActiveTenantMembership($tenantId);
        $hasAnyMembership = $activeMembership !== null || $user->tenantMemberships()->exists();
        $membershipState = $activeMembership
            ? sprintf('m:%s:%s', $activeMembership->role, $activeMembership->status)
            : sprintf('nom:%d:%s', $hasAnyMembership ? 1 : 0, (string) $tenantCtx->getRole());

        $tenantTracksBranches = BranchMembership::withoutGlobalScopes()->where('tenant_id', $tenantId)->exists();
        if ($branchCtx !== null) {
            $dbBranchStatus = (string) Branch::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->whereKey($branchId)
                ->value('status');
            $bm = $user->getActiveBranchMembership($tenantId, $branchId);
            $branchState = sprintf(
                'b:%d:%d:%s:%s:%d:%s',
                $branchCtx->getTenantId(),
                $branchId,
                $branchCtx->getStatus(),
                $dbBranchStatus,
                $branchCtx->isOrgAdminBypass() ? 1 : 0,
                $bm ? ($bm->role.':'.$bm->status) : ($tenantTracksBranches ? 'none' : 'untracked')
            );
        } else {
            $hasAnyActiveBranch = $tenantTracksBranches
                && $user->branchMemberships()->where('tenant_id', $tenantId)->where('status', 'active')->exists();
            $branchState = sprintf('nob:%d:%d', $tenantTracksBranches ? 1 : 0, $hasAnyActiveBranch ? 1 : 0);
        }

        $isVerifiedDentist = $user->isVerifiedDentist($tenantId) ? 1 : 0;
        $subState = $this->entitlementResolver->resolveForTenant($tenantId)->getSubscriptionState()->value;
        $txLevel = DB::transactionLevel();

        return substr(sha1(implode('|', [
            $userState,
            $tenantState,
            $membershipState,
            $branchState,
            "dentist:{$isVerifiedDentist}",
            "sub:{$subState}",
            "tx:{$txLevel}",
        ])), 0, 16);
    }

    protected function authorizeResource(
        User $user,
        string $capability,
        mixed $resource,
        TenantContext $tenantCtx,
        ?BranchContext $branchCtx = null,
        ?string $verifiedRole = null
    ): bool {
        $effectiveRole = $verifiedRole ?? $tenantCtx->getRole();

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
            if ($effectiveRole === 'patient') {
                if (is_object($resource) && isset($resource->user_id)) {
                    return (int) $resource->user_id === (int) $user->id;
                }

                return false;
            }
        }

        // Branch-scoped patient record check for doctor/staff
        if ($resource instanceof Patient && in_array($effectiveRole, ['doctor', 'staff'], true)) {
            $tenantId = $tenantCtx->getTenantId();
            $patientHasBranches = $resource->branchAssignments()
                ->withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->exists();

            if ($patientHasBranches) {
                if ($branchCtx !== null && ! $branchCtx->isOrgAdminBypass()) {
                    $hasBranch = $resource->branchAssignments()
                        ->withoutGlobalScopes()
                        ->where('tenant_id', $tenantId)
                        ->where('branch_id', $branchCtx->getBranchId())
                        ->exists();
                    if (! $hasBranch) {
                        return false;
                    }
                } else {
                    $assignedBranchIds = $resource->branchAssignments()
                        ->withoutGlobalScopes()
                        ->where('tenant_id', $tenantId)
                        ->pluck('branch_id')
                        ->all();

                    $hasMatchingMembership = $user->branchMemberships()
                        ->where('tenant_id', $tenantId)
                        ->where('status', 'active')
                        ->whereIn('branch_id', $assignedBranchIds)
                        ->exists();

                    if (! $hasMatchingMembership) {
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

        if (is_object($resource) && isset($resource->tenant_id) && (int) $resource->tenant_id !== $tenantCtx->getTenantId()) {
            return false;
        }

        $dependentPatientId = is_object($resource) && isset($resource->id)
            ? (int) $resource->id
            : (int) $resource;

        if ($dependentPatientId <= 0) {
            return false;
        }

        $tenantId = $tenantCtx->getTenantId();

        if (! Patient::withoutGlobalScopes()->where('id', $dependentPatientId)->where('tenant_id', $tenantId)->exists()) {
            return false;
        }

        $delegations = PatientPortalDelegation::withoutGlobalScopes()
            ->where('guardian_user_id', $user->id)
            ->where('dependent_patient_id', $dependentPatientId)
            ->where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->whereNull('revoked_at')
            ->where(function ($query) {
                $query->whereNull('expires_at')
                    ->orWhere('expires_at', '>', now());
            })
            ->get();

        foreach ($delegations as $delegation) {
            if ($delegation->hasScope('read_profile') || $delegation->hasScope('full_portal')) {
                return true;
            }
        }

        return false;
    }
}
