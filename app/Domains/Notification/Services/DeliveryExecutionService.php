<?php

namespace App\Domains\Notification\Services;

use App\Domains\Notification\DTOs\ProviderResult;
use App\Domains\Notification\Exceptions\ConsentDeniedException;
use App\Domains\Notification\Exceptions\ConsentWithdrawnException;
use App\Domains\Notification\Exceptions\QuotaExceededException;
use App\Domains\Reminder\Services\ReminderEngineService;
use App\Models\NotificationDelivery;
use App\Models\ReminderInstance;
use App\Models\Tenant;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

class DeliveryExecutionService
{
    public const DEFAULT_MAX_ATTEMPTS = 3;

    private readonly ConsentService $consentService;
    private readonly QuotaEnforcementService $quotaService;

    public function __construct(
        private readonly ChannelProviderResolver $providerResolver,
        private readonly ReminderEngineService $reminderEngineService,
        private readonly int $maxAttempts = self::DEFAULT_MAX_ATTEMPTS,
        ?ConsentService $consentService = null,
        ?QuotaEnforcementService $quotaService = null
    ) {
        $this->consentService = $consentService ?? app(ConsentService::class);
        $this->quotaService = $quotaService ?? app(QuotaEnforcementService::class);
    }

    /**
     * Atomically claim a batch of claimable delivery records and execute their delivery.
     * Uses atomic UPDATE ... LIMIT with an opaque claim_token to prevent race conditions.
     *
     * @return int Number of deliveries claimed and processed
     */
    public function processBatch(
        int $batchSize = 100,
        int $leaseSeconds = 60,
        ?string $explicitClaimToken = null
    ): int {
        $claimToken = $explicitClaimToken ?? (string) Str::uuid();
        $now = now();
        $leaseExpiresAt = now()->addSeconds($leaseSeconds);

        // Step 1: Atomic Claim via raw UPDATE
        $claimedCount = DB::affectingStatement("
            UPDATE notification_deliveries
            SET status = 'processing',
                claim_token = ?,
                processing_started_at = ?,
                lease_expires_at = ?
            WHERE (status IN ('pending', 'failed_retryable') AND (lease_expires_at IS NULL OR lease_expires_at <= ?))
               OR (status = 'processing' AND lease_expires_at < ?)
            ORDER BY id ASC
            LIMIT ?
        ", [
            $claimToken,
            $now,
            $leaseExpiresAt,
            $now,
            $now,
            $batchSize,
        ]);

        if ($claimedCount === 0) {
            return 0;
        }

        // Step 2: Read only rows claimed by THIS worker's specific claim token
        $deliveries = NotificationDelivery::where('claim_token', $claimToken)
            ->where('status', 'processing')
            ->orderBy('id', 'asc')
            ->get();

        if ($deliveries->isEmpty()) {
            return 0;
        }

        // Step 3: Process each delivery
        $processedCount = 0;
        foreach ($deliveries as $delivery) {
            $this->processDelivery($delivery, $claimToken);
            $processedCount++;
        }

