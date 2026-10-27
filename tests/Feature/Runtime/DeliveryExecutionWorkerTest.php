<?php

namespace Tests\Feature\Runtime;

use App\Domains\Notification\DTOs\ProviderResult;
use App\Domains\Notification\Providers\BaseStubChannelProvider;
use App\Domains\Notification\Services\ChannelProviderResolver;
use App\Domains\Notification\Services\DeliveryExecutionService;
use App\Domains\Reminder\Services\ActionTokenService;
use App\Domains\Reminder\Services\ReminderEngineService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Realtime\Services\OutboxRelayService;
use App\Models\NotificationDelivery;
use App\Models\ReminderInstance;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Support\Str;
use Mockery;
use Tests\TestCase;

class DeliveryExecutionWorkerTest extends TestCase
{
    private Tenant $tenant;
    private ChannelProviderResolver $resolver;
    private BaseStubChannelProvider $smsStub;
    private BaseStubChannelProvider $messengerStub;
    private BaseStubChannelProvider $emailStub;
    private ReminderEngineService $reminderEngine;
    private DeliveryExecutionService $worker;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenant = Tenant::create([
            'name' => 'Worker Test Clinic',
            'slug' => 'worker-test',
            'status' => 'active',
        ]);

        $this->smsStub = new BaseStubChannelProvider;
        $this->messengerStub = new BaseStubChannelProvider;
        $this->emailStub = new BaseStubChannelProvider;

        $this->resolver = new ChannelProviderResolver;
        $this->resolver->register('sms', $this->smsStub);
        $this->resolver->register('messenger', $this->messengerStub);
        $this->resolver->register('email', $this->emailStub);

        $tokenService = new ActionTokenService;
        $mockCapability = Mockery::mock(CapabilityResolver::class);
        $mockCapability->shouldReceive('can')->andReturn(true);
        $mockOutbox = Mockery::mock(OutboxRelayService::class);

