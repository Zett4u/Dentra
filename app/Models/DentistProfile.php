<?php

namespace App\Models;

use App\Context\BranchContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Services\CapabilityResolverService;
use DomainException;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class DentistProfile extends Model
{
    use HasFactory;

    public const STATUS_UNVERIFIED = 'unverified';

    public const STATUS_VERIFIED = 'verified';

    public const STATUS_REVOKED = 'revoked';

    /**
     * Mass-assignable attributes.
     * Sensitive credentialing fields (verification_status, verified_at, verified_by_user_id,
     * revoked_at, revoked_by_user_id, status) are explicitly excluded to prevent parameter tampering.
     */
    protected $fillable = [
        'tenant_id',
        'user_id',
        'license_number',
        'specialization',
        'primary_branch_id',
        'chair_assignment',
        'can_prescribe',
        'can_supervise',
        'can_collect_payments',
        'leave_dates',
        'queue_status',
        'expires_at',
    ];

    protected $casts = [
        'can_prescribe' => 'boolean',
        'can_supervise' => 'boolean',
        'can_collect_payments' => 'boolean',
        'leave_dates' => 'array',
        'verified_at' => 'datetime',
        'expires_at' => 'datetime',
        'revoked_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    public const SOLO_LICENSE_MARKERS = ['SOLO-PRACTICE', 'SOLO-ADMIN'];

    private bool $isAuthorizedDomainMutation = false;

    public static function isSoloLicenseMarker(?string $licenseNumber): bool
    {
        return in_array(strtoupper(trim((string) $licenseNumber)), self::SOLO_LICENSE_MARKERS, true);
    }

    /**
     * Option A: Determine whether a clinic member can operate non-signing clinical/chair/schedule workflows
     * (queue calling, appointment booking/start, DCC preparation) without fabricating PRC credentials.
     */
    public static function canOperateClinicalWorkflow(
        int $tenantId,
        int $userId,
        ?int $branchId = null,
        bool $allowCustomRoleClinicalPrep = false
    ): bool {
        $user = User::find($userId);
        if (! $user || $user->status !== 'active') {
            return false;
        }

        $membership = TenantMembership::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->where('status', 'active')
            ->first();

        if (! $membership) {
            return false;
        }

        $hasCustomRoleClinicalWorkflow = false;
        if ($allowCustomRoleClinicalPrep && $membership->custom_role_id) {
            $customRole = CustomRole::where('tenant_id', $tenantId)
                ->where('id', (int) $membership->custom_role_id)
                ->where('status', 'active')
                ->first(['id', 'permissions']);
            if ($customRole !== null && is_array($customRole->permissions)) {
                $hasCustomRoleClinicalWorkflow = count(array_intersect(
                    $customRole->permissions,
                    CapabilityResolverService::CLINICAL_WORKFLOW_CAPABILITIES
                )) > 0;
            }
        }

        if (! $hasCustomRoleClinicalWorkflow && ! in_array($membership->role, ['org_owner', 'admin', 'branch_admin', 'doctor'], true)) {
            return false;
        }

        $tenantTracksBranches = BranchMembership::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->exists();

        $branchMembership = null;
        if ($branchId !== null && $tenantTracksBranches) {
            $branchMembership = BranchMembership::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('user_id', $userId)
                ->where('status', 'active')
                ->first();

            if (! $branchMembership && $membership->role !== 'org_owner') {
                return false;
            }
        }

        $profile = static::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->first();

        if ($profile !== null && $profile->isVerified()) {
            return true;
        }

        // Suspended or revoked practitioner profiles lose chair workflow privileges too.
        if ($profile !== null && in_array((string) $profile->verification_status, ['suspended', 'revoked'], true)) {
            return false;
        }

        $tenant = Tenant::withoutGlobalScopes()->find($tenantId);
        $branch = $branchId ? Branch::withoutGlobalScopes()->where('tenant_id', $tenantId)->find($branchId) : null;
        $effectiveMode = ($branch?->operations_mode && $branch->operations_mode !== 'inherited')
            ? $branch->operations_mode
            : ($tenant?->operations_mode ?? 'team_based');

        if ($effectiveMode === 'solo_practice' && in_array($membership->role, ['org_owner', 'admin', 'branch_admin'], true)) {
            return true;
        }

        if ($hasCustomRoleClinicalWorkflow) {
            return true;
        }

        $effectivePreset = $branchMembership?->operational_preset ?: $membership->operational_preset;

        return $effectivePreset === 'all_in_one';
    }

    protected static function booted(): void
    {
        static::saving(function (DentistProfile $profile): void {
            // Solo-practice operational bypass profiles apply strictly when operating in solo_practice mode as an active clinic administrator
            if (self::isSoloLicenseMarker($profile->license_number)) {
                throw new DomainException('SYNTHETIC_SOLO_LICENSE_FORBIDDEN: Synthetic SOLO-PRACTICE / SOLO-ADMIN license markers are retired.');
            }

            $guardedFields = [
                'verification_status',
                'verified_at',
                'verified_by_user_id',
                'revoked_at',
                'revoked_by_user_id',
                'status',
            ];

            if (! $profile->exists) {
                $status = $profile->verification_status ?? 'unverified';
                $rowStatus = $profile->status ?? 'active';

                if (
                    ! $profile->isAuthorizedDomainMutation && (
                        $status !== 'unverified' ||
                        $rowStatus !== 'active' ||
                        $profile->verified_at !== null ||
                        $profile->verified_by_user_id !== null ||
                        $profile->revoked_at !== null ||
                        $profile->revoked_by_user_id !== null
                    )
                ) {
                    throw new DomainException('UNAUTHORIZED_CREDENTIAL_MUTATION');
                }
            } elseif (! $profile->isAuthorizedDomainMutation && $profile->isDirty($guardedFields)) {
                throw new DomainException('UNAUTHORIZED_CREDENTIAL_MUTATION');
            }

            if (
                $profile->exists
                && ! $profile->isAuthorizedDomainMutation
                && $profile->isDirty('license_number')
                && $profile->getOriginal('verification_status') === self::STATUS_VERIFIED
            ) {
                $profile->verification_status = self::STATUS_UNVERIFIED;
                $profile->verified_at = null;
                $profile->verified_by_user_id = null;
                $profile->can_prescribe = false;
                $profile->can_supervise = false;
            }

            if ($profile->verification_status === 'verified') {
                if (
                    $profile->verified_by_user_id === null ||
                    $profile->verified_at === null ||
                    empty(trim((string) $profile->license_number))
                ) {
                    throw new DomainException('INVALID_VERIFIED_CREDENTIAL_STATE');
                }

                // Independent verification: no practitioner (even in solo_practice) may self-verify clinical credentials
                if ((int) $profile->verified_by_user_id === (int) $profile->user_id) {
                    throw new DomainException('INVALID_VERIFIED_CREDENTIAL_STATE');
                }
            }
        });

        static::saved(function (DentistProfile $profile): void {
            $profile->isAuthorizedDomainMutation = false;
            if (app()->bound(CapabilityResolver::class)) {
                app(CapabilityResolver::class)->invalidateUser((int) $profile->user_id);
                app(CapabilityResolver::class)->invalidateTenant((int) $profile->tenant_id);
            }
        });

        static::deleted(function (DentistProfile $profile): void {
            if (app()->bound(CapabilityResolver::class)) {
                app(CapabilityResolver::class)->invalidateUser((int) $profile->user_id);
                app(CapabilityResolver::class)->invalidateTenant((int) $profile->tenant_id);
            }
        });
    }

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function verifiedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'verified_by_user_id');
    }

    public function revokedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'revoked_by_user_id');
    }

    private function resolveEffectiveOperationsMode(): ?string
    {
        $branchId = $this->primary_branch_id ?: BranchContext::current()?->getBranchId();
        if ($branchId) {
            $branchMode = Branch::withoutGlobalScopes()
                ->where('tenant_id', (int) $this->tenant_id)
                ->where('id', (int) $branchId)
                ->value('operations_mode');
            if ($branchMode && $branchMode !== 'inherited') {
                return (string) $branchMode;
            }
        }

        $tenant = Tenant::withoutGlobalScopes()->find((int) $this->tenant_id);

        return $tenant?->operations_mode;
    }

    public function isSoloPracticeAdminClinician(): bool
    {
        return false;
    }

    public function isVerified(): bool
    {
        if ($this->expires_at !== null && $this->expires_at->isPast()) {
            return false;
        }

        if ($this->verification_status !== 'verified' || $this->status !== 'active' || $this->revoked_at !== null) {
            return false;
        }

        if (empty(trim((string) $this->license_number))) {
            return false;
        }

        if (self::isSoloLicenseMarker($this->license_number)) {
            return false;
        }

        if ($this->verification_status !== self::STATUS_VERIFIED) {
            return false;
        }

        if ($this->verified_at === null || $this->verified_by_user_id === null) {
            return false;
        }

        if ((int) $this->verified_by_user_id === (int) $this->user_id) {
            return false;
        }

        return true;
    }

    /**
     * Apply SQL-level verified & active provider constraints to a User+DentistProfile query.
     *
     * @param  \Illuminate\Database\Eloquent\Builder<\App\Models\User>  $query
     */
    public static function applyVerifiedProviderConstraints($query, int $tenantId, ?int $branchId = null)
    {
        $query->join('dentist_profiles', 'dentist_profiles.user_id', '=', 'users.id')
            ->join('tenant_memberships', function ($join) use ($tenantId) {
                $join->on('tenant_memberships.user_id', '=', 'users.id')
                    ->where('tenant_memberships.tenant_id', '=', $tenantId)
                    ->where('tenant_memberships.status', '=', 'active');
            })
            ->where('users.status', 'active')
            ->where('dentist_profiles.tenant_id', $tenantId)
            ->where('dentist_profiles.verification_status', self::STATUS_VERIFIED)
            ->where('dentist_profiles.status', 'active')
            ->whereNull('dentist_profiles.revoked_at')
            ->whereNotNull('dentist_profiles.verified_at')
            ->whereNotNull('dentist_profiles.verified_by_user_id')
            ->whereColumn('dentist_profiles.verified_by_user_id', '!=', 'dentist_profiles.user_id')
            ->whereRaw("TRIM(COALESCE(dentist_profiles.license_number, '')) != ''")
            ->where(function ($q) {
                $q->whereNull('dentist_profiles.expires_at')
                    ->orWhere('dentist_profiles.expires_at', '>', now());
            });

        if ($branchId !== null) {
            $query->join('branch_memberships', function ($join) use ($tenantId, $branchId) {
                $join->on('branch_memberships.user_id', '=', 'users.id')
                    ->where('branch_memberships.tenant_id', '=', $tenantId)
                    ->where('branch_memberships.branch_id', '=', $branchId)
                    ->where('branch_memberships.status', '=', 'active');
            });
        }

        return $query;
    }

    /**
     * Check if dentist is authorized to prescribe medication.
     * Enforces that prescribing authority cannot exist without verified professional licensing.
     */
    public function canPrescribe(): bool
    {
        return $this->isVerified() && (bool) $this->can_prescribe;
    }

    public function verify(User $verifier, ?\DateTimeInterface $expiresAt = null): void
    {
        $isSelfVerify = ((int) $verifier->id === (int) $this->user_id);

        // Invariant 2: Platform administrator (operator plane) cannot directly grant clinical standing
        if ($verifier->role === 'system') {
            throw new DomainException('PLATFORM_ADMIN_CANNOT_VERIFY_DENTIST');
        }

        // Invariant 3: Verifier must hold active org_owner or admin standing in this tenant
        if ($verifier->status !== 'active') {
            throw new DomainException('UNAUTHORIZED_CREDENTIALER');
        }

        $membership = $verifier->getActiveTenantMembership((int) $this->tenant_id);
        if ($membership === null || ! in_array($membership->role, ['org_owner', 'admin'], true)) {
            throw new DomainException('UNAUTHORIZED_CREDENTIALER');
        }

        // Invariant 1: No practitioner (including org_owner/admin in solo_practice) may self-verify PRC credentials
        if ($isSelfVerify) {
            throw new DomainException('DENTIST_CANNOT_SELF_VERIFY');
        }

        // Invariant 4: Target user must hold active practitioner standing in the profile's tenant
        $dentistUser = $this->user()->first();
        if ($dentistUser === null || $dentistUser->role === 'patient') {
            throw new DomainException('INVALID_DENTIST_USER');
        }

        $dentistMembership = $dentistUser->getActiveTenantMembership((int) $this->tenant_id);
        $allowedTargetRoles = ['doctor', 'org_owner', 'admin', 'branch_admin'];
        if ($dentistMembership === null || ! in_array($dentistMembership->role, $allowedTargetRoles, true)) {
            throw new DomainException('DENTIST_TENANT_MEMBERSHIP_REQUIRED');
        }

        // Invariant 5: License number is required and credential must not be expired
        if (empty(trim((string) $this->license_number))) {
            throw new DomainException('DENTIST_LICENSE_NUMBER_REQUIRED');
        }

        $effectiveExpiresAt = $expiresAt ?? $this->expires_at;
        if ($effectiveExpiresAt !== null && now()->greaterThanOrEqualTo($effectiveExpiresAt)) {
            throw new DomainException('DENTIST_CREDENTIAL_EXPIRED');
        }

        $this->isAuthorizedDomainMutation = true;

        $this->forceFill([
            'verification_status' => 'verified',
            'verified_at' => now(),
            'verified_by_user_id' => $verifier->id,
            'expires_at' => $effectiveExpiresAt,
            'revoked_at' => null,
            'revoked_by_user_id' => null,
            'status' => 'active',
        ])->save();
    }

    public function revoke(User $revoker): void
    {
        if ((int) $revoker->id === (int) $this->user_id || $revoker->role === 'system' || $revoker->status !== 'active') {
            throw new DomainException('UNAUTHORIZED_CREDENTIALER');
        }

        // Revoker must hold active org_owner or admin standing in this tenant
        $membership = $revoker->getActiveTenantMembership((int) $this->tenant_id);
        if ($membership === null || ! in_array($membership->role, ['org_owner', 'admin'], true)) {
            throw new DomainException('UNAUTHORIZED_CREDENTIALER');
        }

        $this->isAuthorizedDomainMutation = true;

        $this->forceFill([
            'verification_status' => 'revoked',
            'can_prescribe' => false,
            'can_supervise' => false,
            'revoked_at' => now(),
            'revoked_by_user_id' => $revoker->id,
            'status' => 'inactive',
        ])->save();
    }

    public function reject(User $actor, string $reason): void
    {
        if ((int) $actor->id === (int) $this->user_id || $actor->role === 'system' || $actor->status !== 'active') {
            throw new DomainException('UNAUTHORIZED_CREDENTIALER');
        }

        $membership = $actor->getActiveTenantMembership((int) $this->tenant_id);
        if ($membership === null || ! in_array($membership->role, ['org_owner', 'admin'], true)) {
            throw new DomainException('UNAUTHORIZED_CREDENTIALER');
        }

        $this->isAuthorizedDomainMutation = true;

        $this->forceFill([
            'verification_status' => 'rejected',
            'can_prescribe' => false,
            'can_supervise' => false,
            'revoked_at' => now(),
            'revoked_by_user_id' => $actor->id,
            'status' => 'inactive',
        ])->save();
    }

    public function resetVerification(?User $actor = null): void
    {
        $this->isAuthorizedDomainMutation = true;

        $this->forceFill([
            'verification_status' => 'unverified',
            'verified_at' => null,
            'verified_by_user_id' => null,
            'can_prescribe' => false,
            'can_supervise' => false,
            'status' => 'active',
        ])->save();
    }

    public function suspend(?User $actor = null): void
    {
        if ($actor !== null) {
            if ((int) $actor->id === (int) $this->user_id || $actor->role === 'system' || $actor->status !== 'active') {
                throw new DomainException('UNAUTHORIZED_CREDENTIALER');
            }

            $membership = $actor->getActiveTenantMembership((int) $this->tenant_id);
            if ($membership === null || ! in_array($membership->role, ['org_owner', 'admin'], true)) {
                throw new DomainException('UNAUTHORIZED_CREDENTIALER');
            }
        }

        $this->isAuthorizedDomainMutation = true;

        $this->forceFill([
            'verification_status' => 'suspended',
            'status' => 'suspended',
        ])->save();
    }
}
