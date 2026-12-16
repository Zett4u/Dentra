<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AppointmentRescheduleRequest extends Model
{
    use BelongsToTenant, HasFactory;

    public const STATUS_PENDING = 'pending';

    public const STATUS_APPROVED = 'approved';

    public const STATUS_REJECTED = 'rejected';

    public const STATUS_CANCELLED = 'cancelled';

    public const STATUS_EXPIRED = 'expired';

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'appointment_id',
        'appointment_token_id',
        'patient_id',
        'scheduling_type',
        'original_day',
        'original_start_at',
        'original_end_at',
        'original_duration_minutes',
        'original_status',
        'expected_revision',
        'requested_day',
        'requested_start_at',
        'requested_end_at',
        'time_changed',
        'status',
        'patient_reason',
        'rejection_reason',
        'reviewed_by_user_id',
        'reviewed_at',
    ];

    protected $casts = [
        'original_day' => 'date:Y-m-d',
        'requested_day' => 'date:Y-m-d',
        'original_start_at' => 'datetime',
        'original_end_at' => 'datetime',
        'requested_start_at' => 'datetime',
        'requested_end_at' => 'datetime',
        'time_changed' => 'boolean',
        'original_duration_minutes' => 'integer',
        'expected_revision' => 'integer',
        'reviewed_at' => 'datetime',
    ];

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    public function appointment(): BelongsTo
    {
        return $this->belongsTo(Appointment::class);
    }

    public function token(): BelongsTo
    {
        return $this->belongsTo(AppointmentToken::class, 'appointment_token_id');
    }

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class);
    }

    public function reviewer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reviewed_by_user_id');
    }
}
