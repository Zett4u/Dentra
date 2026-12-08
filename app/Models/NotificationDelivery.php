<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class NotificationDelivery extends Model
{
    use HasFactory;

    protected $fillable = [
        'tenant_id',
        'branch_id',
        'patient_id',
        'reminder_instance_id',
        'notification_id',
        'push_subscription_id',
        'channel',
        'event_type',
        'recipient_reference',
        'subject_summary',
        'resource_type',
        'resource_id',
        'triggered_by_user_id',
        'idempotency_key',
        'status',
        'claim_token',
        'provider_message_id',
        'delivery_outcome',
        'processing_started_at',
        'lease_expires_at',
        'attempt_count',
        'last_error',
    ];

    protected $casts = [
        'attempt_count' => 'integer',
        'processing_started_at' => 'datetime',
        'lease_expires_at' => 'datetime',
        'created_at' => 'datetime',
        'updated_at' => 'datetime',
    ];

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class, 'tenant_id');
    }

    public function reminderInstance(): BelongsTo
    {
        return $this->belongsTo(ReminderInstance::class, 'reminder_instance_id');
    }

    public function notification(): BelongsTo
    {
        return $this->belongsTo(Notification::class, 'notification_id');
    }

    public function pushSubscription(): BelongsTo
    {
        return $this->belongsTo(PushSubscription::class, 'push_subscription_id');
    }

    /**
     * Atomically claim an eligible delivery row for dispatch with a lease token.
     *
     * @return array{delivery: self, claim_token: string}|null
     */
    public static function claimForDispatch(int $deliveryId, ?int $tenantId = null, int $leaseSeconds = 300): ?array
    {
        $now = now();
        $claimToken = (string) Str::uuid();

        $query = static::withoutGlobalScopes()
            ->where('id', $deliveryId)
            ->where(function (Builder $q): void {
                $q->whereNull('delivery_outcome')
                    ->orWhere('delivery_outcome', '!=', 'delivered');
            })
            ->where(function (Builder $q) use ($now): void {
                $q->where('status', 'pending')
                    ->orWhere(function (Builder $sub) use ($now): void {
                        $sub->where('status', 'processing')
                            ->whereNotNull('lease_expires_at')
                            ->where('lease_expires_at', '<', $now);
                    })
                    ->orWhere(function (Builder $sub) use ($now): void {
                        $sub->where('status', 'failed_retryable')
                            ->where('attempt_count', '<', 3)
                            ->where(function (Builder $lease) use ($now): void {
                                $lease->whereNull('lease_expires_at')
                                    ->orWhere('lease_expires_at', '<=', $now);
                            });
                    });
            });

        if ($tenantId !== null) {
            $query->where('tenant_id', $tenantId);
        }

        $affected = $query->update([
            'status' => 'processing',
            'claim_token' => $claimToken,
            'processing_started_at' => $now,
            'lease_expires_at' => $now->copy()->addSeconds($leaseSeconds),
            'attempt_count' => DB::raw('attempt_count + 1'),
        ]);

        if ($affected !== 1) {
            return null;
        }

        $freshQuery = static::withoutGlobalScopes()->where('id', $deliveryId);
        if ($tenantId !== null) {
            $freshQuery->where('tenant_id', $tenantId);
        }
        $fresh = $freshQuery->first();

        return $fresh ? ['delivery' => $fresh, 'claim_token' => $claimToken] : null;
    }

    public function scopeClaimable(Builder $query): Builder
    {
        return $query->where(function (Builder $q) {
            $q->where('status', 'pending')
                ->orWhere(function (Builder $sub) {
                    $sub->where('status', 'processing')
                        ->where('lease_expires_at', '<', now());
                })
                ->orWhere(function (Builder $sub) {
                    $sub->where('status', 'failed_retryable')
                        ->where('lease_expires_at', '<', now());
                });
        });
    }

    public function isPending(): bool
    {
        return $this->status === 'pending';
    }

    public function isProcessing(): bool
    {
        return $this->status === 'processing';
    }

    public function isSent(): bool
    {
        return $this->status === 'sent';
    }

    public function isFailedRetryable(): bool
    {
        return $this->status === 'failed_retryable';
    }

    public function isFailedTerminal(): bool
    {
        return $this->status === 'failed_terminal';
    }

    public function markSent(?string $claimToken = null, ?string $providerMessageId = null): bool
    {
        $query = static::where('id', $this->id);
        if ($claimToken !== null) {
            $query->where('claim_token', $claimToken);
        }

        $affected = $query->update([
            'status' => 'sent',
            'provider_message_id' => $providerMessageId,
            'lease_expires_at' => null,
            'last_error' => null,
        ]);

        if ($affected > 0) {
            $this->status = 'sent';
            $this->provider_message_id = $providerMessageId;
            $this->lease_expires_at = null;
            $this->last_error = null;
            return true;
        }

        return false;
    }

    public function markFailedRetryable(string $error, int $backoffSeconds = 60, ?string $claimToken = null): bool
    {
        $query = static::where('id', $this->id);
        if ($claimToken !== null) {
            $query->where('claim_token', $claimToken);
        }

        $expiresAt = now()->addSeconds($backoffSeconds);
        $affected = $query->update([
            'status' => 'failed_retryable',
            'last_error' => $error,
            'lease_expires_at' => $expiresAt,
        ]);

        if ($affected > 0) {
            $this->status = 'failed_retryable';
            $this->last_error = $error;
            $this->lease_expires_at = $expiresAt;
            return true;
        }

        return false;
    }

    public function markFailedTerminal(string $error, ?string $claimToken = null): bool
    {
        $query = static::where('id', $this->id);
        if ($claimToken !== null) {
            $query->where('claim_token', $claimToken);
        }

        $affected = $query->update([
            'status' => 'failed_terminal',
            'last_error' => $error,
            'lease_expires_at' => null,
        ]);

        if ($affected > 0) {
            $this->status = 'failed_terminal';
            $this->last_error = $error;
            $this->lease_expires_at = null;
            return true;
        }

        return false;
    }

    public function isUncertain(): bool
    {
        return $this->delivery_outcome === 'uncertain';
    }

    public function markUncertain(?string $claimToken = null, ?string $providerMessageId = null, ?string $reason = null): bool
    {
        $query = static::where('id', $this->id);
        if ($claimToken !== null) {
            $query->where('claim_token', $claimToken);
        }

        $affected = $query->update([
            'status' => 'sent',
            'delivery_outcome' => 'uncertain',
            'provider_message_id' => $providerMessageId,
            'lease_expires_at' => null,
            'last_error' => $reason,
        ]);

        if ($affected > 0) {
            $this->status = 'sent';
            $this->delivery_outcome = 'uncertain';
            $this->provider_message_id = $providerMessageId;
            $this->lease_expires_at = null;
            $this->last_error = $reason;
            return true;
        }

        return false;
    }

    public function markDelivered(): bool
    {
        $affected = static::where('id', $this->id)->update([
            'delivery_outcome' => 'delivered',
        ]);

        if ($affected > 0) {
            $this->delivery_outcome = 'delivered';
            return true;
        }

        return false;
    }

    public function markConfirmedFailed(?string $reason = null): bool
    {
        $data = ['delivery_outcome' => 'confirmed_failed'];
        if ($reason !== null) {
            $data['last_error'] = $reason;
        }

        $affected = static::where('id', $this->id)->update($data);

        if ($affected > 0) {
            $this->delivery_outcome = 'confirmed_failed';
            if ($reason !== null) {
                $this->last_error = $reason;
            }
            return true;
        }

        return false;
    }
}
