<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\SoftDeletes;

class PatientVisit extends Model
{
    use BelongsToTenant, HasFactory, SoftDeletes;

    protected $table = 'patient_visits';

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'patient_id',
        'doctor_id',
        'treating_doctor_id',
        'appointment_id',
        'queue_ticket_id',
        'status',
        'visit_type',
        'started_at',
        'completed_at',
        'chief_complaint',
        'clinical_summary',
        'notes',
        'follow_up_decision',
        'follow_up_date',
        'follow_up_notes',
        'follow_up_appointment_id',
        'receipt_number',
        'total_billed',
        'total_paid',
        'balance_due',
    ];

    protected $casts = [
        'started_at' => 'datetime',
        'completed_at' => 'datetime',
        'follow_up_date' => 'date',
        'total_billed' => 'decimal:2',
        'total_paid' => 'decimal:2',
        'balance_due' => 'decimal:2',
    ];

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class, 'patient_id');
    }

    public function scheduledDoctor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'doctor_id');
    }

    public function treatingDoctor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'treating_doctor_id');
    }

    public function appointment(): BelongsTo
    {
        return $this->belongsTo(Appointment::class, 'appointment_id');
    }

    public function queueTicket(): BelongsTo
    {
        return $this->belongsTo(QueueTicket::class, 'queue_ticket_id');
    }

    public function clinicalNote(): HasOne
    {
        return $this->hasOne(ClinicalNote::class, 'visit_id');
    }

    public function followUpAppointment(): BelongsTo
    {
        return $this->belongsTo(Appointment::class, 'follow_up_appointment_id');
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class, 'branch_id');
    }

    public function treatmentLedgers(): HasMany
    {
        return $this->hasMany(VisitTreatmentLedger::class, 'visit_id')
            ->where('is_deleted', false)
            ->orderBy('sort_order')
            ->orderBy('id');
    }

    public function attachments(): HasMany
    {
        return $this->hasMany(VisitAttachment::class, 'visit_id')->orderBy('created_at', 'asc');
    }
}
