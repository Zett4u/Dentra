<?php

namespace App\Models;

use App\Domains\Subscription\Contracts\CapabilityResolver;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class TenantMembership extends Model
{
    use HasFactory;

    protected $fillable = [
        'tenant_id',
        'user_id',
        'role',
        'staff_category',
        'operational_preset',
        'custom_role_id',
        'workforce_code',
        'primary_branch_id',
        'capability_overrides',
        'status',
        'suspension_reason',
        'joined_at',
        'revoked_at',
        'revoked_by_user_id',
    ];

    protected $casts = [
        'custom_role_id' => 'integer',
        'capability_overrides' => 'array',
        'joined_at' => 'datetime',
        'revoked_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    protected static function booted(): void
    {
        static::creating(function (TenantMembership $membership): void {
            if (empty($membership->joined_at)) {
                $membership->joined_at = now();
            }
            if (empty($membership->status)) {
                $membership->status = 'active';
            }
        });

        static::saved(function (TenantMembership $membership): void {
            if (app()->bound(CapabilityResolver::class)) {
                app(CapabilityResolver::class)->invalidateUser((int) $membership->user_id);
                app(CapabilityResolver::class)->invalidateTenant((int) $membership->tenant_id);
            }
        });

        static::deleted(function (TenantMembership $membership): void {
            if (app()->bound(CapabilityResolver::class)) {
                app(CapabilityResolver::class)->invalidateUser((int) $membership->user_id);
                app(CapabilityResolver::class)->invalidateTenant((int) $membership->tenant_id);
            }
        });
    }

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }

    public function primaryBranch(): BelongsTo
    {
        return $this->belongsTo(Branch::class, 'primary_branch_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function customRole(): BelongsTo
    {
        return $this->belongsTo(CustomRole::class, 'custom_role_id');
    }

    public function isActive(): bool
    {
        return $this->status === 'active';
    }

    public function isOrgOwner(): bool
    {
        return $this->role === 'org_owner';
    }

    public function isAdmin(): bool
    {
        return in_array($this->role, ['org_owner', 'admin'], true);
    }
}
