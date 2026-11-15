<?php

namespace App\Http\Controllers\Api\V1;

use App\Context\TenantContext;
use App\Domains\Realtime\Services\SseReconciliationService;
use App\Http\Controllers\Controller;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpFoundation\StreamedResponse;

class SseStreamController extends Controller
{
    public function __construct(
        private readonly SseReconciliationService $reconciliationService
    ) {}

    /**
     * SSE Streaming Endpoint explicitly configured for Laravel Octane.
     * REST + SSE Architecture Contract (ADR-RUNTIME-001 & ADR-RUNTIME-002)
     */
    public function stream(Request $request): StreamedResponse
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

        $tenantContext = TenantContext::current();
        $tenantId = $tenantContext ? $tenantContext->getTenantId() : (int) ($request->hasSession() ? $request->session()->get('active_tenant_id') : 0);

        if (! $tenantId) {
            $primaryMembership = $user->tenantMemberships()->where('status', 'active')->first();
            if (! $primaryMembership) {
                abort(403, 'User does not belong to an active tenant.');
            }
            $tenantId = (int) $primaryMembership->tenant_id;
        }

        // Verify active tenant membership (defense against revoked or suspended access)
        $activeMembership = $user->tenantMemberships()
            ->where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->first();

        if (! $activeMembership) {
            abort(403, 'User does not have an active membership in the requested tenant.');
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
            'Cache-Control' => 'no-cache, no-transform',
            'Connection' => 'keep-alive',
            'X-Accel-Buffering' => 'no',
        ];

        return new StreamedResponse(function () use ($tenantId, $lastEventId, $user, $authorizedBranchIds, $isOrgAdmin, $request) {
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
            $connectionStartTime = time();
            $maxLifetime = 25; // 25 seconds bounded cycle before graceful browser auto-reconnect

            while (! connection_aborted()) {
                if ((time() - $connectionStartTime) >= $maxLifetime) {
                    echo ": cycle_reconnect cursor: {$currentLastEventId}\n\n";
                    flush();
                    break;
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

                if ((time() - $lastHeartbeat) >= $heartbeatInterval) {
                    echo ": heartbeat\n\n";
                    flush();
                    $lastHeartbeat = time();
                }

                usleep(500000); // 500ms tick for stream loop
            }
        }, 200, $headers);
    }
}
