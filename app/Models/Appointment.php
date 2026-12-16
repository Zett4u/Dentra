<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

class Appointment extends Model
{
    use BelongsToTenant, HasFactory, SoftDeletes;

    public const CAPACITY_CONSUMING_STATUSES = [
        'pending_confirmation',
        'confirmed',
        'checked_in',
        'seated',
        'in_consultation',
        'in_progress',
        'in_chair',
        'in_treatment',
        'started',
        'needs_reschedule',
    ];

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'patient_id',
        'dentist_user_id',
        'scheduling_type',
        'purpose',
        'appointment_day',
        'scheduled_start_at',
        'scheduled_end_at',
        'duration_minutes',
        'status',
        'revision',
        'notes',
        'booked_by_user_id',
        'cancelled_at',
        'cancelled_by_user_id',
        'cancellation_reason',
    ];

    protected $casts = [
        'appointment_day' => 'date:Y-m-d',
        'scheduled_start_at' => 'datetime',
        'scheduled_end_at' => 'datetime',
        'duration_minutes' => 'integer',
        'cancelled_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
        'deleted_at' => 'datetime',
    ];

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class);
    }

    public function dentist(): BelongsTo
    {
        return $this->belongsTo(User::class, 'dentist_user_id');
    }

    public function bookedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'booked_by_user_id');
    }

    public function cancelledBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'cancelled_by_user_id');
    }

    public function walkInIntakes(): HasMany
    {
        return $this->hasMany(WalkInIntake::class);
    }

    public function visits(): HasMany
    {
        return $this->hasMany(PatientVisit::class, 'appointment_id');
    }

    public function statusHistories(): HasMany
    {
        return $this->hasMany(AppointmentStatusHistory::class);
    }

    public function queueTickets(): HasMany
    {
        return $this->hasMany(QueueTicket::class);
    }

    public function tokens(): HasMany
    {
        return $this->hasMany(AppointmentToken::class);
    }

    public function rescheduleRequests(): HasMany
    {
        return $this->hasMany(AppointmentRescheduleRequest::class);
    }

    public function pendingRescheduleRequest()
    {
        return $this->hasOne(AppointmentRescheduleRequest::class)
            ->where('status', AppointmentRescheduleRequest::STATUS_PENDING)
            ->latestOfMany('id');
    }

    public function activeConfirmationToken()
    {
        return $this->hasOne(AppointmentToken::class)
            ->where('token_type', 'confirm')
            ->whereNull('used_at')
            ->whereNull('revoked_at')
            ->where('expires_at', '>', now());
    }

    public function activeQueueTicket()
    {
        return $this->hasOne(QueueTicket::class)->whereIn('status', ['pending', 'waiting', 'current']);
    }

    public function scopeActive(Builder $query): Builder
    {
        return $query->whereNotIn('status', ['cancelled', 'no_show']);
    }

    public function scopeOpenOrInFlight(Builder $query): Builder
    {
        return $query->whereNotIn('status', ['cancelled', 'no_show', 'completed']);
    }

    public function scopeForDentist(Builder $query, int $dentistUserId): Builder
    {
        return $query->where('dentist_user_id', $dentistUserId);
    }

    public function scopeForBranch(Builder $query, int $branchId): Builder
    {
        return $query->where('branch_id', $branchId);
    }

    public function scopeForDay(Builder $query, string $day): Builder
    {
        return $query->where('appointment_day', $day);
    }

    public function scopeConsumesBranchCapacity(Builder $query): Builder
    {
        return $query->whereIn('status', self::CAPACITY_CONSUMING_STATUSES)
            ->whereNotNull('scheduled_start_at')
            ->whereNotNull('scheduled_end_at');
    }

    public function getDurationMinutesResolved(): ?int
    {
        if (! empty($this->duration_minutes) && (int) $this->duration_minutes > 0) {
            return (int) $this->duration_minutes;
        }
        if ($this->scheduled_start_at && $this->scheduled_end_at) {
            return max(1, (int) $this->scheduled_start_at->diffInMinutes($this->scheduled_end_at));
        }

        return null;
    }

    public function formatTimeRangeLabel(string $openLabel = 'Open', string $emptyLabel = 'Queue'): string
    {
        if ($this->scheduling_type === 'open_time') {
            return $openLabel;
        }

        if ($this->scheduled_start_at) {
            $start = $this->scheduled_start_at->format('h:i A');
            return $this->scheduled_end_at
                ? "{$start} – {$this->scheduled_end_at->format('h:i A')}"
                : $start;
        }

        return $emptyLabel;
    }

    public function isActive(): bool
    {
        return ! in_array($this->status, ['cancelled', 'no_show'], true);
    }
}
