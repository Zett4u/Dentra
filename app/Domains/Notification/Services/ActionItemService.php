<?php

namespace App\Domains\Notification\Services;

use App\Domains\Realtime\Contracts\RedisStreamServiceInterface;
use App\Domains\Realtime\Services\OutboxRelayService;
use App\Models\ActionItem;
use App\Models\ActionItemEvent;
use App\Models\Notification;
use App\Models\User;
use Carbon\CarbonInterface;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

class ActionItemService
{
    public function __construct(
        private readonly NotificationRecipientResolver $recipientResolver,
        private readonly OutboxRelayService $outboxRelayService,
        private readonly RedisStreamServiceInterface $redisStreamService
    ) {}

    /**
     * Create or return existing active shared Action Item for the given workflow cycle.
     *
     * @param  array<string, mixed>  $attributes
     */
    public function createOrGetActive(array $attributes): ActionItem
    {
        $tenantId = (int) $attributes['tenant_id'];
        $branchId = (int) $attributes['branch_id'];
        $rawDedup = (string) $attributes['dedup_key'];
        $hashedDedup = substr(hash('sha256', $rawDedup), 0, 64);

        $existing = ActionItem::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('active_dedup_key', $hashedDedup)
            ->whereIn('status', ActionItem::ACTIVE_STATUSES)
            ->first();

        if ($existing) {
            return $existing;
        }

        try {
            $item = DB::transaction(function () use ($attributes, $tenantId, $branchId, $hashedDedup): ActionItem {
                $assignedUserId = (! empty($attributes['assigned_user_id']) && (int) $attributes['assigned_user_id'] > 0)
                    ? (int) $attributes['assigned_user_id']
                    : null;
                $candidateStatus = (string) ($attributes['status'] ?? 'open');
                $initialStatus = in_array($candidateStatus, ActionItem::ACTIVE_STATUSES, true)
                    ? $candidateStatus
                    : 'open';

                $created = ActionItem::create([
                    'tenant_id' => $tenantId,
                    'branch_id' => $branchId,
                    'queue_key' => (string) $attributes['queue_key'],
                    'item_type' => (string) $attributes['item_type'],
                    'resource_type' => (string) $attributes['resource_type'],
                    'resource_id' => (int) $attributes['resource_id'],
                    'patient_id' => isset($attributes['patient_id']) ? (int) $attributes['patient_id'] : null,
                    'required_capability' => (string) $attributes['required_capability'],
                    'priority' => (string) ($attributes['priority'] ?? 'normal'),
                    'status' => $initialStatus,
                    'ownership_mode' => (string) ($attributes['ownership_mode'] ?? 'hybrid'),
                    'assigned_user_id' => $assignedUserId,
                    'claimed_by_user_id' => null,
                    'created_by_user_id' => (! empty($attributes['created_by_user_id']) && (int) $attributes['created_by_user_id'] > 0)
                        ? (int) $attributes['created_by_user_id']
                        : null,
                    'title' => mb_substr((string) $attributes['title'], 0, 180),
                    'summary' => isset($attributes['summary']) ? mb_substr((string) $attributes['summary'], 0, 500) : null,
                    'active_dedup_key' => $hashedDedup,
                    'due_at' => $attributes['due_at'] ?? null,
                    'escalated_at' => $attributes['escalated_at'] ?? null,
                    'metadata' => $attributes['metadata'] ?? null,
                    'version' => 1,
                ]);

                $this->recordEvent($created, 'created', null, $created->status, $created->created_by_user_id, null, $assignedUserId);

                if ($assignedUserId) {
                    $this->recordEvent($created, 'assigned', $created->status, $created->status, $created->created_by_user_id, null, $assignedUserId);
                }

                $this->queueSseChangeSignal($created, 'created');

                return $created;
            });

            return $item;
        } catch (QueryException $e) {
            // Force a current read (lockForUpdate) under MySQL REPEATABLE READ so concurrent winner is visible.
            $winner = ActionItem::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('active_dedup_key', $hashedDedup)
                ->whereIn('status', ActionItem::ACTIVE_STATUSES)
                ->lockForUpdate()
                ->first();

            if ($winner) {
                return $winner;
            }

            throw $e;
        }
    }

