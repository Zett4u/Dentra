<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CommunicationConsent extends Model
{
    use HasFactory;

    protected $fillable = [
        'tenant_id',
        'patient_id',
        'channel',
        'status',
        'contact_hmac',
        'last_event_id',
    ];

    protected $casts = [
        'patient_id' => 'integer',
        'last_event_id' => 'integer',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }

    public function lastEvent(): BelongsTo
    {
        return $this->belongsTo(CommunicationConsentEvent::class, 'last_event_id');
    }

    public function isGranted(): bool
    {
        return $this->status === 'granted';
    }

    public function isWithdrawn(): bool
    {
        return $this->status === 'withdrawn';
    }

    public function isDenied(): bool
    {
        return $this->status === 'denied';
    }
}
