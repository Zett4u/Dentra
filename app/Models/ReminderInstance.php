<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class ReminderInstance extends Model
{
    use HasFactory;

    protected $fillable = [
        'tenant_id',
        'appointment_id',
        'appointment_version',
        'rule_id',
        'scheduled_for',
        'status',
        'metadata',
    ];

    protected $casts = [
        'appointment_id' => 'integer',
        'appointment_version' => 'integer',
        'scheduled_for' => 'datetime',
        'metadata' => 'array',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class, 'tenant_id');
    }

    public function deliveries(): HasMany
    {
        return $this->hasMany(NotificationDelivery::class, 'reminder_instance_id');
    }

    public function scopeDue(Builder $query): Builder
    {
        return $query->where('status', 'scheduled')
            ->where('scheduled_for', '<=', now());
    }

    public function scopeForAppointment(Builder $query, int $appointmentId, ?int $version = null): Builder
    {
        $query->where('appointment_id', $appointmentId);

        if ($version !== null) {
            $query->where('appointment_version', $version);
        }

        return $query;
    }

    public function isScheduled(): bool
    {
        return $this->status === 'scheduled';
    }

    public function isExecuting(): bool
    {
        return $this->status === 'executing';
    }

    public function isCompleted(): bool
    {
        return $this->status === 'completed';
    }

    public function isCancelled(): bool
    {
        return $this->status === 'cancelled';
    }

    public function isInvalidated(): bool
    {
        return $this->status === 'invalidated';
    }

    public function cancel(): bool
    {
        return $this->update(['status' => 'cancelled']);
    }

    public function invalidate(): bool
    {
        return $this->update(['status' => 'invalidated']);
    }

    public function complete(): bool
    {
        return $this->update(['status' => 'completed']);
    }
}
