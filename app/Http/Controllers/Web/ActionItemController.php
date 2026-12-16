<?php

declare(strict_types=1);

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Notification\Services\ActionItemService;
use App\Domains\Notification\Services\DomainNotificationDispatcher;
use App\Domains\Notification\Services\NotificationRecipientResolver;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Http\Controllers\Controller;
use App\Models\ActionItem;
use App\Models\BranchMembership;
use App\Models\Patient;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ActionItemController extends Controller
{
    private const PAGE_LIMIT = 25;

    public function __construct(
        private readonly ActionItemService $actionItemService,
        private readonly CapabilityResolver $capabilityResolver,
        private readonly NotificationRecipientResolver $recipientResolver,
        private readonly DomainNotificationDispatcher $dispatcher
    ) {}

    public function index(Request $request): JsonResponse
    {
        [$tenantCtx, $branchCtx, $user] = $this->resolveContext($request);
        $tenantId = (int) $tenantCtx->getTenantId();
        $branchId = (int) $branchCtx->getBranchId();

        $view = (string) $request->query('view', 'team');
        $queueFilter = trim((string) $request->query('queue_key', ''));
        $beforeId = (int) $request->query('before_id', 0);

        $permittedQueues = $this->resolvePermittedCapabilities($user, $tenantCtx, $branchCtx);

        $query = ActionItem::query()
            ->with(['assignedUser:id,first_name,last_name,role', 'claimedByUser:id,first_name,last_name,role', 'patient:id,first_name,last_name,chart_number'])
            ->where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where(function ($q) use ($permittedQueues, $user): void {
                if (! empty($permittedQueues)) {
                    $q->whereIn('required_capability', $permittedQueues);
                } else {
                    $q->whereRaw('1 = 0');
                }
                $q->orWhere('assigned_user_id', (int) $user->id)
                    ->orWhere('claimed_by_user_id', (int) $user->id);
            });

        // Ordinary doctors must not see unassigned/colleague tasks for patients they are not assigned to
        if ($tenantCtx->getRole() === 'doctor') {
            $assignedPatientIds = \App\Models\PatientDoctorAssignment::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('doctor_id', (int) $user->id)
                ->where('is_active', true)
                ->where(function ($q) use ($branchId): void {
                    $q->whereNull('branch_id')->orWhere('branch_id', $branchId);
                })
                ->pluck('patient_id')
                ->all();

            $query->where(function ($q) use ($user, $assignedPatientIds): void {
                $q->where('assigned_user_id', (int) $user->id)
                    ->orWhere('claimed_by_user_id', (int) $user->id)
                    ->orWhere(function ($pq) use ($assignedPatientIds): void {
                        $pq->whereNotNull('patient_id')
                            ->whereIn('patient_id', $assignedPatientIds ?: [0]);
                    });
            });
        }

        match ($view) {
            'mine' => $query->whereIn('status', ActionItem::ACTIVE_STATUSES)
                ->where(fn ($q) => $q->where('assigned_user_id', (int) $user->id)->orWhere('claimed_by_user_id', (int) $user->id)),
            'claimed' => $query->whereIn('status', ActionItem::ACTIVE_STATUSES)
                ->where('claimed_by_user_id', (int) $user->id),
            'overdue' => $query->where('status', 'overdue'),
            'completed' => $query->whereIn('status', ActionItem::TERMINAL_STATUSES),
            default => $query->whereIn('status', ActionItem::ACTIVE_STATUSES),
        };

        if ($queueFilter !== '' && $queueFilter !== 'all') {
            $query->where('queue_key', $queueFilter);
        }

        $offset = max(0, (int) $request->query('offset', 0));
        if ($beforeId > 0 && $offset === 0) {
            // Preserve backward-compatible keyset filter only when cursor explicitly requested against id order.
            $query->where('id', '<', $beforeId);
        }

        $ordered = $query
            ->orderByRaw("CASE WHEN status = 'overdue' THEN 0 WHEN claimed_by_user_id IS NULL AND assigned_user_id IS NULL THEN 1 ELSE 2 END ASC")
            ->orderByRaw('CASE WHEN due_at IS NULL THEN 1 ELSE 0 END ASC, due_at ASC')
            ->orderByDesc('id');

        if ($offset > 0) {
            $ordered->skip($offset);
        }

        $rows = $ordered->limit(self::PAGE_LIMIT + 1)->get();

        $hasMore = $rows->count() > self::PAGE_LIMIT;
        $sliced = $rows->take(self::PAGE_LIMIT);

        return response()->json([
            'items' => $sliced->map(function (ActionItem $item) use ($user, $tenantCtx, $branchCtx): array {
                $canViewPatient = $this->capabilityResolver->can($user, 'patients.view', $tenantCtx, $branchCtx, $item->patient);

                return $this->serializeItem($item, $canViewPatient);
            })->values()->all(),
            'has_more' => $hasMore,
            'next_offset' => $hasMore ? ($offset + self::PAGE_LIMIT) : null,
            'next_before_id' => $hasMore ? (int) $sliced->last()?->id : null,
        ])->header('Cache-Control', 'no-store, private');
    }

    public function show(Request $request, string $actionItem): JsonResponse
    {
        [$tenantCtx, $branchCtx, $user] = $this->resolveContext($request);
        $item = $this->findAuthorizedItem($actionItem, $tenantCtx, $branchCtx, $user);

        $item->load(['assignedUser:id,first_name,last_name,role', 'claimedByUser:id,first_name,last_name,role', 'patient:id,first_name,last_name,chart_number', 'events.actorUser:id,first_name,last_name', 'events.fromUser:id,first_name,last_name', 'events.toUser:id,first_name,last_name']);
        $canViewPatient = $this->capabilityResolver->can($user, 'patients.view', $tenantCtx, $branchCtx, $item->patient);

        return response()->json([
            'item' => $this->serializeItem($item, $canViewPatient),
            'events' => $item->events->map(fn ($ev) => [
                'id' => (int) $ev->id,
                'action' => $ev->event_action,
                'from_status' => $ev->from_status,
                'to_status' => $ev->to_status,
                'actor_name' => $ev->actorUser ? trim("{$ev->actorUser->first_name} {$ev->actorUser->last_name}") : 'System',
                'from_user_name' => $ev->fromUser ? trim("{$ev->fromUser->first_name} {$ev->fromUser->last_name}") : null,
                'to_user_name' => $ev->toUser ? trim("{$ev->toUser->first_name} {$ev->toUser->last_name}") : null,
                'note' => ($item->patient_id && ! $canViewPatient) ? null : $ev->note,
                'created_at' => $ev->created_at?->toIso8601String(),
            ])->values()->all(),
        ])->header('Cache-Control', 'no-store, private');
    }

    public function assignableStaff(Request $request, string $actionItem): JsonResponse
    {
        [$tenantCtx, $branchCtx, $user] = $this->resolveContext($request);
        $item = $this->findAuthorizedItem($actionItem, $tenantCtx, $branchCtx, $user, requireMutationCapability: true);

        if (! $this->canManageReassignment($user, $tenantCtx, $branchCtx)) {
            abort(403, 'UNAUTHORIZED_TASK_REASSIGNMENT');
        }

        $candidates = $this->recipientResolver->resolve(
            tenantId: (int) $tenantCtx->getTenantId(),
            branchId: (int) $branchCtx->getBranchId(),
            requiredCapabilities: [$item->required_capability],
            audienceMode: 'branch_team',
            patientId: $item->patient_id ? (int) $item->patient_id : null,
            actorUserId: null,
            suppressActor: false,
            includeOrgAdmins: true
        );

        return response()->json([
            'staff' => $candidates->map(fn (array $row) => [
                'id' => (int) $row['user']->id,
                'name' => trim("{$row['user']->first_name} {$row['user']->last_name}"),
                'role' => $row['role'],
            ])->values()->all(),
        ])->header('Cache-Control', 'no-store, private');
    }

    public function claim(Request $request, string $actionItem): JsonResponse
    {
        [$tenantCtx, $branchCtx, $user] = $this->resolveContext($request);
        $item = $this->findAuthorizedItem($actionItem, $tenantCtx, $branchCtx, $user, requireMutationCapability: true);
        $validated = $request->validate(['expected_version' => ['required', 'integer', 'min:1']]);

        $result = $this->actionItemService->claim(
            (int) $tenantCtx->getTenantId(),
            (int) $branchCtx->getBranchId(),
            (int) $item->id,
            $user,
            (int) $validated['expected_version']
        );

        return $this->mutationResponse($result, $user, $tenantCtx, $branchCtx);
    }

    public function release(Request $request, string $actionItem): JsonResponse
    {
        [$tenantCtx, $branchCtx, $user] = $this->resolveContext($request);
        $item = $this->findAuthorizedItem($actionItem, $tenantCtx, $branchCtx, $user, requireMutationCapability: true);

        $isCurrentOwner = (int) $item->currentOwnerId() === (int) $user->id;
        if (! $isCurrentOwner && ! $this->canManageReassignment($user, $tenantCtx, $branchCtx)) {
            abort(403, 'UNAUTHORIZED_TASK_RELEASE');
        }

        $validated = $request->validate([
            'expected_version' => ['required', 'integer', 'min:1'],
            'note' => ['nullable', 'string', 'max:500'],
        ]);

        $result = $this->actionItemService->release(
            (int) $tenantCtx->getTenantId(),
            (int) $branchCtx->getBranchId(),
            (int) $item->id,
            $user,
            (int) $validated['expected_version'],
            $validated['note'] ?? null
        );

        return $this->mutationResponse($result, $user, $tenantCtx, $branchCtx);
    }

    public function reassign(Request $request, string $actionItem): JsonResponse
    {
        [$tenantCtx, $branchCtx, $user] = $this->resolveContext($request);
        $item = $this->findAuthorizedItem($actionItem, $tenantCtx, $branchCtx, $user, requireMutationCapability: true);

        if (! $this->canManageReassignment($user, $tenantCtx, $branchCtx)) {
            abort(403, 'UNAUTHORIZED_TASK_REASSIGNMENT');
        }

        $validated = $request->validate([
            'target_user_id' => ['required', 'integer', 'min:1'],
            'expected_version' => ['required', 'integer', 'min:1'],
            'note' => ['nullable', 'string', 'max:500'],
        ]);

        $targetUser = User::withTrashed()->find((int) $validated['target_user_id']);
        if (! $targetUser) {
            return response()->json(['message' => 'Target staff member is not authorized in this branch.', 'error' => 'INVALID_REASSIGNMENT_TARGET'], 422);
        }

        $result = $this->actionItemService->reassign(
            (int) $tenantCtx->getTenantId(),
            (int) $branchCtx->getBranchId(),
            (int) $item->id,
            $user,
            $targetUser,
            (int) $validated['expected_version'],
            $validated['note'] ?? null
        );

        if (! empty($result['invalid_target'])) {
            return response()->json(['message' => 'Target staff member lacks active branch membership or required capability.', 'error' => 'INVALID_REASSIGNMENT_TARGET'], 422);
        }

        if ($result['ok']) {
            $updated = $result['item'];
            $this->dispatcher->dispatch([
                'tenant_id' => (int) $updated->tenant_id,
                'branch_id' => (int) $updated->branch_id,
                'event_type' => 'action_item.reassigned',
                'resource_type' => $updated->resource_type,
                'resource_id' => (int) $updated->resource_id,
                'patient_id' => $updated->patient_id ? (int) $updated->patient_id : null,
                'actor_user_id' => (int) $user->id,
                'specific_user_ids' => [(int) $targetUser->id],
                'action_item_id' => (int) $updated->id,
                'title' => 'Task Assigned to You',
                'body' => $updated->title,
                'body_redacted' => $updated->title,
                'action_label' => 'Open Task',
                'action_url' => "/app/notifications?tab=actions&task_id={$updated->id}",
                'dedup_base_key' => "action_item.reassigned:{$updated->id}:v{$updated->version}:u{$targetUser->id}",
            ]);
        }

        return $this->mutationResponse($result, $user, $tenantCtx, $branchCtx);
    }

    public function complete(Request $request, string $actionItem): JsonResponse
    {
        [$tenantCtx, $branchCtx, $user] = $this->resolveContext($request);
        $item = $this->findAuthorizedItem($actionItem, $tenantCtx, $branchCtx, $user, requireMutationCapability: true);
        $validated = $request->validate([
            'expected_version' => ['required', 'integer', 'min:1'],
            'note' => ['nullable', 'string', 'max:500'],
        ]);

        $result = $this->actionItemService->complete(
            (int) $tenantCtx->getTenantId(),
            (int) $branchCtx->getBranchId(),
            (int) $item->id,
            $user,
            (int) $validated['expected_version'],
            $validated['note'] ?? null
        );

        return $this->mutationResponse($result, $user, $tenantCtx, $branchCtx);
    }

    public function cancel(Request $request, string $actionItem): JsonResponse
    {
        [$tenantCtx, $branchCtx, $user] = $this->resolveContext($request);
        $item = $this->findAuthorizedItem($actionItem, $tenantCtx, $branchCtx, $user, requireMutationCapability: true);
        $validated = $request->validate([
            'expected_version' => ['required', 'integer', 'min:1'],
            'note' => ['nullable', 'string', 'max:500'],
        ]);

        $result = $this->actionItemService->cancel(
            (int) $tenantCtx->getTenantId(),
            (int) $branchCtx->getBranchId(),
            (int) $item->id,
            $user,
            (int) $validated['expected_version'],
            $validated['note'] ?? null
        );

        return $this->mutationResponse($result, $user, $tenantCtx, $branchCtx);
    }

    private function canManageReassignment(User $user, TenantContext $tenantCtx, BranchContext $branchCtx): bool
    {
        return in_array($tenantCtx->getRole(), ['org_owner', 'admin', 'branch_admin'], true)
            || $this->capabilityResolver->can($user, 'users.manage', $tenantCtx, $branchCtx);
    }

    /**
     * @return array{0: TenantContext, 1: BranchContext, 2: User}
     */
    private function resolveContext(Request $request): array
    {
        $user = $request->user();
        if (! $user || $user->isPlatformOperator() || (string) ($user->role ?? '') === 'system') {
            abort(403, 'UNAUTHORIZED');
        }

        $tenantCtx = TenantContext::require();
        $branchCtx = BranchContext::require();

        return [$tenantCtx, $branchCtx, $user];
    }

    private function findAuthorizedItem(
        string $rawId,
        TenantContext $tenantCtx,
        BranchContext $branchCtx,
        User $user,
        bool $requireMutationCapability = false
    ): ActionItem {
        if (! ctype_digit($rawId)) {
            abort(404);
        }

        $tenantId = (int) $tenantCtx->getTenantId();
        $branchId = (int) $branchCtx->getBranchId();

        // Uniform 404 prevents IDOR / cross-tenant / cross-branch resource enumeration
        $item = ActionItem::query()
            ->where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->find((int) $rawId);

        if (! $item) {
            abort(404);
        }

        $patient = $item->patient_id
            ? Patient::withoutGlobalScopes()->where('tenant_id', $tenantId)->find($item->patient_id)
            : null;

        $isOwner = (int) $item->assigned_user_id === (int) $user->id || (int) $item->claimed_by_user_id === (int) $user->id;
        $hasQueueCapability = $this->capabilityResolver->can($user, $item->required_capability, $tenantCtx, $branchCtx, $patient);

        if ($requireMutationCapability && ! $hasQueueCapability) {
            abort(403, 'MISSING_TASK_CAPABILITY');
        }

        if (! $requireMutationCapability && ! $hasQueueCapability && ! $isOwner) {
            abort(404);
        }

        if ($tenantCtx->getRole() === 'doctor' && $item->patient_id) {
            if (! $isOwner && ! $this->recipientResolver->isDoctorAssignedToPatient($tenantId, $branchId, (int) $item->patient_id, (int) $user->id)) {
                abort(404);
            }
        }

        return $item;
    }

    /**
     * @param  array{ok: bool, conflict?: bool, item: ActionItem}  $result
     */
    private function mutationResponse(array $result, User $user, TenantContext $tenantCtx, BranchContext $branchCtx): JsonResponse
    {
        $item = $result['item']->loadMissing(['assignedUser:id,first_name,last_name,role', 'claimedByUser:id,first_name,last_name,role', 'patient:id,first_name,last_name,chart_number']);
        $canViewPatient = $this->capabilityResolver->can($user, 'patients.view', $tenantCtx, $branchCtx, $item->patient);
        $serialized = $this->serializeItem($item, $canViewPatient);

        if (! empty($result['conflict'])) {
            return response()->json([
                'error' => 'OPTIMISTIC_LOCK_CONFLICT',
                'message' => 'This task was updated by another colleague. Latest task state loaded.',
                'item' => $serialized,
            ], 409)->header('Cache-Control', 'no-store, private');
        }

        return response()->json([
            'success' => true,
            'item' => $serialized,
        ])->header('Cache-Control', 'no-store, private');
    }

    /**
     * @return array<int, string>
     */
    private function resolvePermittedCapabilities(User $user, TenantContext $tenantCtx, BranchContext $branchCtx): array
    {
        $pool = ['appointments.manage_status', 'appointments.create', 'appointments.view', 'reminders.manage', 'billing.process_payment', 'billing.view'];

        return array_values(array_filter(
            $pool,
            fn (string $cap) => $this->capabilityResolver->can($user, $cap, $tenantCtx, $branchCtx)
        ));
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeItem(ActionItem $item, bool $canViewPatient): array
    {
        $patientName = null;
        if ($canViewPatient && $item->patient) {
            $patientName = trim("{$item->patient->first_name} {$item->patient->last_name}");
        }

        return [
            'id' => (int) $item->id,
            'branch_id' => (int) $item->branch_id,
            'queue_key' => $item->queue_key,
            'item_type' => $item->item_type,
            'resource_type' => $item->resource_type,
            'resource_id' => (int) $item->resource_id,
            'patient_id' => $canViewPatient ? $item->patient_id : null,
            'patient_name' => $patientName,
            'required_capability' => $item->required_capability,
            'priority' => $item->priority,
            'status' => $item->status,
            'ownership_mode' => $item->ownership_mode,
            'assigned_user_id' => $item->assigned_user_id,
            'assigned_user_name' => $item->assignedUser ? trim("{$item->assignedUser->first_name} {$item->assignedUser->last_name}") : null,
            'claimed_by_user_id' => $item->claimed_by_user_id,
            'claimed_by_user_name' => $item->claimedByUser ? trim("{$item->claimedByUser->first_name} {$item->claimedByUser->last_name}") : null,
            'title' => $item->title,
            'summary' => $canViewPatient ? $item->summary : null,
            'metadata' => is_array($item->metadata) ? $item->metadata : null,
            'destination_url' => $this->buildDestinationUrl($item),
            'due_at' => $item->due_at?->toIso8601String(),
            'escalated_at' => $item->escalated_at?->toIso8601String(),
            'completed_at' => $item->completed_at?->toIso8601String(),
            'version' => (int) $item->version,
            'created_at' => $item->created_at?->toIso8601String(),
        ];
    }

    private function buildDestinationUrl(ActionItem $item): string
    {
        return match ($item->resource_type) {
            'appointment' => "/app/calendar?appointment_id={$item->resource_id}&source=action_center",
            'availability_invitation' => "/app/follow-ups?tab=ready_to_schedule&invitation_id={$item->resource_id}",
            'clinical_follow_up' => "/app/follow-ups?section=clinical_recalls&followup_id={$item->resource_id}",
            'invoice' => "/app/billing/invoices/{$item->resource_id}",
            'notification_delivery' => '/app/follow-ups?section=email_log',
            default => '/app/notifications?tab=actions',
        };
    }
}
