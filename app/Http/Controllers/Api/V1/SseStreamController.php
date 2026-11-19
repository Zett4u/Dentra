<?php

namespace App\Http\Controllers\Api\V1;

use App\Context\TenantContext;
use App\Domains\Realtime\Services\SseReconciliationService;
use App\Http\Controllers\Controller;
use App\Models\Tenant;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

class SseStreamController extends Controller
{
    private const MAX_STREAMS_PER_USER = 4;

    private const REAUTH_INTERVAL_SECONDS = 5;

    public function __construct(
        private readonly SseReconciliationService $reconciliationService
    ) {}

    /**
     * SSE Streaming Endpoint explicitly configured for Laravel Octane.
     * REST + SSE Architecture Contract (ADR-RUNTIME-001 & ADR-RUNTIME-002)
     */
    public function stream(Request $request): Response
    {
        // Security Gate 2: Prohibit secrets/tokens in URL query parameters
        if ($request->has('token') || $request->has('bearer')) {
            Log::warning('Rejected SSE connection attempt containing credential in query string', [
                'ip' => $request->ip(),
                'user_agent' => $request->userAgent(),
            ]);
            abort(401, 'Credentials in URL parameters are strictly prohibited. Use secure session cookies or standard Authorization header.');
        }

        // Authenticate via secure web session cookie or standard Authorization header (Sanctum)
        $user = $request->user() ?? $request->user('web') ?? $request->user('sanctum');

        if (! $user) {
            abort(401, 'Unauthenticated SSE connection attempt.');
        }

        // SEC-S7-P1-08: Verify active user account and deny platform-only system operators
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

        // Verify tenant exists and is active (defense against suspended/closed clinics)
        $tenant = Tenant::where('id', $tenantId)->where('status', 'active')->first();
        if (! $tenant) {
            abort(403, 'Tenant organization is not active.');
        }

        // Verify active tenant membership (defense against revoked, on_leave, or suspended access)
        $activeMembership = $user->tenantMemberships()
            ->where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->whereNull('revoked_at')
            ->first();

        if (! $activeMembership) {
            abort(403, 'User does not have an active membership in the requested tenant.');
        }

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
            Cache::put($slotKey, $currentSlots + 1, now()->addSeconds($maxLifetime + 10));
            $slotAcquired = true;
        }

        // Determine user branch authorization and admin bypass
        $userRole = $tenantContext ? $tenantContext->getRole() : $activeMembership->role;
        $isOrgAdmin = in_array($userRole, ['org_owner', 'admin'], true);

        $authorizedBranchIds = $user->branchMemberships()
            ->where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->pluck('branch_id')
            ->map(fn ($id) => (int) $id)
            ->all();

        // Retrieve Last-Event-ID for reconciliation
        $lastEventId = (int) ($request->header('Last-Event-ID') ?: $request->query('last_event_id', 0));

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
                echo "retry: 1500\n";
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

                    usleep(500000); // 500ms tick for stream loop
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
