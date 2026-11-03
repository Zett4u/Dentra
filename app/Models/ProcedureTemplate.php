<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ProcedureTemplate extends Model
{
    use BelongsToTenant, HasFactory;

    protected $table = 'procedure_templates';

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'doctor_id',
        'trigger_keyword',
        'finding_text',
        'default_fee',
        'clinical_summary',
        'tooth_number_hint',
        'sort_order',
        'is_active',
    ];

    protected $casts = [
        'default_fee' => 'decimal:2',
        'sort_order' => 'integer',
        'is_active' => 'boolean',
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

    public function doctor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'doctor_id');
    }
}

