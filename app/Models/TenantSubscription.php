<?php

namespace App\Models;

use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Enums\SubscriptionState;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class TenantSubscription extends Model
{
    use HasFactory;

    protected $fillable = [
        'tenant_id',
        'plan_code',
        'status',
        'effective_from',
        'expires_at',
        'grace_period_ends_at',
        'entitlements',
        'last_synced_at',
        'subscription_version',
        'version',
        'external_subscription_id',
    ];

    protected $casts = [
        'status' => SubscriptionState::class,
        'effective_from' => 'datetime',
        'expires_at' => 'datetime',
        'grace_period_ends_at' => 'datetime',
        'entitlements' => 'array',
        'last_synced_at' => 'datetime',
        'subscription_version' => 'integer',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    protected static function booted(): void
    {
        static::saved(function (TenantSubscription $sub): void {
            if (app()->bound(CapabilityResolver::class)) {
                app(CapabilityResolver::class)->invalidateTenant((int) $sub->tenant_id);
            }
        });

        static::deleted(function (TenantSubscription $sub): void {
            if (app()->bound(CapabilityResolver::class)) {
                app(CapabilityResolver::class)->invalidateTenant((int) $sub->tenant_id);
            }
        });
    }

    public function getVersionAttribute(): int
    {
        return (int) ($this->attributes['subscription_version'] ?? 0);
    }

    public function setVersionAttribute(int|string|null $value): void
    {
        $this->attributes['subscription_version'] = (int) ($value ?? 0);
    }

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }
}
