<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

class QueueTicket extends Model
{
    use BelongsToTenant, HasFactory, SoftDeletes;

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'dentist_user_id',
        'scheduled_dentist_user_id',
        'patient_id',
        'appointment_id',
        'walk_in_intake_id',
        'queue_date',
        'queue_number',
        'queue_code',
        'status',
        'queue_type',
        'scheduled_start_at',
        'scheduled_end_at',
        'is_walk_in',
        'checked_in_by_user_id',
        'check_in_time',
        'called_at',
        'seated_at',
        'started_at',
        'completed_time',
        'visit_id',
        'cancelled_at',
        'cancelled_by_user_id',
        'cancellation_reason',
        'idempotency_key',
        'revision',
        'notes',
    ];

    protected $casts = [
        'queue_date' => 'date:Y-m-d',
        'queue_number' => 'integer',
        'is_walk_in' => 'boolean',
        'revision' => 'integer',
        'scheduled_start_at' => 'datetime',
        'scheduled_end_at' => 'datetime',
        'check_in_time' => 'datetime',
        'called_at' => 'datetime',
        'seated_at' => 'datetime',
        'started_at' => 'datetime',
        'completed_time' => 'datetime',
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

    public function dentist(): BelongsTo
    {
        return $this->belongsTo(User::class, 'dentist_user_id');
    }

    public function scheduledDentist(): BelongsTo
    {
        return $this->belongsTo(User::class, 'scheduled_dentist_user_id');
    }

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class);
    }

    public function appointment(): BelongsTo
    {
        return $this->belongsTo(Appointment::class);
    }

    public function walkInIntake(): BelongsTo
    {
        return $this->belongsTo(WalkInIntake::class);
    }

    public function checkedInBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'checked_in_by_user_id');
    }

    public function cancelledBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'cancelled_by_user_id');
    }

    public function visit(): BelongsTo
    {
        return $this->belongsTo(PatientVisit::class, 'visit_id');
    }

    public function assignmentLogs(): HasMany
    {
        return $this->hasMany(QueueAssignmentLog::class);
    }

    public function scopeForBranch(Builder $query, int $branchId): Builder
    {
        return $query->where('branch_id', $branchId);
    }

    public function scopeForDay(Builder $query, string $day): Builder
    {
        return $query->where('queue_date', $day);
    }

    public function scopeForDentist(Builder $query, int $dentistUserId): Builder
    {
        return $query->where('dentist_user_id', $dentistUserId);
    }

    public function scopeActive(Builder $query): Builder
    {
        return $query->whereIn('status', ['pending', 'waiting', 'current']);
    }

    public function scopeWaiting(Builder $query): Builder
    {
        return $query->where('status', 'waiting');
    }

    public function scopeCurrent(Builder $query): Builder
    {
        return $query->where('status', 'current');
    }

    public function scopePending(Builder $query): Builder
    {
        return $query->where('status', 'pending');
    }

    public function scopeDone(Builder $query): Builder
    {
        return $query->where('status', 'done');
    }
}
