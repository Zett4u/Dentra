<?php

namespace App\Domains\Notification\Contracts;

use App\Models\Notification;
use App\Models\NotificationDelivery;

interface NotificationOrchestratorInterface
{
    /**
     * Handle a domain event and orchestrate deliveries across In-App, Push, and External Reminders.
     * Domains must never call sendSms(), sendEmail(), or sendPush() directly.
     *
     * @param array{
     *     tenant_id: int,
     *     event_name: string,
     *     reference_type?: ?string,
     *     reference_id?: ?int,
     *     user_ids?: array<int>,
     *     patient_id?: ?int,
     *     category?: string,
     *     data?: array<string, mixed>,
     *     external_reminder?: ?array<string, mixed>
     * } $event
     * @return array{
     *     in_app: array<Notification>,
     *     push_deliveries: array<NotificationDelivery>,
     *     reminder_handled: bool
     * }
     */
    public function handleDomainEvent(array $event): array;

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
    ): Notification;

    /**
     * Dispatch Web Push notifications for target users across their active devices.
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
    ): array;
}
