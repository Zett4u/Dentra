<?php

namespace App\Domains\Tenant\Services;

use App\Models\Tenant;
use Illuminate\Http\Request;

class TenantDomainRoutingService
{
    public const DOMAIN_TYPE_CORPORATE = 'corporate';

    public const DOMAIN_TYPE_APP = 'app';

    public const DOMAIN_TYPE_CLINIC = 'clinic';

    public const DOMAIN_TYPE_CLINIC_NOT_FOUND = 'clinic_not_found';

    public const RESERVED_SUBDOMAINS = [
        'app',
        'clinic',
        'dentra',
        'clinicstaging',
        'www',
        'api',
        'mail',
        'admin',
        'portal',
        'staging',
        'server',
        'leadops',
        'status',
        'docs',
        'dev',
        'central',
        'auth',
        'billing',
        'support',
        'static',
        'assets',
        'cdn',
    ];

    /**
     * Get the configured primary base domain (e.g. 'dentra.com').
     */
    public function getBaseDomain(): string
    {
        $configured = (string) config('app.base_domain', 'dentra.com');

        return strtolower(trim($configured));
    }

    /**
     * Extract the clinic subdomain from a request host, if present and non-reserved.
     * Examples:
     *   - 'manila-dental.dentra.com' -> 'manila-dental'
     *   - 'manila-dental.localhost'  -> 'manila-dental'
     *   - 'app.dentra.com'           -> null (reserved)
     *   - 'dentra.com'               -> null (base domain)
     *   - 'localhost'                -> null (local host)
     */
    public function extractSubdomain(string $host): ?string
    {
        $normalizedHost = strtolower(trim(explode(':', $host)[0]));
        $baseDomain = $this->getBaseDomain();

        // 1. Check if host matches base domain or www variant directly
        if ($normalizedHost === $baseDomain || $normalizedHost === 'www.'.$baseDomain) {
            return null;
        }

        // 2. Check if host ends with the base domain (e.g. {subdomain}.dentra.com)
        if (str_ends_with($normalizedHost, '.'.$baseDomain)) {
            $prefix = substr($normalizedHost, 0, -strlen('.'.$baseDomain));
            // Reject multi-level subdomains (prevents Host-header spoofing like evil.clinic.xoftwarex.com)
            if ($prefix === '' || str_contains($prefix, '.')) {
                return null;
            }

            if ($this->isValidSubdomain($prefix) && ! $this->isReservedSubdomain($prefix)) {
                return $prefix;
            }

            return null;
        }

        // 3. Localhost & development domain pattern (e.g. {subdomain}.localhost)
        if (str_ends_with($normalizedHost, '.localhost')) {
            $prefix = substr($normalizedHost, 0, -strlen('.localhost'));
            if ($prefix === '' || str_contains($prefix, '.')) {
                return null;
            }

            if ($this->isValidSubdomain($prefix) && ! $this->isReservedSubdomain($prefix)) {
                return $prefix;
            }

            return null;
        }

        // 4. Staging multi-level domain pattern (e.g. {subdomain}.clinicstaging.xoftwarex.com)
        if (str_ends_with($normalizedHost, '.clinicstaging.xoftwarex.com')) {
            $prefix = substr($normalizedHost, 0, -strlen('.clinicstaging.xoftwarex.com'));
            if ($prefix === '' || str_contains($prefix, '.')) {
                return null;
            }

            if ($this->isValidSubdomain($prefix) && ! $this->isReservedSubdomain($prefix)) {
                return $prefix;
            }

            return null;
        }

        return null;
    }

    /**
     * Determine if a subdomain string is valid per RFC 1123.
     */
    public function isValidSubdomain(string $subdomain): bool
    {
        $len = strlen($subdomain);
        if ($len < 2 || $len > 63) {
            return false;
        }

        return (bool) preg_match('/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/', $subdomain);
    }

    /**
     * Check if a subdomain is reserved for platform operations.
     */
    public function isReservedSubdomain(string $subdomain): bool
    {
        return in_array(strtolower($subdomain), self::RESERVED_SUBDOMAINS, true);
    }

    /**
     * Check if a host is designated for the corporate product website.
     */
    public function isCorporateDomain(string $host): bool
    {
        $normalizedHost = strtolower(trim(explode(':', $host)[0]));
        $baseDomain = $this->getBaseDomain();

        if (
            $normalizedHost === $baseDomain
            || $normalizedHost === 'www.'.$baseDomain
            || $normalizedHost === 'dentra.'.$baseDomain
            || $normalizedHost === 'dentra.com'
            || $normalizedHost === 'www.dentra.com'
        ) {
            return true;
        }

        // Local development host (without subdomains) default to corporate when at root
        if ($normalizedHost === 'localhost' || $normalizedHost === '127.0.0.1') {
            return true;
        }

        return false;
    }

    /**
     * Check if a host is designated for the central Clinical OS application.
     */
    public function isAppDomain(string $host): bool
    {
        $normalizedHost = strtolower(trim(explode(':', $host)[0]));
        $baseDomain = $this->getBaseDomain();

        $configuredAppHost = strtolower((string) parse_url((string) config('app.url', ''), PHP_URL_HOST));
        if (
            $configuredAppHost !== ''
            && $normalizedHost === $configuredAppHost
            && ! $this->isCorporateDomain($normalizedHost)
        ) {
            return true;
        }

        if (
            in_array($normalizedHost, [
                'app.'.$baseDomain,
                'clinic.'.$baseDomain,
                'app.localhost',
                'clinic.localhost',
                'clinic.xoftwarex.com',
                'clinicstaging.xoftwarex.com',
            ], true)
        ) {
            return true;
        }

        if (str_starts_with($normalizedHost, 'app.')) {
            return true;
        }

        return false;
    }

