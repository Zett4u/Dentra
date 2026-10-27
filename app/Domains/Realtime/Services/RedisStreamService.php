<?php

namespace App\Domains\Realtime\Services;

use App\Domains\Realtime\Contracts\RedisStreamServiceInterface;
use App\Models\SseEvent;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Redis;
use Throwable;

class RedisStreamService implements RedisStreamServiceInterface
{
    public const STREAM_MAXLEN = 1000;
    public const STREAM_TTL_SECONDS = 300;

    /**
     * Publish an event to the tenant's Redis stream with MAXLEN and TTL (EXPIRE).
     */
    public function publish(int $tenantId, SseEvent $event): ?string
    {
        $streamKey = $this->getStreamKey($tenantId);

        try {
            // Fields stored in Redis stream
            // Strict Invariant: Payloads must never contain PHI
            $data = [
                'id' => (string) $event->id,
                'tenant_id' => (string) $event->tenant_id,
                'branch_id' => (string) ($event->branch_id ?? ''),
                'user_id' => (string) ($event->user_id ?? ''),
                'event_type' => $event->event_type,
                'payload' => json_encode($event->payload, JSON_THROW_ON_ERROR),
                'created_at' => $event->created_at?->toISOString() ?? now()->toISOString(),
            ];

            // 1. Publish with XADD key MAXLEN ~ 1000 * field value ...
            // We use Redis::command or raw connection command
            $redisMessageId = Redis::command('xadd', [
                $streamKey,
                'MAXLEN',
                '~',
                self::STREAM_MAXLEN,
                '*',
                $data,
            ]);

            // 2. Bound buffer lifetime with explicit EXPIRE
            Redis::command('expire', [
                $streamKey,
                self::STREAM_TTL_SECONDS,
            ]);

            return is_string($redisMessageId) ? $redisMessageId : (string) $event->id;
        } catch (Throwable $e) {
            Log::warning("Redis stream publish failed for tenant {$tenantId}: " . $e->getMessage(), [
                'event_id' => $event->id,
                'error' => $e->getMessage(),
            ]);

            return null;
        }
    }

    /**
     * Read events after a given global cursor from the tenant's Redis stream.
     * Returns array of events, or null if Redis cannot confidently reconstruct.
     *
     * @return array<int, array{id: int, event_type: string, payload: array}>|null
     */
    public function readEventsAfter(int $tenantId, int $lastEventId, int $limit = 200): ?array
    {
        $streamKey = $this->getStreamKey($tenantId);

        try {
            // Read entries from stream using XRANGE
            // Note: Redis stream IDs are timestamp-seq, but we store the canonical global id in fields.
            // If the stream key doesn't exist, we cannot reconstruct from Redis
            $exists = Redis::command('exists', [$streamKey]);
            if (! $exists) {
                return null; // Stream expired or empty -> fallback to MySQL
            }

            // Read all available stream entries (up to limit + 10)
            $rawEntries = Redis::command('xrange', [$streamKey, '-', '+', 'COUNT', $limit + 10]);
            if (empty($rawEntries) || ! is_array($rawEntries)) {
                return null;
            }

            $matchedEvents = [];
            foreach ($rawEntries as $entryId => $fields) {
                $globalId = isset($fields['id']) ? (int) $fields['id'] : 0;
                if ($globalId > $lastEventId) {
                    $matchedEvents[] = [
                        'id' => $globalId,
                        'event_type' => (string) ($fields['event_type'] ?? ''),
                        'payload' => json_decode($fields['payload'] ?? '{}', true) ?: [],
                        'branch_id' => ! empty($fields['branch_id']) ? (int) $fields['branch_id'] : null,
                        'user_id' => ! empty($fields['user_id']) ? (int) $fields['user_id'] : null,
                    ];
                }
            }

            // Check if the requested lastEventId is older than the oldest message in the stream
            $firstEntry = reset($rawEntries);
            if ($firstEntry && isset($firstEntry['id'])) {
                $oldestIdInStream = (int) $firstEntry['id'];
                if ($lastEventId < ($oldestIdInStream - 1)) {
                    // Gap detected: there may be missing events between lastEventId and oldest in Redis!
                    // Fall back to authoritative MySQL state
                    return null;
                }
            }

            return array_slice($matchedEvents, 0, $limit);
        } catch (Throwable $e) {
            Log::info("Redis stream read fallback to MySQL for tenant {$tenantId}: " . $e->getMessage());
            return null;
        }
    }

    public function getStreamKey(int $tenantId): string
    {
        return "sse:{$tenantId}:stream";
    }
}
