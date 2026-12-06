<?php

declare(strict_types=1);

namespace Tests\Feature\Runtime;

use App\Domains\Realtime\Services\OutboxRelayService;
use App\Domains\Realtime\Services\RedisStreamService;
use App\Models\SseEvent;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Redis;
use Illuminate\Support\Str;
use Tests\TestCase;

class RedisStreamRealIntegrationTest extends TestCase
{
    use DatabaseTransactions;

    private array $createdStreamKeys = [];

    protected function setUp(): void
    {
        parent::setUp();

        if (! extension_loaded('redis')) {
            $this->markTestSkipped('phpredis extension is not loaded in this PHP runtime.');
        }

        $host = (string) env('REAL_REDIS_HOST', env('REDIS_HOST', config('database.redis.default.host', '127.0.0.1')));
        $port = (int) env('REAL_REDIS_PORT', env('REDIS_PORT', config('database.redis.default.port', 6379)));
        $password = env('REAL_REDIS_PASSWORD', env('REDIS_PASSWORD', config('database.redis.default.password')));
        $prefix = (string) env('REAL_REDIS_PREFIX', 'dentra_real_test_'.Str::random(6).'_');

        Config::set('database.redis.client', 'phpredis');
        Config::set('database.redis.options.prefix', $prefix);
        Config::set('database.redis.default', array_merge(config('database.redis.default', []), [
            'host' => $host,
            'port' => $port,
            'password' => ($password === '' || $password === 'null') ? null : $password,
            'database' => 0,
        ]));
        app()->forgetInstance('redis');
        Redis::clearResolvedInstances();

        try {
            Redis::connection('default')->ping();
        } catch (\Throwable $e) {
            $this->markTestSkipped("Real Redis server unreachable at {$host}:{$port}: {$e->getMessage()}");
        }
    }

    protected function tearDown(): void
    {
        foreach ($this->createdStreamKeys as $key) {
            try {
                Redis::connection('default')->del($key);
            } catch (\Throwable) {
            }
        }
        Redis::purge('default');
        parent::tearDown();
    }

    private function makeEvent(int $tenantId, int $id, array $extraPayload = []): SseEvent
    {
        $ev = new SseEvent([
            'tenant_id' => $tenantId,
            'branch_id' => 1,
            'event_type' => 'notification.created',
            'payload' => array_merge(['event' => 'notification.created', 'notification_id' => $id], $extraPayload),
            'created_at' => now(),
        ]);
        $ev->id = $id;

        return $ev;
    }

    public function test_a_b_c_d_g_real_phpredis_xadd_xrange_xrevrange_maxlen_and_prefix(): void
    {
        $service = new RedisStreamService();
        $tenantId = random_int(800000, 899999);
        $streamKey = $service->getStreamKey($tenantId);
        $this->createdStreamKeys[] = $streamKey;

        // Test A: XADD writes stream entry and returns valid Redis stream ID
        $streamId1 = $service->publish($tenantId, $this->makeEvent($tenantId, 10, ['seq' => 1]));
        $streamId2 = $service->publish($tenantId, $this->makeEvent($tenantId, 11, ['seq' => 2]));
        $streamId3 = $service->publish($tenantId, $this->makeEvent($tenantId, 12, ['seq' => 3]));

        $this->assertNotNull($streamId1);
        $this->assertMatchesRegularExpression('/^\d+-\d+$/', $streamId1);
        $this->assertMatchesRegularExpression('/^\d+-\d+$/', (string) $streamId2);
        $this->assertMatchesRegularExpression('/^\d+-\d+$/', (string) $streamId3);

        // Test G: Prefix is respected on the real Redis connection
        $client = Redis::connection('default')->client();
        $actualPrefix = (string) $client->getOption(\Redis::OPT_PREFIX);
        $this->assertNotSame('', $actualPrefix);
        $rawExists = $client->rawCommand('EXISTS', $actualPrefix.$streamKey);
        $this->assertSame(1, (int) $rawExists);

        // Test B: XRANGE chronological order and count limit
        $chronological = Redis::command('xrange', [$streamKey, '-', '+', 2]);
        $this->assertCount(2, $chronological);
        $ids = array_map(fn ($fields) => (int) ($fields['id'] ?? 0), array_values($chronological));
        $this->assertSame([10, 11], $ids);

        // Test C: XREVRANGE reverse chronological order & service readEventsAfter(limit)
        $reverseTail = Redis::command('xrevrange', [$streamKey, '+', '-', 2]);
        $this->assertCount(2, $reverseTail);
        $revIds = array_map(fn ($fields) => (int) ($fields['id'] ?? 0), array_values($reverseTail));
        $this->assertSame([12, 11], $revIds);

        $replayed = $service->readEventsAfter($tenantId, 10, 2);
        $this->assertSame([11, 12], array_column($replayed ?? [], 'id'));

        // Test D: MAXLEN retention trims older entries beyond STREAM_MAXLEN (1000) cleanly
        $retentionTenant = $tenantId + 1;
        $retentionKey = $service->getStreamKey($retentionTenant);
        $this->createdStreamKeys[] = $retentionKey;

        for ($i = 1; $i <= 1150; $i++) {
            $res = $service->publish($retentionTenant, $this->makeEvent($retentionTenant, $i));
            $this->assertNotNull($res);
        }

        $len = (int) Redis::command('xlen', [$retentionKey]);
        $this->assertLessThan(1150, $len);
        $this->assertGreaterThanOrEqual(1000, $len);

        $gapCheck = $service->readEventsAfter($retentionTenant, 1, 50);
        $this->assertNull($gapCheck);
        $tailCheck = $service->readEventsAfter($retentionTenant, 1145, 50);
        $this->assertSame([1146, 1147, 1148, 1149, 1150], array_column($tailCheck ?? [], 'id'));
    }

