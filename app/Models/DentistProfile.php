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
        'can_prescribe',
        'can_supervise',
    ];

    protected $casts = [
        'can_prescribe' => 'boolean',
        'can_supervise' => 'boolean',
        'verified_at' => 'datetime',
        'revoked_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    protected static function booted(): void
    {
        static::saved(function (DentistProfile $profile): void {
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

    public function isVerified(): bool
    {
        return $this->verification_status === 'verified'
            && $this->status === 'active'
            && $this->verified_at !== null
            && $this->revoked_at === null;
    }

    public function verify(User $verifier): void
    {
        // Invariant 1: A dentist cannot verify their own profile
        if ((int) $verifier->id === (int) $this->user_id) {
            throw new DomainException('DENTIST_CANNOT_SELF_VERIFY');
        }

        // Invariant 2: Platform administrator (operator plane) cannot directly grant clinical standing
        if ($verifier->role === 'system') {
            throw new DomainException('PLATFORM_ADMIN_CANNOT_VERIFY_DENTIST');
        }

        // Invariant 3: Verifier must hold active org_owner or admin standing in this tenant
        $membership = $verifier->getActiveTenantMembership((int) $this->tenant_id);
        if ($membership === null || ! in_array($membership->role, ['org_owner', 'admin'], true)) {
            throw new DomainException('UNAUTHORIZED_CREDENTIALER');
        }

        $this->forceFill([
            'verification_status' => 'verified',
            'verified_at' => now(),
            'verified_by_user_id' => $verifier->id,
            'revoked_at' => null,
            'revoked_by_user_id' => null,
            'status' => 'active',
        ])->save();
    }

    public function revoke(User $revoker): void
    {
        // Revoker must hold active org_owner or admin standing in this tenant
        $membership = $revoker->getActiveTenantMembership((int) $this->tenant_id);
        if ($membership === null || ! in_array($membership->role, ['org_owner', 'admin'], true)) {
            throw new DomainException('UNAUTHORIZED_CREDENTIALER');
        }

        $this->forceFill([
            'verification_status' => 'revoked',
            'revoked_at' => now(),
            'revoked_by_user_id' => $revoker->id,
            'status' => 'inactive',
        ])->save();
    }

    public function suspend(?User $actor = null): void
    {
        if ($actor !== null) {
            $membership = $actor->getActiveTenantMembership((int) $this->tenant_id);
            if ($membership === null || ! in_array($membership->role, ['org_owner', 'admin'], true)) {
                throw new DomainException('UNAUTHORIZED_CREDENTIALER');
            }
        }

        $this->forceFill([
            'verification_status' => 'suspended',
            'status' => 'suspended',
        ])->save();
    }
}
