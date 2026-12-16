<?php

namespace App\Models;

use App\Traits\BelongsToTenant;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class AppointmentStatusHistory extends Model
{
    use BelongsToTenant, HasFactory;

    public $timestamps = false;

    protected $table = 'appointment_status_histories';

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'appointment_id',
        'from_status',
        'to_status',
        'actor_user_id',
        'actor_type',
        'actor_patient_id',
        'source',
        'revision',
        'reason_code',
        'notes',
        'created_at',
    ];

    protected $casts = [
        'created_at' => 'datetime',
        'revision' => 'integer',
        'actor_patient_id' => 'integer',
    ];

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class);
    }

    public function appointment(): BelongsTo
    {
        return $this->belongsTo(Appointment::class);
    }

    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_user_id');
    }

    public function actorPatient(): BelongsTo
    {
        return $this->belongsTo(Patient::class, 'actor_patient_id');
    }

    public function resolveActorLabel(string $fallback = 'System'): string
    {
        if ($this->actor_type === 'patient') {
            return 'Patient (Email Link)';
        }

        return $this->actor?->name ?? $fallback;
    }
}
