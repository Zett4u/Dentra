<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Notification extends Model
{
    use BelongsToTenant, HasFactory;

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'user_id',
        'type',
        'category',
        'priority',
        'dedup_key',
        'reference_type',
        'reference_id',
        'action_item_id',
        'data',
        'read_at',
        'expires_at',
        'archived_at',
    ];

    protected $casts = [
        'branch_id' => 'integer',
        'reference_id' => 'integer',
        'action_item_id' => 'integer',
        'data' => 'array',
        'read_at' => 'datetime',
        'expires_at' => 'datetime',
        'archived_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class, 'branch_id');
    }

    public function actionItem(): BelongsTo
    {
        return $this->belongsTo(ActionItem::class, 'action_item_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    public function deliveries(): HasMany
    {
        return $this->hasMany(NotificationDelivery::class, 'notification_id');
    }

    public function markAsRead(): bool
    {
        return $this->update(['read_at' => now()]);
    }

    public function archive(): bool
    {
        return $this->update(['archived_at' => now()]);
    }

    public function isRead(): bool
    {
        return $this->read_at !== null;
    }

    public function scopeUnread(Builder $query): Builder
    {
        return $query->whereNull('read_at');
    }

    public function scopeUnarchived(Builder $query): Builder
    {
        return $query->whereNull('archived_at');
    }

    public function scopeNotExpired(Builder $query): Builder
    {
        return $query->where(function (Builder $q): void {
            $q->whereNull('expires_at')->orWhere('expires_at', '>', now());
        });
    }

    public function scopeForBranch(Builder $query, int $branchId): Builder
    {
        return $query->where(function (Builder $q) use ($branchId): void {
            $q->where('branch_id', $branchId)
                ->orWhere(function (Builder $legacy) use ($branchId): void {
                    $legacy->whereNull('branch_id')
                        ->where(function (Builder $dataQ) use ($branchId): void {
                            $dataQ->whereNull('data->branch_id')
                                ->orWhere('data->branch_id', $branchId)
                                ->orWhere('data->branch_id', (string) $branchId);
                        });
                });
        });
    }

    public function scopeForUser(Builder $query, int $userId): Builder
    {
        return $query->where('user_id', $userId);
    }
}
