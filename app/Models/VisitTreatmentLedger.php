<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class VisitTreatmentLedger extends Model
{
    use BelongsToTenant, HasFactory;

    protected $table = 'visit_treatment_ledgers';

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'patient_id',
        'doctor_id',
        'visit_id',
        'ledger_date',
        'tooth_number',
        'finding',
        'remarks',
        'fee',
        'discount_amount',
        'paid_amount',
        'previous_balance',
        'status',
        'tdy',
        'signed_by_user_id',
        'sort_order',
        'is_deleted',
        'deleted_at',
        'deleted_by_user_id',
    ];

    public const NON_COLLECTIBLE_STATUSES = ['cancelled', 'planned', 'scheduled', 'archived'];

    public static function isNonCollectibleStatus(?string $status): bool
    {
        return in_array(strtolower(trim((string) ($status ?? ''))), self::NON_COLLECTIBLE_STATUSES, true);
    }

    protected $casts = [
        'ledger_date' => 'date:Y-m-d',
        'fee' => 'decimal:2',
        'discount_amount' => 'decimal:2',
        'paid_amount' => 'decimal:2',
        'previous_balance' => 'decimal:2',
        'sort_order' => 'integer',
        'tdy' => 'boolean',
        'is_deleted' => 'boolean',
        'deleted_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    public function visit(): BelongsTo
    {
        return $this->belongsTo(PatientVisit::class, 'visit_id');
    }

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class, 'patient_id');
    }

    public function doctor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'doctor_id');
    }

    public function signer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'signed_by_user_id');
    }

    public function editLogs(): HasMany
    {
        return $this->hasMany(LedgerEditLog::class, 'ledger_id');
    }
}

