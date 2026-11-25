<?php

namespace Tests\Feature\Runtime;

use App\Domains\Realtime\Services\RedisStreamService;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Redis;
use RuntimeException;
use Tests\TestCase;

class RedisStreamFallbackLoggingTest extends TestCase
{
    public function test_read_events_after_falls_back_to_null_and_deduplicates_repeated_logs(): void
    {
        Cache::store('file')->flush();
        RedisStreamService::resetFallbackLogThrottle();

        Redis::shouldReceive('command')
            ->times(3)
            ->andThrow(new RuntimeException('Simulated Redis connection refused'));

        Log::shouldReceive('info')
            ->once()
            ->withArgs(fn (string $msg) => str_contains($msg, 'Redis stream read fallback to MySQL for tenant 9'));

        $service = new RedisStreamService;

        $this->assertNull($service->readEventsAfter(9, 100));
        $this->assertNull($service->readEventsAfter(9, 101));
        $this->assertNull($service->readEventsAfter(9, 102));
    }
}