    /**
     * Claim an active team-queue task with optimistic concurrency check.
     *
     * @return array{ok: bool, conflict?: bool, item: ActionItem}
     */
    public function claim(int $tenantId, int $branchId, int $taskId, User $actor, int $expectedVersion): array
    {
        return DB::transaction(function () use ($tenantId, $branchId, $taskId, $actor, $expectedVersion): array {
            $item = ActionItem::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->lockForUpdate()
                ->findOrFail($taskId);

            if (! $item->isActive()) {
                return ['ok' => false, 'conflict' => true, 'item' => $item];
            }

            if ((int) $item->version !== $expectedVersion) {
                return ['ok' => false, 'conflict' => true, 'item' => $item];
            }

            if ($item->claimed_by_user_id && (int) $item->claimed_by_user_id !== (int) $actor->id) {
                return ['ok' => false, 'conflict' => true, 'item' => $item];
            }

            if ($item->assigned_user_id && (int) $item->assigned_user_id !== (int) $actor->id) {
                return ['ok' => false, 'conflict' => true, 'item' => $item];
            }

            if ($item->status === 'claimed' && (int) $item->claimed_by_user_id === (int) $actor->id) {
                return ['ok' => true, 'item' => $item];
            }

            $fromStatus = $item->status;
            $fromUser = $item->claimed_by_user_id ?? $item->assigned_user_id;
            $nextStatus = $fromStatus === 'overdue' ? 'overdue' : 'claimed';

            $item->update([
                'assigned_user_id' => null,
                'claimed_by_user_id' => (int) $actor->id,
                'status' => $nextStatus,
                'version' => (int) $item->version + 1,
            ]);

            $this->recordEvent($item, 'claimed', $fromStatus, $nextStatus, (int) $actor->id, $fromUser, (int) $actor->id);
            $this->queueSseChangeSignal($item, 'claimed');

            return ['ok' => true, 'item' => ActionItem::withoutGlobalScopes()->findOrFail($item->id)];
        });
    }

    /**
     * Release a claimed or assigned task back to the shared branch team queue.
     *
     * @return array{ok: bool, conflict?: bool, item: ActionItem}
     */
    public function release(int $tenantId, int $branchId, int $taskId, User $actor, int $expectedVersion, ?string $note = null): array
    {
        return DB::transaction(function () use ($tenantId, $branchId, $taskId, $actor, $expectedVersion, $note): array {
            $item = ActionItem::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->lockForUpdate()
                ->findOrFail($taskId);

            if (! $item->isActive() || (int) $item->version !== $expectedVersion) {
                return ['ok' => false, 'conflict' => true, 'item' => $item];
            }

            $fromStatus = $item->status;
            $fromUser = $item->claimed_by_user_id ?? $item->assigned_user_id;
            $nextStatus = $fromStatus === 'overdue' ? 'overdue' : 'open';

            $item->update([
                'claimed_by_user_id' => null,
                'assigned_user_id' => null,
                'status' => $nextStatus,
                'version' => (int) $item->version + 1,
            ]);

            $this->recordEvent($item, 'released', $fromStatus, $nextStatus, (int) $actor->id, $fromUser, null, $note);
            $this->queueSseChangeSignal($item, 'released');

            return ['ok' => true, 'item' => ActionItem::withoutGlobalScopes()->findOrFail($item->id)];
        });
    }

