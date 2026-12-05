<?php

namespace App\Domains\Realtime\Services;

use Illuminate\Support\Facades\Redis;
use Throwable;

/**
 * Publishes lightweight PHI-free realtime hints to Redis Pub/Sub channels
 * so the async SSE gateway pushes immediately without polling.
 */
class RedisPubSubPublisher
{
    /**
     * @param  array<string, mixed>  $payload
     */
    public static function publish(string $channel, array $payload): void
    {
        try {
            $encoded = json_encode($payload, JSON_THROW_ON_ERROR);
            $connection = Redis::connection();
            $client = $connection->client();

            // Bypass Laravel's key prefix on raw PUBLISH when using phpredis so Node subscribes unambiguously
            if (is_object($client) && method_exists($client, 'rawCommand')) {
                $client->rawCommand('PUBLISH', $channel, $encoded);

                return;
            }

            Redis::publish($channel, $encoded);
        } catch (Throwable) {
            // Never allow realtime Pub/Sub issues to fail or roll back transactional workflows.
        }
    }
}
