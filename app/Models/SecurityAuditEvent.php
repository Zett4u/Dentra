<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class SecurityAuditEvent extends Model
{
    protected $table = 'security_audit_events';

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'actor_type',
        'actor_id',
        'subject_user_id',
        'action',
        'resource_type',
        'resource_id',
        'patient_id',
        'ip_address',
        'context',
        'occurred_at',
    ];

    protected $casts = [
        'context' => 'array',
        'occurred_at' => 'datetime',
    ];

    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_id');
    }

    public function subjectUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'subject_user_id');
    }
}

