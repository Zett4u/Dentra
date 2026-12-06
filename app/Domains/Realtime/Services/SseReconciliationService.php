<?php

namespace App\Domains\Realtime\Services;

use App\Domains\Realtime\Contracts\RedisStreamServiceInterface;
use App\Models\SseEvent;

class SseReconciliationService
{
    public const MAX_REPLAY_LIMIT = 200;

    public function __construct(
        private readonly RedisStreamServiceInterface $redisStreamService
    ) {}

    /**
     * Reconcile missed events for an SSE client.
     *
     * @param int $tenantId
     * @param int $lastEventId
     * @param int $userId
     * @param array<int> $authorizedBranchIds
     * @param bool $isOrgAdmin
     * @return array{
     *     action: 'replay'|'reconciliation_required'|'none',
     *     events?: array<int, array{id: int, event_type: string, payload: array}>,
     *     last_event_id?: int,
     *     message?: string
     * }
     */
    public function reconcile(
        int $tenantId,
        int $lastEventId,
        int $userId,
        array $authorizedBranchIds = [],
        bool $isOrgAdmin = false,
        bool $allowZeroCursor = false,
        ?int $activeBranchId = null
    ): array {
        if ($lastEventId < 0 || ($lastEventId === 0 && ! $allowZeroCursor)) {
            return ['action' => 'none'];
        }

        // 1. Try fast path via Redis stream first
        $redisEvents = $this->redisStreamService->readEventsAfter($tenantId, $lastEventId, self::MAX_REPLAY_LIMIT + 1);

        if ($redisEvents !== null) {
            if (count($redisEvents) > self::MAX_REPLAY_LIMIT) {
                return [
                    'action' => 'reconciliation_required',
                    'last_event_id' => $lastEventId,
                    'message' => 'Event gap exceeds buffer limit (200). Refetch authoritative state via REST.',
                ];
            }

            return [
                'action' => 'replay',
                'events' => $this->filterAuthorizedEvents($redisEvents, $userId, $authorizedBranchIds, $isOrgAdmin, $activeBranchId),
            ];
        }

        // 2. Redis miss, expired, or gap uncertainty: Fallback to MySQL authoritative sse_events
        $query = SseEvent::forTenant($tenantId)
            ->where('id', '>', $lastEventId)
            ->orderBy('id', 'asc')
            ->limit(self::MAX_REPLAY_LIMIT + 1);

        $dbEvents = $query->get();

        if ($dbEvents->count() > self::MAX_REPLAY_LIMIT) {
            return [
                'action' => 'reconciliation_required',
                'last_event_id' => $lastEventId,
                'message' => 'Event gap exceeds buffer limit (200). Refetch authoritative state via REST.',
            ];
        }

        $formatted = $dbEvents->map(fn (SseEvent $e) => [
            'id' => (int) $e->id,
            'event_type' => $e->event_type,
            'payload' => $e->payload,
            'branch_id' => $e->branch_id ? (int) $e->branch_id : null,
            'user_id' => $e->user_id ? (int) $e->user_id : null,
        ])->all();

        return [
            'action' => 'replay',
            'events' => $this->filterAuthorizedEvents($formatted, $userId, $authorizedBranchIds, $isOrgAdmin, $activeBranchId),
        ];
    }

    /**
     * Filter events based on tenant, branch, and role/user authorization.
     * Payloads remain strictly PHI-free.
     *
     * @param array<int, array{id: int, event_type: string, payload: array, branch_id?: ?int, user_id?: ?int}> $events
     * @return array<int, array{id: int, event_type: string, payload: array}>
     */
    private function filterAuthorizedEvents(
        array $events,
        int $userId,
        array $authorizedBranchIds,
        bool $isOrgAdmin,
        ?int $activeBranchId = null
    ): array {
        $allowed = [];

        foreach ($events as $event) {
            // Branch authorization check: active branch pins branch-scoped events even for org admins.
            $branchId = $event['branch_id'] ?? null;
            if ($branchId !== null) {
                if ($activeBranchId !== null) {
                    if ((int) $branchId !== $activeBranchId) {
                        continue;
                    }
                } elseif (! $isOrgAdmin && ! in_array((int) $branchId, $authorizedBranchIds, true)) {
                    continue; // User is not authorized to observe this branch
                }
            }

            // User target check
            $targetUserId = $event['user_id'] ?? null;
            if ($targetUserId !== null && (int) $targetUserId !== $userId) {
                continue; // Event is targeted to a specific other user
            }

            $allowed[] = [
                'id' => (int) $event['id'],
                'event_type' => (string) $event['event_type'],
                'payload' => (array) $event['payload'],
            ];
        }

        return $allowed;
    }
}
