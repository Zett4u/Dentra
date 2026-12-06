<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class ActionItem extends Model
{
    use BelongsToTenant, HasFactory;

    public const ACTIVE_STATUSES = [
        'open',
        'claimed',
        'in_progress',
        'overdue',
    ];

    public const TERMINAL_STATUSES = [
        'completed',
        'cancelled',
    ];

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'queue_key',
        'item_type',
        'resource_type',
        'resource_id',
        'patient_id',
        'required_capability',
        'priority',
        'status',
        'ownership_mode',
        'assigned_user_id',
        'claimed_by_user_id',
        'created_by_user_id',
        'title',
        'summary',
        'active_dedup_key',
        'due_at',
        'escalated_at',
        'completed_at',
        'completed_by_user_id',
        'cancelled_at',
        'metadata',
        'version',
    ];

    protected $casts = [
        'branch_id' => 'integer',
        'resource_id' => 'integer',
        'patient_id' => 'integer',
        'assigned_user_id' => 'integer',
        'claimed_by_user_id' => 'integer',
        'created_by_user_id' => 'integer',
        'completed_by_user_id' => 'integer',
        'version' => 'integer',
        'due_at' => 'datetime',
        'escalated_at' => 'datetime',
        'completed_at' => 'datetime',
        'cancelled_at' => 'datetime',
        'metadata' => 'array',
    ];

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class, 'branch_id');
    }

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class, 'patient_id');
    }

    public function assignedUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'assigned_user_id');
    }

    public function claimedByUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'claimed_by_user_id');
    }

    public function events(): HasMany
    {
        return $this->hasMany(ActionItemEvent::class, 'action_item_id')->orderBy('id');
    }

    public function notifications(): HasMany
    {
        return $this->hasMany(Notification::class, 'action_item_id');
    }

    public function scopeActive(Builder $query): Builder
    {
        return $query->whereIn('status', self::ACTIVE_STATUSES);
    }

    public function isActive(): bool
    {
        return in_array($this->status, self::ACTIVE_STATUSES, true);
    }

    public function currentOwnerId(): ?int
    {
        return $this->claimed_by_user_id ?: $this->assigned_user_id;
    }
}
