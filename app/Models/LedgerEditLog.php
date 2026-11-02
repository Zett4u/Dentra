<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class LedgerEditLog extends Model
{
    use BelongsToTenant, HasFactory;

    protected $table = 'ledger_edit_logs';

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'ledger_id',
        'visit_id',
        'patient_id',
        'doctor_id',
        'field_changed',
        'old_value',
        'new_value',
        'edit_reason',
        'edited_by_user_id',
    ];

    public function ledger(): BelongsTo
    {
        return $this->belongsTo(VisitTreatmentLedger::class, 'ledger_id');
    }

    public function editor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'edited_by_user_id');
    }
}

