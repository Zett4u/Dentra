<?php

namespace App\Models;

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
    ];

    protected $casts = [
        'status' => SubscriptionState::class,
        'effective_from' => 'datetime',
        'expires_at' => 'datetime',
        'grace_period_ends_at' => 'datetime',
        'entitlements' => 'array',
        'last_synced_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }
}
