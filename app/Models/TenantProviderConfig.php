<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class TenantProviderConfig extends Model
{
    use HasFactory;

    protected $fillable = [
        'tenant_id',
        'channel',
        'driver',
        'mode',
        'priority',
        'provider_account_id',
        'sender_identity',
        'status',
    ];

    protected $casts = [
        'priority' => 'integer',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }

    public function credentials(): HasMany
    {
        return $this->hasMany(TenantProviderCredential::class, 'provider_config_id');
    }

    public function activeCredential(): ?TenantProviderCredential
    {
        return $this->credentials()
            ->whereIn('lifecycle', ['active', 'active_rotating'])
            ->orderBy('credential_version', 'desc')
            ->first();
    }
}
