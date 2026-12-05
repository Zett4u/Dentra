<?php

namespace App\Http\Controllers\Api\V1;

use App\Context\TenantContext;
use App\Domains\Realtime\Services\SseReconciliationService;
use App\Http\Controllers\Controller;
use App\Models\SseEvent;
use App\Models\Tenant;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

class SseStreamController extends Controller
{
    private const MAX_STREAMS_PER_USER = 12;

    private const REAUTH_INTERVAL_SECONDS = 5;

    public function __construct(
        private readonly SseReconciliationService $reconciliationService
    ) {}

    /**
     * Lightweight internal authorization & initial catch-up endpoint for the async SSE gateway.
     * Protected by EnsureSseGatewaySecret middleware and Nginx internal server block.
     */
    public function authorizeInternal(Request $request): JsonResponse
    {
        $resolved = $this->resolveAuthorizedStreamContext($request);
        if ($resolved instanceof Response) {
            return response()->json(['error' => 'UNAUTHORIZED'], $resolved->getStatusCode())
                ->header('Cache-Control', 'no-store, private');
        }

        [
            'user' => $user,
            'tenant_id' => $tenantId,
            'authorized_branch_ids' => $authorizedBranchIds,
            'is_org_admin' => $isOrgAdmin,
            'last_event_id' => $lastEventId,
        ] = $resolved;

        $initialEvents = [];
        $reconciliationRequired = null;
        $cursor = $lastEventId;

        if ($cursor > 0) {
            $reconciliation = $this->reconciliationService->reconcile(
                $tenantId,
                $cursor,
                (int) $user->id,
                $authorizedBranchIds,
                $isOrgAdmin
            );

            if ($reconciliation['action'] === 'reconciliation_required') {
                $reconciliationRequired = $reconciliation;
            } elseif ($reconciliation['action'] === 'replay' && ! empty($reconciliation['events'])) {
                $initialEvents = $reconciliation['events'];
                foreach ($initialEvents as $ev) {
                    if ($ev['id'] > $cursor) {
                        $cursor = (int) $ev['id'];
                    }
                }
            }
        } else {
            $cursor = (int) (SseEvent::where('tenant_id', $tenantId)->max('id') ?? 0);
        }

        return response()->json([
            'authorized' => true,
            'stream_type' => 'runtime',
            'tenant_id' => $tenantId,
            'user_id' => (int) $user->id,
            'is_org_admin' => $isOrgAdmin,
            'authorized_branch_ids' => $authorizedBranchIds,
            'last_event_id' => $cursor,
            'reconciliation_required' => $reconciliationRequired,
            'retry_ms' => 3000,
            'heartbeat_seconds' => 15,
            'initial_events' => $initialEvents,
        ])->header('Cache-Control', 'no-store, private');
    }

