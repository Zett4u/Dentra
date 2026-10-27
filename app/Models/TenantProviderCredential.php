<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class TenantProviderCredential extends Model
{
    use HasFactory;

    protected $fillable = [
        'provider_config_id',
        'credential_version',
        'encryption_algorithm',
        'key_purpose',
        'key_version',
        'credentials_enc',
        'lifecycle',
        'rotation_initiated_at',
        'retiring_at',
        'revoked_at',
    ];

    protected $casts = [
        'credential_version' => 'integer',
        'rotation_initiated_at' => 'datetime',
        'retiring_at' => 'datetime',
        'revoked_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    public function providerConfig(): BelongsTo
    {
        return $this->belongsTo(TenantProviderConfig::class, 'provider_config_id');
    }

    public function isActive(): bool
    {
        return $this->lifecycle === 'active';
    }

    public function isRetiring(): bool
    {
        return $this->lifecycle === 'retiring';
    }

    public function isRevoked(): bool
    {
        return $this->lifecycle === 'revoked';
    }
}
