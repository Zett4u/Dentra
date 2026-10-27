<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class TenantMessageQuota extends Model
{
    use HasFactory;

    protected $fillable = [
        'tenant_id',
        'channel',
        'period_start',
        'quota_limit',
        'attempt_count',
        'successful_submission_count',
        'provider_billable_count',
        'delivery_confirmed_count',
    ];

    protected $casts = [
        'period_start' => 'date',
        'quota_limit' => 'integer',
        'attempt_count' => 'integer',
        'successful_submission_count' => 'integer',
        'provider_billable_count' => 'integer',
        'delivery_confirmed_count' => 'integer',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }
}