    public function test_e_f_real_outbox_relay_pubsub_order_and_redis_unavailability_recovery(): void
    {
        $tenant = \App\Models\Tenant::create([
            'name' => 'Real Redis Test Clinic',
            'slug' => 'real-redis-'.Str::random(6),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);
        $branch = \App\Models\Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Real Redis Branch',
            'slug' => 'rr-b-'.Str::random(5),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $service = new RedisStreamService();
        $outbox = new OutboxRelayService($service);
        $tenantId = (int) $tenant->id;
        $branchId = (int) $branch->id;
        $streamKey = $service->getStreamKey($tenantId);
        $this->createdStreamKeys[] = $streamKey;

        // Test E1: XADD failure (wrong type on stream key) must NOT stamp published_at or emit Pub/Sub
        Redis::connection('default')->set($streamKey, 'corrupt-non-stream-type');
        $failEvent = SseEvent::create([
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
            'event_type' => 'notification.created',
            'payload' => ['notification_id' => 7001],
            'created_at' => now(),
        ]);
        $this->assertFalse(OutboxRelayService::publishImmediate($service, $failEvent));
        $this->assertNull($failEvent->fresh()->published_at);
        Redis::connection('default')->del($streamKey);

        // Test E2: Successful relay writes real Redis stream, stamps published_at, and emits Redis Pub/Sub
        $pubSubHost = (string) config('database.redis.default.host', '127.0.0.1');
        $pubSubPort = (int) config('database.redis.default.port', 6379);
        $pubSubPass = config('database.redis.default.password');
        $channel = "dentra:sse:tenant:{$tenantId}";

        $subSocket = @fsockopen($pubSubHost, $pubSubPort, $errno, $errstr, 3);
        $this->assertNotFalse($subSocket, "Unable to open Pub/Sub listener socket: {$errstr}");
        stream_set_timeout($subSocket, 3);
        if (! empty($pubSubPass)) {
            fwrite($subSocket, "*2\r\n\$4\r\nAUTH\r\n\$".strlen((string) $pubSubPass)."\r\n{$pubSubPass}\r\n");
            fgets($subSocket);
        }
        fwrite($subSocket, "*2\r\n\$9\r\nSUBSCRIBE\r\n\$".strlen($channel)."\r\n{$channel}\r\n");
        // Drain subscribe ack (*3\r\n$9\r\nsubscribe...)
        for ($l = 0; $l < 7; $l++) {
            fgets($subSocket);
        }

        $okEvent = SseEvent::create([
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
            'event_type' => 'notification.created',
            'payload' => ['notification_id' => 7002, 'branch_id' => $branchId],
            'created_at' => now(),
        ]);

        $this->assertTrue(OutboxRelayService::publishImmediate($service, $okEvent));
        $this->assertNotNull($okEvent->fresh()->published_at);
        $this->assertSame(1, (int) Redis::command('xlen', [$streamKey]));

        $pubSubData = '';
        for ($l = 0; $l < 7; $l++) {
            $line = fgets($subSocket);
            if ($line === false) {
                break;
            }
            $pubSubData .= $line;
        }
        fclose($subSocket);

        $this->assertStringContainsString('"notification_id":7002', $pubSubData);

        // Test F: Simulated Redis outage records retry metadata without published_at, then recovers cleanly
        $outageEvent = SseEvent::create([
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
            'event_type' => 'notification.created',
            'payload' => ['notification_id' => 7003, 'branch_id' => $branchId],
            'created_at' => now(),
        ]);

        $origConfig = config('database.redis.default');
        Config::set('database.redis.default', array_merge($origConfig, ['port' => 65530]));
        app()->forgetInstance('redis');
        Redis::clearResolvedInstances();

        $outbox->relayBatch(batchSize: 10, leaseSeconds: 30);
        $afterOutage = $outageEvent->fresh();
        $this->assertNull($afterOutage->published_at);
        $this->assertSame(1, (int) $afterOutage->publish_attempts);
        $this->assertNotNull($afterOutage->last_publish_error);

        // Restore live Redis connection and expire claim lease cleanly
        Config::set('database.redis.default', $origConfig);
        app()->forgetInstance('redis');
        Redis::clearResolvedInstances();
        SseEvent::where('id', $outageEvent->id)->update(['claim_expires_at' => now()->subSecond()]);

        $relayed = $outbox->relayBatch(batchSize: 10, leaseSeconds: 30);
        $this->assertGreaterThanOrEqual(1, $relayed);
        $this->assertNotNull($outageEvent->fresh()->published_at);
    }
}
