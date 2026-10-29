<?php

namespace App\Models;

use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PatientPortalDelegation extends Model
{
    use BelongsToTenant, HasFactory;

    protected $table = 'patient_portal_delegations';

    public $timestamps = false;

    protected $fillable = [
        'tenant_id',
        'guardian_user_id',
        'dependent_patient_id',
        'scope',
        'status',
        'granted_at',
        'granted_by_user_id',
        'expires_at',
        'revoked_at',
        'revoked_by_user_id',
    ];

    protected $casts = [
        'granted_at' => 'datetime',
        'expires_at' => 'datetime',
        'revoked_at' => 'datetime',
    ];

    protected static function booted(): void
    {
        static::saved(function (PatientPortalDelegation $delegation): void {
            if (app()->bound(CapabilityResolver::class)) {
                app(CapabilityResolver::class)->invalidateUser((int) $delegation->guardian_user_id);
                app(CapabilityResolver::class)->invalidateTenant((int) $delegation->tenant_id);
            }
        });

        static::deleted(function (PatientPortalDelegation $delegation): void {
            if (app()->bound(CapabilityResolver::class)) {
                app(CapabilityResolver::class)->invalidateUser((int) $delegation->guardian_user_id);
                app(CapabilityResolver::class)->invalidateTenant((int) $delegation->tenant_id);
            }
        });
    }

    public function guardian(): BelongsTo
    {
        return $this->belongsTo(User::class, 'guardian_user_id');
    }

    public function dependent(): BelongsTo
    {
        return $this->belongsTo(Patient::class, 'dependent_patient_id');
    }

    public function grantedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'granted_by_user_id');
    }

    public function revokedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'revoked_by_user_id');
    }

    public function isActive(): bool
    {
        if ($this->status !== 'active') {
            return false;
        }

        if ($this->expires_at !== null && $this->expires_at->isPast()) {
            return false;
        }

        return true;
    }

    public function hasScope(string $permission): bool
    {
        if (! $this->isActive()) {
            return false;
        }

        $scopes = is_array($this->scope) ? $this->scope : explode(',', (string) $this->scope);

        return in_array($permission, $scopes, true);
    }
}
