<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class SseEvent extends Model
{
    use HasFactory;

    protected $table = 'sse_events';

    // sse_events uses millisecond DATETIME(3) created_at and does not maintain updated_at
    public $timestamps = false;

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'user_id',
        'event_type',
        'payload',
        'created_at',
        'claimed_at',
        'claim_token',
        'claim_expires_at',
        'published_at',
        'publish_attempts',
        'last_publish_error',
    ];

    protected $casts = [
        'payload' => 'array',
        'created_at' => 'datetime',
        'claimed_at' => 'datetime',
        'claim_expires_at' => 'datetime',
        'published_at' => 'datetime',
        'publish_attempts' => 'integer',
    ];

    /**
     * Note: BelongsToTenant is intentionally omitted here because sse_events
     * is a cross-tenant transactional outbox. Outbox relay workers query
     * across all tenants to stream to Redis. Tenant isolation is enforced
     * at query time during SSE client connection and subscription.
     */
    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class, 'tenant_id');
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class, 'branch_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    public function scopeUnpublished(Builder $query): Builder
    {
        return $query->whereNull('published_at');
    }

    public function scopeForTenant(Builder $query, int $tenantId): Builder
    {
        return $query->where('tenant_id', $tenantId);
    }

    public function isPublished(): bool
    {
        return $this->published_at !== null;
    }

    public function isClaimed(): bool
    {
        return $this->claimed_at !== null &&
            $this->claim_expires_at !== null &&
            $this->claim_expires_at->isFuture();
    }
}
