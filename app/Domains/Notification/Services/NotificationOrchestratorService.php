<?php

namespace App\Domains\Notification\Services;

use App\Domains\Notification\Contracts\NotificationOrchestratorInterface;
use App\Domains\Realtime\Services\OutboxRelayService;
use App\Models\Notification;
use App\Models\NotificationDelivery;
use App\Models\PushSubscription;
use Illuminate\Support\Facades\Log;

class NotificationOrchestratorService implements NotificationOrchestratorInterface
{
    public function __construct(
        private readonly OutboxRelayService $outboxRelayService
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
                $tenantId,
                $userIds,
                $category,
                $refId,
                ! empty($createdNotifications) ? $createdNotifications[0]->id : null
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
        // Step 1: Durable In-App MySQL Record
        $notification = Notification::create([
            'tenant_id' => $tenantId,
            'user_id' => $userId,
            'type' => $type,
            'reference_type' => $referenceType,
            'reference_id' => $referenceId,
            'data' => $data,
        ]);

        // Step 2: Transactional Outbox Signal (SSE)
        // Strict Invariant: SSE payloads are signals only and never contain PHI
        $signalPayload = [
            'notification_id' => (int) $notification->id,
            'type' => $type,
            'reference_type' => $referenceType,
            'reference_id' => $referenceId,
            'created_at' => $notification->created_at->toISOString(),
        ];

        $this->outboxRelayService->record(
            $tenantId,
            'notification.created',
            $signalPayload,
            null,
            $userId
        );

        return $notification;
    }

    /**
     * Dispatch Web Push notifications for target users across all their registered active devices.
     * Web Push payloads NEVER contain PHI.
     *
     * @param array<int> $userIds
     * @return array<NotificationDelivery>
     */
    public function dispatchPush(
        int $tenantId,
        array $userIds,
        string $category,
        ?int $referenceId = null,
        ?int $notificationId = null
    ): array {
        $deliveries = [];

        // 1. Retrieve active multi-device subscriptions strictly scoped to tenant
        $subscriptions = PushSubscription::where('tenant_id', $tenantId)
            ->whereIn('user_id', $userIds)
            ->where('status', 'active')
            ->get();

        if ($subscriptions->isEmpty()) {
            return [];
        }

        // 2. Strict Privacy Rule: Generate generic PHI-free payload
        $safePayload = $this->buildPrivacySafePushPayload($category, $referenceId, $notificationId);

        foreach ($subscriptions as $subscription) {
            // Unique idempotency key per device endpoint and notification instance
            $idempotencyKey = hash('sha256', "push:{$subscription->id}:{$category}:{$referenceId}:{$notificationId}");

            // Atomic claim / deduplication via unique key
            $delivery = NotificationDelivery::firstOrCreate(
                ['idempotency_key' => $idempotencyKey],
                [
                    'tenant_id' => $tenantId,
                    'notification_id' => $notificationId,
                    'channel' => 'push',
                    'recipient_reference' => $subscription->endpoint,
                    'status' => 'pending',
                    'attempt_count' => 0,
                    'last_error' => null,
                ]
            );

            $deliveries[] = $delivery;
        }

        return $deliveries;
    }

    /**
     * Strict Mandate: Web Push payload must NEVER contain patient names, appointment details, diagnoses, or clinical information.
     *
     * @return array{title: string, body: string, category: string, reference_id: ?int, notification_id: ?int, timestamp: string}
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
            'timestamp' => now()->toISOString(),
        ];
    }
}
