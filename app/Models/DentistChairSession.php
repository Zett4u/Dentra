<?php

namespace App\Models;

use App\Models\Concerns\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class DentistChairSession extends Model
{
    use BelongsToTenant, HasFactory;

    protected $table = 'dentist_chair_sessions';

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'dentist_user_id',
        'chair_number',
        'status',
        'queue_ticket_id',
        'patient_id',
        'visit_id',
        'occupied_at',
        'released_at',
    ];

    protected $casts = [
        'occupied_at' => 'datetime',
        'released_at' => 'datetime',
        'chair_number' => 'integer',
    ];

    public function dentist(): BelongsTo
    {
        return $this->belongsTo(User::class, 'dentist_user_id');
    }

    public function queueTicket(): BelongsTo
    {
        return $this->belongsTo(QueueTicket::class, 'queue_ticket_id');
    }

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class, 'patient_id');
    }

    public function visit(): BelongsTo
    {
        return $this->belongsTo(PatientVisit::class, 'visit_id');
    }
}

