<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class DentistProfile extends Model
{
    use HasFactory;

    protected $fillable = [
        'tenant_id',
        'user_id',
        'license_number',
        'verification_status',
        'specialization',
        'can_prescribe',
        'can_supervise',
        'verified_at',
        'verified_by_user_id',
        'status',
    ];

    protected $casts = [
        'can_prescribe' => 'boolean',
        'can_supervise' => 'boolean',
        'verified_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function verifiedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'verified_by_user_id');
    }

    public function isVerified(): bool
    {
        return $this->verification_status === 'verified' && $this->status === 'active';
    }

    public function verify(User $verifier): void
    {
        $this->update([
            'verification_status' => 'verified',
            'verified_at' => now(),
            'verified_by_user_id' => $verifier->id,
            'status' => 'active',
        ]);
    }

    public function revoke(User $revoker): void
    {
        $this->update([
            'verification_status' => 'revoked',
            'status' => 'inactive',
        ]);
    }

    public function suspend(): void
    {
        $this->update([
            'verification_status' => 'suspended',
            'status' => 'suspended',
        ]);
    }
}
