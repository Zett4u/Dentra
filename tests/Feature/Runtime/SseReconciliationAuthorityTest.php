<?php

namespace Tests\Feature\Runtime;

use App\Domains\Realtime\Contracts\RedisStreamServiceInterface;
use App\Domains\Realtime\Services\SseReconciliationService;
use App\Models\SseEvent;
use App\Models\Tenant;
use Mockery;
use Tests\TestCase;

class SseReconciliationAuthorityTest extends TestCase
{
    public function test_sse_reconciliation_replays_under_limit_and_filters_unauthorized_branches(): void
    {
        $tenant = Tenant::create(['name' => 'SSE Clinic', 'slug' => 'sse', 'status' => 'active']);

        $branch1 = \App\Models\Branch::withoutGlobalScopes()->create([
            'tenant_id' => $tenant->id,
            'name' => 'Branch 1',
            'slug' => 'b1',
            'status' => 'active',
        ]);

        $branch2 = \App\Models\Branch::withoutGlobalScopes()->create([
            'tenant_id' => $tenant->id,
            'name' => 'Branch 2',
            'slug' => 'b2',
            'status' => 'active',
        ]);

        // Baseline event so event1->id > 1
        SseEvent::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch1->id,
            'event_type' => 'baseline',
            'payload' => [],
            'created_at' => now(),
            'published_at' => now(),
        ]);

        // Event for Branch 1
        $event1 = SseEvent::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch1->id,
            'event_type' => 'appointment.updated',
            'payload' => ['entity_type' => 'appointment', 'entity_id' => 101],
            'created_at' => now(),
            'published_at' => now(),
        ]);

        // Event for Branch 2 (user not authorized for branch 2)
        $event2 = SseEvent::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch2->id,
            'event_type' => 'appointment.updated',
            'payload' => ['entity_type' => 'appointment', 'entity_id' => 102],
            'created_at' => now(),
            'published_at' => now(),
        ]);

        $mockRedis = Mockery::mock(RedisStreamServiceInterface::class);
        $mockRedis->shouldReceive('readEventsAfter')->andReturn(null); // Force MySQL fallback

        $service = new SseReconciliationService($mockRedis);

        // Staff user authorized ONLY for Branch 1
        $result = $service->reconcile(
            tenantId: $tenant->id,
            lastEventId: 0, // Request from beginning
            userId: 99,
            authorizedBranchIds: [$branch1->id],
            isOrgAdmin: false
        );

        $this->assertEquals('none', $result['action']); // lastEventId <= 0

        $replayed = $service->reconcile(
            tenantId: $tenant->id,
            lastEventId: $event1->id - 1,
            userId: 99,
            authorizedBranchIds: [$branch1->id],
            isOrgAdmin: false
        );

        $this->assertEquals('replay', $replayed['action']);
        // Only Event 1 should be returned, Event 2 must be filtered out because user has no Branch 2 access!
        $this->assertCount(1, $replayed['events']);
        $this->assertEquals($event1->id, $replayed['events'][0]['id']);
    }

    public function test_sse_reconciliation_forces_rest_refetch_when_gap_exceeds_200(): void
    {
        $tenant = Tenant::create(['name' => 'Gap Clinic', 'slug' => 'gap', 'status' => 'active']);

        // Create 205 events to exceed the buffer limit
        $events = [];
        for ($i = 1; $i <= 205; $i++) {
            $events[] = [
                'tenant_id' => $tenant->id,
                'event_type' => 'queue.ticket_called',
                'payload' => json_encode(['ticket_id' => $i]),
                'created_at' => now(),
                'published_at' => now(),
            ];
        }
        SseEvent::insert($events);

        $mockRedis = Mockery::mock(RedisStreamServiceInterface::class);
        $mockRedis->shouldReceive('readEventsAfter')->andReturn(null); // Fallback to MySQL

        $service = new SseReconciliationService($mockRedis);

        $result = $service->reconcile(
            tenantId: $tenant->id,
            lastEventId: 1, // Gap of > 200 events!
            userId: 1,
            authorizedBranchIds: [],
            isOrgAdmin: true
        );

        // Must emit reconciliation_required signal rather than attempting huge replay
        $this->assertEquals('reconciliation_required', $result['action']);
        $this->assertStringContainsString('exceeds buffer limit', $result['message']);
    }
}
