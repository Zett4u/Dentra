<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class TreatmentPlanItem extends Model
{
    use BelongsToTenant, HasFactory;

    protected $table = 'treatment_plan_items';

    public const ACTIVE_PLAN_STATUSES = ['pending', 'scheduled', 'in_progress'];

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'patient_id',
        'doctor_id',
        'visit_id_completed',
        'linked_ledger_id',
        'legacy_card_id',
        'legacy_plan_item_id',
        'planned_date',
        'completed_date',
        'procedure_name',
        'finding',
        'tooth_number',
        'raw_tooth_token',
        'fee',
        'discount_percent',
        'discount_amount',
        'net_amount',
        'paid_amount',
        'balance',
        'status',
        'raw_legacy_status',
        'is_selected_for_visit',
        'notes',
    ];

    protected $casts = [
        'planned_date' => 'date:Y-m-d',
        'completed_date' => 'date:Y-m-d',
        'fee' => 'decimal:2',
        'discount_percent' => 'decimal:2',
        'discount_amount' => 'decimal:2',
        'net_amount' => 'decimal:2',
        'paid_amount' => 'decimal:2',
        'balance' => 'decimal:2',
        'is_selected_for_visit' => 'boolean',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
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

    public function doctor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'doctor_id');
    }

    public function completedVisit(): BelongsTo
    {
        return $this->belongsTo(PatientVisit::class, 'visit_id_completed');
    }

    public function linkedLedger(): BelongsTo
    {
        return $this->belongsTo(VisitTreatmentLedger::class, 'linked_ledger_id');
    }
}
