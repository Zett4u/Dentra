<?php

namespace Tests\Feature\Security;

use App\Domains\Identity\Services\XoftwareJwtValidator;
use App\Models\ProcessedWebhookEvent;
use App\Models\Tenant;
use App\Models\User;
use App\Services\Webhook\WebhookSecurityService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * RI-01 Security Remediation Regression Test Suite
 *
 * Validates that all vulnerabilities identified in RI-01 are blocked:
 * - TI-13: Client-controlled tenant membership creation (F1)
 * - TI-35: Mock auth code cache bypass (F2)
 * - TI-36: Hardcoded credentials & fail-closed configuration (F3)
 * - TI-45: Failed webhook retryability without duplicate side-effects (F6)
 * - TI-49: Webhook-driven tenant provisioning rejection (F7 / OD-ID-2)
 * - TI-29: Email collision account linking defense
 * - Raw webhook subscription status sanitization (F7)
 */
class RI01SecurityRemediationTest extends TestCase
{
    use RefreshDatabase;

    private const RSA_PRIV_KEY = "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQCs2CjJ0V4+Mrts\n3cXPvpI974YC5ItViN4NhSxJTl1bmxw6+WeYjDHT2uv9xpGlRAih3zvWHpWejacX\nylHhL1iSN/wIA52C6rQhcYLmSanWoSsetGODXJkSGg3M+WU7Kotx9E0lUzB8OmPm\njLzTLzPy8X1qlZ+wuMBMx3EjgtrSSLhfKzcR/6RO3sAT+sbXl0JTffyTk8u2jSVl\nF11Qk56n7GfDqA3AAVtMqjE0ATTHUYWvfaIXPIKp1DMlRN8JIYTuJqEaR/5fq0CY\nmSQLmQcDh1/AzVSi654Lu6AuBOuHKoN5Yj3ncxZmX0gtYkhPllc5MgjwrVTWz8CL\naoAg02WLAgMBAAECggEASD9qfUGYxSLrmQvyXW3pLx5pw9fILg6x0rDx3Ap3l4z0\ndeo+VVN0mHuP3VodExmnChKHrm7GV6oaSCV3qErkGOpx3N+1/T0h4kDSWHQ+G8ru\nfT0lw4j3KsvdLOqqV9rmwtE9Vfa585Nsorf9TcETU9+BbwXv5Cy1pOJQ9mkCEpdG\nyZmPnoHOIqkYqVK1RIvtNlsfYAqIGW/wlb+ue+kUqjY3ppP+uHOT4t6ABtg9tFxA\n3ERBO70QBVPo7tJgKhyrkpScClYmvpSXIauFgYXWXJQXvS94psIDZhpVKzzk2SJ0\nIzQmuX7Qv2TwOJSXvQmSQ2pgnbSRIDvfrvHZlR3AAQKBgQDg+DHl3epPEi23OP0c\naMH7Jd9EH9t/2HkOCImzLK4yMuN94tojgeCo6zD2WBuO3LFVdwDcFBmJDxaSDEWd\nSeOjZ6JdOqj1VQ46CnZiC1XFwVv9IbNJzCcZV9I7FvxrNspcGyxTdwqS5KR/+o79\npuNxzlKzBADlx13ju1jCprvwAQKBgQDEr2Uvj3cYc73ObQYDx3g9iApJB1rYC2Ia\nop7bgUIHQZdQ0QOxfrflxlKIZGOnCETRswddvVNsHaXQxQJ7I+F6vHlAM46nD3qj\nZrF76+8TQgjOK/oyGt5dkHpAPKMpepp0lJ16nmjBIGALab+SClfOebARWWvCBMz6\naRJjrhgViwKBgDft3FHectMHnO/xLhPzA07R4ojINsS455eSjdFKqV/3gNEaJcsw\nDc9Q8VI9I1TIDxpFRKRyJssJQj466M+qv/ou2JG+9KRRagEJ+tZzJPbOFHWA/Fa7\nd3j4eV6RX120OGjfpIx3itxsFW1vuD7dT6xKdArnUuXNQ81LFU0HMLABAoGAbcBZ\nvDJYCKL9NSUNCCrUY7F328xo2slvUuGPt3jnOVlWcFhRsUe+ok8KWuV53gj1Lfay\nk5JD7L6WemqUudYJyg1Fs5eRcJNooal6PGYpIBvnAfT0ReVMU/V84j9z5H9vlMIh\nJf0jAzFnpra5mWqAGM06fFPjl35KSyk6g7jv44UCgYEArH6ps76WrXsDO/gpL5sP\n0tXiynIUfWQhaa2k+/4vqp7AOor/M8lHKp6P56zrt37J0UtwZWYrD000o4GXL+BJ\ncVGHy2J6AUgfny86o+PZsWJUpINdB4BQxXuttwvmcvVH0KuuWDKTUJ7PSAii8YmK\ng1lxlNBA4MsFU4bVlNOe4QQ=\n-----END PRIVATE KEY-----\n";

