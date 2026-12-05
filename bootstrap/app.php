<?php

use App\Domains\Patient\Exceptions\InternalSecurityInvariantViolationException;
use App\Http\Middleware\EnforceOperationalAccess;
use App\Http\Middleware\HandleInertiaRequests;
use App\Http\Middleware\ResolveBranchContext;
use App\Http\Middleware\ResolveTenantContext;
use App\Http\Middleware\SecurityHeaders;
use App\Http\Middleware\ValidateWebhookSecurity;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        // SEC-S7-P1-01: never trust forwarded headers from arbitrary peers by default.
        // Set TRUSTED_PROXIES to explicit IPs/CIDRs (comma-separated) when behind a reverse proxy.
        $trustedProxiesRaw = trim((string) env('TRUSTED_PROXIES', ''));
        if ($trustedProxiesRaw === '*' || $trustedProxiesRaw === '**') {
            $middleware->trustProxies(at: $trustedProxiesRaw);
        } elseif ($trustedProxiesRaw !== '') {
            $middleware->trustProxies(at: array_values(array_filter(array_map('trim', explode(',', $trustedProxiesRaw)))));
        }
        $middleware->append(SecurityHeaders::class);
        $middleware->redirectGuestsTo('/login');

        $middleware->replace(
            \Illuminate\Foundation\Http\Middleware\ValidateCsrfToken::class,
            \App\Http\Middleware\ValidateCsrfToken::class
        );

        $middleware->web(append: [
            \App\Http\Middleware\ResolveTenantDomain::class,
            HandleInertiaRequests::class,
        ]);
        $middleware->authenticateSessions();

        $middleware->alias([
            'tenant.domain' => \App\Http\Middleware\ResolveTenantDomain::class,
            'tenant.context' => ResolveTenantContext::class,
            'branch.context' => ResolveBranchContext::class,
            'operational.access' => EnforceOperationalAccess::class,
            'security.headers' => SecurityHeaders::class,
            'webhook.security' => ValidateWebhookSecurity::class,
            'inertia' => HandleInertiaRequests::class,
            'platform.operator' => \App\Http\Middleware\EnsurePlatformOperator::class,
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->render(function (InternalSecurityInvariantViolationException $e, Request $request) {
            return response()->json([
                'error' => 'INTERNAL_SECURITY_INVARIANT_VIOLATION',
                'message' => 'An internal security invariant was violated.',
            ], 500);
        });

        $exceptions->render(function (\Symfony\Component\HttpKernel\Exception\HttpExceptionInterface $e, Request $request) {
            if (
                $e->getStatusCode() === 403
                && $request->isMethod('GET')
                && $request->is('app', 'app/*')
                && (! $request->expectsJson() || $request->header('X-Inertia'))
            ) {
                $user = $request->user();
                $tenantContext = \App\Context\TenantContext::current();
                if ($user !== null && $tenantContext !== null && $tenantContext->getUserId() > 0 && $tenantContext->getRole() !== 'guest') {
                    $rawMessage = $e->getMessage() ?: 'Insufficient capability to access this module.';
                    $isPlanUpgrade = str_starts_with($rawMessage, 'PLAN_UPGRADE_REQUIRED');
                    $reasonCode = $isPlanUpgrade
                        ? 'PLAN_UPGRADE_REQUIRED'
                        : (str_contains($rawMessage, ':') ? trim(explode(':', $rawMessage, 2)[0]) : 'INSUFFICIENT_CAPABILITY');

                    $effectiveAccess = app(\App\Domains\Subscription\Contracts\EntitlementResolver::class)
                        ->resolveForTenant($tenantContext->getTenantId());

                    return \Inertia\Inertia::render('Errors/RestrictedAccess', [
                        'status' => 403,
                        'title' => $isPlanUpgrade ? 'Clinic Pro Plan Required' : 'Restricted Module Access',
                        'message' => $rawMessage,
                        'reasonCode' => $reasonCode,
                        'isPlanUpgradeRequired' => $isPlanUpgrade,
                        'planCode' => $effectiveAccess->getPlanCode(),
                        'subscriptionState' => $effectiveAccess->getSubscriptionState()->value,
                        'requestedPath' => '/'.$request->path(),
                    ])->toResponse($request)->setStatusCode(403);
                }
            }

            return null;
        });
    })->create();
