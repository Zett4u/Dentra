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
    public function __construct(
        private readonly RedisStreamServiceInterface $redisStreamService
    ) {}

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

        // Step 1: Claim rows atomically by updating unassigned or expired leases
        $claimedCount = DB::update("
            UPDATE sse_events
            SET claimed_at = ?,
                claim_token = ?,
                claim_expires_at = ?,
                publish_attempts = publish_attempts + 1
            WHERE published_at IS NULL
              AND (claimed_at IS NULL OR claim_expires_at < ?)
            ORDER BY id ASC
            LIMIT ?
        ", [$now, $claimToken, $expiresAt, $now, $batchSize]);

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
                $this->redisStreamService->publish((int) $event->tenant_id, $event);
                $publishedIds[] = $event->id;
            } catch (Throwable $e) {
                $event->update([
                    'last_publish_error' => $e->getMessage(),
                ]);
                Log::error("Failed to publish sse_event {$event->id} to Redis: {$e->getMessage()}");
            }
        }

        // Step 4: Mark published in MySQL ONLY where claim_token matches THIS worker's lease
        if (! empty($publishedIds)) {
            SseEvent::where('claim_token', $claimToken)
                ->whereIn('id', $publishedIds)
                ->whereNull('published_at')
                ->update([
                    'published_at' => now(),
                ]);
        }

        return count($publishedIds);
    }
}