    /**
     * Reassign task to an active branch-authorized colleague who holds the required capability.
     *
     * @return array{ok: bool, conflict?: bool, invalid_target?: bool, item: ActionItem}
     */
    public function reassign(
        int $tenantId,
        int $branchId,
        int $taskId,
        User $actor,
        User $targetUser,
        int $expectedVersion,
        ?string $note = null
    ): array {
        return DB::transaction(function () use ($tenantId, $branchId, $taskId, $actor, $targetUser, $expectedVersion, $note): array {
            $item = ActionItem::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->lockForUpdate()
                ->findOrFail($taskId);

            if (! $item->isActive() || (int) $item->version !== $expectedVersion) {
                return ['ok' => false, 'conflict' => true, 'item' => $item];
            }

            $patient = $item->patient_id
                ? \App\Models\Patient::withoutGlobalScopes()->where('tenant_id', $tenantId)->find((int) $item->patient_id)
                : null;

            if (! $this->recipientResolver->authorizeUserForBranch(
                user: $targetUser,
                tenantId: $tenantId,
                branchId: $branchId,
                requiredCapabilities: [$item->required_capability],
                resource: $patient,
                allowOrgAdminBypass: true
            )) {
                return ['ok' => false, 'invalid_target' => true, 'item' => $item];
            }

            // Enforce active patient-doctor assignment when targeting a clinic doctor on patient-scoped tasks.
            $targetRole = \App\Models\TenantMembership::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('user_id', (int) $targetUser->id)
                ->where('status', 'active')
                ->whereNull('revoked_at')
                ->value('role');

            if ($targetRole === 'doctor' && $item->patient_id && ! $this->recipientResolver->isDoctorAssignedToPatient(
                $tenantId,
                $branchId,
                (int) $item->patient_id,
                (int) $targetUser->id
            )) {
                return ['ok' => false, 'invalid_target' => true, 'item' => $item];
            }

            $fromStatus = $item->status;
            $fromUser = $item->claimed_by_user_id ?? $item->assigned_user_id;
            $nextStatus = $fromStatus === 'overdue' ? 'overdue' : 'open';

            $item->update([
                'assigned_user_id' => (int) $targetUser->id,
                'claimed_by_user_id' => null,
                'status' => $nextStatus,
                'version' => (int) $item->version + 1,
            ]);

            $this->recordEvent($item, 'reassigned', $fromStatus, $nextStatus, (int) $actor->id, $fromUser, (int) $targetUser->id, $note);
            $this->queueSseChangeSignal($item, 'reassigned');

            return ['ok' => true, 'item' => ActionItem::withoutGlobalScopes()->findOrFail($item->id)];
        });
    }

    /**
     * Mark an active task as completed (releases active_dedup_key to allow future cycles).
     *
     * @return array{ok: bool, conflict?: bool, item: ActionItem}
     */
    public function complete(int $tenantId, int $branchId, int $taskId, User $actor, int $expectedVersion, ?string $note = null): array
    {
        return DB::transaction(function () use ($tenantId, $branchId, $taskId, $actor, $expectedVersion, $note): array {
            $item = ActionItem::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->lockForUpdate()
                ->findOrFail($taskId);

            if (! $item->isActive() || (int) $item->version !== $expectedVersion) {
                return ['ok' => false, 'conflict' => true, 'item' => $item];
            }

            $fromStatus = $item->status;
            $item->update([
                'status' => 'completed',
                'active_dedup_key' => null,
                'completed_at' => now(),
                'completed_by_user_id' => (int) $actor->id,
                'version' => (int) $item->version + 1,
            ]);

            $this->recordEvent($item, 'completed', $fromStatus, 'completed', (int) $actor->id, $item->currentOwnerId(), null, $note);
            $this->queueSseChangeSignal($item, 'completed');

            return ['ok' => true, 'item' => ActionItem::withoutGlobalScopes()->findOrFail($item->id)];
        });
    }

