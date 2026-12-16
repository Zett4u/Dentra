<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Http\Controllers\Controller;
use App\Models\BranchMembership;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

/**
 * Authenticated, tenant/branch-scoped Server-Sent Events stream for calendar change notifications.
 *
 * Design (see docs/architecture/ADR-CALENDAR-SSE-TRANSPORT.md):
 *  - One-way Laravel -> Browser. Writes remain ordinary authenticated HTTP requests.
 *  - Source of truth is the transactional `calendar_change_events` outbox (PHI-free rows).
 *  - A stream is BOUNDED (config calendar_sse.max_lifetime_seconds); the browser reconnects with
 *    Last-Event-ID, so no PHP worker is ever held indefinitely.
 *  - Tenant/branch scope is derived server-side only; client scope parameters are ignored.
 *  - Authorization and session validity are re-evaluated during the stream lifecycle.
 */
class CalendarStreamController extends Controller
{
    public function __construct(private readonly CapabilityResolver $capabilityResolver) {}

    /**
     * Lightweight internal authorization & initial catch-up endpoint for the async SSE gateway.
     * Protected by EnsureSseGatewaySecret middleware and Nginx internal server block.
     */
    public function authorizeInternal(Request $request): JsonResponse
    {
        $denied = $this->authorizeScope($request);
        if ($denied) {
            return $denied;
        }

        $tenantId = (int) TenantContext::current()->getTenantId();
        $branchId = (int) BranchContext::current()->getBranchId();
        $userId = (int) $request->user()->id;
        $cfg = config('calendar_sse');

        $headerCursor = $request->headers->get('Last-Event-ID');
        $rawCursor = $headerCursor !== null && $headerCursor !== '' ? $headerCursor : $request->query('cursor');
        $cursor = is_numeric($rawCursor) && (int) $rawCursor >= 0 ? (int) $rawCursor : null;

        $state = $this->prepareInitialStreamState($tenantId, $branchId, $cursor, $cfg);

        return response()->json([
            'authorized' => true,
            'stream_type' => 'calendar',
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
            'user_id' => $userId,
            'cursor' => $state['cursor'],
            'resync' => $state['resync'],
            'retry_ms' => (int) ($cfg['retry_ms'] ?? 1500),
            'heartbeat_seconds' => (int) ($cfg['heartbeat_seconds'] ?? 15),
            'initial_events' => $state['initial_events'],
        ])->header('Cache-Control', 'no-store, private');
    }

    /**
     * Lightweight revalidation probe used by the client before it resubscribes after an error.
     */
    public function status(Request $request): JsonResponse
    {
        $denied = $this->authorizeScope($request);
        if ($denied) {
            return $denied;
        }

        return response()->json(['ok' => true, 'cursor' => $this->currentCursor(
            (int) TenantContext::current()->getTenantId(),
            (int) BranchContext::current()->getBranchId()
        )])->header('Cache-Control', 'no-store, private');
    }

    public function stream(Request $request): Response
    {
        $denied = $this->authorizeScope($request);
        if ($denied) {
            return $denied;
        }

        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();
        $user = $request->user();
        $tenantId = (int) $tenantContext->getTenantId();
        $branchId = (int) $branchContext->getBranchId();
        $userId = (int) $user->id;

        $cfg = config('calendar_sse');
        $lifetime = (int) $cfg['max_lifetime_seconds'];

        // Worker-protection budget. Over budget => 503 so the client degrades to bounded polling.
        $slots = $this->acquireSlots($userId, $lifetime + 5, (int) $cfg['max_concurrent_streams'], (int) $cfg['max_streams_per_user']);
        if ($slots === null) {
            return response()->json(['error' => 'STREAM_CAPACITY', 'message' => 'Live stream capacity reached.'], 503)
                ->header('Retry-After', '5')
                ->header('Cache-Control', 'no-store, private');
        }

        if ($request->header('X-SSE-Probe') === '1') {
            $this->releaseSlots($slots);

            return response('', 204)->header('Cache-Control', 'no-store, private');
        }

        $sessionId = $request->hasSession() ? $request->session()->getId() : null;
        $startRole = (string) $tenantContext->getRole();
        $branchRole = (string) $branchContext->getRole();
        $isOrgBypass = $branchContext->isOrgAdminBypass();

        $headerCursor = $request->headers->get('Last-Event-ID');
        $rawCursor = $headerCursor !== null && $headerCursor !== '' ? $headerCursor : $request->query('cursor');
        $cursor = is_numeric($rawCursor) && (int) $rawCursor >= 0 ? (int) $rawCursor : null;

        $response = response()->stream(function () use (
            $cfg, $lifetime, $tenantId, $branchId, $userId, $sessionId, $startRole, $branchRole, $isOrgBypass, $cursor, $slots
        ) {
            ignore_user_abort(false);
            if (! app()->runningUnitTests()) {
                @set_time_limit($lifetime + 10);
                while (ob_get_level() > 0) {
                    @ob_end_flush();
                }
            }

            try {
                $this->runStream($cfg, $lifetime, $tenantId, $branchId, $userId, $sessionId, $startRole, $branchRole, $isOrgBypass, $cursor);
            } finally {
                $this->releaseSlots($slots);
            }
        }, 200, [
            'Content-Type' => 'text/event-stream; charset=utf-8',
            'Cache-Control' => 'no-store, private',
            'X-Accel-Buffering' => 'no',
            'X-Content-Type-Options' => 'nosniff',
        ]);

        return $response;
    }

