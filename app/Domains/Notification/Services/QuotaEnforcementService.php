<?php

namespace App\Domains\Notification\Services;

use App\Domains\Notification\Exceptions\QuotaExceededException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class QuotaEnforcementService
{
    public const DEFAULT_MONTHLY_QUOTA = 1000;

    /**
     * Ensure a quota tracking record exists for the tenant, channel, and period.
     */
    public function ensureQuotaRow(int $tenantId, string $channel, ?int $defaultLimit = null): void
    {
        $limit = $defaultLimit ?? self::DEFAULT_MONTHLY_QUOTA;
        $today = now()->toDateString();

        DB::statement("
            INSERT INTO tenant_message_quotas (
                tenant_id, channel, period_start, quota_limit,
                attempt_count, successful_submission_count,
                provider_billable_count, delivery_confirmed_count,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, 0, 0, 0, 0, NOW(), NOW())
            ON DUPLICATE KEY UPDATE updated_at = NOW()
        ", [$tenantId, $channel, $today, $limit]);
    }

    /**
     * Atomically reserve a message quota slot.
     * Collapses availability check and counter increment into a single atomic MySQL UPDATE.
     * Prevents TOCTOU race conditions under concurrent worker fleets.
     *
     * @throws QuotaExceededException
     */
    public function reserveOrFail(int $tenantId, string $channel, ?int $defaultLimit = null): void
    {
        $limit = $defaultLimit ?? self::DEFAULT_MONTHLY_QUOTA;
        $today = now()->toDateString();

        // Step 1: Ensure row exists
        $this->ensureQuotaRow($tenantId, $channel, $limit);

        // Step 2: Atomic reservation attempt
        $rowsAffected = DB::affectingStatement("
            UPDATE tenant_message_quotas
            SET successful_submission_count = successful_submission_count + 1,
                updated_at = NOW()
            WHERE tenant_id = ?
              AND channel = ?
              AND period_start = ?
              AND successful_submission_count < quota_limit
        ", [$tenantId, $channel, $today]);

        if ($rowsAffected === 0) {
            Log::warning("Quota exceeded for tenant {$tenantId} on channel {$channel}", [
                'tenant_id' => $tenantId,
                'channel' => $channel,
                'period_start' => $today,
            ]);

            throw new QuotaExceededException(
                "Message quota exceeded for tenant {$tenantId} on channel '{$channel}' for period {$today}."
            );
        }

        Log::info("Quota atomically reserved", [
            'tenant_id' => $tenantId,
            'channel' => $channel,
            'period_start' => $today,
        ]);
    }

    /**
     * Increment the attempt_count when a delivery is dispatched to a provider driver.
     */
    public function recordAttempt(int $tenantId, string $channel): void
    {
        $this->ensureQuotaRow($tenantId, $channel);
        $today = now()->toDateString();

        DB::affectingStatement("
            UPDATE tenant_message_quotas
            SET attempt_count = attempt_count + 1,
                updated_at = NOW()
            WHERE tenant_id = ?
              AND channel = ?
              AND period_start = ?
        ", [$tenantId, $channel, $today]);
    }

    /**
     * Rollback a reservation if the dispatch failed before reaching external carrier.
     */
    public function refundReservation(int $tenantId, string $channel): void
    {
        $today = now()->toDateString();
        DB::affectingStatement("
            UPDATE tenant_message_quotas
            SET successful_submission_count = GREATEST(0, successful_submission_count - 1),
                updated_at = NOW()
            WHERE tenant_id = ?
              AND channel = ?
              AND period_start = ?
        ", [$tenantId, $channel, $today]);
    }

    /**
     * Record carrier acceptance (billable event confirmed by provider webhook).
     */
    public function recordBillable(int $tenantId, string $channel): void
    {
        $this->ensureQuotaRow($tenantId, $channel);
        $today = now()->toDateString();

        DB::affectingStatement("
            UPDATE tenant_message_quotas
            SET provider_billable_count = provider_billable_count + 1,
                updated_at = NOW()
            WHERE tenant_id = ?
              AND channel = ?
              AND period_start = ?
        ", [$tenantId, $channel, $today]);
    }

    /**
     * Record confirmed handset delivery (confirmed by provider webhook).
     */
    public function recordDeliveryConfirmed(int $tenantId, string $channel): void
    {
        $this->ensureQuotaRow($tenantId, $channel);
        $today = now()->toDateString();

        DB::affectingStatement("
            UPDATE tenant_message_quotas
            SET delivery_confirmed_count = delivery_confirmed_count + 1,
                updated_at = NOW()
            WHERE tenant_id = ?
              AND channel = ?
              AND period_start = ?
        ", [$tenantId, $channel, $today]);
    }
}
