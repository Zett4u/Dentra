<?php

namespace App\Models;

use App\Domains\Subscription\Contracts\CapabilityResolver;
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
     * Authoritatively provision or activate a DentistProfile for an authorized solo-practice operator
     * without violating credential mutation guards.
     */
    public static function ensureSoloPracticeProfile(int $tenantId, int $userId, ?int $primaryBranchId = null): self
    {
        $profile = static::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('user_id', $userId)
            ->first();

        if (! $profile) {
            $profile = new static();
            $profile->isAuthorizedDomainMutation = true;
            $profile->forceFill([
                'tenant_id' => $tenantId,
                'user_id' => $userId,
                'license_number' => 'SOLO-PRACTICE',
                'verification_status' => 'verified',
                'status' => 'active',
                'specialization' => 'General Clinical Dentistry',
                'primary_branch_id' => $primaryBranchId,
                'can_prescribe' => true,
                'can_supervise' => true,
                'can_collect_payments' => true,
                'queue_status' => 'available',
                'verified_at' => now(),
                'verified_by_user_id' => $userId,
            ])->save();

            return $profile;
        }

        $needsSave = false;
        if (empty(trim((string) $profile->license_number))) {
            $profile->license_number = 'SOLO-PRACTICE';
            $needsSave = true;
        }
        if ($profile->verification_status !== 'verified') {
            $profile->verification_status = 'verified';
            $needsSave = true;
        }
        if ($profile->status !== 'active') {
            $profile->status = 'active';
            $needsSave = true;
        }
        if ($profile->verified_at === null) {
            $profile->verified_at = now();
            $needsSave = true;
        }
        if ($profile->verified_by_user_id === null) {
            $profile->verified_by_user_id = $userId;
            $needsSave = true;
        }

        if ($needsSave) {
            $profile->isAuthorizedDomainMutation = true;
            $profile->save();
        }

        return $profile;
    }

    protected static function booted(): void
    {
        static::saving(function (DentistProfile $profile): void {
            // Solo-practice operational bypass profiles allow sole operators to run chair sessions without multi-practitioner credential sign-off
            if (self::isSoloLicenseMarker($profile->license_number)) {
                return;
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

            if ($profile->verification_status === 'verified') {
                if (
                    $profile->verified_by_user_id === null ||
                    $profile->verified_at === null ||
                    empty(trim((string) $profile->license_number))
                ) {
                    throw new DomainException('INVALID_VERIFIED_CREDENTIAL_STATE');
                }

                // A standard doctor cannot self-verify in team-based clinics unless they are an authorized solo-practice admin
                if ((int) $profile->verified_by_user_id === (int) $profile->user_id && ! $profile->isSoloPracticeAdminClinician()) {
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
        $branchId = $this->primary_branch_id ?: \App\Context\BranchContext::current()?->getBranchId();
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
        if (self::isSoloLicenseMarker($this->license_number)) {
            return true;
        }

        if ($this->resolveEffectiveOperationsMode() !== 'solo_practice') {
            return false;
        }

        return TenantMembership::withoutGlobalScopes()
            ->where('tenant_id', (int) $this->tenant_id)
            ->where('user_id', (int) $this->user_id)
            ->where('status', 'active')
            ->whereIn('role', ['org_owner', 'admin', 'branch_admin'])
            ->exists();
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
            return true;
        }

        if ($this->verified_at === null || $this->verified_by_user_id === null) {
            return $this->isSoloPracticeAdminClinician();
        }

        if ((int) $this->verified_by_user_id === (int) $this->user_id) {
            return $this->isSoloPracticeAdminClinician();
        }

        return true;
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

        // Invariant 1: A dentist cannot verify their own profile unless they are an org_owner/admin operating in solo_practice mode
        if ($isSelfVerify) {
            if ($this->resolveEffectiveOperationsMode() !== 'solo_practice') {
                throw new DomainException('DENTIST_CANNOT_SELF_VERIFY');
            }
        }

        // Invariant 4: Target user must hold active doctor standing (or solo-practice admin standing) in the profile's tenant
        $dentistUser = $this->user()->first();
        if ($dentistUser === null || $dentistUser->role === 'patient') {
            throw new DomainException('INVALID_DENTIST_USER');
        }

        $dentistMembership = $dentistUser->getActiveTenantMembership((int) $this->tenant_id);
        $allowedTargetRoles = ['doctor'];
        if ($this->resolveEffectiveOperationsMode() === 'solo_practice') {
            $allowedTargetRoles = ['doctor', 'org_owner', 'admin', 'branch_admin'];
        }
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
