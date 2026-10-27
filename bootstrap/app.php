<?php

use App\Http\Middleware\EnforceOperationalAccess;
use App\Http\Middleware\ResolveBranchContext;
use App\Http\Middleware\ResolveTenantContext;
use App\Http\Middleware\SecurityHeaders;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->append(SecurityHeaders::class);

        $middleware->alias([
            'tenant.context' => ResolveTenantContext::class,
            'branch.context' => ResolveBranchContext::class,
            'operational.access' => EnforceOperationalAccess::class,
            'security.headers' => SecurityHeaders::class,
            'webhook.security' => \App\Http\Middleware\ValidateWebhookSecurity::class,
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->render(function (\App\Domains\Patient\Exceptions\InternalSecurityInvariantViolationException $e, \Illuminate\Http\Request $request) {
            return response()->json([
                'error' => 'INTERNAL_SECURITY_INVARIANT_VIOLATION',
                'message' => 'An internal security invariant was violated.',
            ], 500);
        });
    })->create();
