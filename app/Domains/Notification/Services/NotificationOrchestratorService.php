<?php

namespace App\Domains\Notification\Services;

use App\Domains\Notification\Contracts\NotificationOrchestratorInterface;
use App\Domains\Realtime\Contracts\RedisStreamServiceInterface;
use App\Domains\Realtime\Services\OutboxRelayService;
use App\Jobs\ProcessPushDeliveryJob;
use App\Models\Notification;
use App\Models\NotificationDelivery;
use App\Models\PushSubscription;
use App\Models\UserNotificationPreference;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class NotificationOrchestratorService implements NotificationOrchestratorInterface
{
    public function __construct(
        private readonly OutboxRelayService $outboxRelayService,
        private readonly ?RedisStreamServiceInterface $redisStreamService = null
    ) {}

    /**
     * Handle a domain event and orchestrate deliveries across In-App, Push, and External Reminders.
     * Centralized policy evaluation prevents domain services from manually calling external channels.
     */
    public function handleDomainEvent(array $event): array
    {
        $tenantId = (int) $event['tenant_id'];
        $eventName = (string) $event['event_name'];
        $userIds = $event['user_ids'] ?? [];
        $refType = $event['reference_type'] ?? null;
        $refId = isset($event['reference_id']) ? (int) $event['reference_id'] : null;
        $category = $event['category'] ?? 'general';
        $data = $event['data'] ?? [];

        $createdNotifications = [];
        $createdPushDeliveries = [];

        // 1. In-App Notifications & SSE Signals
        foreach ($userIds as $userId) {
            $notification = $this->dispatchInApp(
                $tenantId,
                (int) $userId,
                $eventName,
                $refType,
                $refId,
                $data
            );
            $createdNotifications[] = $notification;
        }

        // 2. Web Push Notifications
        // Push delivery policy evaluates user preferences, active subscriptions, and privacy constraints.
        // It does NOT use SSE connection presence as the authoritative rule.
        if (! empty($userIds)) {
            $pushDeliveries = $this->dispatchPush(
                tenantId: $tenantId,
                userIds: $userIds,
                category: $category,
                referenceId: $refId,
                notificationId: ! empty($createdNotifications) ? $createdNotifications[0]->id : null,
                priority: (string) ($data['priority'] ?? 'normal')
            );
            $createdPushDeliveries = array_merge($createdPushDeliveries, $pushDeliveries);
        }

        // 3. External Patient Reminders
        $reminderHandled = false;
        if (! empty($event['external_reminder'])) {
            // Handled via Reminder Engine
            $reminderHandled = true;
        }

        return [
            'in_app' => $createdNotifications,
            'push_deliveries' => $createdPushDeliveries,
            'reminder_handled' => $reminderHandled,
        ];
    }

    /**
     * Dispatch an in-app notification with durable MySQL history and SSE outbox signal.
     */
    public function dispatchInApp(
        int $tenantId,
        int $userId,
        string $type,
        ?string $referenceType = null,
        ?int $referenceId = null,
        array $data = []
    ): Notification {
        $branchId = isset($data['branch_id']) && (int) $data['branch_id'] > 0
            ? (int) $data['branch_id']
            : null;
        $category = isset($data['category']) ? (string) $data['category'] : 'general';
        $priority = isset($data['priority']) ? (string) $data['priority'] : 'normal';
        $actionItemId = isset($data['action_item_id']) && (int) $data['action_item_id'] > 0
            ? (int) $data['action_item_id']
            : null;
        $dedupKey = isset($data['dedup_key']) && $data['dedup_key'] !== ''
            ? substr((string) $data['dedup_key'], 0, 64)
            : null;
        $expiresAt = isset($data['expires_at']) ? $data['expires_at'] : null;

        if ($dedupKey !== null) {
            $existing = Notification::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('user_id', $userId)
                ->where('dedup_key', $dedupKey)
                ->first();

            if ($existing) {
                return $existing;
            }
        }

        // Step 1: Durable In-App MySQL Record (isolated savepoint prevents concurrent uq_notif_recipient_dedup from aborting sibling recipients)
        try {
            $notification = DB::transaction(fn () => Notification::create([
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'user_id' => $userId,
                'type' => $type,
                'category' => $category,
                'priority' => $priority,
                'dedup_key' => $dedupKey,
                'reference_type' => $referenceType,
                'reference_id' => $referenceId,
                'action_item_id' => $actionItemId,
                'data' => $data,
                'expires_at' => $expiresAt,
            ]));
        } catch (\Illuminate\Database\QueryException $e) {
            if ($dedupKey !== null) {
                $winner = Notification::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('user_id', $userId)
                    ->where('dedup_key', $dedupKey)
                    ->lockForUpdate()
                    ->first();

                if ($winner) {
                    return $winner;
                }
            }

            throw $e;
        }

        // Step 2: Transactional Outbox Signal (SSE)
        // Strict Invariant: SSE payloads are signals only and never contain PHI
        $signalPayload = array_filter([
            'notification_id' => (int) $notification->id,
            'branch_id' => $branchId,
            'action_item_id' => $actionItemId,
            'type' => $type,
            'category' => $category,
            'priority' => $priority,
            'reference_type' => $referenceType,
            'reference_id' => $referenceId,
            'created_at' => ($notification->created_at ?? now())->toISOString(),
        ], fn ($value) => $value !== null);

        $sseEvent = $this->outboxRelayService->record(
            $tenantId,
            'notification.created',
            $signalPayload,
            $branchId,
            $userId
        );

        DB::afterCommit(function () use ($tenantId, $userId, $branchId, $sseEvent): void {
            Cache::forget("inertia:unread:{$tenantId}:{$userId}:0");
            if ($branchId !== null) {
                Cache::forget("inertia:unread:{$tenantId}:{$userId}:{$branchId}");
            }

            OutboxRelayService::publishImmediate($this->redisStreamService, $sseEvent);
        });

        return $notification;
    }

    /**
     * Dispatch Web Push notifications for target users across all their registered active devices.
     * Web Push payloads NEVER contain PHI.
     *
     * @param  array<int>  $userIds
     * @return array<NotificationDelivery>
     */
    public function dispatchPush(
        int $tenantId,
        array $userIds,
        string $category,
        ?int $referenceId = null,
        ?int $notificationId = null,
        ?int $branchId = null,
        bool $respectPreferences = true,
        string $priority = 'normal'
    ): array {
        $deliveries = [];

        // 1. Retrieve active multi-device subscriptions strictly scoped to tenant
        $subscriptions = PushSubscription::query()
            ->where('tenant_id', $tenantId)
            ->whereIn('user_id', $userIds)
            ->active()
            ->with(['user' => fn ($q) => $q->withTrashed()])
            ->get();

        if ($subscriptions->isEmpty()) {
            return [];
        }

        // 2. Strict Privacy Rule: Build generic PHI-free payload reference
        $this->buildPrivacySafePushPayload($category, $referenceId, $notificationId);
        $preferenceCache = [];
        $pushDispatchEnabled = (bool) config('notifications.web_push.enabled', false);

        foreach ($subscriptions as $subscription) {
            $user = $subscription->user;
            if (! $user || $user->deleted_at !== null || ($user->status ?? '') !== 'active' || $user->isPlatformOperator()) {
                continue;
            }

            if ($respectPreferences) {
                $uid = (int) $subscription->user_id;
                if (! array_key_exists($uid, $preferenceCache)) {
                    $preferenceCache[$uid] = UserNotificationPreference::isPushEnabledForCategory(
                        $tenantId,
                        $uid,
                        $category,
                        $priority
                    );
                }
                if (! $preferenceCache[$uid]) {
                    continue;
                }
            }

            // Unique idempotency key per device endpoint and notification instance
            $idempotencyKey = hash('sha256', "push:{$subscription->id}:{$category}:{$referenceId}:{$notificationId}");

            // Atomic claim / deduplication via unique key
            $delivery = NotificationDelivery::firstOrCreate(
                ['idempotency_key' => $idempotencyKey],
                [
                    'tenant_id' => $tenantId,
                    'branch_id' => $branchId,
                    'notification_id' => $notificationId,
                    'push_subscription_id' => (int) $subscription->id,
                    'channel' => 'push',
                    'event_type' => $category,
                    'resource_id' => $referenceId,
                    'recipient_reference' => mb_substr((string) $subscription->endpoint, 0, 255),
                    'status' => 'pending',
                    'attempt_count' => 0,
                    'last_error' => null,
                ]
            );

            if ($delivery->wasRecentlyCreated && $pushDispatchEnabled) {
                ProcessPushDeliveryJob::dispatch((int) $delivery->id, $tenantId);
            }

            $deliveries[] = $delivery;
        }

        return $deliveries;
    }

    /**
     * Strict Mandate: Web Push payload must NEVER contain patient names, appointment details, diagnoses, or clinical information.
     *
     * @return array{title: string, body: string, category: string, reference_id: ?int, notification_id: ?int, click_url: string, timestamp: string}
     */
    public function buildPrivacySafePushPayload(
        string $category,
        ?int $referenceId = null,
        ?int $notificationId = null
    ): array {
        return [
            'title' => 'New Clinic Update',
            'body' => 'You have a new update in Xoftware Clinic.',
            'category' => $category,
            'reference_id' => $referenceId,
            'notification_id' => $notificationId,
            'click_url' => $notificationId ? "/app/notifications?open={$notificationId}" : '/app/notifications',
            'timestamp' => now()->toISOString(),
        ];
    }
}
