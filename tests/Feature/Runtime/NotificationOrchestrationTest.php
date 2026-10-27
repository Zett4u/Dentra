<?php

namespace Tests\Feature\Runtime;

use App\Domains\Notification\Services\NotificationOrchestratorService;
use App\Domains\Realtime\Services\OutboxRelayService;
use App\Models\Notification;
use App\Models\NotificationDelivery;
use App\Models\PushSubscription;
use App\Models\SseEvent;
use App\Models\Tenant;
use App\Models\User;
use Mockery;
use Tests\TestCase;

class NotificationOrchestrationTest extends TestCase
{
    public function test_orchestrator_separates_in_app_and_push_destinations_from_domain_event(): void
    {
        $tenant = Tenant::create(['name' => 'Orchestrator Clinic', 'slug' => 'orch', 'status' => 'active']);

        $staffUser = User::create([
            'first_name' => 'Sara',
            'last_name' => 'Staff',
            'role' => 'staff',
            'status' => 'active',
        ]);

        // Register Web Push subscription for this staff user
        PushSubscription::create([
            'tenant_id' => $tenant->id,
            'user_id' => $staffUser->id,
            'device_name' => 'Staff Mobile Chrome',
            'endpoint' => 'https://push.example.com/sub/staff-1',
            'public_key' => 'pubkey-sample-123',
            'auth_token' => 'auth-sample-123',
            'status' => 'active',
            'last_seen_at' => now(),
        ]);

        $mockOutbox = Mockery::mock(OutboxRelayService::class);
        $mockOutbox->shouldReceive('record')
            ->once()
            ->with(
                $tenant->id,
                'notification.created',
                Mockery::on(fn ($payload) => isset($payload['notification_id']) && ! isset($payload['patient_name'])),
                null,
                $staffUser->id
            )
            ->andReturn(new SseEvent);

        $orchestrator = new NotificationOrchestratorService($mockOutbox);

        // Domain emits an event: Appointment Confirmed
        $domainEvent = [
            'tenant_id' => $tenant->id,
            'event_name' => 'appointment.confirmed',
            'reference_type' => 'appointment',
            'reference_id' => 892,
            'user_ids' => [$staffUser->id],
            'category' => 'appointments',
            'data' => [
                'appointment_id' => 892,
                'confirmed_by' => 'Patient Portal',
            ],
        ];

        $result = $orchestrator->handleDomainEvent($domainEvent);

        // 1. Verify In-App Notification created in MySQL
        $this->assertCount(1, $result['in_app']);
        $this->assertDatabaseHas('notifications', [
            'tenant_id' => $tenant->id,
            'user_id' => $staffUser->id,
            'type' => 'appointment.confirmed',
            'reference_type' => 'appointment',
            'reference_id' => 892,
        ]);

        // 2. Verify Web Push Delivery created in MySQL notification_deliveries
        $this->assertCount(1, $result['push_deliveries']);
        $this->assertDatabaseHas('notification_deliveries', [
            'tenant_id' => $tenant->id,
            'channel' => 'push',
            'recipient_reference' => 'https://push.example.com/sub/staff-1',
            'status' => 'pending',
        ]);
    }
}