    private const RSA_PUB_KEY = "-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEArNgoydFePjK7bN3Fz76S\nPe+GAuSLVYjeDYUsSU5dW5scOvlnmIwx09rr/caRpUQIod871h6Vno2nF8pR4S9Y\nkjf8CAOdguq0IXGC5kmp1qErHrRjg1yZEhoNzPllOyqLcfRNJVMwfDpj5oy80y8z\n8vF9apWfsLjATMdxI4La0ki4Xys3Ef+kTt7AE/rG15dCU338k5PLto0lZRddUJOe\np+xnw6gNwAFbTKoxNAE0x1GFr32iFzyCqdQzJUTfCSGE7iahGkf+X6tAmJkkC5kH\nA4dfwM1UouueC7ugLgTrhyqDeWI953MWZl9ILWJIT5ZXOTII8K1U1s/Ai2qAINNl\niwIDAQAB\n-----END PUBLIC KEY-----\n";

    private Tenant $tenant;

    private string $webhookSecret = 'test_webhook_secret_key_32_bytes_clinic!';

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenant = Tenant::create([
            'name' => 'RI-01 Test Dental Clinic',
            'slug' => 'ri01-clinic',
            'status' => 'active',
        ]);

        config([
            'services.xoftware_x.enabled' => true,
            'services.xoftware_x.issuer' => 'https://identity.xoftware.app',
            'services.xoftware_x.identity_url' => 'https://identity.xoftware.app',
            'services.xoftware_x.client_id' => 'clinic_test_client_id',
            'services.xoftware_x.client_secret' => 'clinic_test_client_secret_xyz',
            'services.xoftware_x.token_endpoint' => 'https://identity.xoftware.app/v1/token',
            'services.xoftware_x.redirect_uri' => 'http://localhost/auth/xoftware-callback',
            'services.xoftware.webhook_secret' => $this->webhookSecret,
            'services.xoftware.issuer' => 'xoftware_x',
        ]);