    /**
     * Cancel an active task (releases active_dedup_key).
     *
     * @return array{ok: bool, conflict?: bool, item: ActionItem}
     */
    public function cancel(int $tenantId, int $branchId, int $taskId, ?User $actor, int $expectedVersion, ?string $note = null): array
    {
        return DB::transaction(function () use ($tenantId, $branchId, $taskId, $actor, $expectedVersion, $note): array {
            $item = ActionItem::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->lockForUpdate()
                ->findOrFail($taskId);

            if (! $item->isActive() || (int) $item->version !== $expectedVersion) {
                return ['ok' => false, 'conflict' => true, 'item' => $item];
            }

            $fromStatus = $item->status;
            $item->update([
                'status' => 'cancelled',
                'active_dedup_key' => null,
                'cancelled_at' => now(),
                'version' => (int) $item->version + 1,
            ]);

            $this->recordEvent($item, 'cancelled', $fromStatus, 'cancelled', $actor ? (int) $actor->id : null, $item->currentOwnerId(), null, $note);
            $this->queueSseChangeSignal($item, 'cancelled');

            return ['ok' => true, 'item' => ActionItem::withoutGlobalScopes()->findOrFail($item->id)];
        });
    }

    /**
     * Close all active Action Items linked to a workflow resource (e.g. invitation answered or appointment confirmed).
     */
    public function closeByResource(
        int $tenantId,
        string $resourceType,
        int $resourceId,
        string $terminalStatus = 'completed',
        ?int $actorUserId = null,
        ?string $note = null,
        ?array $itemTypes = null
    ): int {
        $closed = 0;

        DB::transaction(function () use ($tenantId, $resourceType, $resourceId, $terminalStatus, $actorUserId, $note, $itemTypes, &$closed): void {
            $items = ActionItem::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('resource_type', $resourceType)
                ->where('resource_id', $resourceId)
                ->whereIn('status', ActionItem::ACTIVE_STATUSES)
                ->when(! empty($itemTypes), fn ($q) => $q->whereIn('item_type', $itemTypes))
                ->lockForUpdate()
                ->get();

            foreach ($items as $item) {
                $fromStatus = $item->status;
                $item->update([
                    'status' => $terminalStatus,
                    'active_dedup_key' => null,
                    'completed_at' => $terminalStatus === 'completed' ? now() : $item->completed_at,
                    'completed_by_user_id' => $terminalStatus === 'completed' ? $actorUserId : $item->completed_by_user_id,
                    'cancelled_at' => $terminalStatus === 'cancelled' ? now() : $item->cancelled_at,
                    'version' => (int) $item->version + 1,
                ]);

                $this->recordEvent(
                    $item,
                    $terminalStatus === 'cancelled' ? 'cancelled' : 'completed',
                    $fromStatus,
                    $terminalStatus,
                    $actorUserId,
                    $item->currentOwnerId(),
                    null,
                    $note
                );
                $this->queueSseChangeSignal($item, $terminalStatus);
                $closed++;
            }
        });

        return $closed;
    }