    /**
     * Authoritatively resolve a Tenant from a request:
     * 1. Subdomain resolution ({clinic-slug}.dentra.com)
     * 2. Custom domain resolution (e.g. clinic-owned vanity domain)
     * 3. Explicit path parameter fallback (e.g. /clinic/{slug}) for single-host dev/staging
     */
    public function resolveTenantFromRequest(Request $request): ?Tenant
    {
        $host = strtolower(trim(explode(':', $request->getHost())[0]));

        // 1. Direct custom domain check (exact match on verified registered domain)
        $customDomainTenant = Tenant::where('custom_domain', $host)
            ->where('status', '!=', 'closed')
            ->first();

        if ($customDomainTenant) {
            return $customDomainTenant;
        }

        // 2. Subdomain check
        $subdomain = $this->extractSubdomain($host);
        if ($subdomain) {
            return Tenant::where('slug', $subdomain)
                ->where('status', '!=', 'closed')
                ->first();
        }

        // 3. Fallback: Path parameter /clinic/{slug} or /clinic/{tenantSlug}
        $routeSlug = $request->route('slug') ?? $request->route('tenantSlug');
        if (is_string($routeSlug) && $routeSlug !== '') {
            $cleanSlug = strtolower(trim($routeSlug));

            return Tenant::where('slug', $cleanSlug)
                ->where('status', '!=', 'closed')
                ->first();
        }

        return null;
    }

    /**
     * Determine the authoritative domain routing classification for an incoming request.
     */
    public function determineDomainType(Request $request): string
    {
        $host = strtolower(trim(explode(':', $request->getHost())[0]));
        $path = '/'.ltrim($request->path(), '/');

        // Path-based override for /clinic/{slug}
        if (str_starts_with($path, '/clinic/')) {
            $routeSlug = explode('/', $path)[2] ?? null;
            if ($routeSlug) {
                $tenant = Tenant::where('slug', strtolower($routeSlug))
                    ->where('status', '!=', 'closed')
                    ->first();

                return $tenant ? self::DOMAIN_TYPE_CLINIC : self::DOMAIN_TYPE_CLINIC_NOT_FOUND;
            }

            return self::DOMAIN_TYPE_CLINIC_NOT_FOUND;
        }

        // Path-based override for /app and /login
        if (str_starts_with($path, '/app') || str_starts_with($path, '/login')) {
            return self::DOMAIN_TYPE_APP;
        }

        // Hostname-based checks
        if ($this->isAppDomain($host)) {
            return self::DOMAIN_TYPE_APP;
        }

        $subdomain = $this->extractSubdomain($host);
        if ($subdomain) {
            $tenant = Tenant::where('slug', $subdomain)
                ->where('status', '!=', 'closed')
                ->first();

            return $tenant ? self::DOMAIN_TYPE_CLINIC : self::DOMAIN_TYPE_CLINIC_NOT_FOUND;
        }

        // Check custom domain
        $customDomainTenant = Tenant::where('custom_domain', $host)
            ->where('status', '!=', 'closed')
            ->first();

        if ($customDomainTenant) {
            return self::DOMAIN_TYPE_CLINIC;
        }

        return self::DOMAIN_TYPE_CORPORATE;
    }

    /**
     * Build the canonical public URL for an individual clinic's website.
     */
    public function buildClinicUrl(Tenant $tenant, string $path = '/'): string
    {
        $cleanPath = '/'.ltrim($path, '/');
        $baseDomain = $this->getBaseDomain();
        $isLocal = app()->environment('local', 'testing');

        if ($tenant->custom_domain) {
            return "https://{$tenant->custom_domain}{$cleanPath}";
        }

        if ($isLocal) {
            return "/clinic/{$tenant->slug}{$cleanPath}";
        }

        return "https://{$tenant->slug}.{$baseDomain}{$cleanPath}";
    }

    /**
     * Build the canonical URL for the Central Clinical OS.
     */
    public function buildAppUrl(string $path = '/app'): string
    {
        $cleanPath = '/'.ltrim($path, '/');
        $baseDomain = $this->getBaseDomain();

        if (app()->environment('local', 'testing')) {
            return $cleanPath;
        }

        $configuredAppUrl = rtrim((string) config('app.url', ''), '/');
        $configuredHost = strtolower((string) parse_url($configuredAppUrl, PHP_URL_HOST));

        if ($configuredAppUrl !== '' && $configuredHost !== '' && $this->isAppDomain($configuredHost)) {
            return $configuredAppUrl.$cleanPath;
        }

        return "https://app.{$baseDomain}{$cleanPath}";
    }

    /**
     * Build the canonical URL for the Dentra Corporate Website.
     */
    public function buildCorporateUrl(string $path = '/'): string
    {
        $cleanPath = '/'.ltrim($path, '/');
        $baseDomain = $this->getBaseDomain();
        $isLocal = app()->environment('local', 'testing');

        if ($isLocal) {
            return $cleanPath;
        }

        return "https://{$baseDomain}{$cleanPath}";
    }
}
