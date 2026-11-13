<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use App\Domains\Platform\Services\PlatformAuthorizationService;
use App\Models\SatellitePairingTrust;
use App\Models\SecurityAuditEvent;
use Closure;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Symfony\Component\HttpFoundation\Response;

class EnsurePlatformOperator
{
    public function __construct(
        private readonly PlatformAuthorizationService $platformAuthService
    ) {}

    /**
     * Handle an incoming request.
     * Enforce strict platform operator authorization server-side with real-time revocation.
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

        // 1. Check for active platform operator authorization in session
        if ($request->hasSession() && $request->session()->has('platform_operator_auth')) {
            $auth = $request->session()->get('platform_operator_auth');
            $sub = (string) ($auth['sub'] ?? '');
            $verifiedAt = (int) ($auth['verified_at'] ?? 0);
            $now = now()->timestamp;

            // Re-verify backchannel if TTL expired (60s) or on sensitive mutating POST actions
            $needsReverification = ($now - $verifiedAt > PlatformAuthorizationService::VERIFICATION_TTL_SECONDS)
                || $request->isMethod('post');

            if ($needsReverification && ! empty($sub)) {
                $statusResult = $this->platformAuthService->verifyBackchannelStatus(
                    sub: $sub,
                    deploymentUuid: $auth['deployment_uuid'] ?? null
                );

                if (! $statusResult->isAuthorized()) {
                    $this->platformAuthService->revokeOperatorSession(
                        request: $request,
                        reason: $statusResult->getDenialReason() ?? 'Operator authorization revoked or expired at Central.',
                        code: $statusResult->getDenialCode() ?? 'ERR_ACCESS_REVOKED'
                    );

                    return $this->denyAccess(
                        $request,
                        status: 403,
                        code: $statusResult->getDenialCode() ?? 'PLATFORM_OPERATOR_REVOKED',
                        message: $statusResult->getDenialReason() ?? 'Platform Operator authorization has been revoked by Central.'
                    );
                }

                // Update verification freshness
                $auth['verified_at'] = $now;
                $request->session()->put('platform_operator_auth', $auth);
            }

            return $next($request);
        }

        // 1b. Session recovery: a Central-linked user whose local session lacks operator state
        // (e.g. signed in before pairing was repaired) is re-verified against Central's
        // authoritative back-channel. Fails closed unless Central grants dentra.platform.manage.
        if ($request->hasSession() && ! $request->isMethod('post') && (bool) ($user->is_platform_operator ?? false)) {
            $identity = $user->externalIdentities()->where('issuer', 'xoftware_x')->first();
            if ($identity && ! empty($identity->subject)) {
                $recovered = $this->platformAuthService->verifyBackchannelStatus((string) $identity->subject);
                if ($recovered->isAuthorized()) {
                    $this->platformAuthService->establishOperatorSession($request, $user, $recovered, (string) $identity->subject);
                    try {
                        SecurityAuditEvent::create([
                            'tenant_id' => 1,
                            'actor_type' => 'user',
                            'actor_id' => $user->id,
                            'action' => 'platform_operator.session_recovered',
                            'resource_type' => 'platform_operations',
                            'resource_id' => (string) $user->id,
                            'ip_address' => $request->ip(),
                            'occurred_at' => now(),
                            'context' => ['endpoint' => $request->path()],
                        ]);
                    } catch (\Throwable) {
                    }

                    return $next($request);
                }

                if (str_starts_with((string) $recovered->getDenialCode(), 'ERR_CENTRAL')) {
                    return $this->denyAccess(
                        $request,
                        status: 403,
                        code: $recovered->getDenialCode(),
                        message: (string) $recovered->getDenialReason()
                    );
                }
            }
        }

        // 2. Bootstrap / unlinked break-glass fallback strictly for dedicated local `system` operators
        // before Central OIDC pairing is active. Clinical/practice roles, tenant-scoped accounts,
        // Central-linked identities, and any local flag after Central OIDC pairing must fail closed.
        $isLinkedToCentral = $user->externalIdentities()->where('issuer', 'xoftware_x')->exists();
        $hasTenantMembership = $user->tenantMemberships()->exists();
        $trust = SatellitePairingTrust::current();
        $centralSsoPaired = (bool) config('services.xoftware_x.enabled', false)
            && ! empty(config('services.xoftware_x.issuer'))
            && $trust !== null
            && in_array($trust->pairing_status, ['paired', 'connected'], true)
            && (! empty($trust->central_issuer) || $trust->isPaired());

        if (
            (bool) ($user->is_platform_operator ?? false)
            && $user->role === 'system'
            && ! $isLinkedToCentral
            && ! $hasTenantMembership
            && ! $centralSsoPaired
        ) {
            return $next($request);
        }

        // 3. Unauthorized access attempt (Clinical role or unverified operator)
        try {
            SecurityAuditEvent::create([
                'tenant_id' => $user->tenantMemberships()->value('tenant_id') ?? 1,
                'actor_type' => 'user',
                'actor_id' => $user->id,
                'action' => 'platform_operations.unauthorized_access_attempt',
                'resource_type' => 'platform_operations',
                'resource_id' => '0',
                'ip_address' => $request->ip(),
                'occurred_at' => now(),
                'context' => [
                    'ip' => $request->ip(),
                    'endpoint' => $request->path(),
                    'method' => $request->method(),
                    'is_linked_to_central' => $isLinkedToCentral,
                    'is_platform_operator_db' => (bool) ($user->is_platform_operator ?? false),
                ],
            ]);
        } catch (\Throwable) {
            // Non-blocking fallback
        }

        return $this->denyAccess(
            $request,
            status: 403,
            code: 'PLATFORM_OPERATOR_REQUIRED',
            message: 'Platform Operator authorization is required. Clinical or practice roles (Doctor, Staff, Billing, Clinic Admin) cannot access satellite platform operations.'
        );
    }

    private function denyAccess(Request $request, int $status, string $code, string $message): Response
    {
        if ($request->expectsJson() && ! $request->header('X-Inertia')) {
            return response()->json([
                'error' => $code,
                'message' => $message,
            ], $status);
        }

        return Inertia::render('Errors/RestrictedAccess', [
            'status' => $status,
            'title' => 'Platform Operator Access Denied',
            'message' => $message,
            'reasonCode' => $code,
            'isPlanUpgradeRequired' => false,
            'isPlatformDenial' => true,
            'requestedPath' => $request->path(),
            'correlationId' => 'diag_'.bin2hex(random_bytes(6)),
            'centralIssuer' => config('services.xoftware_x.issuer', 'https://staging.xoftwarex.com'),
        ])->toResponse($request)->setStatusCode($status);
    }
}
