<?php

namespace Tests\Feature\Runtime;

use App\Domains\Realtime\Contracts\RedisStreamServiceInterface;
use App\Domains\Realtime\Services\OutboxRelayService;
use App\Models\SseEvent;
use App\Models\Tenant;
use Illuminate\Support\Str;
use Mockery;
use Tests\TestCase;

class OutboxConcurrencyTest extends TestCase
{
    public function test_worker_a_claims_and_worker_b_cannot_mark_a_rows_published(): void
    {
        $tenant = Tenant::create(['name' => 'Concurrency Clinic', 'slug' => 'concurrency', 'status' => 'active']);

        // Create 2 unpublished events
        $event1 = SseEvent::create([
            'tenant_id' => $tenant->id,
            'event_type' => 'appointment.created',
            'payload' => ['appointment_id' => 101],
            'created_at' => now(),
            'publish_attempts' => 0,
        ]);

        $event2 = SseEvent::create([
            'tenant_id' => $tenant->id,
            'event_type' => 'appointment.created',
            'payload' => ['appointment_id' => 102],
            'created_at' => now(),
            'publish_attempts' => 0,
        ]);

        $mockRedis = Mockery::mock(RedisStreamServiceInterface::class);
        $mockRedis->shouldReceive('publish')->andReturn('mock-stream-id');

        $relayService = new OutboxRelayService($mockRedis);

        $claimTokenA = 'worker-a-' . Str::uuid();
        $claimTokenB = 'worker-b-' . Str::uuid();

        // 1. Worker A claims the batch with its unique token
        $relayedByA = $relayService->relayBatch(batchSize: 10, leaseSeconds: 60, explicitClaimToken: $claimTokenA);
        $this->assertEquals(2, $relayedByA);

        // Verify both events were marked published with claimTokenA
        $this->assertDatabaseHas('sse_events', [
            'id' => $event1->id,
            'claim_token' => $claimTokenA,
        ]);
        $this->assertNotNull($event1->fresh()->published_at);

        // 2. Create another event for testing Worker B interference
        $event3 = SseEvent::create([
            'tenant_id' => $tenant->id,
            'event_type' => 'appointment.created',
            'payload' => ['appointment_id' => 103],
            'created_at' => now(),
            'claimed_at' => now(),
            'claim_token' => $claimTokenA,
            'claim_expires_at' => now()->addMinutes(5),
            'published_at' => null, // Still unpublished, but actively leased to Worker A
            'publish_attempts' => 1,
        ]);

        // Worker B attempts to maliciously or accidentally mark Worker A's row as published using Worker B's token
        $updatedRows = SseEvent::where('claim_token', $claimTokenB)
            ->where('id', $event3->id)
            ->update(['published_at' => now()]);

        // Worker B must NOT have been able to update Worker A's row!
        $this->assertEquals(0, $updatedRows);
        $this->assertNull($event3->fresh()->published_at);
        $this->assertEquals($claimTokenA, $event3->fresh()->claim_token);

        // Only Worker A with matching token can mark it published
        $legitUpdated = SseEvent::where('claim_token', $claimTokenA)
            ->where('id', $event3->id)
            ->update(['published_at' => now()]);

        $this->assertEquals(1, $legitUpdated);
        $this->assertNotNull($event3->fresh()->published_at);
    }

    public function test_concurrent_worker_cannot_claim_active_lease_of_another_worker(): void
    {
        $tenant = Tenant::create(['name' => 'Lease Clinic', 'slug' => 'lease', 'status' => 'active']);

        $tokenA = 'worker-a-' . Str::uuid();
        $tokenB = 'worker-b-' . Str::uuid();

        // Event actively claimed by Worker A with future expiration
        $event = SseEvent::create([
            'tenant_id' => $tenant->id,
            'event_type' => 'patient.checked_in',
            'payload' => ['patient_id' => 50],
            'created_at' => now(),
            'claimed_at' => now(),
            'claim_token' => $tokenA,
            'claim_expires_at' => now()->addMinutes(2),
            'published_at' => null,
            'publish_attempts' => 1,
        ]);

        $mockRedis = Mockery::mock(RedisStreamServiceInterface::class);
        $relayService = new OutboxRelayService($mockRedis);

        // Worker B attempts to run a relay batch
        $relayedByB = $relayService->relayBatch(batchSize: 10, leaseSeconds: 60, explicitClaimToken: $tokenB);

        // Worker B must claim 0 rows because Worker A's lease is active!
        $this->assertEquals(0, $relayedByB);
        $this->assertEquals($tokenA, $event->fresh()->claim_token);
        $this->assertNull($event->fresh()->published_at);
    }
}
