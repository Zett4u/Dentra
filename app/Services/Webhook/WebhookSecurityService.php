<?php

namespace App\Services\Webhook;

use App\Models\ProcessedWebhookEvent;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Redis;
use Throwable;

class WebhookSecurityService
{
    public const MAX_TIMESTAMP_DRIFT_SECONDS = 300; // 5 minutes

    public function __construct(
        private readonly ?string $defaultSecret = null,
        private readonly string $authoritativeIssuer = 'xoftware_x'
    ) {}

    /**
     * Verify cryptographic HMAC-SHA256 signature and timestamp freshness.
     * Resistant to timing attacks and replay attacks.
     */
    public function verifySignature(
        string $webhookId,
        string $rawPayload,
        string $signature,
        int|string $timestamp,
        ?string $secret = null
    ): bool {
        $timestampInt = (int) $timestamp;
        $now = time();

        // 1. Verify timestamp freshness (5 minutes maximum drift)
        if (abs($now - $timestampInt) > self::MAX_TIMESTAMP_DRIFT_SECONDS) {
            Log::warning('Webhook rejected: timestamp drift exceeded', [
                'provided_timestamp' => $timestampInt,
                'current_time' => $now,
                'drift' => abs($now - $timestampInt),
            ]);

            return false;
        }

        // 2. Compute HMAC-SHA256 signature (Supports active + optional rotation grace secret across DENTRA and Xoftware X signing schemes)
        $signingKeys = [];
        $primaryKey = $secret ?? $this->defaultSecret ?? config('services.xoftware.webhook_secret');
        if (is_string($primaryKey) && $primaryKey !== '') {
            $signingKeys[] = $primaryKey;
        }

        if ($secret === null && $this->defaultSecret === null) {
            $previousKey = config('services.xoftware.webhook_previous_secret');
            if (is_string($previousKey) && $previousKey !== '' && ! in_array($previousKey, $signingKeys, true)) {
                $signingKeys[] = $previousKey;
            }
        }

        if ($signingKeys === []) {
            Log::error('Webhook verification failed: signing key is not configured.');

            return false;
        }

        // 3. Constant-time comparison against active and grace secrets
        foreach ($signingKeys as $signingKey) {
            $expectedSignature1 = hash_hmac('sha256', "{$timestampInt}.{$webhookId}.{$rawPayload}", $signingKey);
            if (hash_equals($expectedSignature1, $signature)) {
                return true;
            }

            $expectedSignature2 = hash_hmac('sha256', "{$timestampInt}.{$rawPayload}", $signingKey);
            if (hash_equals($expectedSignature2, $signature)) {
                // SEC-S7-P2-05: Format #2 omits $webhookId from the MAC; bind (timestamp, payload) to the first
                // observed webhookId during the drift window so attackers cannot replay with a swapped header ID.
                $dedupeKey = 'webhook:sig2_binding:'.hash('sha256', "{$timestampInt}.{$rawPayload}");
                $ttl = now()->addSeconds(self::MAX_TIMESTAMP_DRIFT_SECONDS + 60);
                if (! Cache::add($dedupeKey, $webhookId, $ttl)) {
                    $boundWebhookId = (string) Cache::get($dedupeKey, '');
                    if ($boundWebhookId !== '' && ! hash_equals($boundWebhookId, $webhookId)) {
                        Log::warning('Webhook rejected: legacy signature replayed with altered webhook ID.', [
                            'provided_webhook_id' => $webhookId,
                        ]);

                        return false;
                    }
                }

                return true;
            }
        }

        return false;
    }

    /**
     * Verify asymmetric Libsodium Ed25519 signature from Central SaaS control plane.
     * Supports both direct detached signatures and timestamped payloads.
     */
    public function verifyEd25519Signature(
        string $rawPayload,
        string $signatureBase64,
        int|string $timestamp,
        ?string $publicKeyBase64 = null
    ): bool {
        $timestampInt = (int) $timestamp;
        $now = time();

        if (abs($now - $timestampInt) > self::MAX_TIMESTAMP_DRIFT_SECONDS) {
            Log::warning('Ed25519 webhook rejected: timestamp drift exceeded', [
                'provided_timestamp' => $timestampInt,
                'current_time' => $now,
            ]);

            return false;
        }

        $centralPk = $publicKeyBase64;
        if (empty($centralPk)) {
            $trust = \App\Models\SatellitePairingTrust::current();
            $centralPk = $trust?->central_public_key;
        }

        if (empty($centralPk)) {
            Log::warning('Ed25519 webhook rejected: Central public key not enrolled.');

            return false;
        }

        $pairingService = app(\App\Domains\Satellite\Services\SatellitePairingService::class);

        $msg1 = "{$timestampInt}.{$rawPayload}";
        $msg2 = $rawPayload;

        return $pairingService->verifyDetached($msg1, $signatureBase64, $centralPk)
            || $pairingService->verifyDetached($msg2, $signatureBase64, $centralPk);
    }

