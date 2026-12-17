<?php

namespace Tests\Feature\Security;

use App\Context\TenantContext;
use App\Domains\Document\Contracts\MedicalDocumentStorageInterface;
use App\Domains\Identity\Services\ExternalIdentityService as DomainExternalIdentityService;
use App\Domains\Identity\Services\XoftwareJwtValidator;
use App\Domains\Notification\Services\CredentialEncryptionService;
use App\Http\Middleware\ResolveTenantContext;
use App\Models\Branch;
use App\Models\ExternalIdentity;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Services\Auth\ExternalIdentityService;
use App\Services\Crypto\CryptoService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\Validator;
use InvalidArgumentException;
use Mockery;
use RuntimeException;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class CodeQLAndDependencySecurityTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    public function test_cwe_287_external_identity_rejects_empty_keys_and_inactive_users(): void
    {
        $service = app(ExternalIdentityService::class);
        $domainService = app(DomainExternalIdentityService::class);

        try {
            $service->findOrCreateFromExternalIdentity('', 'sub-1', [
                'first_name' => 'A',
                'last_name' => 'B',
                'email' => 'ab@example.test',
            ]);
            $this->fail('Expected InvalidArgumentException for empty issuer.');
        } catch (InvalidArgumentException) {
        }

        $suspended = new User([
            'first_name' => 'Suspended',
            'last_name' => 'Doctor',
            'role' => 'doctor',
            'status' => 'suspended',
        ]);
        $suspended->setEmailAddress('suspended.doctor@example.test');
        $suspended->save();

        ExternalIdentity::create([
            'user_id' => $suspended->id,
            'issuer' => 'xoftware_x',
            'subject' => 'usr_suspended_01',
            'linked_at' => now(),
        ]);

        try {
            $service->findOrCreateFromExternalIdentity('xoftware_x', 'usr_suspended_01', [
                'first_name' => 'Suspended',
                'last_name' => 'Doctor',
                'email' => 'suspended.doctor@example.test',
            ]);
            $this->fail('Expected DomainException for inactive user in ExternalIdentityService.');
        } catch (\DomainException $e) {
            $this->assertSame('USER_ACCOUNT_INACTIVE', $e->getMessage());
        }

        $this->expectException(\DomainException::class);
        $this->expectExceptionMessage('USER_ACCOUNT_INACTIVE');
        $domainService->handleXoftwareLogin([
            'sub' => 'usr_suspended_01',
            'iss' => 'xoftware_x',
            'email' => 'suspended.doctor@example.test',
        ]);
    }

    public function test_cwe_287_oidc_http_callback_fails_closed_for_suspended_user(): void
    {
        $suspended = new User([
            'first_name' => 'Suspended',
            'last_name' => 'OidcUser',
            'role' => 'doctor',
            'status' => 'suspended',
        ]);
        $suspended->setEmailAddress('suspended.oidc@example.test');
        $suspended->save();

        ExternalIdentity::create([
            'user_id' => $suspended->id,
            'issuer' => 'xoftware_x',
            'subject' => 'usr_suspended_oidc_http',
            'linked_at' => now(),
        ]);

        Http::fake([
            '*' => Http::response([
                'id_token' => 'mock.jwt.token',
                'access_token' => 'mock_at',
                'token_type' => 'Bearer',
                'expires_in' => 3600,
            ], 200),
        ]);

        $validator = Mockery::mock(XoftwareJwtValidator::class);
        $validator->shouldReceive('validate')->once()->andReturn([
            'sub' => 'usr_suspended_oidc_http',
            'iss' => 'xoftware_x',
            'email' => 'suspended.oidc@example.test',
            'nonce' => 'nonce-suspended-check',
        ]);
        $this->app->instance(XoftwareJwtValidator::class, $validator);

        $this->withSession([
            'xoftware_oauth' => [
                'state' => 'state-suspended-check',
                'nonce' => 'nonce-suspended-check',
                'code_verifier' => 'verifier-suspended-check',
            ],
        ])->get('/auth/xoftware-callback?code=code-ok&state=state-suspended-check')
            ->assertRedirect(route('login'))
            ->assertSessionHas('error', 'IDENTITY_RESOLUTION_FAILED');

        $this->assertGuest();
    }

    public function test_cwe_354_crypto_service_rejects_truncated_gcm_tag_and_invalid_nonce(): void
    {
        $crypto = app(CryptoService::class);

        // Encrypt normal and empty plaintexts
        $envelopeJson = $crypto->encryptEnvelope('sensitive-phi-payload', 'EMAIL_ENC_KEY_V1');
        $this->assertSame('sensitive-phi-payload', $crypto->decryptEnvelope($envelopeJson));

        $emptyJson = $crypto->encryptEnvelope('', 'EMAIL_ENC_KEY_V1');
        $this->assertSame('', $crypto->decryptEnvelope($emptyJson));

        // Truncate 16-byte GCM tag to 4 bytes (historically accepted by PHP openssl_decrypt)
        $envelope = json_decode($envelopeJson, true);
        $rawTag = base64_decode($envelope['tag'], true);
        $this->assertSame(16, strlen($rawTag));

        $truncatedTagEnvelope = $envelope;
        $truncatedTagEnvelope['tag'] = base64_encode(substr($rawTag, 0, 4));

        try {
            $crypto->decryptEnvelope(json_encode($truncatedTagEnvelope, JSON_THROW_ON_ERROR));
            $this->fail('Expected RuntimeException when GCM authentication tag is truncated.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('length', $e->getMessage());
        }

        // Invalid nonce length must also fail closed
        $badNonceEnvelope = $envelope;
        $badNonceEnvelope['nonce'] = base64_encode(random_bytes(8));

        try {
            $crypto->decryptEnvelope(json_encode($badNonceEnvelope, JSON_THROW_ON_ERROR));
            $this->fail('Expected RuntimeException when GCM nonce length is invalid.');
        } catch (RuntimeException $e) {
            $this->assertStringContainsString('length', $e->getMessage());
        }
    }

    public function test_cwe_354_credential_encryption_rejects_truncated_gcm_tag(): void
    {
        $credCrypto = app(CredentialEncryptionService::class);
        $encrypted = $credCrypto->encrypt(['api_key' => 'secret-token-value']);
        $this->assertSame(['api_key' => 'secret-token-value'], $credCrypto->decryptEnvelope($encrypted));

        $payload = json_decode($encrypted, true);
        $rawTag = base64_decode($payload['tag'], true);
        $this->assertSame(16, strlen($rawTag));

        $payload['tag'] = base64_encode(substr($rawTag, 0, 4));

        $this->expectException(RuntimeException::class);
        $credCrypto->decryptEnvelope(json_encode($payload, JSON_THROW_ON_ERROR));
    }

    public function test_cwe_770_sensitive_api_and_export_routes_enforce_rate_limiting(): void
    {
        foreach ([
            'api.navigation',
            'api.tenant',
            'api.exports.create',
            'api.exports.download',
            'api.documents.download',
            'app.foundation.exports.request',
            'app.foundation.exports.download',
        ] as $routeName) {
            $route = Route::getRoutes()->getByName($routeName);
            $this->assertNotNull($route, "Expected route {$routeName} to exist.");
            $throttles = array_filter($route->gatherMiddleware(), fn (string $m) => str_starts_with($m, 'throttle:'));
            $this->assertNotEmpty($throttles, "Expected route {$routeName} to carry throttle middleware.");
        }

        Storage::fake('local');
        $tenant = Tenant::create(['name' => 'Rate Limit Clinic', 'slug' => 'rate-clinic', 'status' => 'active']);
        $branch = Branch::withoutGlobalScopes()->create([
            'tenant_id' => $tenant->id,
            'name' => 'Main Branch',
            'slug' => 'main',
            'status' => 'active',
        ]);
        $owner = User::create(['first_name' => 'Rate', 'last_name' => 'Owner', 'role' => 'admin', 'status' => 'active']);
        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $owner->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        // POST /api/exports is capped at 10 requests/minute
        for ($i = 0; $i < 10; $i++) {
            $this->actingAs($owner, 'sanctum')
                ->withHeaders(['X-Branch-Id' => (string) $branch->id])
                ->postJson('/api/exports', ['scope' => 'business'])
                ->assertStatus(201);
        }

        $this->actingAs($owner, 'sanctum')
            ->withHeaders(['X-Branch-Id' => (string) $branch->id])
            ->postJson('/api/exports', ['scope' => 'business'])
            ->assertStatus(429);
    }

    public function test_cwe_863_resolve_tenant_context_fails_closed_on_invalid_or_orphan_session_tenant(): void
    {
        $tenantA = Tenant::create(['name' => 'Clinic A', 'slug' => 'clinic-a', 'status' => 'active']);
        $tenantB = Tenant::create(['name' => 'Clinic B', 'slug' => 'clinic-b', 'status' => 'active']);

        $user = User::create(['first_name' => 'Scoped', 'last_name' => 'Staff', 'role' => 'staff', 'status' => 'active']);
        TenantMembership::create([
            'tenant_id' => $tenantA->id,
            'user_id' => $user->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $middleware = new ResolveTenantContext;

        // 1. Unauthorized explicit session tenant must return 403, not fall back to Tenant A
        $request = Request::create('/api/tenant', 'GET');
        $session = app('session')->driver('array');
        $session->put('active_tenant_id', $tenantB->id);
        $request->setLaravelSession($session);
        $request->setUserResolver(fn () => $user);

        $resp = $middleware->handle($request, fn () => response()->json(['ok' => true]));
        $this->assertSame(403, $resp->getStatusCode());

        // 2. Non-numeric explicit session tenant must also return 403, not coerce to 0 and fall back
        $session->put('active_tenant_id', 'invalid-tenant');
        $respInvalid = $middleware->handle($request, fn () => response()->json(['ok' => true]));
        $this->assertSame(403, $respInvalid->getStatusCode());

        // 3. Authenticated user with zero memberships cannot hijack Tenant B via Host header
        $homelessUser = User::create(['first_name' => 'No', 'last_name' => 'Tenant', 'role' => 'staff', 'status' => 'active']);
        $hostRequest = Request::create('https://clinic-b.dentra.com/api/tenant', 'GET');
        $hostRequest->setUserResolver(fn () => $homelessUser);
        $respHost = $middleware->handle($hostRequest, fn () => response()->json(['ok' => true]));
        $this->assertSame(403, $respHost->getStatusCode());
        $this->assertNull(TenantContext::current());

        // 4. Explicit active_tenant_id pointing to a non-existent Tenant record must fail closed with 403
        $session->put('active_tenant_id', 9999999);
        $respMissing = $middleware->handle($request, fn () => response()->json(['ok' => true]));
        $this->assertSame(403, $respMissing->getStatusCode());
        $this->assertNull(TenantContext::current());
    }

    public function test_upgraded_framework_blocks_dos_validation_and_tampered_signed_urls(): void
    {
        // Numeric validation extreme exponent (CVE-2026-142610) returns quickly instead of exhausting CPU/memory
        $validator = Validator::make(['amount' => '1e100000000'], ['amount' => ['numeric', 'min:0', 'max:99999999.99']]);
        $this->assertFalse($validator->passes());

        // Signed medical document URL fails closed when parameters or expiration are tampered (CVE-2026-142645 / 142647)
        Storage::fake('local');
        $storage = app(MedicalDocumentStorageInterface::class);
        $tenant = Tenant::create(['name' => 'Signed Clinic', 'slug' => 'signed-clinic', 'status' => 'active']);
        $path = $storage->storeDocument($tenant->id, 55, 'xray.pdf', 'pdf-bytes');
        $signedUrl = $storage->generateAuthorizedAccessUrl($tenant->id, $path, 1, 300);

        $tampered = str_replace('user_id=1', 'user_id=2', $signedUrl);
        $tamperedReq = Request::create($tampered, 'GET');
        $this->assertFalse($tamperedReq->hasValidSignature());
    }
}