        $this->reminderEngine = new ReminderEngineService($tokenService, $mockCapability, $mockOutbox);
        $this->worker = new DeliveryExecutionService($this->resolver, $this->reminderEngine, 3);
    }

    public function test_concurrent_worker_cannot_claim_active_lease_of_another_worker(): void
    {
        $tokenA = 'worker-a-' . Str::uuid();
        $tokenB = 'worker-b-' . Str::uuid();

        $delivery = NotificationDelivery::create([
            'tenant_id' => $this->tenant->id,
            'channel' => 'sms',
            'recipient_reference' => '+15551234567',
            'idempotency_key' => 'idemp-lease-test-1',
            'status' => 'pending',
            'attempt_count' => 0,
        ]);

        // Worker A claims batch with tokenA
        $claimedA = $this->worker->processBatch(batchSize: 10, leaseSeconds: 60, explicitClaimToken: $tokenA);
        $this->assertEquals(1, $claimedA);

        $delivery->refresh();
        $this->assertEquals('sent', $delivery->status);
        $this->assertEquals($tokenA, $delivery->claim_token);

        // Worker B attempts to claim the same batch
        $claimedB = $this->worker->processBatch(batchSize: 10, leaseSeconds: 60, explicitClaimToken: $tokenB);
        $this->assertEquals(0, $claimedB);
    }

    public function test_late_completion_by_expired_worker_cannot_overwrite_new_worker_state(): void
    {
        $tokenA = 'worker-a-' . Str::uuid();
        $tokenB = 'worker-b-' . Str::uuid();

        // 1. Delivery initially claimed by Worker A, but lease expired
        $delivery = NotificationDelivery::create([
            'tenant_id' => $this->tenant->id,
            'channel' => 'sms',
            'recipient_reference' => '+15551234567',
            'idempotency_key' => 'idemp-stale-test-1',
            'status' => 'processing',
            'claim_token' => $tokenA,
            'processing_started_at' => now()->subMinutes(5),
            'lease_expires_at' => now()->subMinutes(1), // EXPIRED LEASE
            'attempt_count' => 1,
        ]);

        // 2. Worker B reclaims the expired delivery
        $this->smsStub->willSucceed('provider-msg-from-worker-b');
        $claimedByB = $this->worker->processBatch(batchSize: 10, leaseSeconds: 60, explicitClaimToken: $tokenB);

        $this->assertEquals(1, $claimedByB);
        $delivery->refresh();
        $this->assertEquals('sent', $delivery->status);
        $this->assertEquals($tokenB, $delivery->claim_token);
        $this->assertEquals('provider-msg-from-worker-b', $delivery->provider_message_id);

        // 3. Worker A wakes up late and attempts to mark the delivery sent or failed using its old tokenA
        $staleSentUpdated = $delivery->markSent($tokenA, 'provider-msg-from-late-worker-a');
        $this->assertFalse($staleSentUpdated);

        $staleFailUpdated = $delivery->markFailedTerminal('Late failure from worker A', $tokenA);
        $this->assertFalse($staleFailUpdated);

        // State remains untouched as Worker B recorded it
        $delivery->refresh();
        $this->assertEquals('sent', $delivery->status);
        $this->assertEquals($tokenB, $delivery->claim_token);
        $this->assertEquals('provider-msg-from-worker-b', $delivery->provider_message_id);
    }

    public function test_crash_recovery_reclaims_expired_processing_lease(): void
    {
        $crashedToken = 'crashed-worker-' . Str::uuid();
        $recoveryToken = 'recovery-worker-' . Str::uuid();

        // Delivery was processing when worker crashed; lease is in the past
        $delivery = NotificationDelivery::create([
            'tenant_id' => $this->tenant->id,
            'channel' => 'sms',
            'recipient_reference' => '+15551234567',
            'idempotency_key' => 'idemp-crash-recover-1',
            'status' => 'processing',
            'claim_token' => $crashedToken,
            'processing_started_at' => now()->subMinutes(10),
            'lease_expires_at' => now()->subMinutes(5),
            'attempt_count' => 1,
        ]);

        $this->smsStub->willSucceed('recovered-msg-id-123');

        // Recovery worker runs
        $processed = $this->worker->processBatch(batchSize: 10, leaseSeconds: 60, explicitClaimToken: $recoveryToken);

        $this->assertEquals(1, $processed);
        $delivery->refresh();
        $this->assertEquals('sent', $delivery->status);
        $this->assertEquals($recoveryToken, $delivery->claim_token);
        $this->assertEquals(2, $delivery->attempt_count);
        $this->assertEquals('recovered-msg-id-123', $delivery->provider_message_id);
    }

    public function test_provider_receives_idempotency_key_and_records_provider_message_id(): void
    {
        $delivery = NotificationDelivery::create([
            'tenant_id' => $this->tenant->id,
            'channel' => 'messenger',
            'recipient_reference' => 'psid-9999',
            'idempotency_key' => 'idemp-messenger-loop-42',
            'status' => 'pending',
            'attempt_count' => 0,
        ]);

        $this->messengerStub->willSucceed('fb-mid-abc123xyz');

        $this->worker->processBatch(batchSize: 10, leaseSeconds: 60);

        // Verify provider abstraction received the exact idempotency key
        $dispatchedKeys = $this->messengerStub->getDispatchedIdempotencyKeys();
        $this->assertCount(1, $dispatchedKeys);
        $this->assertEquals('idemp-messenger-loop-42', $dispatchedKeys[0]);

        // Verify DB recorded provider_message_id
        $delivery->refresh();
        $this->assertEquals('sent', $delivery->status);
        $this->assertEquals('fb-mid-abc123xyz', $delivery->provider_message_id);
        $this->assertNull($delivery->lease_expires_at);
        $this->assertEquals(1, $delivery->attempt_count);
    }

    public function test_invalidation_enforcement_prevents_dispatch_for_cancelled_or_invalidated_reminders(): void
    {
        $instance = ReminderInstance::create([
            'tenant_id' => $this->tenant->id,
            'appointment_id' => 777,
            'appointment_version' => 1,
            'rule_id' => '24h_before',
            'scheduled_for' => now(),
            'status' => 'invalidated', // Rescheduled or cancelled
        ]);

        $delivery = NotificationDelivery::create([
            'tenant_id' => $this->tenant->id,
            'reminder_instance_id' => $instance->id,
            'channel' => 'sms',
            'recipient_reference' => '+15559876543',
            'idempotency_key' => 'idemp-invalidated-test',
            'status' => 'pending',
            'attempt_count' => 0,
        ]);

        $this->worker->processBatch(batchSize: 10, leaseSeconds: 60);

        // Provider must NOT have been called!
        $this->assertCount(0, $this->smsStub->getDispatchedDeliveries());

        // Delivery must be marked failed_terminal with 'reminder_invalidated'
        $delivery->refresh();
        $this->assertEquals('failed_terminal', $delivery->status);
        $this->assertEquals('reminder_invalidated', $delivery->last_error);
    }

    public function test_attempt_sequence_and_terminal_fallback_after_max_attempts(): void
    {
        $admin = User::create(['first_name' => 'Clinic', 'last_name' => 'Admin', 'role' => 'admin', 'status' => 'active']);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $admin->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $instance = ReminderInstance::create([
            'tenant_id' => $this->tenant->id,
            'appointment_id' => 888,
            'appointment_version' => 1,
            'rule_id' => '24h_before',
            'scheduled_for' => now(),
            'status' => 'executing',
        ]);

        $delivery = NotificationDelivery::create([
            'tenant_id' => $this->tenant->id,
            'reminder_instance_id' => $instance->id,
            'channel' => 'messenger',
            'recipient_reference' => 'psid-retry-test',
            'idempotency_key' => 'idemp-messenger-retry-test',
            'status' => 'pending',
            'attempt_count' => 0,
        ]);

        // Attempt 1: Transient failure -> status becomes failed_retryable, attempt_count = 1
        $this->messengerStub->willFailRetryable('Rate limited HTTP 429');
        $this->worker->processBatch(batchSize: 10, leaseSeconds: 60);

        $delivery->refresh();
        $this->assertEquals('failed_retryable', $delivery->status);
        $this->assertEquals(1, $delivery->attempt_count);
        $this->assertEquals('Rate limited HTTP 429', $delivery->last_error);

        // Fast-forward lease to simulate backoff passed
        $delivery->update(['lease_expires_at' => now()->subSecond()]);

        // Attempt 2: Another transient failure -> status stays failed_retryable, attempt_count = 2
        $this->messengerStub->willFailRetryable('Network timeout HTTP 504');
        $this->worker->processBatch(batchSize: 10, leaseSeconds: 60);

        $delivery->refresh();
        $this->assertEquals('failed_retryable', $delivery->status);
        $this->assertEquals(2, $delivery->attempt_count);

        // Fast-forward lease again
        $delivery->update(['lease_expires_at' => now()->subSecond()]);

        // Attempt 3: Third failure reaches maxAttempts (3) -> marks failed_terminal and triggers fallback to SMS!
        $this->messengerStub->willFailRetryable('Still failing on 3rd attempt');
        $this->worker->processBatch(batchSize: 10, leaseSeconds: 60);

        $delivery->refresh();
        $this->assertEquals('failed_terminal', $delivery->status);
        $this->assertEquals(3, $delivery->attempt_count);

        // Verify fallback delivery created for the next channel (sms)
        $fallback = NotificationDelivery::where('reminder_instance_id', $instance->id)
            ->where('channel', 'sms')
            ->first();

        $this->assertNotNull($fallback);
        $this->assertEquals('pending', $fallback->status);
        $this->assertEquals(0, $fallback->attempt_count);
    }
}