    /**
     * SSE Streaming Endpoint explicitly configured for Laravel Octane / fallback runtime.
     * REST + SSE Architecture Contract (ADR-RUNTIME-001 & ADR-RUNTIME-002)
     */
    public function stream(Request $request): Response
    {
        $resolved = $this->resolveAuthorizedStreamContext($request);
        if ($resolved instanceof Response) {
            return $resolved;
        }

        [
            'user' => $user,
            'tenant_id' => $tenantId,
            'authorized_branch_ids' => $authorizedBranchIds,
            'is_org_admin' => $isOrgAdmin,
            'last_event_id' => $lastEventId,
        ] = $resolved;

        // Concurrent stream budget per user (prevents worker exhaustion)
        $slotKey = "sse_v1_user_streams:{$user->id}";
        $maxLifetime = 25;
        $slotAcquired = false;
        if (! app()->environment('testing')) {
            $currentSlots = (int) Cache::get($slotKey, 0);
            if ($currentSlots >= self::MAX_STREAMS_PER_USER) {
                return response()->json([
                    'error' => 'STREAM_CAPACITY',
                    'message' => 'Concurrent live stream limit reached for this user.',
                ], 503)->header('Retry-After', '5')->header('Cache-Control', 'no-store, private');
            }
            Cache::put($slotKey, $currentSlots + 1, now()->addSeconds(15));
            $slotAcquired = true;
        }

        $headers = [
            'Content-Type' => 'text/event-stream',
            'Cache-Control' => 'no-cache, no-store, private, no-transform',
            'Connection' => 'keep-alive',
            'X-Accel-Buffering' => 'no',
        ];

        return new StreamedResponse(function () use ($tenantId, $lastEventId, $user, $authorizedBranchIds, $isOrgAdmin, $request, $slotKey, $slotAcquired, $maxLifetime) {
            try {
                // Disable output buffering for immediate transmission in live server (not in tests where buffer captures output)
                if (! app()->environment('testing') && ob_get_level() > 0) {
                    ob_end_flush();
                }

                // 1. Initial Connection Heartbeat & Event ID acknowledgment
                echo "retry: 3000\n";
                echo ": connected\n\n";
                flush();

                // 2. Reconciliation Phase
                $currentLastEventId = $lastEventId;

                if ($currentLastEventId > 0) {
                    $reconciliation = $this->reconciliationService->reconcile(
                        $tenantId,
                        $currentLastEventId,
                        (int) $user->id,
                        $authorizedBranchIds,
                        $isOrgAdmin
                    );

                    if ($reconciliation['action'] === 'reconciliation_required') {
                        echo "event: reconciliation_required\n";
                        echo "data: " . json_encode($reconciliation) . "\n\n";
                        flush();
                    } elseif ($reconciliation['action'] === 'replay' && ! empty($reconciliation['events'])) {
                        foreach ($reconciliation['events'] as $event) {
                            echo "id: {$event['id']}\n";
                            echo "event: {$event['event_type']}\n";
                            echo "data: " . json_encode($event['payload']) . "\n\n";
                            flush();
                            if ($event['id'] > $currentLastEventId) {
                                $currentLastEventId = (int) $event['id'];
                            }
                        }
                    }
                } else {
                    // If client connects without a cursor, capture current maximum event ID for the tenant
                    // so we stream only new live events, avoiding duplicate flood of past history
                    $maxId = \App\Models\SseEvent::where('tenant_id', $tenantId)->max('id');
                    $currentLastEventId = (int) ($maxId ?? 0);
                }

                // 3. Heartbeat Transmission
                // Unidirectional heartbeat (no client ACK expected)
                echo ": heartbeat\n\n";
                flush();

                // In test or non-daemon single-tick mode, terminate stream gracefully
                if ($request->header('X-SSE-Test-Mode') === 'true' || app()->environment('testing')) {
                    return;
                }

                // In Octane daemon runtime, stream stays open streaming heartbeats and stream updates
                $heartbeatInterval = 15;
                $lastHeartbeat = time();
                $lastReauth = time();
                $connectionStartTime = time();

                while (! connection_aborted()) {
                    $nowTs = time();
                    if (($nowTs - $connectionStartTime) >= $maxLifetime) {
                        echo ": cycle_reconnect cursor: {$currentLastEventId}\n\n";
                        flush();
                        break;
                    }

                    // SEC-S7-P1-08: Periodic in-loop membership, user, and tenant re-verification
                    if (($nowTs - $lastReauth) >= self::REAUTH_INTERVAL_SECONDS) {
                        $stillAuthorized = $this->isStreamStillAuthorized((int) $user->id, $tenantId);
                        if (! $stillAuthorized) {
                            echo "event: auth_revoked\n";
                            echo "data: " . json_encode(['reason' => 'membership_or_account_revoked']) . "\n\n";
                            flush();
                            break;
                        }
                        $lastReauth = $nowTs;
                    }

                    // Poll for new live events after current cursor
                    $reconciliation = $this->reconciliationService->reconcile(
                        $tenantId,
                        $currentLastEventId,
                        (int) $user->id,
                        $authorizedBranchIds,
                        $isOrgAdmin,
                        allowZeroCursor: true
                    );

                    if ($reconciliation['action'] === 'reconciliation_required') {
                        echo "event: reconciliation_required\n";
                        echo "data: " . json_encode($reconciliation) . "\n\n";
                        flush();
                    } elseif ($reconciliation['action'] === 'replay' && ! empty($reconciliation['events'])) {
                        foreach ($reconciliation['events'] as $event) {
                            echo "id: {$event['id']}\n";
                            echo "event: {$event['event_type']}\n";
                            echo "data: " . json_encode($event['payload']) . "\n\n";
                            flush();
                            if ($event['id'] > $currentLastEventId) {
                                $currentLastEventId = (int) $event['id'];
                            }
                        }
                    }

                    if (($nowTs - $lastHeartbeat) >= $heartbeatInterval) {
                        echo ": heartbeat\n\n";
                        flush();
                        $lastHeartbeat = $nowTs;
                    }

                    usleep(2000000); // 2s cadence when PHP fallback runs without the async SSE gateway
                }
            } finally {
                if ($slotAcquired) {
                    $remaining = max(0, (int) Cache::get($slotKey, 1) - 1);
                    if ($remaining === 0) {
                        Cache::forget($slotKey);
                    } else {
                        Cache::put($slotKey, $remaining, now()->addSeconds($maxLifetime + 10));
                    }
                }
            }
        }, 200, $headers);
    }

