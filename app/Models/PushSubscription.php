<?php

namespace App\Models;

use App\Domains\Notification\Services\CredentialEncryptionService;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Casts\Attribute;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Facades\Crypt;

class PushSubscription extends Model
{
    use HasFactory;

    protected $fillable = [
        'tenant_id',
        'user_id',
        'branch_id',
        'device_name',
        'user_agent',
        'endpoint',
        'public_key',
        'auth_token',
        'content_encoding',
        'status',
        'last_seen_at',
        'last_success_at',
        'last_failure_at',
        'last_error',
        'consecutive_failures',
        'revoked_at',
    ];

    protected $hidden = [
        'public_key',
        'auth_token',
    ];

    protected $casts = [
        'tenant_id' => 'integer',
        'user_id' => 'integer',
        'branch_id' => 'integer',
        'consecutive_failures' => 'integer',
        'last_seen_at' => 'datetime',
        'last_success_at' => 'datetime',
        'last_failure_at' => 'datetime',
        'revoked_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    protected function publicKey(): Attribute
    {
        return $this->encryptedSecretAttribute();
    }

    protected function authToken(): Attribute
    {
        return $this->encryptedSecretAttribute();
    }

    private function encryptedSecretAttribute(): Attribute
    {
        return Attribute::make(
            get: static function (?string $value): ?string {
                if ($value === null || $value === '') {
                    return $value;
                }

                try {
                    return Crypt::decryptString($value);
                } catch (DecryptException) {
                    return $value;
                }
            },
            set: static function (?string $value): ?string {
                if ($value === null || $value === '') {
                    return $value;
                }

                return Crypt::encryptString($value);
            }
        );
    }

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class, 'tenant_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Branch::class, 'branch_id');
    }

    public function scopeForTenant(Builder $query, int $tenantId): Builder
    {
        return $query->where('tenant_id', $tenantId);
    }

    public function scopeActive(Builder $query): Builder
    {
        return $query->where('status', 'active')->whereNull('revoked_at');
    }

    public function scopeForUser(Builder $query, int $userId): Builder
    {
        return $query->where('user_id', $userId);
    }

    public function isActive(): bool
    {
        return $this->status === 'active' && $this->revoked_at === null;
    }

    public function markActive(): bool
    {
        return $this->update([
            'status' => 'active',
            'consecutive_failures' => 0,
            'last_error' => null,
            'revoked_at' => null,
            'last_seen_at' => now(),
        ]);
    }

    public function markDeliverySuccess(): bool
    {
        $now = now();

        return $this->update([
            'status' => 'active',
            'consecutive_failures' => 0,
            'last_error' => null,
            'last_success_at' => $now,
            'last_seen_at' => $now,
        ]);
    }

    public function recordDeliveryFailure(string $reason, bool $permanent = false, int $maxFailures = 5): bool
    {
        $sanitized = mb_substr(CredentialEncryptionService::sanitizeError($reason) ?? $reason, 0, 500);
        $nextFailures = min(255, ((int) $this->consecutive_failures) + 1);
        $now = now();

        if ($permanent) {
            return $this->update([
                'status' => 'revoked',
                'consecutive_failures' => $nextFailures,
                'last_failure_at' => $now,
                'last_error' => $sanitized,
                'revoked_at' => $now,
            ]);
        }

        $nextStatus = $nextFailures >= max(1, $maxFailures) ? 'failing' : $this->status;

        return $this->update([
            'status' => $nextStatus === 'revoked' ? 'revoked' : $nextStatus,
            'consecutive_failures' => $nextFailures,
            'last_failure_at' => $now,
            'last_error' => $sanitized,
        ]);
    }

    public function markFailing(): bool
    {
        return $this->update([
            'status' => 'failing',
            'last_failure_at' => now(),
        ]);
    }

    public function markRevoked(?string $reason = null): bool
    {
        $now = now();
        $attrs = [
            'status' => 'revoked',
            'revoked_at' => $now,
        ];

        if ($reason !== null && $reason !== '') {
            $attrs['last_error'] = mb_substr(CredentialEncryptionService::sanitizeError($reason) ?? $reason, 0, 500);
            $attrs['last_failure_at'] = $now;
        }

        return $this->update($attrs);
    }

    public function endpointHash(): string
    {
        return hash('sha256', (string) $this->endpoint);
    }

    /**
     * Sanitized subscription projection for API responses (never returns keys or raw push capability URLs).
     *
     * @return array<string, mixed>
     */
    public function toSafeArray(?string $currentEndpointHash = null): array
    {
        $endpointHash = $this->endpointHash();
        $host = parse_url((string) $this->endpoint, PHP_URL_HOST);

        return [
            'id' => (int) $this->id,
            'branch_id' => $this->branch_id ? (int) $this->branch_id : null,
            'device_name' => $this->device_name ?: ($host ? "Browser ({$host})" : 'Registered Browser'),
            'status' => (string) $this->status,
            'content_encoding' => (string) ($this->content_encoding ?: 'aes128gcm'),
            'endpoint_hash' => $endpointHash,
            'is_current_device' => $currentEndpointHash !== null && hash_equals($currentEndpointHash, $endpointHash),
            'created_at' => $this->created_at?->toIso8601String(),
            'last_seen_at' => $this->last_seen_at?->toIso8601String(),
            'last_success_at' => $this->last_success_at?->toIso8601String(),
            'last_failure_at' => $this->last_failure_at?->toIso8601String(),
        ];
    }
}
