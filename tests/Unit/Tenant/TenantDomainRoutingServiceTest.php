<?php

namespace Tests\Unit\Tenant;

use App\Domains\Tenant\Services\TenantDomainRoutingService;
use App\Models\Tenant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Routing\Route;
use Tests\TestCase;

class TenantDomainRoutingServiceTest extends TestCase
{
    use RefreshDatabase;

    private TenantDomainRoutingService $service;

    protected function setUp(): void
    {
        parent::setUp();
        $this->service = new TenantDomainRoutingService;
    }

    public function test_extracts_subdomain_correctly_from_production_and_local_hosts(): void
    {
        $this->assertSame('manila-dental', $this->service->extractSubdomain('manila-dental.dentra.com'));
        $this->assertSame('smile-clinic', $this->service->extractSubdomain('smile-clinic.dentra.com:443'));
        $this->assertSame('zen-dental', $this->service->extractSubdomain('zen-dental.localhost'));
        $this->assertSame('zen-dental', $this->service->extractSubdomain('zen-dental.localhost:8000'));
    }

    public function test_ignores_base_domain_and_reserved_subdomains(): void
    {
        $this->assertNull($this->service->extractSubdomain('dentra.com'));
        $this->assertNull($this->service->extractSubdomain('www.dentra.com'));
        $this->assertNull($this->service->extractSubdomain('app.dentra.com'));
        $this->assertNull($this->service->extractSubdomain('api.dentra.com'));
        $this->assertNull($this->service->extractSubdomain('mail.dentra.com'));
        $this->assertNull($this->service->extractSubdomain('admin.dentra.com'));
        $this->assertNull($this->service->extractSubdomain('portal.dentra.com'));
        $this->assertNull($this->service->extractSubdomain('localhost'));
        $this->assertNull($this->service->extractSubdomain('127.0.0.1'));
    }

    public function test_identifies_corporate_domain(): void
    {
        $this->assertTrue($this->service->isCorporateDomain('dentra.com'));
        $this->assertTrue($this->service->isCorporateDomain('www.dentra.com'));
        $this->assertTrue($this->service->isCorporateDomain('localhost'));
        $this->assertTrue($this->service->isCorporateDomain('127.0.0.1'));
        $this->assertFalse($this->service->isCorporateDomain('app.dentra.com'));
        $this->assertFalse($this->service->isCorporateDomain('clinic-a.dentra.com'));
    }

    public function test_identifies_app_domain(): void
    {
        $this->assertTrue($this->service->isAppDomain('app.dentra.com'));
        $this->assertTrue($this->service->isAppDomain('app.localhost'));
        $this->assertFalse($this->service->isAppDomain('dentra.com'));
        $this->assertFalse($this->service->isAppDomain('clinic-a.dentra.com'));
    }

