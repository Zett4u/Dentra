<?php

namespace Tests\Feature\Runtime;

use App\Domains\Realtime\Contracts\RedisStreamServiceInterface;
use App\Domains\Realtime\Services\OutboxRelayService;
use App\Models\SseEvent;
use App\Models\Tenant;
use Illuminate\Support\Str;
use Mockery;
use Tests\TestCase;

class CrashRecoveryTest extends TestCase
{
    public function test_crash_recovery_reclaims_and_republishes_after_lease_expiry(): void
    {
        $tenant = Tenant::create(['name' => 'Crash Clinic', 'slug' => 'crash', 'status' => 'active']);

        $crashedWorkerToken = 'crashed-worker-' . Str::uuid();

        // 1. Simulate Worker 1 crashing after claiming and publishing, but BEFORE updating published_at in MySQL
        $crashedEvent = SseEvent::create([
            'tenant_id' => $tenant->id,
            'event_type' => 'appointment.rescheduled',
            'payload' => ['appointment_id' => 892, 'version' => 2],
            'created_at' => now()->subMinutes(5),
            'claimed_at' => now()->subMinutes(5),
            'claim_token' => $crashedWorkerToken,
            'claim_expires_at' => now()->subMinutes(4), // Lease expired 4 minutes ago!
            'published_at' => null, // Worker 1 crashed, MySQL never got updated
            'publish_attempts' => 1,
        ]);

        $this->assertNull($crashedEvent->published_at);
        $this->assertEquals($crashedWorkerToken, $crashedEvent->claim_token);

        // 2. Setup Recovery Worker (Worker 2)
        $recoveryToken = 'recovery-worker-' . Str::uuid();
        $mockRedis = Mockery::mock(RedisStreamServiceInterface::class);
        $mockRedis->shouldReceive('publish')
            ->once()
            ->with($tenant->id, Mockery::on(fn ($e) => $e->id === $crashedEvent->id))
            ->andReturn('redis-stream-msg-2');

        $relayService = new OutboxRelayService($mockRedis);

        // 3. Worker 2 runs relay batch
        $relayedCount = $relayService->relayBatch(batchSize: 10, leaseSeconds: 60, explicitClaimToken: $recoveryToken);

        // 4. Verify Worker 2 successfully reclaimed and published the event (At-Least-Once Delivery)
        $this->assertEquals(1, $relayedCount);

        $recoveredEvent = $crashedEvent->fresh();
        $this->assertEquals($recoveryToken, $recoveredEvent->claim_token);
        $this->assertNotNull($recoveredEvent->published_at);
        $this->assertEquals(2, $recoveredEvent->publish_attempts);
    }
}
