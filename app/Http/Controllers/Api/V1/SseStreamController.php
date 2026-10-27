<?php

namespace App\Http\Controllers\Api\V1;

use App\Context\TenantContext;
use App\Domains\Realtime\Services\SseReconciliationService;
use App\Http\Controllers\Controller;
use Illuminate\Http\Request;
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
        $user = $request->user();
        if (! $user) {
            abort(401, 'Unauthenticated SSE connection attempt.');
        }

        $tenantContext = TenantContext::current();
        $tenantId = $tenantContext ? $tenantContext->getTenantId() : (int) $request->session()->get('active_tenant_id');

        if (! $tenantId) {
            $membership = $user->tenantMemberships()->where('status', 'active')->first();
            if (! $membership) {
                abort(403, 'User does not belong to an active tenant.');
            }
            $tenantId = $membership->tenant_id;
        }

        // Determine user branch authorization and admin bypass
        $userRole = $tenantContext ? $tenantContext->getRole() : ($user->role ?? 'staff');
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
            // Disable output buffering for immediate transmission
            if (ob_get_level() > 0) {
                ob_end_flush();
            }

            // 1. Initial Connection Heartbeat & Event ID acknowledgment
            echo ": connected\n\n";
            flush();

            // 2. Reconciliation Phase
            if ($lastEventId > 0) {
                $reconciliation = $this->reconciliationService->reconcile(
                    $tenantId,
                    $lastEventId,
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
                    }
                }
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

            while (! connection_aborted()) {
                if ((time() - $lastHeartbeat) >= $heartbeatInterval) {
                    echo ": heartbeat\n\n";
                    flush();
                    $lastHeartbeat = time();
                }

                usleep(500000); // 500ms tick for Octane stream loop
            }
        }, 200, $headers);
    }
}
