<?php

namespace App\Domains\Notification\Services;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Domains\Subscription\Services\CapabilityResolverService;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientDoctorAssignment;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Scopes\TenantScope;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Server-authoritative recipient & permission resolver.
 * Batch-loads tenant, branch, memberships, and entitlement snapshots in constant queries (zero N+1)
 * and never trusts client-supplied tenant, branch, user lists, or capabilities.
 */
class NotificationRecipientResolver
{
    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
        private readonly ?EntitlementResolver $entitlementResolver = null
    ) {}

    /**
     * Resolve authorized active staff recipients for a branch-scoped clinic event.
     *
     * @param  array<int, string>  $requiredCapabilities  Recipient must satisfy at least one capability.
     * @param  array<int, int>  $targetDoctorIds         Explicit doctor IDs (e.g. appointment dentist or initiator).
     * @param  'branch_team'|'assigned_doctor_only'|'doctor_and_branch_team'|'specific_users'  $audienceMode
     * @param  array<int, int>  $specificUserIds         Explicit candidate user IDs (when audienceMode === 'specific_users').
     * @return Collection<int, array{user: User, role: string, can_view_patient_name: bool, branch_id: int}>
     */
    public function resolve(
        int $tenantId,
        int $branchId,
        array $requiredCapabilities,
        string $audienceMode = 'branch_team',
        ?int $patientId = null,
        array $targetDoctorIds = [],
        array $specificUserIds = [],
        ?int $actorUserId = null,
        bool $suppressActor = true,
        mixed $resource = null,
        bool $includeOrgAdmins = true
    ): Collection {
        $tenant = Tenant::withoutGlobalScopes()->find($tenantId);
        if (! $tenant || $tenant->status !== 'active') {
            return collect();
        }

        $branch = Branch::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->find($branchId);

        if (! $branch || $branch->status !== 'active') {
            return collect();
        }

        $patient = $patientId
            ? Patient::withoutGlobalScopes()
                ->with(['branchAssignments' => fn ($q) => $q->withoutGlobalScope(TenantScope::class)->where('tenant_id', $tenantId)])
                ->where('tenant_id', $tenantId)
                ->find($patientId)
            : null;
        $evalResource = $resource ?? $patient;

        // Current active doctor assignments override stale/historical initiator references.
        $activeAssignedDoctorIds = collect();
        if ($patientId) {
            $activeAssignedDoctorIds = PatientDoctorAssignment::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('patient_id', $patientId)
                ->where('is_active', true)
                ->where(function ($q) use ($branchId): void {
                    $q->whereNull('branch_id')->orWhere('branch_id', $branchId);
                })
                ->pluck('doctor_id')
                ->map(fn ($id) => (int) $id)
                ->unique()
                ->values();
        }

        $effectiveDoctorIds = $activeAssignedDoctorIds->isNotEmpty()
            ? $activeAssignedDoctorIds
            : collect($targetDoctorIds)->map(fn ($id) => (int) $id)->filter(fn ($id) => $id > 0)->unique()->values();

        if ($activeAssignedDoctorIds->isNotEmpty() && ! empty($targetDoctorIds)) {
            $effectiveDoctorIds = $activeAssignedDoctorIds;
        }

        $memberships = TenantMembership::withoutGlobalScopes()
            ->with(['user' => fn ($q) => $q->withTrashed()])
            ->where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->whereNull('revoked_at')
            ->whereIn('role', ['org_owner', 'admin', 'branch_admin', 'doctor', 'staff'])
            ->when(
                $audienceMode === 'specific_users',
                fn ($q) => $q->whereIn('user_id', array_values(array_filter(array_map('intval', $specificUserIds))))
            )
            ->when(
                $audienceMode === 'assigned_doctor_only',
                fn ($q) => $q->whereIn('user_id', $effectiveDoctorIds->all() ?: [0])
            )
            ->get();

        if ($memberships->isEmpty()) {
            return collect();
        }

        $branchMemberships = BranchMembership::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('status', 'active')
            ->get()
            ->keyBy('user_id');

        $candidateUserIds = $memberships->pluck('user_id')->map(fn ($id) => (int) $id)->unique()->values()->all();
        $dentistProfiles = DentistProfile::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->whereIn('user_id', $candidateUserIds ?: [0])
            ->get()
            ->keyBy('user_id');

        $tenantTracksBranches = $branchMemberships->isNotEmpty()
            || BranchMembership::withoutGlobalScopes()->where('tenant_id', $tenantId)->exists();
        $effectiveAccess = ($this->entitlementResolver ?? app(EntitlementResolver::class))->resolveForTenant($tenantId);

        $tenantOpsMode = $tenant->operations_mode ?? 'team_based';
        $branchOpsMode = $branch->operations_mode ?? 'inherited';
        $effectiveMode = ($branchOpsMode !== 'inherited' && ! empty($branchOpsMode)) ? $branchOpsMode : $tenantOpsMode;
        $isSoloPractice = ($effectiveMode === 'solo_practice');
        $txLevel = DB::transactionLevel();

        $recipients = collect();

        foreach ($memberships as $membership) {
            $user = $membership->user;
            if (! $user || $user->deleted_at !== null || ($user->status ?? '') !== 'active') {
                continue;
            }

            if (($user->role ?? '') === 'system' || $user->isPlatformOperator()) {
                continue;
            }

            $userId = (int) $user->id;
            if ($suppressActor && $actorUserId !== null && $userId === $actorUserId) {
                continue;
            }

            $tenantRole = (string) $membership->role;
            $branchMembership = $branchMemberships->get($userId);
            $isOrgAdminRole = in_array($tenantRole, ['org_owner', 'admin'], true);

            if ($branchMembership === null && ! ($isOrgAdminRole && $includeOrgAdmins)) {
                continue;
            }

            if ($audienceMode === 'assigned_doctor_only') {
                if (! $effectiveDoctorIds->contains($userId)) {
                    continue;
                }
            } elseif (in_array($audienceMode, ['doctor_and_branch_team', 'branch_team'], true)) {
                if ($tenantRole === 'doctor' && $effectiveDoctorIds->isNotEmpty() && ! $effectiveDoctorIds->contains($userId)) {
                    continue;
                }
            }

            $tenantCtx = $this->buildTenantContext($tenant, $membership);
            $branchCtx = $branchMembership
                ? BranchContext::fromMembership($branch, $user, $branchMembership)
                : BranchContext::forOrgAdminBypass($branch, $user, $tenantRole);

            $dentistProfile = $dentistProfiles->get($userId);
            $isSoloClinician = $isSoloPractice && in_array($tenantRole, ['org_owner', 'admin', 'branch_admin', 'doctor'], true);
            $snapshot = [
                'db_user' => $user,
                'db_tenant_status' => $tenant->status,
                'tenant_ops_mode' => $tenantOpsMode,
                'active_membership' => $membership,
                'has_any_membership' => true,
                'tenant_tracks_branches' => $tenantTracksBranches,
                'db_branch_status' => $branch->status,
                'branch_ops_mode' => $branchOpsMode,
                'branch_membership' => $branchMembership,
                'has_any_active_branch' => $branchMembership !== null,
                'dentist_profile' => $dentistProfile,
                'is_verified_dentist' => $isSoloClinician || ($dentistProfile !== null && $dentistProfile->isVerified()),
                'effective_access' => $effectiveAccess,
                'tx_level' => $txLevel,
            ];

            if (! $this->hasAnyCapability($user, $requiredCapabilities, $tenantCtx, $branchCtx, $evalResource, $snapshot)) {
                continue;
            }

            $canViewPatientName = $this->evalCapability($user, 'patients.view', $tenantCtx, $branchCtx, $patient, $snapshot);

            $recipients->push([
                'user' => $user,
                'role' => $tenantRole,
                'can_view_patient_name' => $canViewPatientName,
                'branch_id' => $branchId,
            ]);
        }

        return $recipients->unique(fn (array $row) => (int) $row['user']->id)->values();
    }

    /**
     * Authorize a single specific user against branch, capability, and resource visibility.
     */
    public function authorizeUserForBranch(
        User $user,
        int $tenantId,
        int $branchId,
        array $requiredCapabilities,
        mixed $resource = null,
        bool $allowOrgAdminBypass = false
    ): bool {
        if ($user->deleted_at !== null || ($user->status ?? '') !== 'active' || ($user->role ?? '') === 'system' || $user->isPlatformOperator()) {
            return false;
        }

        $tenant = Tenant::withoutGlobalScopes()->find($tenantId);
        $branch = Branch::withoutGlobalScopes()->where('tenant_id', $tenantId)->find($branchId);
        if (! $tenant || $tenant->status !== 'active' || ! $branch || $branch->status !== 'active') {
            return false;
        }

        $membership = TenantMembership::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('user_id', $user->id)
            ->where('status', 'active')
            ->whereNull('revoked_at')
            ->first();

        if (! $membership || $membership->role === 'patient') {
            return false;
        }

        $branchMembership = BranchMembership::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('user_id', $user->id)
            ->where('status', 'active')
            ->first();

        $isOrgAdminRole = in_array($membership->role, ['org_owner', 'admin'], true);
        if (! $branchMembership && ! ($allowOrgAdminBypass && $isOrgAdminRole)) {
            return false;
        }

        $tenantCtx = $this->buildTenantContext($tenant, $membership);
        $branchCtx = $branchMembership
            ? BranchContext::fromMembership($branch, $user, $branchMembership)
            : BranchContext::forOrgAdminBypass($branch, $user, (string) $membership->role);

        return $this->hasAnyCapability($user, $requiredCapabilities, $tenantCtx, $branchCtx, $resource);
    }

    /**
     * Validate whether a doctor is currently authorized to view a specific patient's invitations/records.
     */
    public function isDoctorAssignedToPatient(int $tenantId, int $branchId, int $patientId, int $doctorId): bool
    {
        $hasAnyActiveAssignment = PatientDoctorAssignment::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('patient_id', $patientId)
            ->where('is_active', true)
            ->exists();

        if (! $hasAnyActiveAssignment) {
            return false;
        }

        return PatientDoctorAssignment::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('patient_id', $patientId)
            ->where('doctor_id', $doctorId)
            ->where('is_active', true)
            ->where(function ($q) use ($branchId): void {
                $q->whereNull('branch_id')->orWhere('branch_id', $branchId);
            })
            ->exists();
    }

    /**
     * @param  array<string, mixed>|null  $snapshot
     */
    private function hasAnyCapability(
        User $user,
        array $capabilities,
        TenantContext $tenantCtx,
        BranchContext $branchCtx,
        mixed $resource,
        ?array $snapshot = null
    ): bool {
        if (empty($capabilities)) {
            return true;
        }

        foreach ($capabilities as $capability) {
            if ($this->evalCapability($user, $capability, $tenantCtx, $branchCtx, $resource, $snapshot)) {
                return true;
            }
        }

        return false;
    }

    /**
     * @param  array<string, mixed>|null  $snapshot
     */
    private function evalCapability(
        User $user,
        string $capability,
        TenantContext $tenantCtx,
        BranchContext $branchCtx,
        mixed $resource,
        ?array $snapshot = null
    ): bool {
        if ($snapshot !== null && $this->capabilityResolver instanceof CapabilityResolverService) {
            return $this->capabilityResolver->evaluateWithPreloadedSnapshot($user, $capability, $tenantCtx, $branchCtx, $resource, $snapshot);
        }

        return $this->capabilityResolver->can($user, $capability, $tenantCtx, $branchCtx, $resource);
    }

    private function buildTenantContext(Tenant $tenant, TenantMembership $membership): TenantContext
    {
        return new TenantContext(
            tenantId: (int) $tenant->id,
            tenantSlug: (string) ($tenant->slug ?? 'clinic'),
            tenantName: (string) ($tenant->name ?? 'Clinic'),
            status: (string) $tenant->status,
            userId: (int) $membership->user_id,
            role: (string) $membership->role,
            timezone: (string) ($tenant->timezone ?? 'Asia/Manila'),
            currency: (string) ($tenant->currency ?? 'PHP'),
            tenant: $tenant
        );
    }
}
