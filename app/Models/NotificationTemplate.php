<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class NotificationTemplate extends Model
{
    use HasFactory;

    protected $fillable = [
        'tenant_id',
        'template_key',
        'channel',
        'subject_template',
        'body_template',
        'allowed_variables',
        'is_active',
    ];

    protected $casts = [
        'tenant_id' => 'integer',
        'allowed_variables' => 'array',
        'is_active' => 'boolean',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }

    public function scopeActive(Builder $query): Builder
    {
        return $query->where('is_active', true);
    }

    public function scopeForTenantOrPlatform(Builder $query, ?int $tenantId, string $templateKey, string $channel): Builder
    {
        return $query->where('template_key', $templateKey)
            ->where('channel', $channel)
            ->where('is_active', true)
            ->where(function (Builder $q) use ($tenantId) {
                if ($tenantId !== null) {
                    $q->where('tenant_id', $tenantId)
                        ->orWhereNull('tenant_id');
                } else {
                    $q->whereNull('tenant_id');
                }
            })
            ->orderByRaw('CASE WHEN tenant_id IS NOT NULL THEN 0 ELSE 1 END');
    }
}
