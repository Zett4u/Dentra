<?php

namespace App\Models;

use App\Services\Crypto\CryptoService;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;

class User extends Authenticatable
{
    use HasFactory, Notifiable, SoftDeletes;

    protected $fillable = [
        'first_name',
        'middle_name',
        'last_name',
        'suffix',
        'email_ciphertext',
        'email_lookup_hmac',
        'phone_ciphertext',
        'phone_lookup_hmac',
        'role',
        'status',
        'password',
    ];

    protected $hidden = [
        'password',
        'remember_token',
        'email_ciphertext',
        'phone_ciphertext',
    ];

    protected $casts = [
        'password' => 'hashed',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
        'deleted_at' => 'datetime',
    ];

    public function externalIdentities(): HasMany
    {
        return $this->hasMany(ExternalIdentity::class);
    }

    public function tenantMemberships(): HasMany
    {
        return $this->hasMany(TenantMembership::class);
    }

    public function tenants(): BelongsToMany
    {
        return $this->belongsToMany(Tenant::class, 'tenant_memberships')
            ->withPivot(['role', 'status', 'joined_at'])
            ->withTimestamps();
    }

    public function branchMemberships(): HasMany
    {
        return $this->hasMany(BranchMembership::class);
    }

    public function branches(): BelongsToMany
    {
        return $this->belongsToMany(Branch::class, 'branch_memberships')
            ->withPivot(['role', 'status'])
            ->withTimestamps();
    }

    public function getFullNameAttribute(): string
    {
        return trim("{$this->first_name} {$this->middle_name} {$this->last_name} {$this->suffix}");
    }

    public function setEmailAddress(string $email): self
    {
        $crypto = app(CryptoService::class);
        $this->email_ciphertext = $crypto->encryptEnvelope($email, 'EMAIL_ENC_KEY_V1');
        $this->email_lookup_hmac = $crypto->computeLookupHmac($email, 'EMAIL_LOOKUP_KEY_V1');

        return $this;
    }

    public function getEmailAddress(): ?string
    {
        if (empty($this->email_ciphertext)) {
            return null;
        }

        $crypto = app(CryptoService::class);

        return $crypto->decryptEnvelope($this->email_ciphertext);
    }

    public function setPhoneNumber(string $phone): self
    {
        $crypto = app(CryptoService::class);
        $this->phone_ciphertext = $crypto->encryptEnvelope($phone, 'PHONE_ENC_KEY_V1');
        $this->phone_lookup_hmac = $crypto->computeLookupHmac($phone, 'PHONE_LOOKUP_KEY_V1');

        return $this;
    }

    public function getPhoneNumber(): ?string
    {
        if (empty($this->phone_ciphertext)) {
            return null;
        }

        $crypto = app(CryptoService::class);

        return $crypto->decryptEnvelope($this->phone_ciphertext);
    }

    public static function findByEmail(string $email): ?self
    {
        $crypto = app(CryptoService::class);
        $hmac = $crypto->computeLookupHmac($email, 'EMAIL_LOOKUP_KEY_V1');

        return static::where('email_lookup_hmac', $hmac)->first();
    }

    public function getActiveTenantMembership(int $tenantId): ?TenantMembership
    {
        return $this->tenantMemberships()
            ->where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->first();
    }

    public function getActiveBranchMembership(int $tenantId, int $branchId): ?BranchMembership
    {
        return $this->branchMemberships()
            ->where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('status', 'active')
            ->first();
    }
}
