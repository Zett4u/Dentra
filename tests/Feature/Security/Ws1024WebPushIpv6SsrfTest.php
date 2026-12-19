<?php

declare(strict_types=1);

namespace Tests\Feature\Security;

use App\Domains\Notification\Drivers\WebPushVapidDriver;
use App\Domains\Notification\Services\PushEndpointSecurityValidator;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\NotificationDelivery;
use App\Models\PushSubscription;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantProviderConfig;
use App\Models\User;
use DomainException;
use GuzzleHttp\Client;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Response as GuzzleResponse;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Minishlink\WebPush\VAPID;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class Ws1024WebPushIpv6SsrfTest extends TestCase
{
    use RefreshDatabase;
    use SeedsOperationalClinicSubscription;

    /** @var array{publicKey: string, privateKey: string} */
    private array $vapidKeys;

    private Tenant $tenant;

    private Branch $branch;

    private User $staff;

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

        $this->tenant = Tenant::create([
            'name' => 'WS1-024 SSRF Clinic',
            'slug' => 'ws1024-ssrf-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);
        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Main',
            'slug' => 'main-'.uniqid(),
            'status' => 'active',
            'is_main' => true,
        ]);
        $this->staff = User::create([
            'first_name' => 'Push',
            'last_name' => 'Tester',
            'email' => 'ws1024.'.uniqid().'@clinic.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->staff->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->staff->id,
            'role' => 'staff',
            'status' => 'active',
        ]);
    }

    public function test_1_and_2_valid_public_ipv4_and_ipv6_endpoints_are_accepted(): void
    {
        $validator = new PushEndpointSecurityValidator($this->neverCalledDns());

        $v4 = $validator->resolveAndValidate('https://216.239.38.57/push/sub-1');
        $this->assertTrue($v4['is_ip_literal']);
        $this->assertSame(['216.239.38.57'], $v4['resolved_ips']);
        $this->assertSame(443, $v4['port']);

        $v6 = $validator->resolveAndValidate('https://[2001:4860:4802:36::39]/push/sub-2');
        $this->assertTrue($v6['is_ip_literal']);
        $this->assertSame(['2001:4860:4802:36::39'], $v6['resolved_ips']);
        $this->assertSame(443, $v6['port']);
    }

    public function test_3_to_12_prohibited_ipv4_ipv6_and_mapped_literals_are_rejected(): void
    {
        $validator = new PushEndpointSecurityValidator($this->neverCalledDns());

        $blocked = [
            // 3. IPv4 loopback
            'https://127.0.0.1/push',
            'https://127.10.20.30/push',
            // 4. IPv4 private & CGNAT
            'https://10.0.0.1/push',
            'https://172.16.0.1/push',
            'https://192.168.1.50/push',
            'https://100.64.0.1/push',
            // 5. IPv4 link-local / unspecified / reserved
            'https://169.254.169.254/latest/meta-data',
            'https://169.254.0.1/push',
            'https://0.0.0.0/push',
            'https://224.0.0.1/push',
            'https://240.0.0.1/push',
            // 6. IPv6 loopback
            'https://[::1]/push',
            'https://[0:0:0:0:0:0:0:1]/push',
            // 7. IPv6 unspecified
            'https://[::]/push',
            'https://[0:0:0:0:0:0:0:0]/push',
            // 8. IPv6 link-local (fe80::/10) & zone ID
            'https://[fe80::1]/push',
            'https://[febf::1]/push',
            'https://[fe80::1%25eth0]/push',
            // 9. IPv6 unique-local (fc00::/7)
            'https://[fc00::1]/push',
            'https://[fd00:ec2::254]/latest/meta-data',
            'https://[fdff::1]/push',
            // 10. IPv4-mapped IPv6 private & metadata
            'https://[::ffff:10.0.0.5]/push',
            'https://[::ffff:172.16.0.5]/push',
            'https://[::ffff:192.168.1.1]/push',
            'https://[::ffff:169.254.169.254]/latest/meta-data',
            'https://[::ffff:0a00:0005]/push',
            // 11. IPv4-mapped IPv6 loopback
            'https://[::ffff:127.0.0.1]/push',
            'https://[::ffff:7f00:1]/push',
            'https://[0:0:0:0:0:ffff:127.0.0.1]/push',
            // 12. IPv6 multicast & special/transition/documentation
            'https://[ff02::1]/push',
            'https://[ff0e::1]/push',
            'https://[64:ff9b::127.0.0.1]/push',
            'https://[::127.0.0.1]/push',
            'https://[2001:db8::1]/push',
            'https://[2002:7f00:1::]/push',
            'https://[2001::1]/push',
            'https://[100::1]/push',
            // Scheme / credential / encoding bypasses
            'http://216.239.38.57/push',
            'http://localhost/push',
            'https://user:pass@216.239.38.57/push',
            'https://localhost./push',
            'https://metadata.google.internal./computeMetadata/v1/',
            'https://2130706433/push',
            'https://0x7f000001/push',
            'https://[2001:4860:4802:36::39/push',
            'https://service.home.arpa/push',
        ];

        foreach ($blocked as $endpoint) {
            $this->assertFalse($validator->isValid($endpoint), "Expected endpoint to be rejected: {$endpoint}");
        }
    }

    public function test_13_to_17_dns_failures_mixed_empty_and_malformed_responses_fail_closed(): void
    {
        $cases = [
            // 13. DNS A failure
            'dns_a_failure' => ['a' => false, 'aaaa' => [['ipv6' => '2001:4860:4802:36::39']]],
            // 14. DNS AAAA failure
            'dns_aaaa_failure' => ['a' => [['ip' => '216.239.38.57']], 'aaaa' => false],
            // 15. Mixed public/private DNS answers
            'mixed_public_a_private_aaaa' => [
                'a' => [['ip' => '216.239.38.57']],
                'aaaa' => [['ipv6' => 'fd00:ec2::254']],
            ],
            'mixed_private_a_public_aaaa' => [
                'a' => [['ip' => '10.0.0.5']],
                'aaaa' => [['ipv6' => '2001:4860:4802:36::39']],
            ],
            'mixed_public_a_mapped_loopback_aaaa' => [
                'a' => [['ip' => '216.239.38.57']],
                'aaaa' => [['ipv6' => '::ffff:127.0.0.1']],
            ],
            // 16. Empty DNS response
            'empty_dns' => ['a' => [], 'aaaa' => []],
            // 17. Malformed DNS responses
            'malformed_not_array' => 'not-an-array',
            'malformed_missing_aaaa' => ['a' => [['ip' => '216.239.38.57']]],
            'malformed_a_missing_ip' => ['a' => [['host' => 'push.vendor.com']], 'aaaa' => []],
            'malformed_a_has_ipv6' => ['a' => [['ip' => '2001:4860:4802:36::39']], 'aaaa' => []],
            'malformed_aaaa_has_ipv4' => ['a' => [], 'aaaa' => [['ipv6' => '216.239.38.57']]],
            'malformed_garbage_ip' => ['a' => [['ip' => 'not-an-ip']], 'aaaa' => []],
        ];

        foreach ($cases as $label => $response) {
            $validator = new PushEndpointSecurityValidator(static fn (string $host) => $response);
            $this->assertFalse(
                $validator->isValid('https://push.vendor.example/sub'),
                "Expected DNS case [{$label}] to fail closed."
            );
        }
    }

    public function test_18_dns_rebinding_blocks_dispatch_and_guzzle_options_pin_resolved_ips(): void
    {
        $sub = $this->createSubscription('https://rebind.vendor.example/push/device-1');
        $delivery = $this->createDelivery($sub);
        $config = $this->createProviderConfig();

        // Phase A: at subscribe time, hostname resolves to public IPv4 + IPv6
        $phase = 'subscribe';
        $validator = new PushEndpointSecurityValidator(static function (string $host) use (&$phase): array {
            if ($phase === 'subscribe') {
                return [
                    'a' => [['ip' => '216.239.38.57']],
                    'aaaa' => [['ipv6' => '2001:4860:4802:36::39']],
                ];
            }

            // Phase B: attacker flips DNS to loopback IPv6 / mapped IPv4 before dispatch
            return [
                'a' => [['ip' => '216.239.38.57']],
                'aaaa' => [['ipv6' => '::ffff:127.0.0.1']],
            ];
        });

        $target = $validator->resolveAndValidate($sub->endpoint);
        $this->assertSame(['216.239.38.57', '2001:4860:4802:36::39'], $target['resolved_ips']);

        // Confirm connect-time IP pinning options for libcurl
        $opts = $validator->buildPinnedGuzzleOptions($target);
        $this->assertFalse($opts['allow_redirects']);
        $this->assertTrue($opts['verify']);
        $this->assertSame(10, $opts['timeout']);
        $this->assertSame(5, $opts['connect_timeout']);
        $this->assertFalse($opts['curl'][CURLOPT_FOLLOWLOCATION]);
        $this->assertSame(0, $opts['curl'][CURLOPT_MAXREDIRS]);
        $this->assertSame(CURLPROTO_HTTPS, $opts['curl'][CURLOPT_PROTOCOLS]);
        $this->assertSame(0, $opts['curl'][CURLOPT_REDIR_PROTOCOLS]);
        $this->assertSame(
            ['rebind.vendor.example:443:216.239.38.57,2001:4860:4802:36::39'],
            $opts['curl'][CURLOPT_RESOLVE]
        );

        // Now DNS rebinds prior to dispatch: driver must fail closed with zero outbound requests
        $phase = 'dispatch';
        $clientCalled = false;
        $driver = new WebPushVapidDriver(
            httpClientResolver: function () use (&$clientCalled): Client {
                $clientCalled = true;

                return new Client(['handler' => HandlerStack::create(new MockHandler([new GuzzleResponse(201)]))]);
            },
            endpointValidator: $validator,
        );

        $result = $driver->dispatch($delivery, $config);
        $this->assertTrue($result->isTerminalFailure());
        $this->assertFalse($result->isSuccess());
        $this->assertFalse($result->isRetryableFailure());
        $this->assertSame('push_endpoint_blocked', $result->errorMessage);
        $this->assertFalse($clientCalled, 'HTTP client must never be invoked when revalidated DNS fails.');
    }

    public function test_19_redirect_to_prohibited_destination_is_not_followed_and_terminates(): void
    {
        $sub = $this->createSubscription('https://redirect.vendor.example/push/device-2');
        $delivery = $this->createDelivery($sub);
        $config = $this->createProviderConfig();

        $validator = new PushEndpointSecurityValidator(static fn (): array => [
            'a' => [['ip' => '216.239.38.57']],
            'aaaa' => [],
        ]);

        $history = [];
        $mock = new MockHandler([
            new GuzzleResponse(302, ['Location' => 'http://169.254.169.254/latest/meta-data/']),
        ]);
        $stack = HandlerStack::create($mock);
        $stack->push(Middleware::history($history));
        $capturedTarget = null;

        $driver = new WebPushVapidDriver(
            httpClientResolver: function (array $target) use (&$capturedTarget, $stack): Client {
                $capturedTarget = $target;

                return new Client([
                    'handler' => $stack,
                    'allow_redirects' => false,
                ]);
            },
            endpointValidator: $validator,
        );

        $result = $driver->dispatch($delivery, $config);
        $this->assertTrue($result->isTerminalFailure());
        $this->assertFalse($result->isSuccess());
        $this->assertFalse($result->isRetryableFailure());
        $this->assertSame('push_provider_redirect_blocked_http_302', $result->errorMessage);
        $this->assertCount(1, $history, 'Driver must not follow redirect response.');
        $this->assertSame(['216.239.38.57'], $capturedTarget['resolved_ips']);
    }

    public function test_20_legitimate_public_endpoints_work_through_subscribe_and_dispatch(): void
    {
        // Dual-stack, IPv4-only, and IPv6-only public push endpoints all pass
        $dualStack = new PushEndpointSecurityValidator(static fn (): array => [
            'a' => [['ip' => '216.239.38.57']],
            'aaaa' => [['ipv6' => '2001:4860:4802:36::39']],
        ]);
        $v4Only = new PushEndpointSecurityValidator(static fn (): array => [
            'a' => [['ip' => '93.184.216.34']],
            'aaaa' => [],
        ]);
        $v6Only = new PushEndpointSecurityValidator(static fn (): array => [
            'a' => [],
            'aaaa' => [['ipv6' => '2606:4700:4700::1111']],
        ]);

        $this->assertTrue($dualStack->isValid('https://fcm.googleapis.com/fcm/send/abc'));
        $this->assertTrue($v4Only->isValid('https://updates.push.services.mozilla.com/wpush/v2/abc'));
        $this->assertTrue($v6Only->isValid('https://web.push.apple.com/def'));

        // Controller integration with deterministic validator (201 on valid, 422 on IPv6 loopback)
        $this->app->instance(PushEndpointSecurityValidator::class, $dualStack);

        $keys = [
            'p256dh' => VAPID::createVapidKeys()['publicKey'],
            'auth' => rtrim(strtr(base64_encode(random_bytes(16)), '+/', '-_'), '='),
        ];

        $this->actingAs($this->staff)
            ->withSession(['active_tenant_id' => $this->tenant->id, 'active_branch_id' => $this->branch->id])
            ->postJson('/app/notifications/push/subscribe', [
                'endpoint' => 'https://fcm.googleapis.com/fcm/send/valid-dual-stack',
                'keys' => $keys,
            ])
            ->assertStatus(201);

        $this->actingAs($this->staff)
            ->withSession(['active_tenant_id' => $this->tenant->id, 'active_branch_id' => $this->branch->id])
            ->postJson('/app/notifications/push/subscribe', [
                'endpoint' => 'https://[::ffff:127.0.0.1]/evil',
                'keys' => $keys,
            ])
            ->assertStatus(422);

        // Dispatch succeeds for the legitimate subscribed endpoint using pinned validator
        $sub = PushSubscription::withoutGlobalScopes()->firstOrFail();
        $delivery = $this->createDelivery($sub);
        $config = $this->createProviderConfig();

        $driver = new WebPushVapidDriver(
            httpClientResolver: fn (): Client => new Client([
                'handler' => HandlerStack::create(new MockHandler([new GuzzleResponse(201)])),
                'allow_redirects' => false,
            ]),
            endpointValidator: $dualStack,
        );

        $result = $driver->dispatch($delivery, $config);
        $this->assertTrue($result->isSuccess());
    }

    private function neverCalledDns(): \Closure
    {
        return static function (string $host): never {
            throw new DomainException("DNS resolver must not be called for IP literal/blocked host [{$host}].");
        };
    }

    private function createSubscription(string $endpoint): PushSubscription
    {
        return PushSubscription::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'user_id' => $this->staff->id,
            'endpoint' => $endpoint,
            'public_key' => VAPID::createVapidKeys()['publicKey'],
            'auth_token' => rtrim(strtr(base64_encode(random_bytes(16)), '+/', '-_'), '='),
            'content_encoding' => 'aes128gcm',
            'status' => 'active',
            'last_seen_at' => now(),
        ]);
    }

    private function createDelivery(PushSubscription $sub): NotificationDelivery
    {
        return NotificationDelivery::create([
            'tenant_id' => $this->tenant->id,
            'branch_id' => $this->branch->id,
            'push_subscription_id' => $sub->id,
            'channel' => 'push',
            'event_type' => 'appointments.reminder',
            'recipient_reference' => $sub->endpoint,
            'status' => 'pending',
            'idempotency_key' => 'ws1024-'.uniqid(),
        ]);
    }

    private function createProviderConfig(): TenantProviderConfig
    {
        return TenantProviderConfig::create([
            'tenant_id' => $this->tenant->id,
            'channel' => 'push',
            'driver' => 'web_push_vapid',
            'mode' => 'platform_default',
            'status' => 'active',
            'priority' => 1,
            'provider_account_id' => 'ws1024-vapid-default',
        ]);
    }
}
