<?php

namespace App\Http\Middleware;

use App\Context\TenantContext;
use App\Models\Tenant;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class ResolveTenantContext
{
    /**
     * Resolve and enforce TenantContext strictly from authenticated session or verified domain mapping.
     * NEVER from query string, request body, or client-provided tenant headers.
     */
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user() ?? $request->user('sanctum');
        $tenant = null;

        // 1. If authenticated, attempt resolution from user's primary/session active tenant
        if ($user) {
            if (($user->status ?? 'active') !== 'active') {
                return response()->json([
                    'error' => 'USER_ACCOUNT_INACTIVE',
                    'message' => 'User account is suspended or inactive.',
                ], 403);
            }

            $sessionTenantId = $request->hasSession() ? $request->session()->get('active_tenant_id') : null;

            if ($sessionTenantId !== null) {
                $normalizedSessionTenantId = is_numeric($sessionTenantId) ? (int) $sessionTenantId : 0;
                $membership = $normalizedSessionTenantId > 0
                    ? $user->getActiveTenantMembership($normalizedSessionTenantId)
                    : null;
                $tenant = $membership ? Tenant::find($normalizedSessionTenantId) : null;

                if (! $membership || ! $tenant) {
                    return response()->json([
                        'error' => 'TENANT_MEMBERSHIP_REQUIRED',
                        'message' => 'User does not hold an active membership in this clinic.',
                    ], 403);
                }
            }

            // Fallback to user's first active tenant membership only when no explicit session tenant was requested
            if (! $tenant) {
                $firstMembership = $user->getRequestActiveTenantMemberships()->first();
                if ($firstMembership) {
                    $tenant = $firstMembership->tenant ?? Tenant::find($firstMembership->tenant_id);
                    $membership = $firstMembership;
                    if ($tenant && $request->hasSession()) {
                        $request->session()->put('active_tenant_id', $tenant->id);
                    }
                }
            }
        }

        // 2. Domain / Subdomain resolution fallback (strictly for unauthenticated public/domain-routed requests)
        if (! $tenant && ! $user) {
            $host = $request->getHost();

            // Custom domain lookup
            $tenant = Tenant::where('custom_domain', $host)->where('status', '!=', 'closed')->first();

            // Subdomain lookup (e.g. slug.clinic.xoftware.com)
            if (! $tenant && str_contains($host, '.')) {
                $subdomain = explode('.', $host)[0];
                $tenant = Tenant::where('slug', $subdomain)->where('status', '!=', 'closed')->first();
            }
        }

        if (! $tenant && $user) {
            return response()->json([
                'error' => 'TENANT_MEMBERSHIP_REQUIRED',
                'message' => 'User does not hold an active membership in any clinic.',
            ], 403);
        }

        if ($tenant) {
            if ($tenant->isClosed()) {
                return response()->json([
                    'error' => 'TENANT_CLOSED',
                    'message' => 'This clinic organization has been closed.',
                ], 403);
            }

            if ($user) {
                if (! isset($membership) || (int) $membership->tenant_id !== (int) $tenant->id) {
                    $membership = $user->getActiveTenantMembership((int) $tenant->id);
                }
                if (! $membership) {
                    return response()->json([
                        'error' => 'TENANT_MEMBERSHIP_REQUIRED',
                        'message' => 'User does not hold an active membership in this clinic.',
                    ], 403);
                }

                TenantContext::set(TenantContext::fromMembership($tenant, $user, $membership));
            } else {
                // Anonymous context for public domain routes
                TenantContext::set(new TenantContext(
                    tenantId: (int) $tenant->id,
                    tenantSlug: $tenant->slug,
                    tenantName: $tenant->name,
                    status: $tenant->status,
                    userId: 0,
                    role: 'guest',
                    timezone: $tenant->timezone,
                    currency: $tenant->currency,
                    tenant: $tenant,
                ));
            }
        }

        try {
            return $next($request);
        } finally {
            // Context cleared in terminate()
        }
    }

    public function terminate(Request $request, Response $response): void
    {
        TenantContext::clear();
    }
}
