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
            'active_branch_id' => $activeBranchId,
            'is_org_admin' => $isOrgAdmin,
            'last_event_id' => $lastEventId,
            'has_explicit_cursor' => $hasExplicitCursor,
        ] = $resolved;

        $initialEvents = [];
        $reconciliationRequired = null;
        $cursor = $lastEventId;
        $maxTenantEventId = (int) (SseEvent::where('tenant_id', $tenantId)->max('id') ?? 0);

        if ($cursor > 0 && $maxTenantEventId > 0 && $cursor > $maxTenantEventId) {
            $reconciliationRequired = [
                'action' => 'reconciliation_required',
                'last_event_id' => $cursor,
                'message' => 'SSE cursor exceeds tenant event stream head. Refetch authoritative state via REST.',
            ];
            $cursor = $maxTenantEventId;
        } elseif ($cursor > 0 || $hasExplicitCursor) {
            $reconciliation = $this->reconciliationService->reconcile(
                $tenantId,
                $cursor,
                (int) $user->id,
                $authorizedBranchIds,
                $isOrgAdmin,
                allowZeroCursor: $hasExplicitCursor,
                activeBranchId: $activeBranchId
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
            $cursor = $maxTenantEventId;
        }

        return response()->json([
            'authorized' => true,
            'stream_type' => 'runtime',
            'tenant_id' => $tenantId,
            'user_id' => (int) $user->id,
            'is_org_admin' => $isOrgAdmin,
            'authorized_branch_ids' => $authorizedBranchIds,
            'active_branch_id' => $activeBranchId,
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
            'active_branch_id' => $activeBranchId,
            'is_org_admin' => $isOrgAdmin,
            'last_event_id' => $lastEventId,
            'has_explicit_cursor' => $hasExplicitCursor,
        ] = $resolved;

        // Concurrent stream budget per user (prevents worker exhaustion)
        $slotKey = "sse_v1_user_streams:{$user->id}";
        $maxLifetime = 25;
        $isProbe = $request->header('X-SSE-Probe') === '1';
        $slotAcquired = false;
        if (! app()->environment('testing')) {
            $currentSlots = (int) Cache::get($slotKey, 0);
            if ($currentSlots >= self::MAX_STREAMS_PER_USER) {
                return response()->json([
                    'error' => 'STREAM_CAPACITY',
                    'message' => 'Concurrent live stream limit reached for this user.',
                ], 503)->header('Retry-After', '5')->header('Cache-Control', 'no-store, private');
            }
            if (! $isProbe) {
                Cache::put($slotKey, $currentSlots + 1, now()->addSeconds($maxLifetime + 15));
                $slotAcquired = true;
            }
        }

        if ($isProbe) {
            return response('', 204)->header('Cache-Control', 'no-store, private');
        }

        $headers = [
            'Content-Type' => 'text/event-stream',
            'Cache-Control' => 'no-cache, no-store, private, no-transform',
            'Connection' => 'keep-alive',
            'X-Accel-Buffering' => 'no',
        ];

        return new StreamedResponse(function () use ($tenantId, $lastEventId, $hasExplicitCursor, $user, $authorizedBranchIds, $activeBranchId, $isOrgAdmin, $request, $slotKey, $slotAcquired, $maxLifetime) {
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
                $maxId = (int) (\App\Models\SseEvent::where('tenant_id', $tenantId)->max('id') ?? 0);

                if ($currentLastEventId > 0 && $maxId > 0 && $currentLastEventId > $maxId) {
                    echo "event: reconciliation_required\n";
                    echo "data: " . json_encode([
                        'action' => 'reconciliation_required',
                        'last_event_id' => $currentLastEventId,
                        'message' => 'SSE cursor exceeds tenant event stream head. Refetch authoritative state via REST.',
                    ]) . "\n\n";
                    flush();
                    $currentLastEventId = $maxId;
                } elseif ($currentLastEventId > 0 || $hasExplicitCursor) {
                    $reconciliation = $this->reconciliationService->reconcile(
                        $tenantId,
                        $currentLastEventId,
                        (int) $user->id,
                        $authorizedBranchIds,
                        $isOrgAdmin,
                        allowZeroCursor: $hasExplicitCursor,
                        activeBranchId: $activeBranchId
                    );

                    if ($reconciliation['action'] === 'reconciliation_required') {
                        echo "event: reconciliation_required\n";
                        echo "data: " . json_encode($reconciliation) . "\n\n";
                        flush();
                        // Advance cursor to current head so subsequent loop ticks do not re-emit reconciliation_required.
                        $currentLastEventId = max($currentLastEventId, $maxId);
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
                    $currentLastEventId = $maxId;
                }

                // Publish resolved stream head cursor so browser reconnects never miss subsequent events
                echo "event: connected\n";
                echo 'data: '.json_encode(['last_event_id' => $currentLastEventId])."\n\n";
                flush();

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
                        echo "event: cycle_reconnect\n";
                        echo 'data: '.json_encode(['cursor' => $currentLastEventId, 'reason' => 'lifetime'])."\n\n";
                        flush();
                        break;
                    }

                    // SEC-S7-P1-08: Periodic in-loop membership, user, active branch, and tenant re-verification
                    if (($nowTs - $lastReauth) >= self::REAUTH_INTERVAL_SECONDS) {
                        $stillAuthorized = $this->isStreamStillAuthorized((int) $user->id, $tenantId, $activeBranchId, $isOrgAdmin);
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
                        allowZeroCursor: true,
                        activeBranchId: $activeBranchId
                    );

                    if ($reconciliation['action'] === 'reconciliation_required') {
                        echo "event: reconciliation_required\n";
                        echo "data: " . json_encode($reconciliation) . "\n\n";
                        flush();
                        $latestId = (int) (\App\Models\SseEvent::where('tenant_id', $tenantId)->max('id') ?? $currentLastEventId);
                        $currentLastEventId = max($currentLastEventId, $latestId);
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
                    } elseif (! app()->runningUnitTests()) {
                        // Flush an empty SSE comment so PHP detects closed client sockets within 2s instead of holding workers until heartbeat.
                        echo ":\n\n";
                        flush();
                        if (connection_aborted()) {
                            break;
                        }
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

        $rawTenantContext = TenantContext::current();
        $tenantContext = ($rawTenantContext && $rawTenantContext->getUserId() === (int) $user->id) ? $rawTenantContext : null;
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
        if ($userRole === 'patient') {
            abort(403, 'Patient accounts cannot subscribe to staff realtime SSE streams.');
        }

        $isOrgAdmin = in_array($userRole, ['org_owner', 'admin'], true);

        $authorizedBranchIds = $user->branchMemberships()
            ->where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->pluck('branch_id')
            ->map(fn ($id) => (int) $id)
            ->all();

        $branchContext = \App\Context\BranchContext::current();
        $sessionBranchId = $branchContext
            ? (int) $branchContext->getBranchId()
            : ($request->hasSession() ? (int) $request->session()->get('active_branch_id', 0) : 0);

        $requestedBranchRaw = $request->query('branch_id');
        $requestedBranchId = 0;
        if ($requestedBranchRaw !== null && $requestedBranchRaw !== '') {
            if (! ctype_digit((string) $requestedBranchRaw) || (int) $requestedBranchRaw <= 0) {
                abort(422, 'Invalid branch_id parameter for SSE stream.');
            }
            $requestedBranchId = (int) $requestedBranchRaw;
            $branchExistsInTenant = \App\Models\Branch::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('id', $requestedBranchId)
                ->where('status', 'active')
                ->exists();
            if (! $branchExistsInTenant || (! $isOrgAdmin && ! in_array($requestedBranchId, $authorizedBranchIds, true))) {
                abort(403, 'Unauthorized branch requested for SSE stream.');
            }
        }

        $activeBranchId = null;
        if ($sessionBranchId > 0) {
            if (! $isOrgAdmin && ! in_array($sessionBranchId, $authorizedBranchIds, true)) {
                abort(403, 'User no longer holds active access to the active branch.');
            }
            $activeBranchId = $sessionBranchId;
        } elseif ($requestedBranchId > 0) {
            $activeBranchId = $requestedBranchId;
        } elseif (! empty($authorizedBranchIds)) {
            $activeBranchId = $authorizedBranchIds[0];
        }

        $rawHeaderCursor = $request->header('Last-Event-ID');
        $rawQueryCursor = $request->query('last_event_id');
        $rawCursor = ($rawHeaderCursor !== null && trim((string) $rawHeaderCursor) !== '')
            ? trim((string) $rawHeaderCursor)
            : (($rawQueryCursor !== null && trim((string) $rawQueryCursor) !== '') ? trim((string) $rawQueryCursor) : null);

        $lastEventId = 0;
        if ($rawCursor !== null) {
            if (! ctype_digit($rawCursor)) {
                abort(422, 'Invalid SSE cursor.');
            }
            $lastEventId = (int) $rawCursor;
        }

        return [
            'user' => $user,
            'tenant_id' => (int) $tenantId,
            'authorized_branch_ids' => $authorizedBranchIds,
            'active_branch_id' => $activeBranchId,
            'is_org_admin' => $isOrgAdmin,
            'last_event_id' => $lastEventId,
            'has_explicit_cursor' => $rawCursor !== null,
        ];
    }

    private function isStreamStillAuthorized(int $userId, int $tenantId, ?int $activeBranchId = null, bool $isOrgAdmin = false): bool
    {
        $userActive = \App\Models\User::where('id', $userId)->where('status', 'active')->exists();
        if (! $userActive) {
            return false;
        }

        $tenantActive = Tenant::where('id', $tenantId)->where('status', 'active')->exists();
        if (! $tenantActive) {
            return false;
        }

        $membershipActive = \App\Models\TenantMembership::where('user_id', $userId)
            ->where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->whereNull('revoked_at')
            ->exists();

        if (! $membershipActive) {
            return false;
        }

        if ($activeBranchId !== null && ! $isOrgAdmin) {
            return \App\Models\BranchMembership::where('tenant_id', $tenantId)
                ->where('branch_id', $activeBranchId)
                ->where('user_id', $userId)
                ->where('status', 'active')
                ->exists();
        }

        return true;
    }
}
