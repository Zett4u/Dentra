<?php

namespace Tests\Feature\Security;

use App\Context\TenantContext;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class SecurityHeadersTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenant;
    private User $user;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenant = Tenant::create([
            'name' => 'Security Headers Clinic',
            'slug' => 'sec-clinic',
            'status' => 'active',
        ]);

        $this->user = User::create([
            'first_name' => 'Sec',
            'last_name' => 'User',
            'email' => 'sec@example.com',
            'password' => bcrypt('password'),
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->user->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);
    }

    public function test_all_http_responses_enforce_owasp_asvs_browser_security_headers(): void
    {
        $tenantCtx = new TenantContext($this->tenant->id, $this->tenant->slug, $this->tenant->name, 'active', $this->user->id, 'admin');
        TenantContext::set($tenantCtx);

        $response = $this->actingAs($this->user, 'sanctum')
            ->getJson('/api/tenant');

        $response->assertStatus(200);

        // Anti-clickjacking
        $response->assertHeader('X-Frame-Options', 'DENY');

        // Anti-MIME sniffing
        $response->assertHeader('X-Content-Type-Options', 'nosniff');

        // Referrer Policy
        $response->assertHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

        // Modern XSS protection disabled in favor of CSP
        $response->assertHeader('X-XSS-Protection', '0');

        // Permissions Policy
        $response->assertHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');

        // Content Security Policy
        $this->assertTrue($response->headers->has('Content-Security-Policy'));
        $csp = $response->headers->get('Content-Security-Policy');
        $this->assertStringContainsString("default-src 'self'", $csp);
        $this->assertStringContainsString("frame-ancestors 'none'", $csp);
    }

    public function test_session_cookies_are_configured_secure_and_strict(): void
    {
        $this->assertTrue(config('session.secure'), 'Session cookies must be marked Secure per Gate 4 Section 11.');
        $this->assertTrue(config('session.http_only'), 'Session cookies must be marked HttpOnly.');
        $this->assertEquals('strict', config('session.same_site'), 'Session cookies must be marked SameSite=Strict.');
    }

    public function test_unauthenticated_sse_and_cors_config_preserve_strict_security_boundaries(): void
    {
        $sseResponse = $this->get('/api/v1/sse');
        $sseResponse->assertStatus(401);
        $sseResponse->assertHeader('X-Frame-Options', 'DENY');
        $sseResponse->assertHeader('X-Content-Type-Options', 'nosniff');
        $sseResponse->assertHeader('X-XSS-Protection', '0');

        $allowedOrigins = config('cors.allowed_origins');
        $this->assertIsArray($allowedOrigins);
        $this->assertNotContains('*', $allowedOrigins);
        $this->assertFalse((bool) config('cors.supports_credentials'));
    }
}
