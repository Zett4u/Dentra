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
    public const STATUS_DECLINED = 'declined';
    public const STATUS_SUPERSEDED = 'superseded';
    public const STATUS_EXPIRED = 'expired';
    public const STATUS_CANCELLED = 'cancelled';

    public const DECISION_CONFIRMED = 'confirmed';
    public const DECISION_DECLINED = 'declined';
    public const DECISION_NEW_AVAILABILITY_REQUESTED = 'new_availability_requested';
    public const DECISION_CANCELLED = 'cancelled';

    protected $table = 'patient_availability_invitations';

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'patient_id',
        'invited_by_user_id',
        'parent_invitation_id',
        'version',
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
        'appointment_id',
        'decision_status',
        'decision_reason',
        'decision_by_user_id',
        'decided_at',
        'used_at',
        'revoked_at',
    ];

    protected $casts = [
        'version' => 'integer',
        'expires_at' => 'datetime',
        'submitted_at' => 'datetime',
        'reviewed_at' => 'datetime',
        'decided_at' => 'datetime',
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

    public function appointment(): BelongsTo
    {
        return $this->belongsTo(Appointment::class, 'appointment_id');
    }

    public function parentInvitation(): BelongsTo
    {
        return $this->belongsTo(self::class, 'parent_invitation_id');
    }

    public function decisionBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'decision_by_user_id');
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
            'decision_status' => $this->decision_status ?? self::DECISION_CANCELLED,
            'decided_at' => $this->decided_at ?? Carbon::now(),
        ]);
    }

    /**
     * Link a confirmed appointment cleanly once clinic finalizes availability.
     */
    public function markConfirmedWithAppointment(int $appointmentId, int $reviewerUserId, ?string $notes = null): void
    {
        $now = Carbon::now();
        $this->update([
            'status' => self::STATUS_REVIEWED,
            'appointment_id' => $appointmentId,
            'reviewed_by_user_id' => $reviewerUserId,
            'reviewed_at' => $this->reviewed_at ?? $now,
            'decision_status' => self::DECISION_CONFIRMED,
            'decision_reason' => $notes ? substr(trim($notes), 0, 500) : $this->decision_reason,
            'decision_by_user_id' => $reviewerUserId,
            'decided_at' => $now,
            'used_at' => $this->used_at ?? $now,
            'revoked_at' => $this->revoked_at ?? $now,
        ]);
    }

    /**
     * Decline an availability request while preserving patient-submitted preferences.
     */
    public function markDeclined(int $actorUserId, ?string $reason = null): void
    {
        $now = Carbon::now();
        $cleanReason = $reason !== null && trim($reason) !== '' ? substr(trim($reason), 0, 500) : null;
        $this->update([
            'status' => self::STATUS_DECLINED,
            'reviewed_by_user_id' => $this->reviewed_by_user_id ?? $actorUserId,
            'reviewed_at' => $this->reviewed_at ?? $now,
            'decision_status' => self::DECISION_DECLINED,
            'decision_reason' => $cleanReason,
            'decision_by_user_id' => $actorUserId,
            'decided_at' => $now,
            'revoked_at' => $this->revoked_at ?? $now,
        ]);
    }

    /**
     * Mark this response as superseded when clinic asks patient for alternative times.
     */
    public function markSupersededForNewRequest(int $actorUserId, ?string $reason = null): void
    {
        $now = Carbon::now();
        $cleanReason = $reason !== null && trim($reason) !== '' ? substr(trim($reason), 0, 500) : null;
        $this->update([
            'status' => self::STATUS_SUPERSEDED,
            'reviewed_by_user_id' => $this->reviewed_by_user_id ?? $actorUserId,
            'reviewed_at' => $this->reviewed_at ?? $now,
            'decision_status' => self::DECISION_NEW_AVAILABILITY_REQUESTED,
            'decision_reason' => $cleanReason,
            'decision_by_user_id' => $actorUserId,
            'decided_at' => $now,
            'revoked_at' => $this->revoked_at ?? $now,
        ]);
    }
}