    /**
     * Verify authoritative issuer to prevent issuer confusion.
     */
    public function verifyIssuer(string $issuer): bool
    {
        $authoritative = (string) config('services.xoftware.issuer', $this->authoritativeIssuer);
        $authoritativeUrl = (string) config('services.xoftware_x.issuer', '');

        if (hash_equals($authoritative, $issuer)) {
            return true;
        }

        if (! empty($authoritativeUrl) && hash_equals(rtrim($authoritativeUrl, '/'), rtrim($issuer, '/'))) {
            return true;
        }

        try {
            $trust = \App\Models\SatellitePairingTrust::current();
            if ($trust && ! empty($trust->central_issuer) && hash_equals(rtrim($trust->central_issuer, '/'), rtrim($issuer, '/'))) {
                return true;
            }
        } catch (\Throwable) {
            // Non-blocking fallback
        }

        return false;
    }

    /**
     * Redis-based replay optimization (fast fail for already-processed webhooks).
     * Returns true if webhook can proceed to MySQL verification, false if already confirmed processed in Redis.
     */
    public function checkRedisReplayFilter(string $webhookId): bool
    {
        try {
            $isProcessed = Redis::get("webhook:processed:{$webhookId}");
            if ($isProcessed) {
                return false; // Already confirmed processed
            }

            return true;
        } catch (Throwable $e) {
            // Redis error must not block durable processing; fall through to MySQL authority
            Log::warning("Redis webhook replay check skipped: {$e->getMessage()}");

            return true;
        }
    }

    /**
     * Mark webhook as processed in Redis cache.
     */
    public function markRedisProcessed(string $webhookId): void
    {
        try {
            Redis::set("webhook:processed:{$webhookId}", '1', 'EX', 86400);
        } catch (Throwable $e) {
            Log::warning("Failed to record processed webhook in Redis: {$e->getMessage()}");
        }
    }

    /**
     * Atomically claim durable webhook processing via MySQL unique constraint.
     * Enforces single source of truth for webhook idempotency.
     *
     * Remediated in RI-01 (F6 / TI-45):
     * - If existing record is 'processed', returns 'duplicate' (200 acknowledged, no side effects).
     * - If existing record is 'failed' or stale 'processing', reclaims it for safe retry.
     *
     * @return array{status: 'claimed'|'duplicate'|'in_flight'|'error', event: ?ProcessedWebhookEvent}
     */
    public function claimDurableWebhook(
        string $webhookId,
        string $source,
        string $eventType,
        ?int $tenantId,
        string $rawPayload
    ): array {
        $payloadHash = hash('sha256', $rawPayload);

        try {
            return DB::transaction(function () use ($webhookId, $source, $eventType, $tenantId, $payloadHash) {
                // Attempt to insert record
                $event = ProcessedWebhookEvent::create([
                    'webhook_id' => $webhookId,
                    'source' => $source,
                    'event_type' => $eventType,
                    'tenant_id' => $tenantId,
                    'payload_hash' => $payloadHash,
                    'status' => 'processing',
                ]);

                return [
                    'status' => 'claimed',
                    'event' => $event,
                ];
            });
        } catch (QueryException $e) {
            // MySQL unique constraint error (SQLSTATE 23000 / code 1062)
            if ($e->getCode() === '23000' || str_contains($e->getMessage(), 'Duplicate entry')) {
                return DB::transaction(function () use ($webhookId, $payloadHash) {
                    $existing = ProcessedWebhookEvent::where('webhook_id', $webhookId)
                        ->lockForUpdate()
                        ->first();

                    if (! $existing) {
                        return ['status' => 'duplicate', 'event' => null];
                    }

                    // 1. If previously processed successfully: strictly idempotent, do not re-execute
                    if ($existing->isProcessed()) {
                        return [
                            'status' => 'duplicate',
                            'event' => $existing,
                        ];
                    }

                    // 2. If previous attempt failed: allow retry (F6 remediation)
                    if ($existing->status === 'failed') {
                        $existing->update([
                            'status' => 'processing',
                            'error_message' => null,
                            'payload_hash' => $payloadHash,
                        ]);

                        return [
                            'status' => 'claimed',
                            'event' => $existing,
                        ];
                    }

                    // 3. If stuck in 'processing' for > 300 seconds (worker crash / timeout): allow recovery retry
                    if ($existing->isProcessing() && $existing->updated_at && $existing->updated_at->diffInSeconds(now()) > 300) {
                        $existing->update([
                            'status' => 'processing',
                            'error_message' => null,
                            'payload_hash' => $payloadHash,
                        ]);

                        return [
                            'status' => 'claimed',
                            'event' => $existing,
                        ];
                    }

                    // 4. Actively in-flight by another concurrent worker
                    return [
                        'status' => 'in_flight',
                        'event' => $existing,
                    ];
                });
            }

            Log::error("Database error while claiming webhook {$webhookId}: {$e->getMessage()}");
            throw $e;
        }
    }
}
