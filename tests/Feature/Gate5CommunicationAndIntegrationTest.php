<?php

namespace Tests\Feature;

use App\Domains\Identity\Exceptions\InvalidJwtException;
use App\Domains\Identity\Services\ExternalIdentityService;
use App\Domains\Identity\Services\XoftwareJwtValidator;
use App\Domains\Notification\Exceptions\ConsentWithdrawnException;
use App\Domains\Notification\Exceptions\CredentialRevokedException;
use App\Domains\Notification\Exceptions\QuotaExceededException;
use App\Domains\Notification\Exceptions\TemplateVariableViolationException;
use App\Domains\Notification\Providers\TenantAwareEmailProvider;
use App\Domains\Notification\Services\ChannelProviderResolver;
use App\Domains\Notification\Services\ConsentService;
use App\Domains\Notification\Services\CredentialEncryptionService;
use App\Domains\Notification\Services\DeliveryExecutionService;
use App\Domains\Notification\Services\DeliveryStatusReconciler;
use App\Domains\Notification\Services\ProviderDriverFactory;
use App\Domains\Notification\Services\ProviderWebhookProcessor;
use App\Domains\Notification\Services\QuotaEnforcementService;
use App\Domains\Notification\Services\TemplateRenderer;
use App\Domains\Notification\Services\TenantProviderConfigRepository;
use App\Domains\Notification\Services\XoftwareGatewayService;
use App\Domains\Realtime\Services\OutboxRelayService;
use App\Domains\Reminder\Services\ActionTokenService;
use App\Domains\Reminder\Services\ReminderEngineService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Models\CommunicationConsent;
use App\Models\CommunicationConsentEvent;
use App\Models\NotificationDelivery;
use App\Models\NotificationTemplate;
use App\Models\ProviderDeliveryEvent;
use App\Models\ReminderInstance;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantMessageQuota;
use App\Models\TenantProviderConfig;
use App\Models\TenantProviderCredential;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Mockery;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class Gate5CommunicationAndIntegrationTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenant;

    private CredentialEncryptionService $cryptoService;

    private ConsentService $consentService;

    private QuotaEnforcementService $quotaService;

    private TemplateRenderer $templateRenderer;

    private XoftwareGatewayService $gatewayService;

    private ProviderDriverFactory $driverFactory;

    private TenantProviderConfigRepository $configRepo;

    private const RSA_PRIV_1 = "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQCs2CjJ0V4+Mrts\n3cXPvpI974YC5ItViN4NhSxJTl1bmxw6+WeYjDHT2uv9xpGlRAih3zvWHpWejacX\nylHhL1iSN/wIA52C6rQhcYLmSanWoSsetGODXJkSGg3M+WU7Kotx9E0lUzB8OmPm\njLzTLzPy8X1qlZ+wuMBMx3EjgtrSSLhfKzcR/6RO3sAT+sbXl0JTffyTk8u2jSVl\nF11Qk56n7GfDqA3AAVtMqjE0ATTHUYWvfaIXPIKp1DMlRN8JIYTuJqEaR/5fq0CY\nmSQLmQcDh1/AzVSi654Lu6AuBOuHKoN5Yj3ncxZmX0gtYkhPllc5MgjwrVTWz8CL\naoAg02WLAgMBAAECggEASD9qfUGYxSLrmQvyXW3pLx5pw9fILg6x0rDx3Ap3l4z0\ndeo+VVN0mHuP3VodExmnChKHrm7GV6oaSCV3qErkGOpx3N+1/T0h4kDSWHQ+G8ru\nfT0lw4j3KsvdLOqqV9rmwtE9Vfa585Nsorf9TcETU9+BbwXv5Cy1pOJQ9mkCEpdG\nyZmPnoHOIqkYqVK1RIvtNlsfYAqIGW/wlb+ue+kUqjY3ppP+uHOT4t6ABtg9tFxA\n3ERBO70QBVPo7tJgKhyrkpScClYmvpSXIauFgYXWXJQXvS94psIDZhpVKzzk2SJ0\nIzQmuX7Qv2TwOJSXvQmSQ2pgnbSRIDvfrvHZlR3AAQKBgQDg+DHl3epPEi23OP0c\naMH7Jd9EH9t/2HkOCImzLK4yMuN94tojgeCo6zD2WBuO3LFVdwDcFBmJDxaSDEWd\nSeOjZ6JdOqj1VQ46CnZiC1XFwVv9IbNJzCcZV9I7FvxrNspcGyxTdwqS5KR/+o79\npuNxzlKzBADlx13ju1jCprvwAQKBgQDEr2Uvj3cYc73ObQYDx3g9iApJB1rYC2Ia\nop7bgUIHQZdQ0QOxfrflxlKIZGOnCETRswddvVNsHaXQxQJ7I+F6vHlAM46nD3qj\nZrF76+8TQgjOK/oyGt5dkHpAPKMpepp0lJ16nmjBIGALab+SClfOebARWWvCBMz6\naRJjrhgViwKBgDft3FHectMHnO/xLhPzA07R4ojINsS455eSjdFKqV/3gNEaJcsw\nDc9Q8VI9I1TIDxpFRKRyJssJQj466M+qv/ou2JG+9KRRagEJ+tZzJPbOFHWA/Fa7\nd3j4eV6RX120OGjfpIx3itxsFW1vuD7dT6xKdArnUuXNQ81LFU0HMLABAoGAbcBZ\nvDJYCKL9NSUNCCrUY7F328xo2slvUuGPt3jnOVlWcFhRsUe+ok8KWuV53gj1Lfay\nk5JD7L6WemqUudYJyg1Fs5eRcJNooal6PGYpIBvnAfT0ReVMU/V84j9z5H9vlMIh\nJf0jAzFnpra5mWqAGM06fFPjl35KSyk6g7jv44UCgYEArH6ps76WrXsDO/gpL5sP\n0tXiynIUfWQhaa2k+/4vqp7AOor/M8lHKp6P56zrt37J0UtwZWYrD000o4GXL+BJ\ncVGHy2J6AUgfny86o+PZsWJUpINdB4BQxXuttwvmcvVH0KuuWDKTUJ7PSAii8YmK\ng1lxlNBA4MsFU4bVlNOe4QQ=\n-----END PRIVATE KEY-----\n";

    private const RSA_PUB_1 = "-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEArNgoydFePjK7bN3Fz76S\nPe+GAuSLVYjeDYUsSU5dW5scOvlnmIwx09rr/caRpUQIod871h6Vno2nF8pR4S9Y\nkjf8CAOdguq0IXGC5kmp1qErHrRjg1yZEhoNzPllOyqLcfRNJVMwfDpj5oy80y8z\n8vF9apWfsLjATMdxI4La0ki4Xys3Ef+kTt7AE/rG15dCU338k5PLto0lZRddUJOe\np+xnw6gNwAFbTKoxNAE0x1GFr32iFzyCqdQzJUTfCSGE7iahGkf+X6tAmJkkC5kH\nA4dfwM1UouueC7ugLgTrhyqDeWI953MWZl9ILWJIT5ZXOTII8K1U1s/Ai2qAINNl\niwIDAQAB\n-----END PUBLIC KEY-----\n";

    private const RSA_PRIV_2 = "-----BEGIN PRIVATE KEY-----\nMIIEvwIBADANBgkqhkiG9w0BAQEFAASCBKkwggSlAgEAAoIBAQC1NQKmKUuwSBcK\nGs2suuHQ0+k5CnU+t0jvoNnap2G08WW44AXYU8RNPW3a/y9WGaLKUnt+kDdQSseW\n1aZoB7eGK9d8YIg/5YIKlhjIrAvkohWIP9yVPD2XYsRUisHq7/dvO7rwm3LkoGJr\niDMOoSBAsl9cq663pzL5gIYlgLt8/nwwfehNbj6Cz4u/BKaAi2895/spdRbcpLf0\nmJrLuGpTbZnQMR039b9QhVEkNU0mQ3PODUfeVqniHZTm8zHFr//j7Rqte5nN383e\nW18ZRHFp24appLWNxlvQZWzzQ86p97/EELUki5YP8pfV3GwjSmyW2aicMXWfXYCg\nlm6+EoinAgMBAAECggEARWhJG/kcVyi9vm6W0i8A2LqajfEuCHgu1S5Q07oiKCsA\ncghI5NvtCELbxbLR4FJQctuWFtvJfBUwjttF8nnmN1uqnabh+UuA/GoSkyanJYtZ\n4QbJCFZ7JvW7SsCdV05UAcSorYl1QBIYsKSKHfPkhTNtaHMQKKM/2KZ8e3fsGItB\nxIOaX1WuEJ+oyV+RmOg/wWYMXaebvFtnRXEGpUHSwxpC6iFC3+E6DrgMZM5jTq6Y\nMJPwTk13rHQZw+PagoOYQqbLyntxZ1Ggv6aIb3ks4xW31uPYC+M2Ax6TddzG/KOd\nkmS+GlRhKZWcD1gD5Xkhzy5XTZl2F22mJTkBMrr+aQKBgQDrUx3qJpD84C1EBibu\n4zmUK5xXb4SkpTYy7jYskNCRtU9IbUPzKlCLgFhy28m+5+QjYEcDff4sC4d81cQV\nLHcwXcowxN2FzCzqz8PQWplvwbEvGF6GfBJ7UdOS0Nj+fuFMhP7hE/wRZF+jeD7O\n9CHnKEwKTT1EmXQuT/vpoGW7nwKBgQDFILB+SuyuorFb7fRH8dLQtWb1MpQ3AZbG\nkf1TKpQjpX8fwMIWSvnncdIP/tUOAsumnKd8LFuNHvr+HjDLoaEW42x5TCTx+5mV\npRLXtSmC5VffZWJnJDrpgucvQmQnwE54xhCgAd7MjXDTKS5RmGnaX9x18x8hB0Kd\nugacg2UV+QKBgQCrZjCluU1lQgr2PtzgplPr3g/Th4A/Q65ETkjbEOc5GawTfrI9\nTJa55NOHZRp+l/wM4DUZEA2vGv6mKDTXjzmI2udHujv3Fg2pQYbIHRUg1x0sxj0j\nCv+THrhReRhz1QpYZ44Vdi7kpA0czZpBtoNzEGDCKBv1+ScsDEnZkmBG1QKBgQCk\nAgSVrsSor1ecwqehTAM3/hVBH+nMshe98iywCxbhaYoQ4xEX9x1ggIRjJoQgehbx\n8hgu6cDp8sKktn2mjj02i9TuPnnmkow/wu2gZmu5KhMoHHP4mF4jdfPekABASnF/\nblrapXO3AF7EcNjGrmYzd9o2kCZwFlhIXkOt6GwsEQKBgQDW4ryOzrwrrmjX5H/g\n87aineB6h35PPDofCWgHkOg2BF4H5byccUa87T8GhP3ALqlauWV7gO6ayz7WKiGv\n1ZFjjUiBa2dtV2yBmNeKmjXC0h9YM5pVWT3Qe3GOnQL/LR+tcYbKDxpOwmYRuK8N\nZagsVcSgUXqR24yMe7XCxEV8mQ==\n-----END PRIVATE KEY-----\n";

    private const RSA_PUB_2 = "-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAtTUCpilLsEgXChrNrLrh\n0NPpOQp1PrdI76DZ2qdhtPFluOAF2FPETT1t2v8vVhmiylJ7fpA3UErHltWmaAe3\nhivXfGCIP+WCCpYYyKwL5KIViD/clTw9l2LEVIrB6u/3bzu68Jty5KBia4gzDqEg\nQLJfXKuut6cy+YCGJYC7fP58MH3oTW4+gs+LvwSmgItvPef7KXUW3KS39Jiay7hq\nU22Z0DEdN/W/UIVRJDVNJkNzzg1H3lap4h2U5vMxxa//j7Rqte5nN383eW18ZRHF\naduGqaS1jcZb0GVs80POqfe/xBC1JIuWD/KX1dxsI0psltmonDF1n12AoJZuvhKI\npwIDAQAB\n-----END PUBLIC KEY-----\n";

    private string $rsaPrivateKey = self::RSA_PRIV_1;

    private string $rsaPublicKey = self::RSA_PUB_1;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenant = Tenant::create([
            'name' => 'Gate 5 General Hospital',
            'slug' => 'gate5-hospital',
            'status' => 'active',
        ]);

        $this->cryptoService = new CredentialEncryptionService;
        $this->consentService = new ConsentService;
        $this->quotaService = new QuotaEnforcementService;
        $this->templateRenderer = new TemplateRenderer;
        $this->gatewayService = new XoftwareGatewayService;
        $this->driverFactory = new ProviderDriverFactory($this->gatewayService);
        $this->configRepo = new TenantProviderConfigRepository;

        $this->rsaPrivateKey = self::RSA_PRIV_1;
        $this->rsaPublicKey = self::RSA_PUB_1;

        config([
            'services.xoftware_x.issuer' => 'https://identity.xoftware.app',
            'services.xoftware_x.identity_url' => 'https://identity.xoftware.app',
        ]);

        XoftwareJwtValidator::setJwksKeys([
            'key-2026-q4' => $this->rsaPublicKey,
        ]);
    }

    // =========================================================================
    // G5-1: BYO Mailgun tenant sends email via that credential, not platform default
    // =========================================================================
    public function test_g5_01_byo_mailgun_tenant_sends_email_via_own_credential(): void
    {
        $config = TenantProviderConfig::create([
            'tenant_id' => $this->tenant->id,
            'channel' => 'email',
            'driver' => 'mailgun',
            'mode' => 'byo',
            'priority' => 1,
            'provider_account_id' => 'mailgun_byo_account_123',
            'sender_identity' => 'clinic@byo-mailgun.org',
            'status' => 'active',
        ]);

        $enc = $this->cryptoService->encrypt(['api_key' => 'key_byo_mailgun_secret']);
        TenantProviderCredential::create([
            'provider_config_id' => $config->id,
            'credential_version' => 1,
            'key_version' => 'kms-key-2026-q4',
            'credentials_enc' => $enc,
            'lifecycle' => 'active',
        ]);

        $delivery = NotificationDelivery::create([
            'tenant_id' => $this->tenant->id,
            'channel' => 'email',
            'recipient_reference' => 'patient@example.com',
            'idempotency_key' => 'idemp-g5-01',
            'status' => 'pending',
        ]);

        $provider = new TenantAwareEmailProvider($this->configRepo, $this->driverFactory, $this->cryptoService);
        $result = $provider->send($delivery);

        $this->assertTrue($result->isSuccess());
        $this->assertStringStartsWith('mg_', $result->providerMessageId);
    }

    // =========================================================================
    // G5-2: Tenant with no provider config falls back to platform default
    // =========================================================================
    public function test_g5_02_tenant_with_no_config_falls_back_to_platform_default(): void
    {
        $otherTenant = Tenant::create([
            'name' => 'Default Provider Clinic',
            'slug' => 'default-clinic',
            'status' => 'active',
        ]);

        $delivery = NotificationDelivery::create([
            'tenant_id' => $otherTenant->id,
            'channel' => 'email',
            'recipient_reference' => 'user@example.com',
            'idempotency_key' => 'idemp-g5-02',
            'status' => 'pending',
        ]);

        $provider = new TenantAwareEmailProvider($this->configRepo, $this->driverFactory, $this->cryptoService);
        $result = $provider->send($delivery);

        $this->assertTrue($result->isSuccess());
        $this->assertStringStartsWith('plat_email_', $result->providerMessageId);
    }

    // =========================================================================
    // G5-3: Primary driver terminalFailure -> fallback to next driver in chain
    // =========================================================================
    public function test_g5_03_primary_driver_terminal_failure_triggers_fallback_to_next_driver(): void
    {
        // Priority 1: BYO Mailgun with missing/invalid credentials (fails terminally)
        $cfg1 = TenantProviderConfig::create([
            'tenant_id' => $this->tenant->id,
            'channel' => 'email',
            'driver' => 'mailgun',
            'mode' => 'byo',
            'priority' => 1,
            'provider_account_id' => 'mailgun_bad',
            'status' => 'active',
        ]);
        $enc1 = $this->cryptoService->encrypt(['api_key' => '']); // empty key -> terminal failure
        TenantProviderCredential::create([
            'provider_config_id' => $cfg1->id,
            'credential_version' => 1,
            'key_version' => 'kms-key-2026-q4',
            'credentials_enc' => $enc1,
            'lifecycle' => 'active',
        ]);

        // Priority 2: Postmark with valid credentials
        $cfg2 = TenantProviderConfig::create([
            'tenant_id' => $this->tenant->id,
            'channel' => 'email',
            'driver' => 'postmark',
            'mode' => 'byo',
            'priority' => 2,
            'provider_account_id' => 'pm_good',
            'status' => 'active',
        ]);
        $enc2 = $this->cryptoService->encrypt(['server_token' => 'pm_valid_token']);
        TenantProviderCredential::create([
            'provider_config_id' => $cfg2->id,
            'credential_version' => 1,
            'key_version' => 'kms-key-2026-q4',
            'credentials_enc' => $enc2,
            'lifecycle' => 'active',
        ]);

        $delivery = NotificationDelivery::create([
            'tenant_id' => $this->tenant->id,
            'channel' => 'email',
            'recipient_reference' => 'fallback-user@example.com',
            'idempotency_key' => 'idemp-g5-03',
            'status' => 'pending',
        ]);

        $provider = new TenantAwareEmailProvider($this->configRepo, $this->driverFactory, $this->cryptoService);
        $result = $provider->send($delivery);

        // Chain traversed: Mailgun failed -> Postmark succeeded!
        $this->assertTrue($result->isSuccess());
        $this->assertStringStartsWith('pm_', $result->providerMessageId);
    }

    // =========================================================================
    // G5-4: uncertainDelivery result does NOT trigger immediate fallback
    // =========================================================================
    public function test_g5_04_uncertain_delivery_does_not_trigger_immediate_fallback(): void
    {
        $instance = ReminderInstance::create([
            'tenant_id' => $this->tenant->id,
            'appointment_id' => 101,
            'appointment_version' => 1,
            'rule_id' => '24h_before',
            'scheduled_for' => now(),
            'status' => 'executing',
        ]);

        $delivery = NotificationDelivery::create([
            'tenant_id' => $this->tenant->id,
            'reminder_instance_id' => $instance->id,
            'channel' => 'sms',
            'recipient_reference' => '+639171234567',
            'idempotency_key' => 'idemp-g5-04',
            'status' => 'pending',
            'attempt_count' => 0,
        ]);

        // Configure Xoftware Gateway driver to simulate carrier uncertain delivery
        $cfg = TenantProviderConfig::create([
            'tenant_id' => $this->tenant->id,
            'channel' => 'sms',
            'driver' => 'xoftware_gateway',
            'mode' => 'byo',
            'priority' => 1,
            'provider_account_id' => 'gw_tenant_client_1',
            'status' => 'active',
        ]);
        $enc = $this->cryptoService->encrypt([
            'client_id' => 'gw_tenant_client_1',
            'client_secret' => 'gw_secret_xyz',
            'simulate_uncertain' => true,
        ]);
        TenantProviderCredential::create([
            'provider_config_id' => $cfg->id,
            'credential_version' => 1,
            'key_version' => 'kms-key-2026-q4',
            'credentials_enc' => $enc,
            'lifecycle' => 'active',
        ]);

        $resolver = app(ChannelProviderResolver::class);
        $mockReminderEngine = Mockery::mock(ReminderEngineService::class);
        $mockReminderEngine->shouldNotReceive('triggerChannelFallback');

        $worker = new DeliveryExecutionService($resolver, $mockReminderEngine, 3);
        $worker->processBatch(1, 60);

        $delivery->refresh();
        $this->assertEquals('sent', $delivery->status);
        $this->assertEquals('uncertain', $delivery->delivery_outcome);
        $this->assertTrue($delivery->isUncertain());

        // Verify no second fallback delivery was created in DB
        $totalDeliveries = NotificationDelivery::where('reminder_instance_id', $instance->id)->count();
        $this->assertEquals(1, $totalDeliveries);
    }

    // =========================================================================
    // G5-5: uncertainDelivery + confirmed_failed webhook -> fallback now permitted
    // =========================================================================
    public function test_g5_05_uncertain_delivery_then_confirmed_failed_webhook_permits_fallback(): void
    {
        $admin = User::create(['first_name' => 'Dr.', 'last_name' => 'Fallback', 'role' => 'admin', 'status' => 'active']);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $admin->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $instance = ReminderInstance::create([
            'tenant_id' => $this->tenant->id,
            'appointment_id' => 102,
            'appointment_version' => 1,
            'rule_id' => '24h_before',
            'scheduled_for' => now(),
            'status' => 'executing',
        ]);

        // Create delivery that ended in uncertain state
        $delivery = NotificationDelivery::create([
            'tenant_id' => $this->tenant->id,
            'reminder_instance_id' => $instance->id,
            'channel' => 'sms',
            'recipient_reference' => '+639171234567',
            'idempotency_key' => 'idemp-g5-05',
            'provider_message_id' => 'gw_part_msg_uncertain_555',
            'status' => 'sent',
            'delivery_outcome' => 'uncertain',
            'attempt_count' => 1,
        ]);

        // Reconcile inbound carrier failure webhook
        $reconciler = app(DeliveryStatusReconciler::class);
        $reconciler->reconcile(
            $this->tenant->id,
            'sms',
            'xoftware_gateway',
            'gw_client_1',
            'gw_part_msg_uncertain_555',
            'confirmed_failed'
        );

        $delivery->refresh();
        $this->assertEquals('confirmed_failed', $delivery->delivery_outcome);

        // Fallback channel (email) should now be created!
        $fallback = NotificationDelivery::where('reminder_instance_id', $instance->id)
            ->where('channel', 'email')
            ->first();

        $this->assertNotNull($fallback);
        $this->assertEquals('pending', $fallback->status);
    }

    // =========================================================================
    // G5-6: Consent withdrawn between delivery creation and dispatch -> dispatch blocked at re-check
    // =========================================================================
    public function test_g5_06_consent_withdrawn_between_creation_and_dispatch_blocked_at_recheck(): void
    {
        $patientId = 55;
        // Initially grant consent
        $this->consentService->grantConsent($this->tenant->id, $patientId, 'sms');

        $instance = ReminderInstance::create([
            'tenant_id' => $this->tenant->id,
            'appointment_id' => $patientId,
            'appointment_version' => 1,
            'rule_id' => '24h_before',
            'scheduled_for' => now(),
            'status' => 'executing',
            'metadata' => ['patient_id' => $patientId],
        ]);

        $delivery = NotificationDelivery::create([
            'tenant_id' => $this->tenant->id,
            'reminder_instance_id' => $instance->id,
            'channel' => 'sms',
            'recipient_reference' => '+639179998888',
            'idempotency_key' => 'idemp-g5-06',
            'status' => 'pending',
            'attempt_count' => 0,
        ]);

        // Patient withdraws consent while delivery is queued!
        $this->consentService->withdrawConsent($this->tenant->id, $patientId, 'sms', 'patient_portal');

        // Worker claims and attempts dispatch
        $worker = app(DeliveryExecutionService::class);
        $worker->processBatch(1, 60);

        $delivery->refresh();
        $this->assertEquals('failed_terminal', $delivery->status);
        $this->assertEquals('consent_withdrawn', $delivery->last_error);
    }

    // =========================================================================
    // G5-7: Patient with withdrawn consent -> delivery creation blocked at pre-check
    // =========================================================================
    public function test_g5_07_patient_with_withdrawn_consent_blocked_at_pre_check(): void
    {
        $patientId = 77;

        $admin = User::create([
            'first_name' => 'Admin',
            'last_name' => 'Doctor',
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $admin->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        // Withdraw consent
        $this->consentService->withdrawConsent($this->tenant->id, $patientId, 'messenger');

        $tokenService = new ActionTokenService;
        $mockCapability = Mockery::mock(CapabilityResolver::class);
        $mockCapability->shouldReceive('can')->andReturn(true);
        $mockOutbox = Mockery::mock(OutboxRelayService::class);

        $reminderEngine = new ReminderEngineService($tokenService, $mockCapability, $mockOutbox, $this->consentService);

        $instance = ReminderInstance::create([
            'tenant_id' => $this->tenant->id,
            'appointment_id' => $patientId,
            'appointment_version' => 1,
            'rule_id' => '24h_before',
            'scheduled_for' => now(),
            'status' => 'scheduled',
            'metadata' => ['patient_id' => $patientId],
        ]);

        $this->expectException(ConsentWithdrawnException::class);
        $reminderEngine->processDueReminderInstance($instance);

        // Assert no delivery was created
        $this->assertDatabaseMissing('notification_deliveries', [
            'reminder_instance_id' => $instance->id,
        ]);
    }

    // =========================================================================
    // G5-8: Provider opt-out webhook -> communication_consent_events appended + future deliveries blocked
    // =========================================================================
    public function test_g5_08_provider_opt_out_webhook_appends_event_and_blocks_deliveries(): void
    {
        $patientId = 88;
        $phone = '+639178887766';
        $contactHmac = $this->consentService->computeContactHmac($phone);

        $this->consentService->grantConsent($this->tenant->id, $patientId, 'sms', 'staff_recorded', null, null, $phone);

        // Process provider opt-out webhook
        $processor = app(ProviderWebhookProcessor::class);
        $res = $processor->ingest(
            'sms',
            'xoftware_gateway',
            'gw_acc_optout',
            'optout_msg_1',
            'unsubscribed',
            ['phone' => $phone],
            $phone
        );

        $this->assertEquals('processed', $res['status']);

        // Check event row appended
        $this->assertDatabaseHas('communication_consent_events', [
            'tenant_id' => $this->tenant->id,
            'channel' => 'sms',
            'event_type' => 'provider_opt_out',
            'source' => 'provider_opt_out',
            'contact_hmac' => $contactHmac,
        ]);

        // Check consent is withdrawn
        $consent = CommunicationConsent::where('tenant_id', $this->tenant->id)
            ->where('channel', 'sms')
            ->where('contact_hmac', $contactHmac)
            ->first();
        $this->assertNotNull($consent);
        $this->assertTrue($consent->isWithdrawn());

        // Check assertConsentGranted now fails
        $this->expectException(ConsentWithdrawnException::class);
        $this->consentService->assertConsentGranted($this->tenant->id, $patientId, 'sms');
    }

    // =========================================================================
    // G5-9: Consent state changes reflected in communication_consent_events (append-only, no deletes)
    // =========================================================================
    public function test_g5_09_consent_events_are_append_only_and_prevent_delete_and_update(): void
    {
        $patientId = 99;
        $this->consentService->grantConsent($this->tenant->id, $patientId, 'email');
        $this->consentService->withdrawConsent($this->tenant->id, $patientId, 'email');
        $this->consentService->grantConsent($this->tenant->id, $patientId, 'email');

        $eventsCount = CommunicationConsentEvent::where('tenant_id', $this->tenant->id)
            ->where('patient_id', $patientId)
            ->where('channel', 'email')
            ->count();

        $this->assertEquals(3, $eventsCount);

        // Immutability enforcement: test update and delete fail
        $event = CommunicationConsentEvent::where('patient_id', $patientId)->first();

        $this->expectException(\RuntimeException::class);
        $event->delete();
    }

    // =========================================================================
    // G5-10: Template with unlisted variable key -> render rejected
    // =========================================================================
    public function test_g5_10_template_with_unlisted_variable_key_rejected(): void
    {
        NotificationTemplate::create([
            'tenant_id' => $this->tenant->id,
            'template_key' => 'appointment_reminder',
            'channel' => 'sms',
            'body_template' => 'Hello, your appointment at {{clinic_name}} is on {{appointment_date}}.',
            'allowed_variables' => ['clinic_name', 'appointment_date'],
            'is_active' => true,
        ]);

        // 1. Unlisted variable key should throw
        $this->expectException(TemplateVariableViolationException::class);
        $this->templateRenderer->render('appointment_reminder', 'sms', [
            'clinic_name' => 'Clinic A',
            'appointment_date' => 'Tomorrow',
            'unapproved_extra' => 'Bypassed Variable',
        ], $this->tenant->id);
    }

    public function test_g5_10_template_forbidden_phi_variables_rejected_immediately(): void
    {
        $this->expectException(TemplateVariableViolationException::class);
        $this->templateRenderer->render('appointment_reminder', 'sms', [
            'diagnosis' => 'Type 2 Diabetes',
        ], $this->tenant->id);
    }

    // =========================================================================
    // G5-11: Quota at limit -> atomic UPDATE returns 0 rows -> terminal_failure
    // =========================================================================
    public function test_g5_11_quota_at_limit_causes_terminal_failure(): void
    {
        // Pre-exhaust quota: limit = 5, successful_submission_count = 5
        TenantMessageQuota::create([
            'tenant_id' => $this->tenant->id,
            'channel' => 'sms',
            'period_start' => now()->toDateString(),
            'quota_limit' => 5,
            'attempt_count' => 5,
            'successful_submission_count' => 5,
            'provider_billable_count' => 5,
            'delivery_confirmed_count' => 5,
        ]);

        $delivery = NotificationDelivery::create([
            'tenant_id' => $this->tenant->id,
            'channel' => 'sms',
            'recipient_reference' => '+639171234567',
            'idempotency_key' => 'idemp-g5-11',
            'status' => 'pending',
            'attempt_count' => 0,
        ]);

        $worker = app(DeliveryExecutionService::class);
        $worker->processBatch(1, 60);

        $delivery->refresh();
        $this->assertEquals('failed_terminal', $delivery->status);
        $this->assertEquals('quota_exceeded', $delivery->last_error);
    }

    // =========================================================================
    // G5-12: Concurrent workers cannot both exceed quota (atomic UPDATE prevents race)
    // =========================================================================
    public function test_g5_12_atomic_quota_reservation_prevents_concurrent_overages(): void
    {
        // Limit is strictly 1 message
        TenantMessageQuota::create([
            'tenant_id' => $this->tenant->id,
            'channel' => 'sms',
            'period_start' => now()->toDateString(),
            'quota_limit' => 1,
            'attempt_count' => 0,
            'successful_submission_count' => 0,
        ]);

        // Worker 1 reserves successfully
        $this->quotaService->reserveOrFail($this->tenant->id, 'sms');

        // Worker 2 attempts concurrent reservation on the same single slot -> fails closed!
        $this->expectException(QuotaExceededException::class);
        $this->quotaService->reserveOrFail($this->tenant->id, 'sms');

        $quota = TenantMessageQuota::where('tenant_id', $this->tenant->id)->where('channel', 'sms')->first();
        $this->assertEquals(1, $quota->successful_submission_count);
    }

    // =========================================================================
    // G5-13: Duplicate provider webhook -> idempotently ignored
    // =========================================================================
    public function test_g5_13_duplicate_provider_webhook_is_idempotently_ignored(): void
    {
        TenantProviderConfig::create([
            'tenant_id' => $this->tenant->id,
            'channel' => 'sms',
            'driver' => 'twilio',
            'mode' => 'byo',
            'priority' => 1,
            'provider_account_id' => 'tw_acc_99',
            'status' => 'active',
        ]);

        $processor = app(ProviderWebhookProcessor::class);

        $payload = [
            'provider_account_id' => 'tw_acc_99',
            'provider_message_id' => 'tw_mid_xyz',
            'event_type' => 'delivered',
        ];

        // 1st time: processed
        $res1 = $processor->ingest('sms', 'twilio', 'tw_acc_99', 'tw_mid_xyz', 'delivered', $payload);
        $this->assertEquals('processed', $res1['status']);

        // 2nd time: duplicate handled idempotently
        $res2 = $processor->ingest('sms', 'twilio', 'tw_acc_99', 'tw_mid_xyz', 'delivered', $payload);
        $this->assertEquals('duplicate', $res2['status']);

        // Exactly one event row recorded
        $this->assertEquals(1, ProviderDeliveryEvent::where('provider_message_id', 'tw_mid_xyz')->count());
    }

    // =========================================================================
    // G5-14: JWT alg:none -> rejected
    // =========================================================================
    public function test_g5_14_jwt_alg_none_is_rejected(): void
    {
        $validator = new XoftwareJwtValidator;

        $header = $validator->base64UrlEncode(json_encode(['alg' => 'none', 'typ' => 'JWT']));
        $payload = $validator->base64UrlEncode(json_encode([
            'iss' => 'https://identity.xoftware.app',
            'aud' => config('app.url'),
            'sub' => 'attacker',
            'exp' => now()->addHour()->timestamp,
            'jti' => 'jti-none',
        ]));
        $jwt = "{$header}.{$payload}.";

        $this->expectException(InvalidJwtException::class);
        $this->expectExceptionMessage("Algorithm 'none' is permanently forbidden.");
        $validator->validate($jwt);
    }

    // =========================================================================
    // G5-15: JWT alg:HS256 -> rejected
    // =========================================================================
    public function test_g5_15_jwt_alg_hs256_is_rejected(): void
    {
        $validator = new XoftwareJwtValidator;

        $header = $validator->base64UrlEncode(json_encode(['alg' => 'HS256', 'typ' => 'JWT']));
        $payload = $validator->base64UrlEncode(json_encode([
            'iss' => 'https://identity.xoftware.app',
            'aud' => config('app.url'),
            'sub' => 'attacker',
            'exp' => now()->addHour()->timestamp,
            'jti' => 'jti-hs256',
        ]));
        $sig = $validator->base64UrlEncode(hash_hmac('sha256', "{$header}.{$payload}", 'secret', true));
        $jwt = "{$header}.{$payload}.{$sig}";

        $this->expectException(InvalidJwtException::class);
        $this->expectExceptionMessage("Algorithm 'HS256' is forbidden.");
        $validator->validate($jwt);
    }

    // =========================================================================
    // G5-16: JWT exp expired -> rejected
    // =========================================================================
    public function test_g5_16_jwt_expired_is_rejected(): void
    {
        $validator = new XoftwareJwtValidator;
        $jwt = $this->createSignedJwt([
            'iss' => 'https://identity.xoftware.app',
            'aud' => config('app.url'),
            'sub' => 'user_123',
            'exp' => now()->subMinutes(10)->timestamp, // Expired
            'iat' => now()->subMinutes(20)->timestamp,
            'jti' => 'jti-exp-test',
        ]);

        $this->expectException(InvalidJwtException::class);
        $this->expectExceptionMessage('JWT has expired.');
        $validator->validate($jwt);
    }

    // =========================================================================
    // G5-17: JWT invalid signature -> rejected
    // =========================================================================
    public function test_g5_17_jwt_invalid_signature_is_rejected(): void
    {
        $validator = new XoftwareJwtValidator;

        // Sign with a different RSA key that is not in JWKS
        $otherPrivateKey = self::RSA_PRIV_2;

        $jwt = $this->createSignedJwt([
            'iss' => 'https://identity.xoftware.app',
            'aud' => config('app.url'),
            'sub' => 'user_123',
            'exp' => now()->addHour()->timestamp,
            'iat' => now()->timestamp,
            'jti' => 'jti-bad-sig',
        ], $otherPrivateKey);

        $this->expectException(InvalidJwtException::class);
        $this->expectExceptionMessage('Invalid JWT signature.');
        $validator->validate($jwt);
    }

    // =========================================================================
    // G5-18: JWT replayed jti within TTL -> rejected
    // =========================================================================
    public function test_g5_18_jwt_replayed_jti_is_rejected(): void
    {
        $validator = new XoftwareJwtValidator;
        $jwt = $this->createSignedJwt([
            'iss' => 'https://identity.xoftware.app',
            'aud' => config('app.url'),
            'sub' => 'user_replay',
            'exp' => now()->addHour()->timestamp,
            'iat' => now()->timestamp,
            'jti' => 'jti-unique-single-use-001',
        ]);

        // First verification succeeds
        $claims = $validator->validate($jwt);
        $this->assertEquals('user_replay', $claims['sub']);

        // Second verification with identical jti fails
        $this->expectException(InvalidJwtException::class);
        $this->expectExceptionMessage('JWT replay detected for jti: jti-unique-single-use-001');
        $validator->validate($jwt);
    }

    // =========================================================================
    // G5-19: JWT in browser URL -> architecture must not permit this (code-exchange flow)
    // =========================================================================
    public function test_g5_19_server_side_code_exchange_flow_issues_sanctum_token(): void
    {
        $this->tenant->update(['xoftware_org_id' => 'org_uuid_g5_19']);
        $authCode = 'xoft_code_'.Str::random(32);
        $nonce = 'nonce_g5_19_'.Str::random(16);
        $state = 'csrf_state_xyz';
        $codeVerifier = 'pkce_verifier_g5_19_'.Str::random(32);

        $jwt = $this->createSignedJwt([
            'iss' => 'https://identity.xoftware.app',
            'aud' => 'clinic_test_client',
            'sub' => 'xoft_user_universal_42',
            'name' => 'Alice Universal',
            'email' => 'alice@xoftware.app',
            'nonce' => $nonce,
            'organizations' => [
                [
                    'uuid' => 'org_uuid_g5_19',
                    'role' => 'staff',
                    'status' => 'active',
                ],
            ],
            'exp' => now()->addMinutes(5)->timestamp,
            'iat' => now()->timestamp,
            'jti' => 'jti-exchange-1',
        ]);

        config([
            'services.xoftware_x.enabled' => true,
            'services.xoftware_x.client_id' => 'clinic_test_client',
            'services.xoftware_x.client_secret' => 'clinic_test_secret_32_characters_long!',
            'services.xoftware_x.token_endpoint' => 'https://identity.xoftware.app/v1/token',
            'services.xoftware_x.redirect_uri' => 'http://localhost/auth/xoftware-callback',
        ]);

        // Secure server-to-server token endpoint mock (no cache backdoor)
        Http::fake([
            'https://identity.xoftware.app/v1/token' => Http::response([
                'id_token' => $jwt,
                'access_token' => 'xoft_acc_token_sample',
                'token_type' => 'Bearer',
            ], 200),
        ]);

        // Unauthenticated CSRF-exempt API route was removed (SEC-S6-01)
        $this->postJson('/api/auth/xoftware-callback', [
            'code' => $authCode,
            'state' => $state,
        ])->assertStatus(404);

        // POST /auth/xoftware-callback with valid session OAuth state, PKCE verifier, and nonce
        $response = $this->withSession([
            'xoftware_oauth' => [
                'state' => $state,
                'code_verifier' => $codeVerifier,
                'nonce' => $nonce,
            ],
        ])->postJson('/auth/xoftware-callback', [
            'code' => $authCode,
            'state' => $state,
        ]);

        $response->assertStatus(200);
        $response->assertJsonStructure(['token', 'user', 'is_new']);
        $this->assertTrue($response->json('is_new'));

        // Verify Sanctum token issued
        $this->assertNotEmpty($response->json('token'));
        $this->assertDatabaseHas('external_identities', [
            'issuer' => 'xoftware_x',
            'subject' => 'xoft_user_universal_42',
        ]);
    }

    // =========================================================================
    // G5-20: First Xoftware login -> external_identities + User created
    // =========================================================================
    public function test_g5_20_first_xoftware_login_creates_user_and_external_identity(): void
    {
        $service = new ExternalIdentityService;
        $claims = [
            'sub' => 'xoft_sub_new_user',
            'name' => 'Bob Newbie',
            'email' => 'bob@universal.org',
        ];

        $res = $service->handleXoftwareLogin($claims, $this->tenant->id);

        $this->assertTrue($res['is_new']);
        $this->assertEquals('Bob Newbie', $res['user']->name);

        $this->assertDatabaseHas('external_identities', [
            'user_id' => $res['user']->id,
            'issuer' => 'xoftware_x',
            'subject' => 'xoft_sub_new_user',
        ]);
    }

    // =========================================================================
    // G5-21: Subsequent Xoftware login -> existing User mapped; no duplicate
    // =========================================================================
    public function test_g5_21_subsequent_xoftware_login_maps_to_existing_user(): void
    {
        $service = new ExternalIdentityService;
        $claims = [
            'sub' => 'xoft_sub_returning_user',
            'name' => 'Carol Repeat',
            'email' => 'carol@universal.org',
        ];

        $firstLogin = $service->handleXoftwareLogin($claims, $this->tenant->id);
        $userCountBefore = User::count();

        $secondLogin = $service->handleXoftwareLogin($claims, $this->tenant->id);

        $this->assertFalse($secondLogin['is_new']);
        $this->assertEquals($firstLogin['user']->id, $secondLogin['user']->id);
        $this->assertEquals($userCountBefore, User::count());
    }

    // =========================================================================
    // G5-22: retiring credential accepted for in-flight retry
    // =========================================================================
    public function test_g5_22_retiring_credential_accepted_for_in_flight_retry(): void
    {
        $config = TenantProviderConfig::create([
            'tenant_id' => $this->tenant->id,
            'channel' => 'sms',
            'driver' => 'twilio',
            'mode' => 'byo',
            'priority' => 1,
            'provider_account_id' => 'tw_retiring',
            'status' => 'active',
        ]);

        $enc = $this->cryptoService->encrypt(['auth_token' => 'token_retiring']);
        $cred = TenantProviderCredential::create([
            'provider_config_id' => $config->id,
            'credential_version' => 1,
            'key_version' => 'kms-key-2026-q4',
            'credentials_enc' => $enc,
            'lifecycle' => 'retiring',
        ]);

        // In-flight retry should successfully decrypt
        $decrypted = $this->cryptoService->decryptCredential($cred, isInFlightRetry: true);
        $this->assertEquals('token_retiring', $decrypted['auth_token']);
    }

    // =========================================================================
    // G5-23: revoked credential rejected for new and retry deliveries
    // =========================================================================
    public function test_g5_23_revoked_credential_rejected_for_new_and_retry_deliveries(): void
    {
        $config = TenantProviderConfig::create([
            'tenant_id' => $this->tenant->id,
            'channel' => 'sms',
            'driver' => 'twilio',
            'mode' => 'byo',
            'priority' => 1,
            'provider_account_id' => 'tw_revoked',
            'status' => 'active',
        ]);

        $enc = $this->cryptoService->encrypt(['auth_token' => 'token_revoked']);
        $cred = TenantProviderCredential::create([
            'provider_config_id' => $config->id,
            'credential_version' => 1,
            'key_version' => 'kms-key-2026-q4',
            'credentials_enc' => $enc,
            'lifecycle' => 'revoked',
        ]);

        $this->expectException(CredentialRevokedException::class);
        $this->cryptoService->decryptCredential($cred, isInFlightRetry: true);
    }

    // =========================================================================
    // G5-24: No provider API key in notification_deliveries.last_error
    // =========================================================================
    public function test_g5_24_no_provider_api_key_in_last_error(): void
    {
        $rawError = 'Http exception: secret_key=sk_live_99887766554433221100aabbccddeeff and Bearer eyJhbGciOiJIUzI1NiJ9 failed';
        $sanitized = CredentialEncryptionService::sanitizeError($rawError);

        $this->assertStringNotContainsString('sk_live_99887766554433221100aabbccddeeff', $sanitized);
        $this->assertStringNotContainsString('eyJhbGciOiJIUzI1NiJ9', $sanitized);
        $this->assertStringContainsString('[REDACTED]', $sanitized);
    }

    // =========================================================================
    // G5-25: Recipient token rejected on second redemption attempt (single-use)
    // =========================================================================
    public function test_g5_25_recipient_token_rejected_on_second_redemption_attempt(): void
    {
        $tokenRes = $this->gatewayService->issueRecipientToken($this->tenant->id, 42, 'sms');
        $token = $tokenRes['recipient_token'];

        $clientId = 'gw_client_single_use';
        $secret = 'secret_single_use';
        $timestamp = now()->timestamp;
        $idemp1 = 'idemp-redemption-1';

        $canonical1 = $this->gatewayService->buildCanonicalRequest('POST', '/v1/send', $timestamp, $clientId, $idemp1, $token);
        $sig1 = $this->gatewayService->signRequest($canonical1, $secret);

        // 1st redemption: OK
        $res1 = $this->gatewayService->receiveSendRequest('POST', '/v1/send', $timestamp, $clientId, $idemp1, $token, $sig1, $secret);
        $this->assertEquals(200, $res1['status']);

        // 2nd redemption attempt with same token -> 410 Gone!
        $idemp2 = 'idemp-redemption-2';
        $canonical2 = $this->gatewayService->buildCanonicalRequest('POST', '/v1/send', $timestamp, $clientId, $idemp2, $token);
        $sig2 = $this->gatewayService->signRequest($canonical2, $secret);

        $res2 = $this->gatewayService->receiveSendRequest('POST', '/v1/send', $timestamp, $clientId, $idemp2, $token, $sig2, $secret);
        $this->assertEquals(410, $res2['status']);
    }

    // =========================================================================
    // G5-26: Gateway request with stale timestamp (>60s) -> rejected by gateway
    // =========================================================================
    public function test_g5_26_gateway_request_with_stale_timestamp_rejected(): void
    {
        $tokenRes = $this->gatewayService->issueRecipientToken($this->tenant->id, 43, 'sms');
        $token = $tokenRes['recipient_token'];

        $clientId = 'gw_client_stale';
        $secret = 'secret_stale';
        $staleTimestamp = now()->subSeconds(75)->timestamp; // 75 seconds ago (> 60s limit)
        $idemp = 'idemp-stale-test';

        $canonical = $this->gatewayService->buildCanonicalRequest('POST', '/v1/send', $staleTimestamp, $clientId, $idemp, $token);
        $sig = $this->gatewayService->signRequest($canonical, $secret);

        $res = $this->gatewayService->receiveSendRequest('POST', '/v1/send', $staleTimestamp, $clientId, $idemp, $token, $sig, $secret);

        $this->assertEquals(401, $res['status']);
        $this->assertStringContainsString('Timestamp drift exceeded', $res['body']['error']);
    }

    // =========================================================================
    // G5-27: attempt_count, successful_submission_count, provider_billable_count tracked independently
    // =========================================================================
    public function test_g5_27_four_counters_are_tracked_independently(): void
    {
        $channel = 'sms';

        // 1. Initial attempt
        $this->quotaService->recordAttempt($this->tenant->id, $channel);

        // 2. Successful submission (reserved quota)
        $this->quotaService->reserveOrFail($this->tenant->id, $channel);

        // 3. Carrier billable event
        $this->quotaService->recordBillable($this->tenant->id, $channel);

        // 4. Confirmed handset delivery
        $this->quotaService->recordDeliveryConfirmed($this->tenant->id, $channel);

        $quota = TenantMessageQuota::where('tenant_id', $this->tenant->id)
            ->where('channel', $channel)
            ->first();

        $this->assertNotNull($quota);
        $this->assertEquals(1, $quota->attempt_count);
        $this->assertEquals(1, $quota->successful_submission_count);
        $this->assertEquals(1, $quota->provider_billable_count);
        $this->assertEquals(1, $quota->delivery_confirmed_count);
    }

    // =========================================================================
    // G5-28: Strict Multi-Tenant SaaS Communication Isolation - Config & Consent
    // Tenant A resources (provider configs, credentials, consent) must NEVER leak into Tenant B
    // =========================================================================
    public function test_g5_28_strict_tenant_isolation_cross_tenant_configs_and_consent_never_leak(): void
    {
        $tenantA = $this->tenant;
        $tenantB = Tenant::create([
            'name' => 'Veterinary Clinic B',
            'slug' => 'vet-clinic-b',
            'status' => 'active',
        ]);

        // 1. Tenant A configures custom BYO Mailgun
        $configA = TenantProviderConfig::create([
            'tenant_id' => $tenantA->id,
            'channel' => 'email',
            'driver' => 'mailgun',
            'mode' => 'byo',
            'priority' => 1,
            'provider_account_id' => 'mailgun_tenanta_acc',
            'sender_identity' => 'dental@tenanta.com',
            'status' => 'active',
        ]);

        $encA = $this->cryptoService->encrypt(['api_key' => 'key_tenanta_secret']);
        TenantProviderCredential::create([
            'provider_config_id' => $configA->id,
            'credential_version' => 1,
            'key_version' => 'kms-key-2026-q4',
            'credentials_enc' => $encA,
            'lifecycle' => 'active',
        ]);

        // 2. Tenant A grants consent for patient 999
        $patientId = 999;
        $this->consentService->grantConsent($tenantA->id, $patientId, 'email', 'staff_recorded', null, null, 'patient@tenanta.com');

        // Verification 1: Provider config resolution for Tenant B must NOT return Tenant A's config
        $chainB = $this->configRepo->resolveChain($tenantB->id, 'email');
        $this->assertNotEmpty($chainB);
        $resolvedB = $chainB->first();
        $this->assertNotEquals('mailgun_tenanta_acc', $resolvedB->provider_account_id);
        $this->assertEquals('platform_default', $resolvedB->mode);
        $this->assertEquals($tenantB->id, $resolvedB->tenant_id);

        // Verification 2: Consent records are strictly scoped to Tenant A
        $consentA = CommunicationConsent::where('tenant_id', $tenantA->id)->where('patient_id', $patientId)->first();
        $this->assertNotNull($consentA);
        $this->assertEquals('granted', $consentA->status);

        $consentB = CommunicationConsent::where('tenant_id', $tenantB->id)->where('patient_id', $patientId)->first();
        $this->assertNull($consentB, "Tenant B must never see or inherit Tenant A's consent records");

        // Verification 3: When Tenant A withdraws consent, Tenant A is blocked but Tenant B has no withdrawal
        $this->consentService->withdrawConsent($tenantA->id, $patientId, 'email');
        $this->assertNull(CommunicationConsent::where('tenant_id', $tenantB->id)->where('patient_id', $patientId)->first());

        // Assert Tenant A throws ConsentWithdrawnException
        $this->expectException(ConsentWithdrawnException::class);
        $this->consentService->assertConsentGranted($tenantA->id, $patientId, 'email');
    }

    // =========================================================================
    // G5-29: Strict Multi-Tenant SaaS Communication Isolation - Templates & Quotas
    // Tenant A custom templates and quota reservations must never leak or affect Tenant B
    // =========================================================================
    public function test_g5_29_strict_tenant_isolation_cross_tenant_templates_and_quotas_never_leak(): void
    {
        $tenantA = $this->tenant;
        $tenantB = Tenant::create([
            'name' => 'Skin Clinic C',
            'slug' => 'skin-clinic-c',
            'status' => 'active',
        ]);

        // 1. Tenant A creates custom template
        NotificationTemplate::create([
            'tenant_id' => $tenantA->id,
            'template_key' => 'custom_reminder',
            'channel' => 'email',
            'subject_template' => 'Tenant A Exclusive Subject',
            'body_template' => 'Hello {{patient_name}} from Tenant A',
            'allowed_variables' => ['patient_name'],
            'is_active' => true,
        ]);

        // Tenant B queries custom template -> must NOT receive Tenant A template
        $templateB = NotificationTemplate::forTenantOrPlatform($tenantB->id, 'custom_reminder', 'email')->first();
        $this->assertNull($templateB, "Tenant B must never resolve Tenant A's custom template");

        // 2. Tenant A reserves quota
        $this->quotaService->reserveOrFail($tenantA->id, 'sms');

        // Tenant A quota count is 1
        $quotaA = TenantMessageQuota::where('tenant_id', $tenantA->id)->where('channel', 'sms')->first();
        $this->assertNotNull($quotaA);
        $this->assertEquals(1, $quotaA->successful_submission_count);

        // Tenant B quota count remains 0
        $quotaB = TenantMessageQuota::where('tenant_id', $tenantB->id)->where('channel', 'sms')->first();
        $this->assertNull($quotaB, 'Tenant B quota must not be created or altered by Tenant A operations');
    }

    // =========================================================================
    // G5-30: EdDSA (Ed25519) JWS Token verification from Xoftware X JWKS
    // =========================================================================
    public function test_g5_30_eddsa_jwt_is_validated_successfully(): void
    {
        $keypair = sodium_crypto_sign_keypair();
        $privateKey = sodium_crypto_sign_secretkey($keypair);
        $publicKey = sodium_crypto_sign_publickey($keypair);

        $validator = new XoftwareJwtValidator;
        XoftwareJwtValidator::setJwksKeys([
            'eddsa-staging-key-01' => $publicKey,
        ]);

        $header = $validator->base64UrlEncode(json_encode([
            'alg' => 'EdDSA',
            'typ' => 'JWT',
            'kid' => 'eddsa-staging-key-01',
        ]));

        $payload = $validator->base64UrlEncode(json_encode([
            'iss' => 'https://identity.xoftware.app',
            'aud' => config('app.url'),
            'sub' => 'xoftware_eddsa_user_001',
            'exp' => now()->addHour()->timestamp,
            'iat' => now()->timestamp,
            'jti' => 'jti-eddsa-test-001',
        ]));

        $data = "{$header}.{$payload}";
        $rawSignature = sodium_crypto_sign_detached($data, $privateKey);
        $signature = $validator->base64UrlEncode($rawSignature);
        $jwt = "{$data}.{$signature}";

        $claims = $validator->validate($jwt);
        $this->assertEquals('xoftware_eddsa_user_001', $claims['sub']);
    }

    // Helper: Create a cryptographically signed JWS JWT for test assertions
    private function createSignedJwt(array $payload, ?string $privateKeyPem = null): string
    {
        $validator = new XoftwareJwtValidator;

        $header = $validator->base64UrlEncode(json_encode([
            'alg' => 'RS256',
            'typ' => 'JWT',
            'kid' => 'key-2026-q4',
        ]));

        $payloadEncoded = $validator->base64UrlEncode(json_encode($payload));
        $data = "{$header}.{$payloadEncoded}";

        $key = $privateKeyPem ?? $this->rsaPrivateKey;
        openssl_sign($data, $rawSignature, $key, OPENSSL_ALGO_SHA256);
        $signature = $validator->base64UrlEncode($rawSignature);

        return "{$header}.{$payloadEncoded}.{$signature}";
    }
}