    public function test_resolves_tenant_from_database_subdomain(): void
    {
        $tenant = Tenant::create([
            'name' => 'Metro Smile Studio',
            'slug' => 'metro-smile',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $request = Request::create('https://metro-smile.dentra.com');
        $resolved = $this->service->resolveTenantFromRequest($request);

        $this->assertNotNull($resolved);
        $this->assertSame((int) $tenant->id, (int) $resolved->id);
        $this->assertSame('metro-smile', $resolved->slug);
    }

    public function test_resolves_tenant_from_custom_domain(): void
    {
        $tenant = Tenant::create([
            'name' => 'Prestige Dental Manila',
            'slug' => 'prestige-dental',
            'custom_domain' => 'prestigedental.ph',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $request = Request::create('https://prestigedental.ph/about');
        $resolved = $this->service->resolveTenantFromRequest($request);

        $this->assertNotNull($resolved);
        $this->assertSame((int) $tenant->id, (int) $resolved->id);
    }

    public function test_resolves_tenant_from_path_fallback(): void
    {
        $tenant = Tenant::create([
            'name' => 'Suburban Dental',
            'slug' => 'suburban-dental',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $request = Request::create('http://localhost:8000/clinic/suburban-dental');
        $request->setRouteResolver(function () {
            $route = new Route('GET', 'clinic/{slug}', []);
            $route->parameters = ['slug' => 'suburban-dental'];

            return $route;
        });

        $resolved = $this->service->resolveTenantFromRequest($request);
        $this->assertNotNull($resolved);
        $this->assertSame((int) $tenant->id, (int) $resolved->id);
    }

    public function test_determines_domain_type_for_various_requests(): void
    {
        Tenant::create([
            'name' => 'Active Clinic',
            'slug' => 'active-clinic',
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        // 1. Corporate site
        $req1 = Request::create('https://dentra.com/');
        $this->assertSame(TenantDomainRoutingService::DOMAIN_TYPE_CORPORATE, $this->service->determineDomainType($req1));

        // 2. Central App
        $req2 = Request::create('https://app.dentra.com/login');
        $this->assertSame(TenantDomainRoutingService::DOMAIN_TYPE_APP, $this->service->determineDomainType($req2));

        // 3. Known Clinic Subdomain
        $req3 = Request::create('https://active-clinic.dentra.com/');
        $this->assertSame(TenantDomainRoutingService::DOMAIN_TYPE_CLINIC, $this->service->determineDomainType($req3));

        // 4. Unknown Clinic Subdomain (must return clinic_not_found)
        $req4 = Request::create('https://non-existent-clinic.dentra.com/');
        $this->assertSame(TenantDomainRoutingService::DOMAIN_TYPE_CLINIC_NOT_FOUND, $this->service->determineDomainType($req4));

        // 5. Local Path Fallback: /clinic/active-clinic
        $req5 = Request::create('http://localhost:8000/clinic/active-clinic');
        $this->assertSame(TenantDomainRoutingService::DOMAIN_TYPE_CLINIC, $this->service->determineDomainType($req5));

        // 6. Local Path Fallback: Unknown
        $req6 = Request::create('http://localhost:8000/clinic/ghost-clinic');
        $this->assertSame(TenantDomainRoutingService::DOMAIN_TYPE_CLINIC_NOT_FOUND, $this->service->determineDomainType($req6));
    }

    public function test_build_app_url_routes_staging_to_configured_staging_host_instead_of_app_subdomain(): void
    {
        $previousEnv = app()->environment();
        config()->set('app.url', 'https://clinicstaging.xoftwarex.com');
        config()->set('app.base_domain', 'xoftwarex.com');
        app()->detectEnvironment(fn () => 'staging');

        try {
            $this->assertSame(
                'https://clinicstaging.xoftwarex.com/login',
                $this->service->buildAppUrl('/login')
            );
        } finally {
            app()->detectEnvironment(fn () => $previousEnv);
        }
    }

    public function test_routes_clinic_xoftwarex_com_as_central_app_and_protects_reserved_subdomains(): void
    {
        $previousEnv = app()->environment();
        config()->set('app.url', 'https://clinic.xoftwarex.com');
        config()->set('app.base_domain', 'xoftwarex.com');
        app()->detectEnvironment(fn () => 'production');

        try {
            // Even if a tenant somehow has a reserved slug, reserved subdomains must never resolve to it.
            Tenant::create([
                'name' => 'Clinic Collision Guard',
                'slug' => 'clinic',
                'status' => 'active',
                'timezone' => 'Asia/Manila',
                'currency' => 'PHP',
            ]);
            Tenant::create([
                'name' => 'Dominguez Dental',
                'slug' => 'dominguez',
                'status' => 'active',
                'timezone' => 'Asia/Manila',
                'currency' => 'PHP',
            ]);

            foreach (['clinic', 'dentra', 'clinicstaging', 'www', 'staging', 'server', 'leadops', 'admin', 'api'] as $reserved) {
                $this->assertNull($this->service->extractSubdomain("{$reserved}.xoftwarex.com"));
            }

            // Reject multi-level Host header spoofing attempts
            $this->assertNull($this->service->extractSubdomain('evil.dominguez.xoftwarex.com'));
            $this->assertNull($this->service->extractSubdomain('evil.clinic.xoftwarex.com'));

            $this->assertTrue($this->service->isAppDomain('clinic.xoftwarex.com'));
            $this->assertSame(
                TenantDomainRoutingService::DOMAIN_TYPE_APP,
                $this->service->determineDomainType(Request::create('https://clinic.xoftwarex.com/'))
            );
            $this->assertSame(
                TenantDomainRoutingService::DOMAIN_TYPE_APP,
                $this->service->determineDomainType(Request::create('https://clinic.xoftwarex.com/login'))
            );
            $this->assertSame(
                TenantDomainRoutingService::DOMAIN_TYPE_CLINIC,
                $this->service->determineDomainType(Request::create('https://dominguez.xoftwarex.com/'))
            );
            $this->assertSame(
                TenantDomainRoutingService::DOMAIN_TYPE_CLINIC_NOT_FOUND,
                $this->service->determineDomainType(Request::create('https://unknown-clinic.xoftwarex.com/'))
            );
            $this->assertSame(
                'https://clinic.xoftwarex.com/login',
                $this->service->buildAppUrl('/login')
            );
        } finally {
            app()->detectEnvironment(fn () => $previousEnv);
        }
    }
}
