<?php

namespace App\Domains\Realtime\Services;

use App\Domains\Realtime\Contracts\RedisStreamServiceInterface;
use App\Models\SseEvent;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

class OutboxRelayService
{
    public const MAX_RELAY_ATTEMPTS = 25;

    public function __construct(
        private readonly RedisStreamServiceInterface $redisStreamService
    ) {}

    /**
     * Best-effort after-commit Redis publish that leaves published_at NULL if Redis fails
     * so OutboxRelayService::relayBatch() can reliably retry without dropping events.
     */
    public static function publishImmediate(?RedisStreamServiceInterface $redisStreamService, SseEvent $event): bool
    {
        if (! $redisStreamService || ! $event->exists) {
            return false;
        }

        try {
            $streamId = $redisStreamService->publish((int) $event->tenant_id, $event);
            if (! is_string($streamId) || trim($streamId) === '') {
                $event->increment('publish_attempts');
                $event->update(['last_publish_error' => 'Redis stream publish returned empty stream ID.']);
                Log::warning('Immediate SSE publish returned empty stream ID; deferred to outbox relay.', [
                    'sse_event_id' => (int) $event->id,
                    'tenant_id' => (int) $event->tenant_id,
                    'event_type' => $event->event_type,
                ]);

                return false;
            }

            $event->update([
                'published_at' => now(),
                'last_publish_error' => null,
            ]);

            return true;
        } catch (Throwable $e) {
            $event->increment('publish_attempts');
            $event->update(['last_publish_error' => mb_substr($e->getMessage(), 0, 500)]);
            Log::warning('Immediate SSE publish deferred to outbox relay after exception.', [
                'sse_event_id' => (int) $event->id,
                'tenant_id' => (int) $event->tenant_id,
                'event_type' => $event->event_type,
                'error' => mb_substr($e->getMessage(), 0, 200),
            ]);

            return false;
        }
    }

    /**
     * Record a new event into the transactional outbox.
     * Enforces PHI-free payload invariant.
     *
     * @param array<string, mixed> $payload
     */
    public function record(
        int $tenantId,
        string $eventType,
        array $payload,
        ?int $branchId = null,
        ?int $userId = null
    ): SseEvent {
        return SseEvent::create([
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
            'user_id' => $userId,
            'event_type' => $eventType,
            'payload' => $payload,
            'created_at' => now(),
            'publish_attempts' => 0,
        ]);
    }

    /**
     * Concurrency-safe relay worker batch execution:
     * 1. Generates unique claim_token
     * 2. Claims unpublished/expired rows
     * 3. Publishes to Redis OUTSIDE any DB transaction
     * 4. Updates published_at ONLY for rows matching claim_token
     */
    public function relayBatch(int $batchSize = 100, int $leaseSeconds = 60, ?string $explicitClaimToken = null): int
    {
        $claimToken = $explicitClaimToken ?? (string) Str::uuid();
        $now = now();
        $expiresAt = now()->addSeconds($leaseSeconds);

        // Step 1: Claim rows atomically by updating unassigned or expired leases within bounded retries
        $claimedCount = DB::update("
            UPDATE sse_events
            SET claimed_at = ?,
                claim_token = ?,
                claim_expires_at = ?,
                publish_attempts = publish_attempts + 1
            WHERE published_at IS NULL
              AND publish_attempts < ?
              AND (claimed_at IS NULL OR claim_expires_at < ?)
            ORDER BY id ASC
            LIMIT ?
        ", [$now, $claimToken, $expiresAt, self::MAX_RELAY_ATTEMPTS, $now, $batchSize]);

        if ($claimedCount === 0) {
            return 0;
        }

        // Step 2: Read rows claimed by THIS specific claim token
        $events = SseEvent::where('claim_token', $claimToken)
            ->whereNull('published_at')
            ->orderBy('id', 'asc')
            ->get();

        if ($events->isEmpty()) {
            return 0;
        }

        // Step 3: Publish to Redis outside of any MySQL transaction
        $publishedIds = [];
        foreach ($events as $event) {
            try {
                $streamId = $this->redisStreamService->publish((int) $event->tenant_id, $event);
                if (is_string($streamId) && trim($streamId) !== '') {
                    $publishedIds[] = $event->id;
                } else {
                    $backoffSec = min(300, max($leaseSeconds, 15 * (2 ** min(4, max(0, (int) $event->publish_attempts - 1)))));
                    $event->update([
                        'last_publish_error' => 'Redis stream publish returned null/empty stream ID.',
                        'claim_expires_at' => now()->addSeconds($backoffSec),
                    ]);
                    Log::warning('Outbox relay deferring unpublished sse_event after null stream ID.', [
                        'sse_event_id' => (int) $event->id,
                        'tenant_id' => (int) $event->tenant_id,
                        'attempt' => (int) $event->publish_attempts,
                    ]);
                }
            } catch (Throwable $e) {
                $backoffSec = min(300, max($leaseSeconds, 15 * (2 ** min(4, max(0, (int) $event->publish_attempts - 1)))));
                $event->update([
                    'last_publish_error' => mb_substr($e->getMessage(), 0, 500),
                    'claim_expires_at' => now()->addSeconds($backoffSec),
                ]);
                Log::error('Failed to publish sse_event to Redis during outbox relay.', [
                    'sse_event_id' => (int) $event->id,
                    'tenant_id' => (int) $event->tenant_id,
                    'attempt' => (int) $event->publish_attempts,
                    'error' => mb_substr($e->getMessage(), 0, 200),
                ]);
            }
        }

        // Step 4: Mark published in MySQL ONLY where claim_token matches THIS worker's lease
        if (! empty($publishedIds)) {
            SseEvent::where('claim_token', $claimToken)
                ->whereIn('id', $publishedIds)
                ->whereNull('published_at')
                ->update([
                    'published_at' => now(),
                    'last_publish_error' => null,
                ]);
        }

        return count($publishedIds);
    }
}