    /**
     * Escalate an existing active task to overdue/urgent while preserving authorized history.
     */
    public function escalateOverdue(ActionItem $item, ?CarbonInterface $escalatedAt = null, ?string $note = null): ActionItem
    {
        return DB::transaction(function () use ($item, $escalatedAt, $note): ActionItem {
            $locked = ActionItem::withoutGlobalScopes()->lockForUpdate()->findOrFail($item->id);
            if (! $locked->isActive()) {
                return $locked;
            }

            $fromStatus = $locked->status;
            $ownerId = $locked->currentOwnerId();

            // Verify existing individual owner is still active, branch-authorized, and patient-assigned (if tenant role is doctor).
            $clearOwner = false;
            if ($ownerId) {
                $ownerUser = User::withTrashed()->find($ownerId);
                $ownerRole = $ownerUser
                    ? \App\Models\TenantMembership::withoutGlobalScopes()
                        ->where('tenant_id', (int) $locked->tenant_id)
                        ->where('user_id', (int) $ownerId)
                        ->where('status', 'active')
                        ->whereNull('revoked_at')
                        ->value('role')
                    : null;

                if (! $ownerUser || $ownerRole === null || ! $this->recipientResolver->authorizeUserForBranch(
                    $ownerUser,
                    (int) $locked->tenant_id,
                    (int) $locked->branch_id,
                    [$locked->required_capability],
                    allowOrgAdminBypass: true
                )) {
                    $clearOwner = true;
                } elseif ($ownerRole === 'doctor' && $locked->patient_id && ! $this->recipientResolver->isDoctorAssignedToPatient(
                    (int) $locked->tenant_id,
                    (int) $locked->branch_id,
                    (int) $locked->patient_id,
                    (int) $ownerId
                )) {
                    $clearOwner = true;
                }
            }

            $locked->update([
                'status' => 'overdue',
                'priority' => 'urgent',
                'escalated_at' => $escalatedAt ?? now(),
                'assigned_user_id' => $clearOwner ? null : $locked->assigned_user_id,
                'claimed_by_user_id' => $clearOwner ? null : $locked->claimed_by_user_id,
                'version' => (int) $locked->version + 1,
            ]);

            $this->recordEvent($locked, 'escalated', $fromStatus, 'overdue', null, $ownerId, $clearOwner ? null : $ownerId, $note);
            $this->queueSseChangeSignal($locked, 'escalated');

            return $locked->fresh() ?? ActionItem::withoutGlobalScopes()->findOrFail($locked->id);
        });
    }

    /**
     * Immediately release tasks and hide pending notifications when a doctor loses patient assignment.
     */
    public function revokeDoctorPatientVisibility(int $tenantId, int $patientId, int $previousDoctorId, ?int $actorUserId = null): int
    {
        $affected = 0;

        DB::transaction(function () use ($tenantId, $patientId, $previousDoctorId, $actorUserId, &$affected): void {
            $items = ActionItem::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('patient_id', $patientId)
                ->whereIn('status', ActionItem::ACTIVE_STATUSES)
                ->where(function ($q) use ($previousDoctorId): void {
                    $q->where('assigned_user_id', $previousDoctorId)
                        ->orWhere('claimed_by_user_id', $previousDoctorId);
                })
                ->lockForUpdate()
                ->get();

            foreach ($items as $item) {
                $fromStatus = $item->status;
                $nextStatus = $fromStatus === 'overdue' ? 'overdue' : 'open';
                $item->update([
                    'assigned_user_id' => (int) $item->assigned_user_id === $previousDoctorId ? null : $item->assigned_user_id,
                    'claimed_by_user_id' => (int) $item->claimed_by_user_id === $previousDoctorId ? null : $item->claimed_by_user_id,
                    'status' => $nextStatus,
                    'version' => (int) $item->version + 1,
                ]);

                $this->recordEvent(
                    $item,
                    'released_on_reassignment',
                    $fromStatus,
                    $nextStatus,
                    $actorUserId,
                    $previousDoctorId,
                    null,
                    'Released automatically following patient-doctor reassignment.'
                );
                $this->queueSseChangeSignal($item, 'released_on_reassignment');
                $affected++;
            }

            // Archive pending personal notifications linked to this patient or its appointments/invitations for previous doctor
            Notification::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('user_id', $previousDoctorId)
                ->whereNull('archived_at')
                ->where(function ($q) use ($patientId): void {
                    $q->where('data->patient_id', $patientId)
                        ->orWhere('data->patient_id', (string) $patientId)
                        ->orWhere(function ($sub) use ($patientId): void {
                            $sub->where('reference_type', 'patient')
                                ->where('reference_id', $patientId);
                        });
                })
                ->update([
                    'archived_at' => now(),
                    'expires_at' => now(),
                ]);

            // Scoped patient revocation: sync unread/action UI without killing unrelated patient SSE streams.
            $sseEvent = $this->outboxRelayService->record(
                tenantId: $tenantId,
                eventType: 'patient.access_revoked',
                payload: [
                    'reason' => 'patient_reassigned',
                    'patient_id' => $patientId,
                ],
                branchId: null,
                userId: $previousDoctorId
            );

            DB::afterCommit(function () use ($tenantId, $previousDoctorId, $sseEvent): void {
                $this->forgetUserUnreadCache($tenantId, $previousDoctorId);
                OutboxRelayService::publishImmediate($this->redisStreamService, $sseEvent);
            });
        });

        return $affected;
    }

