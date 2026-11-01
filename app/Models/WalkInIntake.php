<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

class WalkInIntake extends Model
{
    use BelongsToTenant, HasFactory, SoftDeletes;

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'patient_id',
        'appointment_id',
        'preferred_dentist_user_id',
        'arrival_day',
        'arrived_at',
        'intake_status',
        'source',
        'notes',
        'recorded_by_user_id',
        'idempotency_key',
    ];

    protected $casts = [
        'arrival_day' => 'date:Y-m-d',
        'arrived_at' => 'datetime',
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

    public function appointment(): BelongsTo
    {
        return $this->belongsTo(Appointment::class);
    }

    public function queueTickets(): \Illuminate\Database\Eloquent\Relations\HasMany
    {
        return $this->hasMany(QueueTicket::class);
    }

    public function preferredDentist(): BelongsTo
    {
        return $this->belongsTo(User::class, 'preferred_dentist_user_id');
    }

    public function recordedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'recorded_by_user_id');
    }

    public function scopeForBranch(Builder $query, int $branchId): Builder
    {
        return $query->where('branch_id', $branchId);
    }

    public function scopeForDay(Builder $query, string $day): Builder
    {
        return $query->whereDate('arrival_day', $day);
    }

    public function scopePending(Builder $query): Builder
    {
        return $query->where('intake_status', 'pending_intake');
    }
}
