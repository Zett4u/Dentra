<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PatientToothRecord extends Model
{
    use BelongsToTenant, HasFactory;

    protected $table = 'patient_tooth_records';

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'patient_id',
        'visit_id',
        'linked_ledger_id',
        'tooth_number',
        'dentition_type',
        'surface',
        'condition',
        'treatment_status',
        'procedure_name',
        'severity',
        'notes',
        'recorded_by_user_id',
        'recorded_at',
        'is_active',
    ];

    protected $casts = [
        'tooth_number' => 'integer',
        'recorded_at' => 'datetime',
        'is_active' => 'boolean',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class, 'patient_id');
    }

    public function visit(): BelongsTo
    {
        return $this->belongsTo(PatientVisit::class, 'visit_id');
    }

    public function recordedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'recorded_by_user_id');
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class, 'branch_id');
    }
}

