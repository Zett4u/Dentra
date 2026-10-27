<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class TenantSupportAccessGrant extends Model
{
    use HasFactory;

    protected $fillable = [
        'tenant_id',
        'support_user_id',
        'granted_by_user_id',
        'reason',
        'status',
        'granted_at',
        'expires_at',
        'revoked_at',
        'revoked_by_user_id',
    ];

    protected $casts = [
        'granted_at' => 'datetime',
        'expires_at' => 'datetime',
        'revoked_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }

    public function supportUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'support_user_id');
    }

    public function granter(): BelongsTo
    {
        return $this->belongsTo(User::class, 'granted_by_user_id');
    }

    public function revoker(): BelongsTo
    {
        return $this->belongsTo(User::class, 'revoked_by_user_id');
    }

    public function isValid(): bool
    {
        return $this->status === 'active'
            && $this->revoked_at === null
            && $this->expires_at->isFuture();
    }
}