    /**
     * @param  array<string, mixed>  $cfg
     */
    private function runStream(
        array $cfg, int $lifetime, int $tenantId, int $branchId, int $userId, ?string $sessionId,
        string $startRole, string $branchRole, bool $isOrgBypass, ?int $cursor
    ): void {
        $pollUs = max(100, (int) $cfg['poll_interval_ms']) * 1000;
        $heartbeat = (int) $cfg['heartbeat_seconds'];
        $reauth = (int) $cfg['reauthorize_seconds'];
        $replayLimit = (int) $cfg['replay_limit'];
        $overlap = (int) $cfg['overlap_seconds'];

        echo 'retry: '.(int) $cfg['retry_ms']."\n\n";

        $state = $this->prepareInitialStreamState($tenantId, $branchId, $cursor, $cfg, collectInitialEvents: false);
        $cursor = $state['cursor'];
        $resync = $state['resync'];

        if ($resync !== null) {
            $this->emit($cursor, 'calendar.resync_required', ['reason' => $resync]);
        }
        $this->emit($cursor, 'calendar.ready', ['cursor' => $cursor, 'resync' => $resync !== null]);

        $deadline = microtime(true) + $lifetime;
        $lastBeat = microtime(true);
        $lastAuth = microtime(true);
        $sent = [];

        while (microtime(true) < $deadline) {
            if (connection_aborted()) {
                return;
            }

            if (microtime(true) - $lastAuth >= $reauth) {
                $lastAuth = microtime(true);
                $verdict = $this->stillAuthorized($tenantId, $branchId, $userId, $sessionId, $startRole, $branchRole, $isOrgBypass);
                if ($verdict === 'revoked') {
                    $this->emit($cursor, 'calendar.unauthorized', ['reason' => 'authorization_changed']);

                    return;
                }
                if ($verdict === 'rotate') {
                    $this->emit($cursor, 'calendar.rotate', ['reason' => 'reauthorize']);

                    return;
                }
            }

            $rows = DB::table('calendar_change_events')
                ->where('tenant_id', $tenantId)->where('branch_id', $branchId)
                ->where(function ($q) use ($cursor, $overlap) {
                    // Overlap window re-reads very recent rows so a lower id that committed after a
                    // higher id is never skipped. In-stream and client-side dedupe prevents repeats.
                    $q->where('id', '>', $cursor)
                        ->orWhere('created_at', '>=', now()->subSeconds($overlap));
                })
                ->orderBy('id')->limit($replayLimit)->get();

            $emitted = false;
            foreach ($rows as $row) {
                $rowId = (int) $row->id;
                if (isset($sent[$rowId])) {
                    continue;
                }
                if ($rowId <= $cursor && $cursor !== 0 && ! $this->isRecent($row->created_at, $overlap)) {
                    continue;
                }
                $sent[$rowId] = true;
                $cursor = max($cursor, $rowId);
                $this->emit($cursor, 'calendar.changed', [
                    'event_id' => (string) $rowId,
                    'change' => $row->change_type,
                    'appointment_id' => $row->appointment_id !== null ? (int) $row->appointment_id : null,
                    'revision' => $row->appointment_revision !== null ? (int) $row->appointment_revision : null,
                    'previous_date' => $row->previous_date ?? null,
                    'change_date' => $row->change_date ?? null,
                    'dentist_user_id' => $row->dentist_user_id !== null ? (int) $row->dentist_user_id : null,
                    'queue_ticket_id' => $row->queue_ticket_id !== null ? (int) $row->queue_ticket_id : null,
                ]);
                $emitted = true;
            }

            if (! $emitted && (microtime(true) - $lastBeat) >= $heartbeat) {
                echo ": heartbeat\n\n";
                $this->flush();
                $lastBeat = microtime(true);
            } elseif (! $emitted && ! app()->runningUnitTests()) {
                // Flush an empty SSE comment so PHP detects closed client sockets immediately instead of holding workers/slots until heartbeat.
                echo ":\n\n";
                $this->flush();
                if (connection_aborted()) {
                    return;
                }
            } elseif ($emitted) {
                $lastBeat = microtime(true);
            }

            usleep($pollUs);
        }

        // Planned rotation: lets the client keep a truthful "Live" state while reconnecting.
        $this->emit($cursor, 'calendar.rotate', ['reason' => 'lifetime']);
    }

