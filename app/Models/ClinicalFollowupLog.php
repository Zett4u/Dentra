<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ClinicalFollowupLog extends Model
{
    use BelongsToTenant, HasFactory;

    public $timestamps = false;

    protected $table = 'clinical_followup_logs';

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'clinical_follow_up_id',
        'actor_user_id',
        'action',
        'from_status',
        'to_status',
        'notes',
        'created_at',
    ];

    protected $casts = [
        'created_at' => 'datetime',
    ];

    public function followUp(): BelongsTo
    {
        return $this->belongsTo(ClinicalFollowUp::class, 'clinical_follow_up_id');
    }

    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_user_id');
    }
}

