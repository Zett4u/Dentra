<?php

namespace App\Domains\Realtime\Services;

use App\Domains\Realtime\Contracts\RedisStreamServiceInterface;
use App\Models\SseEvent;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Redis;
use Throwable;

class RedisStreamService implements RedisStreamServiceInterface
{
    public const STREAM_MAXLEN = 1000;
    public const STREAM_TTL_SECONDS = 300;
    public const FALLBACK_LOG_COOLDOWN_SECONDS = 300;

    /**
     * In-process timestamp tracker for fallback log throttling when file cache is unavailable.
     *
     * @var array<string, int>
     */
    private static array $fallbackLoggedAt = [];

    /**
     * Reset in-process fallback log throttle state (for automated tests).
     */
    public static function resetFallbackLogThrottle(): void
    {
        self::$fallbackLoggedAt = [];
    }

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

            // 1. Publish with PhpRedis xadd(key, id, values, maxlen, approximate)
            $redisMessageId = Redis::command('xadd', [
                $streamKey,
                '*',
                $data,
                self::STREAM_MAXLEN,
                true,
            ]);

            if (! is_string($redisMessageId) || trim($redisMessageId) === '') {
                if ($this->shouldLogFallback('publish', $tenantId, 'Redis stream xadd returned empty or false result.')) {
                    Log::warning("Redis stream publish failed for tenant {$tenantId}: xadd returned empty/false.", [
                        'event_id' => $event->id,
                    ]);
                }

                return null;
            }

            // 2. Bound buffer lifetime with explicit EXPIRE
            Redis::command('expire', [
                $streamKey,
                self::STREAM_TTL_SECONDS,
            ]);

            // 3. Notify async SSE gateway subscribers only after confirmed stream publication
            RedisPubSubPublisher::publish("dentra:sse:tenant:{$tenantId}", [
                'id' => (int) $event->id,
                'tenant_id' => (int) $event->tenant_id,
                'branch_id' => $event->branch_id !== null ? (int) $event->branch_id : null,
                'user_id' => $event->user_id !== null ? (int) $event->user_id : null,
                'event_type' => $event->event_type,
                'payload' => $event->payload ?? [],
            ]);

            return $redisMessageId;
        } catch (Throwable $e) {
            if ($this->shouldLogFallback('publish', $tenantId, $e->getMessage())) {
                Log::warning("Redis stream publish failed for tenant {$tenantId}: ".$e->getMessage(), [
                    'event_id' => $event->id,
                    'error' => $e->getMessage(),
                ]);
            }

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

            // Read oldest entry first to detect retention gaps before scanning newest tail backwards (PhpRedis count int)
            $headEntries = Redis::command('xrange', [$streamKey, '-', '+', 1]);
            if (empty($headEntries) || ! is_array($headEntries)) {
                return null;
            }

            $firstEntry = reset($headEntries);
            $oldestIdInStream = ($firstEntry && isset($firstEntry['id'])) ? (int) $firstEntry['id'] : 0;
            if ($oldestIdInStream <= 0 || $lastEventId < ($oldestIdInStream - 1)) {
                // Gap detected or cursor precedes retained stream history: fall back to authoritative MySQL
                return null;
            }

            // Scan backwards from newest entry so streams with >211 entries still find recent cursors cleanly
            $rawTail = Redis::command('xrevrange', [$streamKey, '+', '-', $limit + 1]);
            if (empty($rawTail) || ! is_array($rawTail)) {
                return null;
            }

            $reversedMatches = [];
            foreach ($rawTail as $fields) {
                $globalId = isset($fields['id']) ? (int) $fields['id'] : 0;
                if ($globalId <= $lastEventId) {
                    break;
                }

                $reversedMatches[] = [
                    'id' => $globalId,
                    'event_type' => (string) ($fields['event_type'] ?? ''),
                    'payload' => json_decode($fields['payload'] ?? '{}', true) ?: [],
                    'branch_id' => ! empty($fields['branch_id']) ? (int) $fields['branch_id'] : null,
                    'user_id' => ! empty($fields['user_id']) ? (int) $fields['user_id'] : null,
                ];
            }

            return array_slice(array_reverse($reversedMatches), 0, $limit);
        } catch (Throwable $e) {
            if ($this->shouldLogFallback('read', $tenantId, $e->getMessage())) {
                Log::info("Redis stream read fallback to MySQL for tenant {$tenantId}: ".$e->getMessage());
            }

            return null;
        }
    }

    /**
     * Rate-limit repeated identical fallback logs (e.g. missing phpredis or transient outage)
     * across both long-lived workers and short-lived PHP-FPM/CLI requests without hiding genuine errors.
     */
    private function shouldLogFallback(string $operation, int $tenantId, string $errorMessage): bool
    {
        $key = 'redis_stream_fallback_log:'.sha1("{$operation}:{$tenantId}:{$errorMessage}");
        $now = time();

        if (isset(self::$fallbackLoggedAt[$key]) && ($now - self::$fallbackLoggedAt[$key]) < self::FALLBACK_LOG_COOLDOWN_SECONDS) {
            return false;
        }

        self::$fallbackLoggedAt[$key] = $now;

        try {
            $store = config('cache.stores.file') ? Cache::store('file') : Cache::store();
            if (! $store->add($key, $now, self::FALLBACK_LOG_COOLDOWN_SECONDS)) {
                return false;
            }
        } catch (Throwable) {
            // Fall back cleanly to in-process cooldown if file cache is unavailable
        }

        return true;
    }

    public function getStreamKey(int $tenantId): string
    {
        return "sse:{$tenantId}:stream";
    }
}
