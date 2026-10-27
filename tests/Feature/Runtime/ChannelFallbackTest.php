<?php

namespace Tests\Feature\Runtime;

use App\Domains\Realtime\Services\OutboxRelayService;
use App\Domains\Reminder\Services\ActionTokenService;
use App\Domains\Reminder\Services\ReminderEngineService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Models\NotificationDelivery;
use App\Models\ReminderInstance;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Mockery;
use Tests\TestCase;

class ChannelFallbackTest extends TestCase
{
    public function test_temporary_failure_retries_same_channel_without_triggering_fallback(): void
    {
        $tenant = Tenant::create(['name' => 'Fallback Clinic', 'slug' => 'fb', 'status' => 'active']);

        $tokenService = new ActionTokenService;
        $mockCapability = Mockery::mock(CapabilityResolver::class);
        $mockOutbox = Mockery::mock(OutboxRelayService::class);

        $engine = new ReminderEngineService($tokenService, $mockCapability, $mockOutbox);

        $instance = ReminderInstance::create([
            'tenant_id' => $tenant->id,
            'appointment_id' => 892,
            'appointment_version' => 1,
            'rule_id' => '24h_before',
            'scheduled_for' => now(),
            'status' => 'executing',
        ]);

        $delivery = NotificationDelivery::create([
            'tenant_id' => $tenant->id,
            'reminder_instance_id' => $instance->id,
            'channel' => 'messenger',
            'recipient_reference' => 'psid-12345',
            'idempotency_key' => 'idemp-messenger-1',
            'status' => 'processing',
            'attempt_count' => 0,
        ]);

        // 1. Simulate temporary failure (e.g. timeout)
        $fallback = $engine->handleDeliveryResult(
            delivery: $delivery,
            success: false,
            errorMessage: 'Gateway connection timed out (HTTP 504)',
            terminal: false
        );

        // Fallback must NOT be triggered on temporary retryable failure!
        $this->assertNull($fallback);
        $delivery->refresh();
        $this->assertEquals('failed_retryable', $delivery->status);
        $this->assertEquals(1, $delivery->attempt_count);
        $this->assertNotNull($delivery->lease_expires_at);

        // Total delivery records is still 1 (no new record created)
        $this->assertEquals(1, NotificationDelivery::where('reminder_instance_id', $instance->id)->count());
    }

    public function test_terminal_failure_triggers_fallback_to_next_entitled_channel(): void
    {
        $tenant = Tenant::create(['name' => 'Terminal Clinic', 'slug' => 'terminal', 'status' => 'active']);

        $admin = User::create(['first_name' => 'Admin', 'last_name' => 'Boss', 'role' => 'admin', 'status' => 'active']);
        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $admin->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $tokenService = new ActionTokenService;
        $mockCapability = Mockery::mock(CapabilityResolver::class);
        // Tenant is entitled to SMS
        $mockCapability->shouldReceive('can')
            ->with(Mockery::any(), 'reminders.sms', Mockery::any())
            ->andReturn(true);

        $mockOutbox = Mockery::mock(OutboxRelayService::class);

        $engine = new ReminderEngineService($tokenService, $mockCapability, $mockOutbox);

        $instance = ReminderInstance::create([
            'tenant_id' => $tenant->id,
            'appointment_id' => 892,
            'appointment_version' => 1,
            'rule_id' => '24h_before',
            'scheduled_for' => now(),
            'status' => 'executing',
        ]);

        $messengerDelivery = NotificationDelivery::create([
            'tenant_id' => $tenant->id,
            'reminder_instance_id' => $instance->id,
            'channel' => 'messenger',
            'recipient_reference' => '+15550001',
            'idempotency_key' => 'idemp-messenger-term',
            'status' => 'processing',
            'attempt_count' => 1,
        ]);

        // 2. Simulate terminal failure (e.g. recipient not reachable on Messenger)
        $fallbackDelivery = $engine->handleDeliveryResult(
            delivery: $messengerDelivery,
            success: false,
            errorMessage: 'Messenger recipient PSID revoked or unsubscribed',
            terminal: true
        );

        // Primary delivery is terminal
        $messengerDelivery->refresh();
        $this->assertEquals('failed_terminal', $messengerDelivery->status);

        // Fallback delivery is created for the next channel in cascade (SMS)
        $this->assertNotNull($fallbackDelivery);
        $this->assertEquals('sms', $fallbackDelivery->channel);
        $this->assertEquals('pending', $fallbackDelivery->status);
        $this->assertEquals($instance->id, $fallbackDelivery->reminder_instance_id);
        $this->assertNotEquals($messengerDelivery->idempotency_key, $fallbackDelivery->idempotency_key);

        // Database now contains 2 distinct delivery records for this reminder instance
        $this->assertEquals(2, NotificationDelivery::where('reminder_instance_id', $instance->id)->count());
    }
}
