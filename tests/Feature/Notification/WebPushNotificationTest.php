<?php

declare(strict_types=1);

namespace Tests\Feature\Notification;

use App\Context\TenantContext;
use App\Domains\Notification\Contracts\ChannelDriverInterface;
use App\Domains\Notification\Drivers\WebPushVapidDriver;
use App\Domains\Notification\Providers\TenantAwarePushProvider;
use App\Domains\Notification\Services\ActionItemService;
use App\Domains\Notification\Services\ChannelProviderResolver;
use App\Domains\Notification\Services\CredentialEncryptionService;
use App\Domains\Notification\Services\DeliveryExecutionService;
use App\Domains\Notification\Services\NotificationOrchestratorService;
use App\Domains\Notification\Services\NotificationRecipientResolver;
use App\Domains\Notification\Services\ProviderDriverFactory;
use App\Domains\Notification\Services\TenantProviderConfigRepository;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Reminder\Services\ReminderEngineService;
use App\Domains\Tenant\Services\PwaBrandingService;
use App\Jobs\EmitDomainNotificationsJob;
use App\Jobs\ProcessPushDeliveryJob;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\Notification;
use App\Models\NotificationDelivery;
use App\Models\Patient;
use App\Models\PatientDoctorAssignment;
use App\Models\PushSubscription;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\UserNotificationPreference;
use GuzzleHttp\Client;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Request as GuzzleRequest;
use GuzzleHttp\Psr7\Response as GuzzleResponse;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Minishlink\WebPush\VAPID;
use Psr\Http\Client\ClientInterface;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class WebPushNotificationTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenantA;

    private Tenant $tenantB;

    private Branch $branchA1;

    private Branch $branchA2;

    private Branch $branchB1;

    private User $staffA1;

    private User $staffA2;

    private User $doctorA1;

    private User $staffB1;

    /** @var array{publicKey: string, privateKey: string} */
    private array $vapidKeys;

    protected function setUp(): void
    {
        parent::setUp();

        $this->vapidKeys = VAPID::createVapidKeys();

        config([
            'notifications.web_push.enabled' => true,
            'notifications.web_push.vapid.subject' => 'mailto:push-test@dentra.local',
            'notifications.web_push.vapid.public_key' => $this->vapidKeys['publicKey'],
            'notifications.web_push.vapid.private_key' => $this->vapidKeys['privateKey'],
            'notifications.web_push.max_consecutive_failures' => 3,
        ]);

        $this->tenantA = Tenant::create([
            'name' => 'Alpha Push Dental',
            'slug' => 'alpha-push-'.uniqid(),
            'status' => 'active',
            'plan_code' => 'pro',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);
        $this->tenantB = Tenant::create([
            'name' => 'Beta Push Dental',
            'slug' => 'beta-push-'.uniqid(),
            'status' => 'active',
            'plan_code' => 'pro',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchA1 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Makati Main',
            'slug' => 'makati-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);
        $this->branchA2 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Ortigas Annex',
            'slug' => 'ortigas-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);
        $this->branchB1 = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Cebu',
            'slug' => 'cebu-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->staffA1 = $this->createClinicUser('Staff', 'One', 'staff', $this->tenantA->id, 'staff', $this->branchA1->id);
        $this->staffA2 = $this->createClinicUser('Staff', 'Two', 'staff', $this->tenantA->id, 'staff', $this->branchA1->id);
        $this->doctorA1 = $this->createClinicUser('Doc', 'One', 'doctor', $this->tenantA->id, 'doctor', $this->branchA1->id);
        $this->staffB1 = $this->createClinicUser('Beta', 'User', 'staff', $this->tenantB->id, 'staff', $this->branchB1->id);

        TenantContext::set(new TenantContext(
            tenantId: $this->tenantA->id,
            tenantSlug: $this->tenantA->slug,
            tenantName: $this->tenantA->name,
            status: 'active',
            userId: $this->staffA1->id,
            role: 'staff',
            tenant: $this->tenantA
        ));
    }

    protected function tearDown(): void
    {
        TenantContext::clear();
        parent::tearDown();
    }

    public function test_authenticated_subscription_lifecycle_encryption_secret_redaction_and_replacement(): void
    {
        $clientKeys1 = $this->generateBrowserSubscriptionKeys();
        $clientKeys2 = $this->generateBrowserSubscriptionKeys();
        $endpoint = 'https://fcm.googleapis.com/fcm/send/device-alpha-'.uniqid();

        $statusRes = $this->actingAsClinicUser($this->staffA1, $this->tenantA->id, $this->branchA1->id)
            ->getJson('/app/notifications/push/status');
        $statusRes->assertOk()
            ->assertJson([
                'enabled' => true,
                'vapid_public_key' => $this->vapidKeys['publicKey'],
                'push_enabled' => true,
                'devices' => [],
            ]);
        $this->assertStringNotContainsString($this->vapidKeys['privateKey'], $statusRes->getContent());

        // Attempt to forge tenant_id / user_id in request body; server must ignore client IDs
        $subRes = $this->actingAsClinicUser($this->staffA1, $this->tenantA->id, $this->branchA1->id)
            ->postJson('/app/notifications/push/subscribe', [
                'tenant_id' => $this->tenantB->id,
                'user_id' => $this->staffA2->id,
                'endpoint' => $endpoint,
                'keys' => [
                    'p256dh' => $clientKeys1['p256dh'],
                    'auth' => $clientKeys1['auth'],
                ],
                'device_name' => 'Reception Desktop Chrome',
            ]);

        $subRes->assertStatus(201)
            ->assertJsonPath('subscription.device_name', 'Reception Desktop Chrome')
            ->assertJsonPath('subscription.is_current_device', true);

        // Secrets & raw endpoint must not appear in API response
        $body = $subRes->getContent();
        $this->assertStringNotContainsString($clientKeys1['p256dh'], $body);
        $this->assertStringNotContainsString($clientKeys1['auth'], $body);
        $this->assertStringNotContainsString($endpoint, $body);

        // Encrypted at rest in database, never plaintext
        $rawRow = DB::table('push_subscriptions')->where('user_id', $this->staffA1->id)->first();
        $this->assertNotNull($rawRow);
        $this->assertSame($this->tenantA->id, (int) $rawRow->tenant_id);
        $this->assertSame($this->branchA1->id, (int) $rawRow->branch_id);
        $this->assertNotSame($clientKeys1['p256dh'], $rawRow->public_key);
        $this->assertNotSame($clientKeys1['auth'], $rawRow->auth_token);

        // Model toArray hides secrets
        $model = PushSubscription::find($rawRow->id);
        $this->assertArrayNotHasKey('public_key', $model->toArray());
        $this->assertArrayNotHasKey('auth_token', $model->toArray());
        $this->assertSame($clientKeys1['p256dh'], $model->public_key);
        $this->assertSame($clientKeys1['auth'], $model->auth_token);

        // Re-subscribing same endpoint replaces keys cleanly without duplicates
        $replaceRes = $this->actingAsClinicUser($this->staffA1, $this->tenantA->id, $this->branchA1->id)
            ->postJson('/app/notifications/push/subscribe', [
                'endpoint' => $endpoint,
                'keys' => [
                    'p256dh' => $clientKeys2['p256dh'],
                    'auth' => $clientKeys2['auth'],
                ],
                'device_name' => 'Reception Desktop Updated',
            ]);

        $replaceRes->assertOk()->assertJsonPath('subscription.device_name', 'Reception Desktop Updated');
        $this->assertSame(1, PushSubscription::where('tenant_id', $this->tenantA->id)->where('user_id', $this->staffA1->id)->count());
        $model->refresh();
        $this->assertSame($clientKeys2['p256dh'], $model->public_key);

        // Explicit unsubscribe revokes subscription without deleting notifications
        TenantContext::set(new TenantContext(
            tenantId: $this->tenantA->id,
            tenantSlug: $this->tenantA->slug,
            tenantName: $this->tenantA->name,
            status: 'active',
            userId: $this->staffA1->id,
            role: 'staff',
            tenant: $this->tenantA
        ));
        Notification::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->staffA1->id,
            'type' => 'appointment.confirmed',
            'category' => 'appointments',
            'priority' => 'normal',
            'data' => ['title' => 'Keep Me', 'body' => 'In-app history intact'],
        ]);

        $unsubRes = $this->actingAsClinicUser($this->staffA1, $this->tenantA->id, $this->branchA1->id)
            ->postJson('/app/notifications/push/unsubscribe', ['endpoint' => $endpoint]);
        $unsubRes->assertOk()->assertJsonPath('revoked_count', 1);

        $this->assertSame('revoked', $model->fresh()->status);
        $this->assertSame(1, Notification::withoutGlobalScopes()->where('user_id', $this->staffA1->id)->count());
    }

    public function test_cross_user_cross_tenant_inactive_and_invalid_subscription_requests_are_rejected(): void
    {
        $keys = $this->generateBrowserSubscriptionKeys();
        $endpoint = 'https://fcm.googleapis.com/fcm/send/owner-only-'.uniqid();

        $sub = PushSubscription::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA1->id,
            'branch_id' => $this->branchA1->id,
            'device_name' => 'Staff1 Device',
            'endpoint' => $endpoint,
            'public_key' => $keys['p256dh'],
            'auth_token' => $keys['auth'],
            'status' => 'active',
            'last_seen_at' => now(),
        ]);

        // Another user in same tenant cannot delete or unsubscribe Staff1's device
        $this->actingAsClinicUser($this->staffA2, $this->tenantA->id, $this->branchA1->id)
            ->deleteJson("/app/notifications/push/devices/{$sub->id}")
            ->assertNotFound();

        $this->actingAsClinicUser($this->staffA2, $this->tenantA->id, $this->branchA1->id)
            ->postJson('/app/notifications/push/unsubscribe', ['endpoint' => $endpoint])
            ->assertOk()
            ->assertJsonPath('revoked_count', 0);

        // Other tenant cannot view or delete Staff1's subscription
        $this->actingAsClinicUser($this->staffB1, $this->tenantB->id, $this->branchB1->id)
            ->deleteJson("/app/notifications/push/devices/{$sub->id}")
            ->assertNotFound();

        $this->assertTrue($sub->fresh()->isActive());

        // Invalid non-HTTPS endpoint & malformed keys fail validation
        $this->actingAsClinicUser($this->staffA1, $this->tenantA->id, $this->branchA1->id)
            ->postJson('/app/notifications/push/subscribe', [
                'endpoint' => 'http://insecure.clinic.test/push',
                'keys' => ['p256dh' => 'short', 'auth' => 'tiny'],
            ])
            ->assertStatus(422);

        // Inactive user is rejected
        $this->staffA2->update(['status' => 'inactive']);
        $this->actingAsClinicUser($this->staffA2, $this->tenantA->id, $this->branchA1->id)
            ->postJson('/app/notifications/push/subscribe', [
                'endpoint' => 'https://fcm.googleapis.com/fcm/send/inactive-'.uniqid(),
                'keys' => ['p256dh' => $keys['p256dh'], 'auth' => $keys['auth']],
            ])
            ->assertStatus(403);
    }

    public function test_logout_with_push_endpoint_revokes_only_that_device(): void
    {
        $keys1 = $this->generateBrowserSubscriptionKeys();
        $keys2 = $this->generateBrowserSubscriptionKeys();

        $desktop = PushSubscription::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA1->id,
            'branch_id' => $this->branchA1->id,
            'device_name' => 'Clinic Desktop',
            'endpoint' => 'https://fcm.googleapis.com/fcm/send/desktop-'.uniqid(),
            'public_key' => $keys1['p256dh'],
            'auth_token' => $keys1['auth'],
            'status' => 'active',
            'last_seen_at' => now(),
        ]);

        $phone = PushSubscription::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA1->id,
            'branch_id' => $this->branchA1->id,
            'device_name' => 'Doctor Phone',
            'endpoint' => 'https://fcm.googleapis.com/fcm/send/phone-'.uniqid(),
            'public_key' => $keys2['p256dh'],
            'auth_token' => $keys2['auth'],
            'status' => 'active',
            'last_seen_at' => now(),
        ]);

        $this->actingAsClinicUser($this->staffA1, $this->tenantA->id, $this->branchA1->id)
            ->post('/logout', ['push_endpoint' => $desktop->endpoint])
            ->assertRedirect();

        $this->assertSame('revoked', $desktop->fresh()->status);
        $this->assertTrue($phone->fresh()->isActive());
    }

    public function test_real_vapid_encryption_delivers_phi_free_payload_across_multiple_devices_and_deduplicates(): void
    {
        Queue::fake();

        $history = [];
        $mockHandler = new MockHandler([
            new GuzzleResponse(201, ['Location' => 'https://fcm.googleapis.com/msg/1']),
            new GuzzleResponse(201, ['Location' => 'https://fcm.googleapis.com/msg/2']),
        ]);
        $client = $this->bindMockPushHttpClient($mockHandler, $history);

        $keys1 = $this->generateBrowserSubscriptionKeys();
        $keys2 = $this->generateBrowserSubscriptionKeys();

        $sub1 = PushSubscription::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA1->id,
            'branch_id' => $this->branchA1->id,
            'device_name' => 'Workstation 1',
            'endpoint' => 'https://fcm.googleapis.com/fcm/send/dev-1-'.uniqid(),
            'public_key' => $keys1['p256dh'],
            'auth_token' => $keys1['auth'],
            'content_encoding' => 'aes128gcm',
            'status' => 'active',
            'last_seen_at' => now(),
        ]);

        $sub2 = PushSubscription::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA1->id,
            'branch_id' => $this->branchA1->id,
            'device_name' => 'Mobile 2',
            'endpoint' => 'https://fcm.googleapis.com/fcm/send/dev-2-'.uniqid(),
            'public_key' => $keys2['p256dh'],
            'auth_token' => $keys2['auth'],
            'content_encoding' => 'aes128gcm',
            'status' => 'active',
            'last_seen_at' => now(),
        ]);

        $notification = Notification::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->staffA1->id,
            'type' => 'appointment.confirmed',
            'category' => 'appointments',
            'priority' => 'high',
            'reference_type' => 'appointment',
            'reference_id' => 777,
            'data' => [
                'patient_name' => 'Confidential Patient Juan',
                'title' => 'Root Canal for Confidential Patient Juan',
                'body' => 'Appointment confirmed for Confidential Patient Juan.',
            ],
        ]);

        /** @var NotificationOrchestratorService $orchestrator */
        $orchestrator = app(NotificationOrchestratorService::class);
        $deliveries = $orchestrator->dispatchPush($this->tenantA->id, [$this->staffA1->id], 'appointments', 777, $notification->id, $this->branchA1->id);
        $this->assertCount(2, $deliveries);

        // Duplicate call with same notification & category deduplicates to existing delivery records
        $dupDeliveries = $orchestrator->dispatchPush($this->tenantA->id, [$this->staffA1->id], 'appointments', 777, $notification->id, $this->branchA1->id);
        $this->assertCount(2, $dupDeliveries);
        $this->assertSame(2, NotificationDelivery::where('tenant_id', $this->tenantA->id)->where('channel', 'push')->count());

        Queue::assertPushed(ProcessPushDeliveryJob::class, 2);

        // Execute queued delivery jobs directly
        $execService = $this->makeExecutionServiceWithHttpClient($client);
        foreach ($deliveries as $delivery) {
            (new ProcessPushDeliveryJob((int) $delivery->id, $this->tenantA->id))->handle($execService);
            // Re-running job after delivered must be a no-op
            (new ProcessPushDeliveryJob((int) $delivery->id, $this->tenantA->id))->handle($execService);
        }

        $this->assertCount(2, $history);

        foreach ($history as $tx) {
            /** @var GuzzleRequest $req */
            $req = $tx['request'];
            $this->assertTrue($req->hasHeader('Authorization'));
            $this->assertStringStartsWith('vapid ', $req->getHeaderLine('Authorization'));
            $this->assertSame('aes128gcm', $req->getHeaderLine('Content-Encoding'));
            $rawCiphertext = (string) $req->getBody();
            $this->assertStringNotContainsString('Confidential Patient Juan', $rawCiphertext);
            $this->assertStringNotContainsString('Root Canal', $rawCiphertext);
        }

        // Verify delivery rows and subscription telemetry updated
        foreach ($deliveries as $delivery) {
            $fresh = $delivery->fresh();
            $this->assertSame('sent', $fresh->status);
            $this->assertSame('delivered', $fresh->delivery_outcome);
            $this->assertStringStartsWith('vapid_', (string) $fresh->provider_message_id);
        }
        $this->assertNotNull($sub1->fresh()->last_success_at);
        $this->assertNotNull($sub2->fresh()->last_success_at);
    }

    public function test_temporary_provider_failure_retries_with_backoff_and_caps_attempts(): void
    {
        $keys = $this->generateBrowserSubscriptionKeys();
        $sub = PushSubscription::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA1->id,
            'branch_id' => $this->branchA1->id,
            'device_name' => 'Retry Device',
            'endpoint' => 'https://fcm.googleapis.com/fcm/send/retry-'.uniqid(),
            'public_key' => $keys['p256dh'],
            'auth_token' => $keys['auth'],
            'status' => 'active',
            'last_seen_at' => now(),
        ]);

        $history = [];
        $mockHandler = new MockHandler([
            new GuzzleResponse(503, [], 'Service Unavailable'),
            new GuzzleResponse(429, [], 'Too Many Requests'),
            new ConnectException('Timeout', new GuzzleRequest('POST', $sub->endpoint)),
        ]);
        $execService = $this->makeExecutionServiceWithHttpClient($this->bindMockPushHttpClient($mockHandler, $history));

        $delivery = NotificationDelivery::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'push_subscription_id' => $sub->id,
            'channel' => 'push',
            'event_type' => 'appointments',
            'recipient_reference' => $sub->endpoint,
            'idempotency_key' => hash('sha256', 'retry-push-'.uniqid()),
            'status' => 'pending',
            'attempt_count' => 0,
        ]);

        // Attempt 1 -> 503 retryable
        $claim1 = NotificationDelivery::claimForDispatch($delivery->id, $this->tenantA->id);
        $this->assertNotNull($claim1);
        $execService->executeClaimedDelivery($claim1['delivery'], $claim1['claim_token'], $claim1['delivery']->attempt_count);
        $delivery->refresh();
        $this->assertSame('failed_retryable', $delivery->status);
        $this->assertSame(1, $delivery->attempt_count);
        $this->assertNotNull($delivery->lease_expires_at);

        // Claim blocked while backoff lease active
        $this->assertNull(NotificationDelivery::claimForDispatch($delivery->id, $this->tenantA->id));

        // Attempt 2 -> 429 retryable (expire lease)
        $delivery->update(['lease_expires_at' => now()->subSecond()]);
        $claim2 = NotificationDelivery::claimForDispatch($delivery->id, $this->tenantA->id);
        $this->assertNotNull($claim2);
        $execService->executeClaimedDelivery($claim2['delivery'], $claim2['claim_token'], $claim2['delivery']->attempt_count);
        $delivery->refresh();
        $this->assertSame('failed_retryable', $delivery->status);
        $this->assertSame(2, $delivery->attempt_count);

        // Attempt 3 -> terminal after maxAttempts (3), marks subscription failing at threshold 3
        $delivery->update(['lease_expires_at' => now()->subSecond()]);
        $claim3 = NotificationDelivery::claimForDispatch($delivery->id, $this->tenantA->id);
        $this->assertNotNull($claim3);
        $execService->executeClaimedDelivery($claim3['delivery'], $claim3['claim_token'], $claim3['delivery']->attempt_count);
        $delivery->refresh();
        $this->assertSame('failed_terminal', $delivery->status);
        $this->assertSame('confirmed_failed', $delivery->delivery_outcome);
        $this->assertSame(3, $delivery->attempt_count);

        // No further claim allowed
        $this->assertNull(NotificationDelivery::claimForDispatch($delivery->id, $this->tenantA->id));
        $this->assertSame('failing', $sub->fresh()->status);
        $this->assertSame(3, $sub->fresh()->consecutive_failures);
    }

    public function test_expired_subscription_http_410_revokes_subscription_immediately_and_marks_terminal(): void
    {
        $keys = $this->generateBrowserSubscriptionKeys();
        $sub = PushSubscription::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA1->id,
            'branch_id' => $this->branchA1->id,
            'device_name' => 'Expired Browser',
            'endpoint' => 'https://fcm.googleapis.com/fcm/send/gone-'.uniqid(),
            'public_key' => $keys['p256dh'],
            'auth_token' => $keys['auth'],
            'status' => 'active',
            'last_seen_at' => now(),
        ]);

        $history = [];
        $execService = $this->makeExecutionServiceWithHttpClient(
            $this->bindMockPushHttpClient(new MockHandler([new GuzzleResponse(410, [], 'Gone')]), $history)
        );

        $delivery = NotificationDelivery::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'push_subscription_id' => $sub->id,
            'channel' => 'push',
            'event_type' => 'appointments',
            'recipient_reference' => $sub->endpoint,
            'idempotency_key' => hash('sha256', 'gone-push-'.uniqid()),
            'status' => 'pending',
            'attempt_count' => 0,
        ]);

        $claim = NotificationDelivery::claimForDispatch($delivery->id, $this->tenantA->id);
        $execService->executeClaimedDelivery($claim['delivery'], $claim['claim_token'], $claim['delivery']->attempt_count);

        $this->assertSame('failed_terminal', $delivery->fresh()->status);
        $this->assertSame('revoked', $sub->fresh()->status);
        $this->assertNotNull($sub->fresh()->revoked_at);
    }

    public function test_disabled_preferences_suppress_push_while_keeping_in_app_and_sse_intact(): void
    {
        Queue::fake();

        $keys = $this->generateBrowserSubscriptionKeys();
        PushSubscription::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA1->id,
            'branch_id' => $this->branchA1->id,
            'device_name' => 'Staff Browser',
            'endpoint' => 'https://fcm.googleapis.com/fcm/send/pref-'.uniqid(),
            'public_key' => $keys['p256dh'],
            'auth_token' => $keys['auth'],
            'status' => 'active',
            'last_seen_at' => now(),
        ]);

        // Disable appointments category in preferences
        UserNotificationPreference::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA1->id,
            'sound_mode' => 'all',
            'push_enabled' => true,
            'quiet_hours_enabled' => false,
            'timezone' => 'Asia/Manila',
            'category_preferences' => ['appointments' => false],
        ]);

        app(EmitDomainNotificationsJob::class, [
            'payload' => [
                'tenant_id' => $this->tenantA->id,
                'branch_id' => $this->branchA1->id,
                'event_type' => 'appointment.confirmed',
                'resource_type' => 'appointment',
                'resource_id' => 912,
                'title' => 'Confirmed Visit',
                'body' => 'Patient appointment confirmed.',
                'body_redacted' => 'Appointment confirmed.',
                'action_url' => '/app/calendar?appointment_id=912',
            ],
        ])->handle(
            app(NotificationRecipientResolver::class),
            app(NotificationOrchestratorService::class),
            app(ActionItemService::class)
        );

        // In-app & SSE event still created
        $this->assertDatabaseHas('notifications', [
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA1->id,
            'type' => 'appointment.confirmed',
        ]);
        $this->assertDatabaseHas('sse_events', [
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA1->id,
            'event_type' => 'notification.created',
        ]);

        // Push suppressed for disabled category
        $this->assertSame(0, NotificationDelivery::where('tenant_id', $this->tenantA->id)->where('channel', 'push')->count());
        Queue::assertNothingPushed();
    }

    public function test_notification_open_rechecks_branch_and_patient_assignment_authorization(): void
    {
        /** @var PatientCryptoService $crypto */
        $crypto = app(PatientCryptoService::class);
        $phoneEnc = $crypto->encryptPhone('09171234567');
        $emailEnc = $crypto->encryptEmail('patient-check@synthetic.test');

        $patient = Patient::create([
            'tenant_id' => $this->tenantA->id,
            'chart_number' => 'WP-'.uniqid(),
            'first_name' => 'Secret',
            'last_name' => 'Patient',
            'dob' => '1991-05-01',
            'gender' => 'other',
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
            'status' => 'active',
        ]);

        $day = now()->addDay()->toDateString();
        $appointmentId = (int) DB::table('appointments')->insertGetId([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $patient->id,
            'dentist_user_id' => $this->doctorA1->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => $day,
            'scheduled_start_at' => "{$day} 09:00:00",
            'scheduled_end_at' => "{$day} 10:00:00",
            'status' => 'confirmed',
            'revision' => 1,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // Unassign doctor from patient before they click notification
        PatientDoctorAssignment::where('patient_id', $patient->id)->delete();

        $notification = Notification::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->doctorA1->id,
            'type' => 'appointment.confirmed',
            'category' => 'appointments',
            'priority' => 'normal',
            'reference_type' => 'appointment',
            'reference_id' => $appointmentId,
            'data' => ['title' => 'Update', 'body' => 'Update', 'action_url' => "/app/calendar?appointment_id={$appointmentId}"],
        ]);

        // Clicking open must deny appointment navigation and return safe /app/notifications notice
        $this->actingAsClinicUser($this->doctorA1, $this->tenantA->id, $this->branchA1->id)
            ->getJson("/app/notifications/{$notification->id}/open")
            ->assertOk()
            ->assertJson([
                'available' => false,
                'action_url' => '/app/notifications',
            ]);

        // Wrong-tenant open is 404
        $this->actingAsClinicUser($this->staffB1, $this->tenantB->id, $this->branchB1->id)
            ->getJson("/app/notifications/{$notification->id}/open")
            ->assertNotFound();
    }

    /**
     * @return array{p256dh: string, auth: string}
     */
    private function generateBrowserSubscriptionKeys(): array
    {
        $ec = openssl_pkey_new([
            'curve_name' => 'prime256v1',
            'private_key_type' => OPENSSL_KEYTYPE_EC,
        ]);
        $details = openssl_pkey_get_details($ec);
        $rawPublic = "\x04"
            .str_pad($details['ec']['x'], 32, "\x00", STR_PAD_LEFT)
            .str_pad($details['ec']['y'], 32, "\x00", STR_PAD_LEFT);
        $rawAuth = random_bytes(16);

        return [
            'p256dh' => rtrim(strtr(base64_encode($rawPublic), '+/', '-_'), '='),
            'auth' => rtrim(strtr(base64_encode($rawAuth), '+/', '-_'), '='),
        ];
    }

    /**
     * @param  array<int, array<string, mixed>>  $history
     */
    private function bindMockPushHttpClient(MockHandler $mockHandler, array &$history): Client
    {
        $stack = HandlerStack::create($mockHandler);
        $stack->push(Middleware::history($history));
        $client = new Client(['handler' => $stack]);
        $this->app->instance(ClientInterface::class, $client);

        return $client;
    }

    private function makeExecutionServiceWithHttpClient(Client $client): DeliveryExecutionService
    {
        $driver = new WebPushVapidDriver(fn () => $client);
        $factory = new class($driver) extends ProviderDriverFactory
        {
            public function __construct(private readonly WebPushVapidDriver $pushDriver)
            {
                parent::__construct();
            }

            public function make(string $driverName): ChannelDriverInterface
            {
                if ($driverName === 'web_push_vapid') {
                    return $this->pushDriver;
                }

                return parent::make($driverName);
            }
        };

        $provider = new TenantAwarePushProvider(
            app(TenantProviderConfigRepository::class),
            $factory,
            app(CredentialEncryptionService::class)
        );
        $resolver = new ChannelProviderResolver;
        $resolver->register('push', $provider);

        return new DeliveryExecutionService(
            $resolver,
            app(ReminderEngineService::class)
        );
    }

    public function test_server_side_quiet_hours_and_dst_timezone_suppress_non_urgent_push_while_allowing_urgent_and_preserving_in_app(): void
    {
        $sub = PushSubscription::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA1->id,
            'branch_id' => $this->branchA1->id,
            'device_name' => 'Chrome on Android',
            'endpoint' => 'https://fcm.googleapis.com/fcm/send/qh-'.uniqid(),
            'public_key' => str_repeat('A', 64),
            'auth_token' => str_repeat('B', 24),
            'content_encoding' => 'aes128gcm',
            'status' => 'active',
            'last_seen_at' => now(),
        ]);

        $safe = $sub->toSafeArray($sub->endpointHash());
        $this->assertNotEmpty($safe['created_at']);

        // Overnight quiet hours 22:00 -> 07:00 in America/New_York (EDT UTC-4 in July, EST UTC-5 in Jan)
        $pref = UserNotificationPreference::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA1->id,
            'sound_mode' => 'all',
            'push_enabled' => true,
            'quiet_hours_enabled' => true,
            'quiet_hours_start' => '22:00',
            'quiet_hours_end' => '07:00',
            'timezone' => 'America/New_York',
            'category_preferences' => [],
        ]);

        // 2026-07-15T03:30:00Z is 23:30 EDT on July 14 (inside 22:00->07:00 overnight range)
        $julyNightUtc = new \DateTimeImmutable('2026-07-15T03:30:00Z');
        $this->assertTrue($pref->isCurrentlyWithinQuietHours($julyNightUtc));
        $this->assertFalse(UserNotificationPreference::isPushEnabledForCategory($this->tenantA->id, $this->staffA1->id, 'appointments', 'normal', $julyNightUtc));
        $this->assertTrue(UserNotificationPreference::isPushEnabledForCategory($this->tenantA->id, $this->staffA1->id, 'appointments', 'urgent', $julyNightUtc));

        // 2026-01-15T15:00:00Z is 10:00 EST (outside quiet hours even after DST shift)
        $janDayUtc = new \DateTimeImmutable('2026-01-15T15:00:00Z');
        $this->assertFalse($pref->isCurrentlyWithinQuietHours($janDayUtc));
        $this->assertTrue(UserNotificationPreference::isPushEnabledForCategory($this->tenantA->id, $this->staffA1->id, 'appointments', 'normal', $janDayUtc));

        // Freeze UTC time to current America/New_York night via UTC clock check for orchestrator
        $nytz = new \DateTimeZone('America/New_York');
        $ny2330 = new \DateTimeImmutable('2026-07-14 23:30:00', $nytz);
        $this->travelTo($ny2330);
        try {
            $orchestrator = app(NotificationOrchestratorService::class);
            $normalResult = $orchestrator->handleDomainEvent([
                'tenant_id' => $this->tenantA->id,
                'event_name' => 'appointment.confirmed',
                'user_ids' => [$this->staffA1->id],
                'reference_type' => 'appointment',
                'reference_id' => 911,
                'category' => 'appointments',
                'data' => [
                    'branch_id' => $this->branchA1->id,
                    'category' => 'appointments',
                    'priority' => 'normal',
                    'title' => 'Confirmed Visit',
                    'body' => 'Saved to in-app inbox even in quiet hours.',
                ],
            ]);
            // In-app preserved, background push suppressed
            $this->assertCount(1, $normalResult['in_app']);
            $this->assertCount(0, $normalResult['push_deliveries']);

            // Urgent alert breaks through quiet hours
            Queue::fake();
            $urgentResult = $orchestrator->handleDomainEvent([
                'tenant_id' => $this->tenantA->id,
                'event_name' => 'appointment.request_received',
                'user_ids' => [$this->staffA1->id],
                'reference_type' => 'appointment',
                'reference_id' => 912,
                'category' => 'appointments',
                'data' => [
                    'branch_id' => $this->branchA1->id,
                    'category' => 'appointments',
                    'priority' => 'urgent',
                    'title' => 'Urgent Alert',
                    'body' => 'Immediate attention requested.',
                ],
            ]);
            $this->assertCount(1, $urgentResult['in_app']);
            $this->assertCount(1, $urgentResult['push_deliveries']);
            Queue::assertPushed(ProcessPushDeliveryJob::class);
        } finally {
            $this->travelBack();
        }
    }

    private function actingAsClinicUser(User $user, int $tenantId, int $branchId): self
    {
        return $this->actingAs($user)->withSession([
            'active_tenant_id' => $tenantId,
            'active_branch_id' => $branchId,
        ]);
    }

    private function createClinicUser(
        string $first,
        string $last,
        string $role,
        int $tenantId,
        string $tenantRole,
        int $branchId
    ): User {
        $user = User::create([
            'first_name' => $first,
            'last_name' => $last,
            'email' => strtolower("{$first}.{$last}.".uniqid()).'@dentra-test.local',
            'password' => bcrypt('SecretPassword123!'),
            'role' => $role,
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $tenantId,
            'user_id' => $user->id,
            'role' => $tenantRole,
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
            'user_id' => $user->id,
            'role' => $tenantRole,
            'status' => 'active',
        ]);

        return $user;
    }

    public function test_resolves_dynamic_per_clinic_push_icon_without_hardcoded_dentra_fallback(): void
    {
        Storage::fake('public');

        $branding = app(PwaBrandingService::class);
        $orchestrator = app(NotificationOrchestratorService::class);

        // 1. Clinic without uploaded branding omits icon and badge completely (no DENTRA icon fallback)
        $this->assertNull($branding->resolvePushNotificationIcon($this->tenantB));
        $noBrandingPayload = $orchestrator->buildPrivacySafePushPayload(
            category: 'appointments',
            tenantName: $this->tenantB->name,
            tenantId: (int) $this->tenantB->id,
            icon: $branding->resolvePushNotificationIcon($this->tenantB),
        );
        $this->assertArrayNotHasKey('icon', $noBrandingPayload);
        $this->assertArrayNotHasKey('badge', $noBrandingPayload);

        // 2. Clinic A with uploaded branding suite resolves strictly to its relative /storage/tenant_branding/{id}/ path
        $dirA = "tenant_branding/{$this->tenantA->id}";
        $iconPathA = "{$dirA}/pwa_192_clinic_a.png";
        $icon512A = "{$dirA}/pwa_512_clinic_a.png";
        $appleA = "{$dirA}/pwa_apple_180_clinic_a.png";
        $logoPathA = "{$dirA}/logo_clinic_a.png";
        Storage::disk('public')->put($iconPathA, 'png-192-bytes');
        Storage::disk('public')->put($icon512A, 'png-512-bytes');
        Storage::disk('public')->put($appleA, 'png-180-bytes');
        Storage::disk('public')->put($logoPathA, 'png-logo-bytes');

        $this->tenantA->update([
            'clinical_preferences' => [
                'logo_path' => $logoPathA,
                'pwa_icon_192_path' => $iconPathA,
                'pwa_icon_512_path' => $icon512A,
                'pwa_apple_icon_path' => $appleA,
                'brand_primary_color' => '#0f4c81',
            ],
        ]);
        $this->tenantA->refresh();

        $resolvedA = $branding->resolvePushNotificationIcon($this->tenantA);
        $this->assertSame("/storage/{$iconPathA}", $resolvedA);

        $brandedPayloadA = $orchestrator->buildPrivacySafePushPayload(
            category: 'appointments',
            tenantName: $this->tenantA->name,
            tenantId: (int) $this->tenantA->id,
            icon: $resolvedA,
        );
        $this->assertSame("/storage/{$iconPathA}", $brandedPayloadA['icon']);
        $this->assertArrayNotHasKey('badge', $brandedPayloadA);

        // 3. Cross-tenant spoofed path stored on Clinic B must be rejected cleanly
        $this->tenantB->update([
            'clinical_preferences' => [
                'logo_path' => $logoPathA,
                'pwa_icon_192_path' => $iconPathA,
            ],
        ]);
        $this->tenantB->refresh();
        $this->assertNull($branding->resolvePushNotificationIcon($this->tenantB));
    }
}
