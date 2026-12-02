<?php

namespace App\Http\Middleware;

use App\Context\TenantContext;
use App\Domains\Tenant\Services\TenantDomainRoutingService;
use Closure;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Symfony\Component\HttpFoundation\Response;

class ResolveTenantDomain
{
    public function __construct(
        private readonly TenantDomainRoutingService $domainService
    ) {}

    /**
     * Resolve the authoritative tenant domain routing context.
     * Enforces strict hostname boundaries and prevents cross-tenant spoofing.
     */
    public function handle(Request $request, Closure $next): Response
    {
        $domainType = $this->domainService->determineDomainType($request);
        $request->attributes->set('dentra_domain_type', $domainType);

        // 1. Unknown Subdomain or Closed Clinic Organization
        if ($domainType === TenantDomainRoutingService::DOMAIN_TYPE_CLINIC_NOT_FOUND) {
            $requestedSubdomain = $this->domainService->extractSubdomain($request->getHost())
                ?? (string) ($request->route('slug') ?? $request->route('tenantSlug') ?? 'requested');

            if ($request->wantsJson()) {
                return response()->json([
                    'error' => 'CLINIC_NOT_FOUND',
                    'message' => "The clinic '{$requestedSubdomain}' was not found or is no longer active.",
                ], 404);
            }

            return Inertia::render('Errors/ClinicNotFound', [
                'errorTitle' => 'Clinic Organization Unavailable',
                'requestedSlug' => $requestedSubdomain,
                'corporateHomeUrl' => $this->domainService->buildCorporateUrl(),
                'appLoginUrl' => $this->domainService->buildAppUrl('/login'),
            ])->toResponse($request)->setStatusCode(404);
        }

        // 2. Active Clinic Domain
        if ($domainType === TenantDomainRoutingService::DOMAIN_TYPE_CLINIC) {
            $tenant = $this->domainService->resolveTenantFromRequest($request);

            if ($tenant) {
                $request->attributes->set('domain_tenant', $tenant);

                // If not already in an authenticated TenantContext, establish public tenant context
                if (! TenantContext::current()) {
                    TenantContext::set(new TenantContext(
                        tenantId: (int) $tenant->id,
                        tenantSlug: $tenant->slug,
                        tenantName: $tenant->name,
                        status: $tenant->status,
                        userId: 0,
                        role: 'guest',
                        timezone: $tenant->timezone ?? 'Asia/Manila',
                        currency: $tenant->currency ?? 'PHP',
                        tenant: $tenant,
                    ));
                }
            }
        }

        return $next($request);
    }
}
