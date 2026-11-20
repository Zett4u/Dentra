<?php

namespace App\Models;

use Carbon\Carbon;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PatientAvailabilityInvitation extends Model
{
    public const STATUS_PENDING = 'pending';
    public const STATUS_SUBMITTED = 'submitted';
    public const STATUS_REVIEWED = 'reviewed';
    public const STATUS_EXPIRED = 'expired';
    public const STATUS_CANCELLED = 'cancelled';

    protected $table = 'patient_availability_invitations';

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'patient_id',
        'invited_by_user_id',
        'token_hash',
        'expires_at',
        'status',
        'today_morning',
        'today_afternoon',
        'today_evening',
        'preferred_dates',
        'patient_notes',
        'submitted_at',
        'reviewed_by_user_id',
        'reviewed_at',
        'used_at',
        'revoked_at',
    ];

    protected $casts = [
        'expires_at' => 'datetime',
        'submitted_at' => 'datetime',
        'reviewed_at' => 'datetime',
        'used_at' => 'datetime',
        'revoked_at' => 'datetime',
        'today_morning' => 'boolean',
        'today_afternoon' => 'boolean',
        'today_evening' => 'boolean',
        'preferred_dates' => 'array',
    ];

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class, 'tenant_id');
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class, 'branch_id');
    }

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class, 'patient_id');
    }

    public function invitedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'invited_by_user_id');
    }

    public function reviewedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reviewed_by_user_id');
    }

    public function scopeActive(Builder $query): Builder
    {
        return $query->whereNull('revoked_at')
            ->where('expires_at', '>', Carbon::now())
            ->whereIn('status', [self::STATUS_PENDING, self::STATUS_SUBMITTED, self::STATUS_REVIEWED]);
    }

    public function scopePending(Builder $query): Builder
    {
        return $query->where('status', self::STATUS_PENDING);
    }

    public function scopeSubmitted(Builder $query): Builder
    {
        return $query->where('status', self::STATUS_SUBMITTED);
    }

    public function scopeReviewed(Builder $query): Builder
    {
        return $query->where('status', self::STATUS_REVIEWED);
    }

    public function scopeForHash(Builder $query, string $hash): Builder
    {
        return $query->where('token_hash', $hash);
    }

    public function isExpired(): bool
    {
        return $this->expires_at !== null && $this->expires_at->isPast();
    }

    public function isUsable(): bool
    {
        return ! $this->isExpired()
            && $this->revoked_at === null
            && $this->used_at === null
            && in_array($this->status, [self::STATUS_PENDING, self::STATUS_SUBMITTED, self::STATUS_REVIEWED], true);
    }

    public function markSubmitted(
        bool $morning,
        bool $afternoon,
        bool $evening,
        ?array $preferredDates = null,
        ?string $notes = null
    ): void {
        $this->update([
            'today_morning' => $morning,
            'today_afternoon' => $afternoon,
            'today_evening' => $evening,
            'preferred_dates' => $preferredDates,
            'patient_notes' => $notes,
            'submitted_at' => Carbon::now(),
            'status' => self::STATUS_SUBMITTED,
        ]);
    }

    public function markReviewed(int $reviewerUserId): void
    {
        $this->update([
            'reviewed_by_user_id' => $reviewerUserId,
            'reviewed_at' => Carbon::now(),
            'status' => self::STATUS_REVIEWED,
        ]);
    }

    public function revoke(): void
    {
        $this->update([
            'revoked_at' => Carbon::now(),
            'status' => self::STATUS_CANCELLED,
        ]);
    }
}
