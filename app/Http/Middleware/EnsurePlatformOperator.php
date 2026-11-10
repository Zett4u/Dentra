<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use App\Models\SecurityAuditEvent;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsurePlatformOperator
{
    /**
     * Handle an incoming request.
     * Enforce strict platform operator authorization server-side.
     */
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();

        if (! $user) {
            return $request->expectsJson()
                ? response()->json([
                    'error' => 'UNAUTHENTICATED',
                    'message' => 'Authentication is required to access Platform Operations.',
                ], 401)
                : redirect()->guest(route('login'));
        }

        if (! $user->isPlatformOperator()) {
            // Log security audit event for unauthorized platform operations access attempt
            try {
                SecurityAuditEvent::create([
                    'tenant_id' => $user->tenantMemberships()->value('tenant_id') ?? 1,
                    'actor_user_id' => $user->id,
                    'action' => 'platform_operations.unauthorized_access_attempt',
                    'resource_type' => 'platform_operations',
                    'resource_id' => 0,
                    'context' => [
                        'ip' => $request->ip(),
                        'endpoint' => $request->path(),
                        'method' => $request->method(),
                    ],
                    'created_at' => now(),
                ]);
            } catch (\Throwable) {
                // Non-blocking fallback
            }

            return response()->json([
                'error' => 'PLATFORM_OPERATOR_REQUIRED',
                'message' => 'Platform Operator authorization is required. Clinical or practice roles (Doctor, Staff, Billing, Clinic Admin) cannot access satellite platform operations.',
            ], 403);
        }

        return $next($request);
    }
}

