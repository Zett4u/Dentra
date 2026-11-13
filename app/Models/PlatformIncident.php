<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class PlatformIncident extends Model
{
    use HasFactory;

    protected $table = 'platform_incidents';

    protected $fillable = [
        'incident_number',
        'title',
        'category',
        'severity',
        'status',
        'assigned_user_id',
        'created_by_user_id',
        'description',
        'impact_summary',
        'root_cause',
        'mitigation_notes',
        'started_at',
        'resolved_at',
    ];

    protected $casts = [
        'started_at' => 'datetime',
        'resolved_at' => 'datetime',
    ];

    public function assignedUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'assigned_user_id');
    }

    public function createdByUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by_user_id');
    }

    public function updates(): HasMany
    {
        return $this->hasMany(PlatformIncidentUpdate::class, 'incident_id')->orderBy('created_at', 'asc');
    }
}

