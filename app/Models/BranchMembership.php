<?php

namespace App\Models;

use App\Domains\Subscription\Contracts\CapabilityResolver;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class BranchMembership extends Model
{
    use HasFactory;

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'user_id',
        'role',
        'operational_preset',
        'capability_overrides',
        'status',
    ];

    protected $casts = [
        'capability_overrides' => 'array',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    protected static function booted(): void
    {
        static::saved(function (BranchMembership $bm): void {
            if (app()->bound(CapabilityResolver::class)) {
                app(CapabilityResolver::class)->invalidateUser((int) $bm->user_id);
                app(CapabilityResolver::class)->invalidateTenant((int) $bm->tenant_id);
            }
        });

        static::deleted(function (BranchMembership $bm): void {
            if (app()->bound(CapabilityResolver::class)) {
                app(CapabilityResolver::class)->invalidateUser((int) $bm->user_id);
                app(CapabilityResolver::class)->invalidateTenant((int) $bm->tenant_id);
            }
        });
    }

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function isActive(): bool
    {
        return $this->status === 'active';
    }
}
