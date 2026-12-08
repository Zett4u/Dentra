<?php

namespace App\Models;

use App\Domains\Notification\Services\TransactionalEmailService;
use App\Services\Crypto\CryptoService;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

class WorkforceInvitation extends Model
{
    use HasFactory;

    protected $fillable = [
        'uuid',
        'tenant_id',
        'invited_by_user_id',
        'email_ciphertext',
        'email_lookup_hmac',
        'email_masked',
        'first_name',
        'last_name',
        'role',
        'staff_category',
        'custom_role_id',
        'branch_ids',
        'primary_branch_id',
        'capability_overrides',
        'license_number',
        'specialization',
        'token_hash',
        'central_invitation_uuid',
        'status',
        'expires_at',
        'accepted_at',
        'accepted_by_user_id',
        'revoked_at',
        'revoked_by_user_id',
        'revocation_reason',
        'resend_count',
        'sent_count',
        'email',
        'last_sent_at',
    ];

    protected $hidden = [
        'email_ciphertext',
        'email_lookup_hmac',
        'token_hash',
    ];

    protected $casts = [
        'custom_role_id' => 'integer',
        'branch_ids' => 'array',
        'capability_overrides' => 'array',
        'expires_at' => 'datetime',
        'accepted_at' => 'datetime',
        'revoked_at' => 'datetime',
        'last_sent_at' => 'datetime',
        'resend_count' => 'integer',
    ];

    protected static function booted(): void
    {
        static::creating(function (WorkforceInvitation $inv): void {
            if (empty($inv->uuid)) {
                $inv->uuid = (string) Str::uuid();
            }
        });
    }

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }

    public function customRole(): BelongsTo
    {
        return $this->belongsTo(CustomRole::class, 'custom_role_id');
    }

    public function inviter(): BelongsTo
    {
        return $this->belongsTo(User::class, 'invited_by_user_id');
    }

    public function invitedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'invited_by_user_id');
    }

    public function primaryBranch(): BelongsTo
    {
        return $this->belongsTo(Branch::class, 'primary_branch_id')->withoutGlobalScopes();
    }

    public function acceptedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'accepted_by_user_id');
    }

    public function revokedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'revoked_by_user_id');
    }

    public function setEmailAttribute(?string $email): void
    {
        if ($email !== null && $email !== '') {
            $this->setEmailAddress($email);
        }
    }

    public function getEmailAttribute(): ?string
    {
        return $this->getEmailAddress() ?? $this->email_masked;
    }

    public function getSentCountAttribute(): int
    {
        return (int) ($this->attributes['resend_count'] ?? 1);
    }

    public function setSentCountAttribute(int $value): void
    {
        $this->attributes['resend_count'] = $value;
    }

    public static function normalizeEmail(string $email): string
    {
        return strtolower(trim($email));
    }

    public function setEmailAddress(string $email): self
    {
        $normalized = strtolower(trim($email));
        $crypto = app(CryptoService::class);
        $this->email_ciphertext = $crypto->encryptEnvelope($normalized, 'EMAIL_ENC_KEY_V1');
        $this->email_lookup_hmac = $crypto->computeLookupHmac($normalized, 'EMAIL_LOOKUP_KEY_V1');
        $this->email_masked = TransactionalEmailService::maskEmail($normalized);

        return $this;
    }

    public function getEmailAddress(): ?string
    {
        if (empty($this->email_ciphertext)) {
            return null;
        }

        try {
            return app(CryptoService::class)->decryptEnvelope($this->email_ciphertext);
        } catch (\Throwable) {
            return null;
        }
    }

    public static function computeEmailHmac(string $email): string
    {
        return app(CryptoService::class)->computeLookupHmac(strtolower(trim($email)), 'EMAIL_LOOKUP_KEY_V1');
    }

    public function isExpired(): bool
    {
        return $this->expires_at !== null && $this->expires_at->isPast();
    }

    public function isPendingValid(): bool
    {
        return $this->status === 'pending' && ! $this->isExpired() && $this->revoked_at === null && $this->accepted_at === null;
    }
}