        return $processedCount;
    }

    /**
     * Process an individual claimed delivery record.
     * Enforces lease verification, consent re-check, atomic quota reservation,
     * attempt counting, provider delegation, and channel fallback integration.
     */
    public function processDelivery(NotificationDelivery $delivery, string $claimToken): void
    {
        // 1. Check Max Attempts
        if ($delivery->attempt_count >= $this->maxAttempts) {
            $reason = "Max delivery attempts exhausted ({$this->maxAttempts} attempts)";
            $delivery->markFailedTerminal($reason, $claimToken);
            if ($delivery->channel !== 'push') {
                $this->reminderEngineService->triggerChannelFallback($delivery);
            }
            if ($delivery->branch_id) {
                app(\App\Domains\Notification\Services\DomainNotificationDispatcher::class)
                    ->dispatchTerminalDeliveryFailure($delivery, $reason);
            }

            return;
        }

        $patientId = $this->assertEligibleAndReserveQuota($delivery, $claimToken);
        if ($patientId === null) {
            return;
        }

        // 3. Atomically record attempt start
        $this->quotaService->recordAttempt($delivery->tenant_id, $delivery->channel);
        $newAttemptCount = $delivery->attempt_count + 1;
        $attemptUpdated = DB::table('notification_deliveries')
            ->where('id', $delivery->id)
            ->where('claim_token', $claimToken)
            ->update(['attempt_count' => $newAttemptCount]);

        if ($attemptUpdated === 0) {
            // Lease expired and stolen by another worker; abort safely
            $this->quotaService->refundReservation($delivery->tenant_id, $delivery->channel);

            return;
        }
        $delivery->attempt_count = $newAttemptCount;

        $this->dispatchToProviderAndRecordResult($delivery, $claimToken, $newAttemptCount);
    }

    /**
     * Execute a delivery row already claimed & attempt-incremented via NotificationDelivery::claimForDispatch().
     */
    public function executeClaimedDelivery(NotificationDelivery $delivery, string $claimToken, int $attemptCount): void
    {
        if ($attemptCount > $this->maxAttempts) {
            $reason = "Max delivery attempts exhausted ({$this->maxAttempts} attempts)";
            $delivery->markFailedTerminal($reason, $claimToken);
            if ($delivery->channel !== 'push') {
                $this->reminderEngineService->triggerChannelFallback($delivery);
            }

            return;
        }

        $patientId = $this->assertEligibleAndReserveQuota($delivery, $claimToken);
        if ($patientId === null) {
            return;
        }

        $this->quotaService->recordAttempt($delivery->tenant_id, $delivery->channel);
        $this->dispatchToProviderAndRecordResult($delivery, $claimToken, $attemptCount);
    }

    private function assertEligibleAndReserveQuota(NotificationDelivery $delivery, string $claimToken): ?int
    {
        // Tenant Context & Invalidation Enforcement
        $patientId = 0;
        if ($delivery->reminder_instance_id) {
            $reminderInstance = ReminderInstance::find($delivery->reminder_instance_id);

            // Invalidation enforcement: if reminder is cancelled or invalidated, do NOT dispatch to provider
            if (! $reminderInstance || in_array($reminderInstance->status, ['cancelled', 'invalidated'], true)) {
                $delivery->markFailedTerminal('reminder_invalidated', $claimToken);

                return null;
            }

            // Tenant context verification
            if ((int) $delivery->tenant_id !== (int) $reminderInstance->tenant_id) {
                $delivery->markFailedTerminal('tenant_mismatch', $claimToken);

                return null;
            }

            $patientId = (int) ($reminderInstance->metadata['patient_id'] ?? $reminderInstance->appointment_id ?? 0);
        } else {
            // Direct notification (e.g. push notification)
            $tenant = Tenant::find($delivery->tenant_id);
            if (! $tenant || $tenant->status !== 'active') {
                $delivery->markFailedTerminal('tenant_inactive', $claimToken);

                return null;
            }
        }

        // Consent Re-Check (Pre-check 3: immediately before provider dispatch)
        if ($patientId > 0) {
            try {
                $this->consentService->assertConsentGranted($delivery->tenant_id, $patientId, $delivery->channel);
            } catch (ConsentWithdrawnException|ConsentDeniedException) {
                $delivery->markFailedTerminal('consent_withdrawn', $claimToken);

                return null;
            }
        }

        // Atomic Quota Reservation (Section 12A)
        try {
            $this->quotaService->reserveOrFail($delivery->tenant_id, $delivery->channel);
        } catch (QuotaExceededException) {
            $delivery->markFailedTerminal('quota_exceeded', $claimToken);

            return null;
        }

        return $patientId;
    }

    private function dispatchToProviderAndRecordResult(
        NotificationDelivery $delivery,
        string $claimToken,
        int $attemptCount
    ): void {
        try {
            $provider = $this->providerResolver->resolve($delivery->channel);
            $result = $provider->send($delivery);
        } catch (Throwable $e) {
            Log::error("Channel provider exception for delivery {$delivery->id}: {$e->getMessage()}");
            $sanitizedException = CredentialEncryptionService::sanitizeError($e->getMessage());
            $result = ProviderResult::retryableFailure("Provider exception: {$sanitizedException}");
        }

        $this->handleResult($delivery, $result, $claimToken, $attemptCount);
    }

    /**
     * Handle the ProviderResult and update delivery state with strict claim_token verification.
     */
    private function handleResult(
        NotificationDelivery $delivery,
        ProviderResult $result,
        string $claimToken,
        int $attemptCount
    ): void {
        $sanitizedError = CredentialEncryptionService::sanitizeError($result->errorMessage);

        if ($result->isSuccess()) {
            // Success: record provider reference ID and mark sent
            $updated = $delivery->markSent($claimToken, $result->providerMessageId);
            $delivery->update(['delivery_outcome' => 'delivered']);

            if ($updated && $delivery->reminder_instance_id) {
                ReminderInstance::where('id', $delivery->reminder_instance_id)
                    ->update(['status' => 'completed']);
            }

            return;
        }

        if ($result->isUncertainDelivery()) {
            // State 4: uncertain_delivery — sent to carrier; ACK pending.
            // NO immediate fallback. Open reconciliation window.
            $delivery->markUncertain($claimToken, $result->providerMessageId, $sanitizedError);

            return;
        }

        if ($result->isRetryableFailure()) {
            // Transient error: refund quota reservation and retry same driver via backoff
            $this->quotaService->refundReservation($delivery->tenant_id, $delivery->channel);

            if ($attemptCount >= $this->maxAttempts) {
                $delivery->markFailedTerminal(
                    $sanitizedError ?? "Max delivery attempts exhausted ({$this->maxAttempts} attempts)",
                    $claimToken
                );
                $delivery->update(['delivery_outcome' => 'confirmed_failed']);
                if ($delivery->channel !== 'push') {
                    $this->reminderEngineService->triggerChannelFallback($delivery);
                }
            } else {
                $backoffSeconds = 60 * (int) pow(2, $attemptCount - 1);
                $delivery->markFailedRetryable(
                    $sanitizedError ?? 'Transient delivery error',
                    $backoffSeconds,
                    $claimToken
                );
            }

            return;
        }

        // Terminal Failure: refund quota reservation, mark failed_terminal, trigger channel fallback
        $this->quotaService->refundReservation($delivery->tenant_id, $delivery->channel);
        $delivery->markFailedTerminal(
            $sanitizedError ?? 'Terminal provider failure',
            $claimToken
        );
        $delivery->update(['delivery_outcome' => 'confirmed_failed']);
        if ($delivery->channel !== 'push') {
            $this->reminderEngineService->triggerChannelFallback($delivery);
        }
    }
}