    private function isRecent(mixed $createdAt, int $overlap): bool
    {
        return $createdAt !== null && strtotime((string) $createdAt) >= (time() - $overlap);
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private function emit(int $id, string $event, array $data): void
    {
        echo "id: {$id}\nevent: {$event}\ndata: ".json_encode($data, JSON_UNESCAPED_SLASHES)."\n\n";
        $this->flush();
    }

    private function flush(): void
    {
        if (app()->runningUnitTests()) {
            return; // test harness captures output via its own buffer
        }
        if (ob_get_level() > 0) {
            @ob_flush();
        }
        flush();
    }

    private function currentCursor(int $tenantId, int $branchId): int
    {
        return (int) DB::table('calendar_change_events')
            ->where('tenant_id', $tenantId)->where('branch_id', $branchId)->max('id');
    }

    /**
     * Compute initial cursor, resync reason, and optional catch-up events without holding a worker open.
     *
     * @param  array<string, mixed>  $cfg
     * @return array{cursor: int, resync: ?string, initial_events: array<int, array<string, mixed>>}
     */
    private function prepareInitialStreamState(int $tenantId, int $branchId, ?int $cursor, array $cfg, bool $collectInitialEvents = true): array
    {
        $replayLimit = (int) ($cfg['replay_limit'] ?? 200);
        $current = $this->currentCursor($tenantId, $branchId);
        $globalMax = (int) DB::table('calendar_change_events')->max('id');
        $prunedThrough = (int) Cache::get('calendar_sse.pruned_through', 0);
        $resync = null;

        if ($cursor !== null) {
            if ($cursor > $globalMax) {
                $resync = 'cursor_unknown';
            } elseif ($cursor < $prunedThrough) {
                $resync = 'cursor_expired';
            } else {
                $pending = DB::table('calendar_change_events')
                    ->where('tenant_id', $tenantId)->where('branch_id', $branchId)
                    ->where('id', '>', $cursor)->limit($replayLimit + 1)->count();
                if ($pending > $replayLimit) {
                    $resync = 'replay_too_large';
                }
            }
        }

        $initialEvents = [];
        if ($collectInitialEvents && $cursor !== null && $resync === null) {
            $rows = DB::table('calendar_change_events')
                ->where('tenant_id', $tenantId)->where('branch_id', $branchId)
                ->where('id', '>', $cursor)
                ->orderBy('id')
                ->limit($replayLimit)
                ->get();

            foreach ($rows as $row) {
                $rowId = (int) $row->id;
                $cursor = max($cursor, $rowId);
                $initialEvents[] = [
                    'event_id' => (string) $rowId,
                    'change' => $row->change_type,
                    'appointment_id' => $row->appointment_id !== null ? (int) $row->appointment_id : null,
                    'revision' => $row->appointment_revision !== null ? (int) $row->appointment_revision : null,
                    'previous_date' => $row->previous_date ?? null,
                    'change_date' => $row->change_date ?? null,
                    'dentist_user_id' => $row->dentist_user_id !== null ? (int) $row->dentist_user_id : null,
                    'queue_ticket_id' => $row->queue_ticket_id !== null ? (int) $row->queue_ticket_id : null,
                ];
            }
        }

        if ($cursor === null || $resync !== null) {
            $cursor = $current;
        }

        return [
            'cursor' => $cursor,
            'resync' => $resync,
            'initial_events' => $initialEvents,
        ];
    }

    /**
     * Shared pre-flight authorization for both the stream and the status probe.
     */
    private function authorizeScope(Request $request): ?JsonResponse
    {
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();
        $user = $request->user();

        if (! $user || ! $tenantContext || ! $branchContext) {
            return response()->json(['error' => 'CONTEXT_REQUIRED'], 403)->header('Cache-Control', 'no-store, private');
        }

        $canSubscribe = $this->capabilityResolver->can($user, 'appointments.view', $tenantContext, $branchContext)
            || $this->capabilityResolver->can($user, 'queue.view', $tenantContext, $branchContext)
            || $this->capabilityResolver->can($user, 'queue.manage', $tenantContext, $branchContext)
            || $this->capabilityResolver->can($user, 'visits.open', $tenantContext, $branchContext);

        if (! $canSubscribe) {
            return response()->json(['error' => 'UNAUTHORIZED_CAPABILITY'], 403)->header('Cache-Control', 'no-store, private');
        }

        return null;
    }

    /**
     * Re-evaluate authorization against the database. 'ok' | 'rotate' (re-resolve on reconnect) | 'revoked'.
     */
    private function stillAuthorized(
        int $tenantId, int $branchId, int $userId, ?string $sessionId,
        string $startRole, string $branchRole, bool $isOrgBypass
    ): string {
        $user = User::query()->find($userId);
        if (! $user || $user->status !== 'active') {
            return 'revoked';
        }

        $tenant = Tenant::query()->find($tenantId);
        if (! $tenant || $tenant->status !== 'active') {
            return 'revoked';
        }

        $membership = TenantMembership::query()
            ->where('tenant_id', $tenantId)->where('user_id', $userId)->first();
        if (! $membership || $membership->status !== 'active') {
            return 'revoked';
        }

        if (! $isOrgBypass) {
            $branchMembership = BranchMembership::query()
                ->where('tenant_id', $tenantId)->where('branch_id', $branchId)->where('user_id', $userId)->first();
            if (! $branchMembership || $branchMembership->status !== 'active') {
                return 'revoked';
            }
            if ((string) $branchMembership->role !== $branchRole) {
                return 'rotate';
            }
        }

        if ((string) $membership->role !== $startRole) {
            return 'rotate';
        }

        if ($sessionId !== null && config('session.driver') === 'database') {
            $lifetimeMin = (int) config('session.lifetime', 120);
            $alive = DB::table((string) config('session.table', 'sessions'))
                ->where('id', $sessionId)
                ->where('last_activity', '>=', time() - ($lifetimeMin * 60))
                ->exists();
            if (! $alive) {
                return 'revoked';
            }
        }

        return 'ok';
    }

    /**
     * Acquire a global + per-user stream slot using TTL'd cache keys (self-healing after a crash).
     *
     * @return array<int, string>|null
     */
    private function acquireSlots(int $userId, int $ttl, int $globalMax, int $userMax): ?array
    {
        $token = bin2hex(random_bytes(6));
        $global = null;
        for ($i = 0; $i < $globalMax; $i++) {
            if (Cache::add("calendar_sse:slot:{$i}", $token, $ttl)) {
                $global = "calendar_sse:slot:{$i}";
                break;
            }
        }
        if ($global === null) {
            return null;
        }

        for ($i = 0; $i < $userMax; $i++) {
            if (Cache::add("calendar_sse:user:{$userId}:{$i}", $token, $ttl)) {
                return [$global => $token, "calendar_sse:user:{$userId}:{$i}" => $token];
            }
        }

        if (Cache::get($global) === $token) {
            Cache::forget($global);
        }

        return null;
    }

    /**
     * @param  array<string, string>  $slots
     */
    private function releaseSlots(array $slots): void
    {
        foreach ($slots as $key => $token) {
            if (Cache::get($key) === $token) {
                Cache::forget($key);
            }
        }
    }
}
