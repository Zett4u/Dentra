<?php

namespace App\Domains\Realtime\Contracts;

use App\Models\SseEvent;

interface RedisStreamServiceInterface
{
    /**
     * Publish an event to the tenant's Redis stream with MAXLEN and TTL (EXPIRE).
     */
    public function publish(int $tenantId, SseEvent $event): ?string;

    /**
     * Read events after a given global cursor from the tenant's Redis stream.
     * Returns array of events, or null if Redis cannot confidently reconstruct.
     *
     * @return array<int, array{id: int, event_type: string, payload: array}>|null
     */
    public function readEventsAfter(int $tenantId, int $lastEventId, int $limit = 200): ?array;

    /**
     * Get the stream name for a tenant.
     */
    public function getStreamKey(int $tenantId): string;
}
