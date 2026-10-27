<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use RuntimeException;

class CommunicationConsentEvent extends Model
{
    use HasFactory;

    public $timestamps = false;

    protected $fillable = [
        'tenant_id',
        'patient_id',
        'channel',
        'event_type',
        'source',
        'actor_user_id',
        'contact_hmac',
        'evidence_ref',
        'occurred_at',
        'created_at',
    ];

    protected $casts = [
        'patient_id' => 'integer',
        'actor_user_id' => 'integer',
        'occurred_at' => 'datetime',
        'created_at' => 'datetime',
    ];

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }

    public function actorUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_user_id');
    }

    public function update(array $attributes = [], array $options = []): bool
    {
        throw new RuntimeException('Consent event records are immutable and cannot be updated.');
    }

    public function delete(): ?bool
    {
        throw new RuntimeException('Consent event records are immutable and cannot be deleted.');
    }
}