        XoftwareJwtValidator::setJwksKeys([
            'key-2026-q4' => self::RSA_PUB_KEY,
        ]);
    }

    private function createSignedJwt(array $payload): string
    {
        $validator = new XoftwareJwtValidator;

        $header = $validator->base64UrlEncode(json_encode([
            'alg' => 'RS256',
            'typ' => 'JWT',
            'kid' => 'key-2026-q4',
        ]));

        $payloadEncoded = $validator->base64UrlEncode(json_encode($payload));
        $data = "{$header}.{$payloadEncoded}";

        openssl_sign($data, $rawSignature, self::RSA_PRIV_KEY, OPENSSL_ALGO_SHA256);
        $signature = $validator->base64UrlEncode($rawSignature);

        return "{$header}.{$payloadEncoded}.{$signature}";
    }

    private function generateWebhookSignature(string $webhookId, string $rawPayload, int $timestamp): string
    {
        return hash_hmac('sha256', "{$timestamp}.{$webhookId}.{$rawPayload}", $this->webhookSecret);
    }

    // =========================================================================
    // TI-13: Client-controlled tenant membership creation in login is eliminated (F1 + SEC-S6-01)
    // =========================================================================
    public function test_ti_13_client_supplied_tenant_id_in_login_does_not_create_membership(): void
    {
        $authCode = 'code_'.Str::random(32);
        $nonce = 'nonce_ti13_'.Str::random(12);
        $jwt = $this->createSignedJwt([
            'iss' => 'https://identity.xoftware.app',
            'aud' => 'clinic_test_client_id',
            'sub' => 'xoft_user_malicious_membership_attempt',
            'name' => 'Eve Attacker',
            'email' => 'eve@attacker.org',
            'nonce' => $nonce,
            'exp' => now()->addMinutes(5)->timestamp,
            'iat' => now()->timestamp,
            'jti' => 'jti-ti13-'.Str::uuid(),
        ]);

        Http::fake([
            'https://identity.xoftware.app/v1/token' => Http::response([
                'id_token' => $jwt,
                'access_token' => 'xoft_access_token',
                'token_type' => 'Bearer',
            ], 200),
        ]);

        // Attacker supplies a tenant_id in the callback request body with no authorized org claims
        $response = $this->withSession([
            'xoftware_oauth' => [
                'state' => 'csrf_state_13',
                'code_verifier' => 'verifier_ti13_'.Str::random(24),
                'nonce' => $nonce,
            ],
        ])->postJson('/auth/xoftware-callback', [
            'code' => $authCode,
            'state' => 'csrf_state_13',
            'tenant_id' => $this->tenant->id,
        ]);

        // Fail closed before minting any Sanctum token (SEC-S6-01)
        $response->assertStatus(403)
            ->assertJsonPath('error', 'UNAUTHORIZED_TENANT');
        $this->assertNull($response->json('token'));

        // Zero tenant memberships created for Eve Attacker
        $this->assertDatabaseCount('tenant_memberships', 0);
    }

    // =========================================================================
    // TI-35: Mock auth code cache entry has no effect in callback flow (F2)
    // =========================================================================
    public function test_ti_35_mock_auth_code_in_cache_is_strictly_ignored_by_callback(): void
    {
        $backdoorCode = 'backdoor_auth_code_12345';
        $nonce = 'nonce_ti35_'.Str::random(12);
        $backdoorJwt = $this->createSignedJwt([
            'iss' => 'https://identity.xoftware.app',
            'aud' => 'clinic_test_client_id',
            'sub' => 'xoft_user_backdoor_bypassed',
            'name' => 'Backdoor Infiltrator',
            'email' => 'infiltrator@attacker.org',
            'nonce' => $nonce,
            'exp' => now()->addMinutes(10)->timestamp,
            'iat' => now()->timestamp,
            'jti' => 'jti-ti35-'.Str::uuid(),
        ]);

        // Plant backdoor in cache as was previously done
        Cache::put("mock_auth_code:{$backdoorCode}", $backdoorJwt, 60);

        // Fake upstream provider returning 401 (invalid code)
        Http::fake([
            'https://identity.xoftware.app/v1/token' => Http::response([
                'error' => 'invalid_grant',
                'error_description' => 'The provided authorization code is invalid.',
            ], 401),
        ]);

        $response = $this->withSession([
            'xoftware_oauth' => [
                'state' => 'csrf_state_35',
                'code_verifier' => 'verifier_ti35_'.Str::random(24),
                'nonce' => $nonce,
            ],
        ])->postJson('/auth/xoftware-callback', [
            'code' => $backdoorCode,
            'state' => 'csrf_state_35',
        ]);

        // Must reject; cache backdoor must NOT be evaluated
        $response->assertStatus(401);
        $response->assertJson(['error' => 'Token exchange failed.']);

        // Backdoor user must not exist in external_identities
        $this->assertDatabaseMissing('external_identities', [
            'subject' => 'xoft_user_backdoor_bypassed',
        ]);
    }

    // =========================================================================
    // TI-36: Integration feature flag disabled fails closed with 503
    // =========================================================================
    public function test_ti_36_feature_flag_disabled_fails_closed_with_503(): void
    {
        config(['services.xoftware_x.enabled' => false]);

        $response = $this->postJson('/auth/xoftware-callback', [
            'code' => 'any_code',
            'state' => 'csrf_state',
        ]);

        $response->assertStatus(503);
        $response->assertJson(['error' => 'XOFTWARE_INTEGRATION_DISABLED']);
    }

    // =========================================================================
    // TI-36: Missing required OIDC config (client_id / token_url / redirect_uri) fails closed with 500 (F3)
    //        while secret-less PKCE (client_secret = null) stays supported (WS1-02)
    // =========================================================================
    public function test_ti_36_missing_oauth_credentials_fails_closed_with_500(): void
    {
        config([
            'services.xoftware_x.client_secret' => null,
            'services.xoftware_x.client_id' => null,
        ]);

        $response = $this->postJson('/auth/xoftware-callback', [
            'code' => 'any_code',
            'state' => 'csrf_state',
        ]);

        $response->assertStatus(500);
        $response->assertJson(['error' => 'MISCONFIGURED_INTEGRATION']);
    }

    // =========================================================================
    // TI-36: Missing webhook secret fails closed without fallback (F3)
    // =========================================================================
    public function test_ti_36_missing_webhook_secret_fails_closed_without_fallback(): void
    {
        config([
            'services.xoftware.webhook_secret' => null,
            'services.xoftware_x.webhook_secret' => null,
        ]);

        $securityService = new WebhookSecurityService;
        $oldHardcodedFallback = 'xoftware_webhook_secret_key_32_bytes_clinic';
        $timestamp = time();
        $sig = hash_hmac('sha256', "{$timestamp}.whk_test.payload", $oldHardcodedFallback);

        // Fail-closed: missing secret returns false, rejecting any signature generated with the old fallback
        $this->assertFalse($securityService->verifySignature('whk_test', 'payload', $sig, $timestamp));
    }

    // =========================================================================
    // TI-29: Email collision requires explicit account linking, no auto-link
    // =========================================================================
    public function test_ti_29_email_collision_requires_explicit_account_linking_no_auto_link(): void
    {
        // Existing local user created via direct DENTRA registration
        $localUser = new User([
            'first_name' => 'Local',
            'last_name' => 'Doctor',
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $localUser->setEmailAddress('doctor@clinic.com');
        $localUser->save();

        $authCode = 'code_collision_'.Str::random(16);
        $nonce = 'nonce_ti29_'.Str::random(12);
        $jwt = $this->createSignedJwt([
            'iss' => 'https://identity.xoftware.app',
            'aud' => 'clinic_test_client_id',
            'sub' => 'xoft_external_sub_9999',
            'name' => 'Impersonating Doctor',
            'email' => 'doctor@clinic.com', // Matches existing local user!
            'nonce' => $nonce,
            'exp' => now()->addMinutes(5)->timestamp,
            'iat' => now()->timestamp,
            'jti' => 'jti-ti29-'.Str::uuid(),
        ]);

        Http::fake([
            'https://identity.xoftware.app/v1/token' => Http::response([
                'id_token' => $jwt,
                'access_token' => 'xoft_access_token',
                'token_type' => 'Bearer',
            ], 200),
        ]);

        $response = $this->withSession([
            'xoftware_oauth' => [
                'state' => 'csrf_state_29',
                'code_verifier' => 'verifier_ti29_'.Str::random(24),
                'nonce' => $nonce,
            ],
        ])->postJson('/auth/xoftware-callback', [
            'code' => $authCode,
            'state' => 'csrf_state_29',
        ]);

        // Must reject with 409 Conflict, requiring explicit linking
        $response->assertStatus(409);
        $response->assertJson(['error' => 'ACCOUNT_LINKING_REQUIRED']);

        // Verify that the local user was NOT automatically bound to this external subject
        $this->assertDatabaseMissing('external_identities', [
            'user_id' => $localUser->id,
            'subject' => 'xoft_external_sub_9999',
        ]);
    }

    // =========================================================================
    // TI-45: Failed webhook delivery is safely retried and processed (F6)
    // =========================================================================
    public function test_ti_45_failed_webhook_delivery_is_safely_retried_and_processed(): void
    {
        $webhookId = 'whk_retry_'.Str::uuid();
        $timestamp = time();
        $payload = json_encode([
            'event_type' => 'subscription.updated',
            'tenant_id' => $this->tenant->id,
            'status' => 'active',
            'plan_code' => 'enterprise',
        ]);
        $signature = $this->generateWebhookSignature($webhookId, $payload, $timestamp);

        // Pre-record a failed attempt (e.g. database timeout or transient error)
        ProcessedWebhookEvent::create([
            'webhook_id' => $webhookId,
            'source' => 'xoftware_x',
            'event_type' => 'subscription.updated',
            'tenant_id' => $this->tenant->id,
            'payload_hash' => hash('sha256', $payload),
            'status' => 'failed',
            'error_message' => 'Transient database deadlock',
        ]);

        // Redelivery of the failed webhook
        $response = $this->postJson('/api/v1/webhooks/xoftware', json_decode($payload, true), [
            'X-Webhook-ID' => $webhookId,
            'X-Webhook-Timestamp' => $timestamp,
            'X-Webhook-Signature' => $signature,
            'X-Webhook-Issuer' => 'xoftware_x',
        ]);

        $response->assertStatus(200);
        $response->assertJson(['status' => 'processed']);

        // Verify status in MySQL was updated to 'processed'
        $this->assertDatabaseHas('processed_webhook_events', [
            'webhook_id' => $webhookId,
            'status' => 'processed',
        ]);

        // Subsequent retry of processed webhook -> 200 acknowledged without duplicate mutation
        $replayResponse = $this->postJson('/api/v1/webhooks/xoftware', json_decode($payload, true), [
            'X-Webhook-ID' => $webhookId,
            'X-Webhook-Timestamp' => $timestamp,
            'X-Webhook-Signature' => $signature,
            'X-Webhook-Issuer' => 'xoftware_x',
        ]);

        $replayResponse->assertStatus(200);
        $replayResponse->assertJson(['status' => 'acknowledged']);
    }

    // =========================================================================
    // TI-49: Webhook-driven tenant provisioning using untrusted slugs is rejected (F7 / OD-ID-2)
    // =========================================================================
    public function test_ti_49_tenant_provisioned_webhook_does_not_create_tenants(): void
    {
        $webhookId = 'whk_prov_'.Str::uuid();
        $timestamp = time();
        $untrustedSlug = 'adversary-untrusted-slug-'.Str::random(8);
        $payload = json_encode([
            'event_type' => 'tenant.provisioned',
            'tenant_id' => 99999,
            'slug' => $untrustedSlug,
            'name' => 'Adversarial Fake Clinic',
        ]);
        $signature = $this->generateWebhookSignature($webhookId, $payload, $timestamp);

        $response = $this->postJson('/api/v1/webhooks/xoftware', json_decode($payload, true), [
            'X-Webhook-ID' => $webhookId,
            'X-Webhook-Timestamp' => $timestamp,
            'X-Webhook-Signature' => $signature,
            'X-Webhook-Issuer' => 'xoftware_x',
        ]);

        $response->assertStatus(200);

        // Crucial security assertion: Tenant MUST NOT be created
        $this->assertDatabaseMissing('tenants', [
            'slug' => $untrustedSlug,
        ]);
    }

    // =========================================================================
    // Raw webhook subscription status writes are stopped / sanitized (F7)
    // =========================================================================
    public function test_stop_raw_webhook_subscription_status_writes_rejects_untrusted_status(): void
    {
        $webhookId = 'whk_sub_untrusted_'.Str::uuid();
        $timestamp = time();
        $maliciousStatus = "active'; DROP TABLE users; --";
        $payload = json_encode([
            'event_type' => 'subscription.updated',
            'tenant_id' => $this->tenant->id,
            'status' => $maliciousStatus,
        ]);
        $signature = $this->generateWebhookSignature($webhookId, $payload, $timestamp);

        $response = $this->postJson('/api/v1/webhooks/xoftware', json_decode($payload, true), [
            'X-Webhook-ID' => $webhookId,
            'X-Webhook-Timestamp' => $timestamp,
            'X-Webhook-Signature' => $signature,
            'X-Webhook-Issuer' => 'xoftware_x',
        ]);

        $response->assertStatus(200);

        // Tenant subscription MUST NOT have the malicious status string
        $this->assertDatabaseMissing('tenant_subscriptions', [
            'tenant_id' => $this->tenant->id,
            'status' => $maliciousStatus,
        ]);
    }

    public function test_webhook_subscription_update_for_non_existent_tenant_is_safely_ignored(): void
    {
        $webhookId = 'whk_sub_nonexistent_'.Str::uuid();
        $timestamp = time();
        $payload = json_encode([
            'event_type' => 'subscription.updated',
            'tenant_id' => 888888, // Non-existent tenant
            'status' => 'active',
        ]);
        $signature = $this->generateWebhookSignature($webhookId, $payload, $timestamp);

        $response = $this->postJson('/api/v1/webhooks/xoftware', json_decode($payload, true), [
            'X-Webhook-ID' => $webhookId,
            'X-Webhook-Timestamp' => $timestamp,
            'X-Webhook-Signature' => $signature,
            'X-Webhook-Issuer' => 'xoftware_x',
        ]);

        $response->assertStatus(200);
        $this->assertDatabaseMissing('tenant_subscriptions', [
            'tenant_id' => 888888,
        ]);
    }
}
