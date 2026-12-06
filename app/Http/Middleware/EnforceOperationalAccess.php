<?php

namespace App\Http\Middleware;

use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnforceOperationalAccess
{
    /**
     * Routes permitted to perform writes even during expired read-only mode.
     */
    protected array $except = [
        'api/exports',
        'api/exports/*',
        'app/foundation/exports',
        'app/foundation/exports/*',
        'app/context/switch-branch',
        'app/context/switch-tenant',
        'api/subscription/renew',
        'subscription/renew',
        'app/notifications/read-all',
        'app/notifications/*/read',
        'app/notifications/*/archive',
        'app/notifications/preferences',
        'logout',
    ];

    public function __construct(
        private readonly EntitlementResolver $entitlementResolver
    ) {}

    /**
     * Enforce write blocking when subscription is expired per Gate 0 Part 8.2 and Part 20.2.
     */
    public function handle(Request $request, Closure $next): Response
    {
        // Safe read-only HTTP methods are always allowed
        if (in_array($request->method(), ['GET', 'HEAD', 'OPTIONS'], true)) {
            return $next($request);
        }

        // Whitelisted endpoints (e.g. data export, renewal)
        foreach ($this->except as $pattern) {
            if ($request->is($pattern)) {
                return $next($request);
            }
        }

        $tenantContext = TenantContext::current();
        if (! $tenantContext) {
            return $next($request);
        }

        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantContext->getTenantId());
        $subState = $effectiveAccess->getSubscriptionState();

        if (! $subState->allowsOperationalWrites()) {
            return response()->json([
                'error' => 'SUBSCRIPTION_EXPIRED_READ_ONLY',
                'message' => 'The clinic subscription has expired. Operational writes are blocked in Read-Only Mode. Record viewing and data export remain available.',
                'subscription_state' => $subState->value,
                'can_export' => $effectiveAccess->canExport(),
            ], 403);
        }

        return $next($request);
    }
}
