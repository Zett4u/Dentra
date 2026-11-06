<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class ClinicalFollowUp extends Model
{
    use BelongsToTenant, HasFactory;

    public const TYPE_POST_TREATMENT = 'post_treatment';

    public const TYPE_TREATMENT_PLAN = 'treatment_plan';

    public const TYPE_RECALL = 'recall';

    public const TYPE_CONFIRMATION = 'confirmation';

    public const TYPE_MISSED_VISIT = 'missed_visit';

    public const TYPE_BALANCE_FOLLOWUP = 'balance_followup';

    public const STATUS_SCHEDULED = 'scheduled';

    public const STATUS_CONTACTED = 'contacted';

    public const STATUS_AWAITING_RESPONSE = 'awaiting_response';

    public const STATUS_CONFIRMED = 'confirmed';

    public const STATUS_COMPLETED = 'completed';

    public const STATUS_DECLINED = 'declined';

    public const STATUS_CANCELLED = 'cancelled';

    protected $table = 'clinical_follow_ups';

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'patient_id',
        'source_visit_id',
        'source_appointment_id',
        'linked_appointment_id',
        'responsible_user_id',
        'created_by_user_id',
        'followup_type',
        'recommended_due_date',
        'interval_label',
        'status',
        'notes',
        'outcome_notes',
        'cancellation_reason',
        'last_contacted_at',
        'patient_response_at',
        'last_reminded_at',
        'reminder_count',
        'completed_at',
        'cancelled_at',
        'idempotency_key',
    ];

    protected $casts = [
        'recommended_due_date' => 'date:Y-m-d',
        'last_contacted_at' => 'datetime',
        'patient_response_at' => 'datetime',
        'last_reminded_at' => 'datetime',
        'reminder_count' => 'integer',
        'completed_at' => 'datetime',
        'cancelled_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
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

    public function sourceVisit(): BelongsTo
    {
        return $this->belongsTo(PatientVisit::class, 'source_visit_id');
    }

    public function sourceAppointment(): BelongsTo
    {
        return $this->belongsTo(Appointment::class, 'source_appointment_id');
    }

    public function linkedAppointment(): BelongsTo
    {
        return $this->belongsTo(Appointment::class, 'linked_appointment_id');
    }

    public function responsibleUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'responsible_user_id');
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by_user_id');
    }

    public function logs(): HasMany
    {
        return $this->hasMany(ClinicalFollowupLog::class, 'clinical_follow_up_id')->orderByDesc('created_at');
    }
}