    /**
     * Resolve authenticated user, tenant, branch permissions, and Last-Event-ID without opening a blocking loop.
     *
     * @return array<string, mixed>|Response
     */
    private function resolveAuthorizedStreamContext(Request $request): array|Response
    {
        if ($request->has('token') || $request->has('bearer')) {
            Log::warning('Rejected SSE connection attempt containing credential in query string', [
                'ip' => $request->ip(),
                'user_agent' => $request->userAgent(),
            ]);
            abort(401, 'Credentials in URL parameters are strictly prohibited. Use secure session cookies or standard Authorization header.');
        }

        $user = $request->user() ?? $request->user('web') ?? $request->user('sanctum');
        if (! $user) {
            abort(401, 'Unauthenticated SSE connection attempt.');
        }

        if (($user->status ?? 'active') !== 'active') {
            abort(403, 'User account is not active.');
        }

        if ((bool) ($user->is_platform_operator ?? false) && $user->role === 'system') {
            abort(403, 'Platform operators cannot subscribe to tenant clinical SSE streams.');
        }

        $tenantContext = TenantContext::current();
        $tenantId = $tenantContext ? $tenantContext->getTenantId() : (int) ($request->hasSession() ? $request->session()->get('active_tenant_id') : 0);

        if (! $tenantId) {
            $primaryMembership = $user->tenantMemberships()
                ->where('status', 'active')
                ->whereNull('revoked_at')
                ->first();
            if (! $primaryMembership) {
                abort(403, 'User does not belong to an active tenant.');
            }
            $tenantId = (int) $primaryMembership->tenant_id;
        }

        $tenant = Tenant::where('id', $tenantId)->where('status', 'active')->first();
        if (! $tenant) {
            abort(403, 'Tenant organization is not active.');
        }

        $activeMembership = $user->tenantMemberships()
            ->where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->whereNull('revoked_at')
            ->first();

        if (! $activeMembership) {
            abort(403, 'User does not have an active membership in the requested tenant.');
        }

        $userRole = $tenantContext ? $tenantContext->getRole() : $activeMembership->role;
        $isOrgAdmin = in_array($userRole, ['org_owner', 'admin'], true);

        $authorizedBranchIds = $user->branchMemberships()
            ->where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->pluck('branch_id')
            ->map(fn ($id) => (int) $id)
            ->all();

        $lastEventId = (int) ($request->header('Last-Event-ID') ?: $request->query('last_event_id', 0));

        return [
            'user' => $user,
            'tenant_id' => (int) $tenantId,
            'authorized_branch_ids' => $authorizedBranchIds,
            'is_org_admin' => $isOrgAdmin,
            'last_event_id' => $lastEventId,
        ];
    }

    private function isStreamStillAuthorized(int $userId, int $tenantId): bool
    {
        $userActive = \App\Models\User::where('id', $userId)->where('status', 'active')->exists();
        if (! $userActive) {
            return false;
        }

        $tenantActive = Tenant::where('id', $tenantId)->where('status', 'active')->exists();
        if (! $tenantActive) {
            return false;
        }

        return \App\Models\TenantMembership::where('user_id', $userId)
            ->where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->whereNull('revoked_at')
            ->exists();
    }
}