    /**
     * Release all active Action Items held by a suspended/deactivated or branch-removed staff member back to the branch queue.
     */
    public function releaseTasksForDeactivatedUser(
        int $tenantId,
        int $userId,
        ?int $actorUserId = null,
        string $reason = 'Staff deactivated or suspended.',
        ?int $branchId = null
    ): int {
        $released = 0;

        DB::transaction(function () use ($tenantId, $userId, $actorUserId, $reason, $branchId, &$released): void {
            $items = ActionItem::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->when($branchId !== null && $branchId > 0, fn ($q) => $q->where('branch_id', $branchId))
                ->whereIn('status', ActionItem::ACTIVE_STATUSES)
                ->where(function ($q) use ($userId): void {
                    $q->where('assigned_user_id', $userId)->orWhere('claimed_by_user_id', $userId);
                })
                ->lockForUpdate()
                ->get();

            foreach ($items as $item) {
                $fromStatus = $item->status;
                $nextStatus = $fromStatus === 'overdue' ? 'overdue' : 'open';
                $item->update([
                    'assigned_user_id' => null,
                    'claimed_by_user_id' => null,
                    'status' => $nextStatus,
                    'version' => (int) $item->version + 1,
                ]);

                $this->recordEvent($item, 'released_on_deactivation', $fromStatus, $nextStatus, $actorUserId, $userId, null, $reason);
                $this->queueSseChangeSignal($item, 'released_on_deactivation');
                $released++;
            }

            DB::afterCommit(fn () => $this->forgetUserUnreadCache($tenantId, $userId));
        });

        return $released;
    }

    private function recordEvent(
        ActionItem $item,
        string $action,
        ?string $fromStatus,
        ?string $toStatus,
        ?int $actorUserId,
        ?int $fromUserId,
        ?int $toUserId,
        ?string $note = null
    ): void {
        ActionItemEvent::create([
            'tenant_id' => (int) $item->tenant_id,
            'branch_id' => (int) $item->branch_id,
            'action_item_id' => (int) $item->id,
            'actor_user_id' => $actorUserId,
            'event_action' => $action,
            'from_status' => $fromStatus,
            'to_status' => $toStatus,
            'from_user_id' => $fromUserId,
            'to_user_id' => $toUserId,
            'note' => $note ? mb_substr($note, 0, 500) : null,
            'created_at' => now(),
        ]);
    }

    private function queueSseChangeSignal(ActionItem $item, string $changeType): void
    {
        $sseEvent = $this->outboxRelayService->record(
            tenantId: (int) $item->tenant_id,
            eventType: 'action_item.changed',
            payload: [
                'action_item_id' => (int) $item->id,
                'branch_id' => (int) $item->branch_id,
                'queue_key' => $item->queue_key,
                'status' => $item->status,
                'change' => $changeType,
                'version' => (int) $item->version,
                'created_at' => now()->toISOString(),
            ],
            branchId: (int) $item->branch_id,
            userId: null
        );

        DB::afterCommit(function () use ($item, $sseEvent): void {
            OutboxRelayService::publishImmediate($this->redisStreamService, $sseEvent);
        });
    }

    private function forgetUserUnreadCache(int $tenantId, int $userId): void
    {
        Cache::forget("inertia:unread:{$tenantId}:{$userId}:0");
        $branchIds = \App\Models\Branch::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->pluck('id');

        foreach ($branchIds as $bid) {
            Cache::forget("inertia:unread:{$tenantId}:{$userId}:{$bid}");
        }
    }
}
