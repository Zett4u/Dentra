<?php

namespace App\Jobs;

use App\Context\TenantContext;
use App\Domains\Notification\Catalog\NotificationEventCatalog;
use App\Domains\Notification\Services\ActionItemService;
use App\Domains\Notification\Services\NotificationOrchestratorService;
use App\Domains\Notification\Services\NotificationRecipientResolver;
use App\Models\Tenant;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\DB;

class EmitDomainNotificationsJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 3;

    public int $timeout = 60;

    /**
     * @param  array<string, mixed>  $payload
     */
    public function __construct(
        public readonly array $payload
    ) {
        $this->onConnection((string) config('notifications.queue_connection', config('queue.default', 'redis')));
        $this->onQueue((string) config('notifications.queue_name', 'notifications'));
        $this->afterCommit();
    }

    /**
     * @return array<int, int>
     */
    public function backoff(): array
    {
        return [15, 60];
    }

    public function handle(
        NotificationRecipientResolver $recipientResolver,
        NotificationOrchestratorService $orchestrator,
        ActionItemService $actionItemService
    ): void {
        $tenantId = (int) ($this->payload['tenant_id'] ?? 0);
        $branchId = (int) ($this->payload['branch_id'] ?? 0);
        $eventType = (string) ($this->payload['event_type'] ?? '');

        if ($tenantId <= 0 || $branchId <= 0 || $eventType === '') {
            return;
        }

        $tenant = Tenant::withoutGlobalScopes()->find($tenantId);
        if (! $tenant || $tenant->status !== 'active') {
            return;
        }

        $prevContext = TenantContext::current();
        TenantContext::set(new TenantContext(
            tenantId: (int) $tenant->id,
            tenantSlug: (string) ($tenant->slug ?? 'clinic'),
            tenantName: (string) ($tenant->name ?? 'Clinic'),
            status: (string) $tenant->status,
            userId: 0,
            role: 'system',
            timezone: (string) ($tenant->timezone ?? 'Asia/Manila'),
            currency: (string) ($tenant->currency ?? 'PHP'),
            tenant: $tenant
        ));

        $spec = NotificationEventCatalog::definition($eventType);
        $resourceType = $this->payload['resource_type'] ?? null;
        $resourceId = isset($this->payload['resource_id']) ? (int) $this->payload['resource_id'] : null;
        $patientId = isset($this->payload['patient_id']) ? (int) $this->payload['patient_id'] : null;
        $actorUserId = isset($this->payload['actor_user_id']) ? (int) $this->payload['actor_user_id'] : null;

        try {
            DB::transaction(function () use (
            $tenantId,
            $branchId,
            $eventType,
            $spec,
            $resourceType,
            $resourceId,
            $patientId,
            $actorUserId,
            $recipientResolver,
            $orchestrator,
            $actionItemService
        ): void {
            // Optional lifecycle closure of superseded/completed Action Items
            if (! empty($this->payload['close_action_items']) && $resourceType && $resourceId) {
                $close = $this->payload['close_action_items'];
                $actionItemService->closeByResource(
                    tenantId: $tenantId,
                    resourceType: (string) ($close['resource_type'] ?? $resourceType),
                    resourceId: (int) ($close['resource_id'] ?? $resourceId),
                    terminalStatus: (string) ($close['status'] ?? 'completed'),
                    actorUserId: $actorUserId,
                    note: $close['note'] ?? null,
                    itemTypes: $close['item_types'] ?? null
                );
            }

            // Optional shared Action Item creation / escalation (skip stale confirmation tasks if appointment already moved past pending_confirmation)
            $actionItemId = isset($this->payload['action_item_id']) ? (int) $this->payload['action_item_id'] : null;
            if (! empty($this->payload['action_item']) && $resourceType && $resourceId) {
                $aiSpec = $this->payload['action_item'];
                $skipOutOfOrder = false;
                if (($aiSpec['item_type'] ?? null) === 'appointment_confirmation' && $resourceType === 'appointment') {
                    $liveStatus = \App\Models\Appointment::withoutGlobalScopes()
                        ->where('tenant_id', $tenantId)
                        ->where('id', $resourceId)
                        ->value('status');
                    if ($liveStatus !== null && $liveStatus !== 'pending_confirmation') {
                        $skipOutOfOrder = true;
                    }
                }

                if (! $skipOutOfOrder) {
                    $actionItem = $actionItemService->createOrGetActive([
                        'tenant_id' => $tenantId,
                        'branch_id' => $branchId,
                        'queue_key' => $aiSpec['queue_key'],
                        'item_type' => $aiSpec['item_type'],
                        'resource_type' => $aiSpec['resource_type'] ?? $resourceType,
                        'resource_id' => (int) ($aiSpec['resource_id'] ?? $resourceId),
                        'patient_id' => $patientId,
                        'required_capability' => $aiSpec['required_capability'],
                        'priority' => $aiSpec['priority'] ?? $spec['priority'],
                        'status' => $aiSpec['status'] ?? 'open',
                        'ownership_mode' => $aiSpec['ownership_mode'] ?? 'hybrid',
                        'assigned_user_id' => $aiSpec['assigned_user_id'] ?? null,
                        'created_by_user_id' => $actorUserId,
                        'title' => $aiSpec['title'],
                        'summary' => $aiSpec['summary'] ?? null,
                        'dedup_key' => $aiSpec['dedup_key'],
                        'due_at' => $aiSpec['due_at'] ?? null,
                        'escalated_at' => $aiSpec['escalated_at'] ?? null,
                        'metadata' => $aiSpec['metadata'] ?? null,
                    ]);
                    $actionItemId = (int) $actionItem->id;
                }
            }

            $recipients = $recipientResolver->resolve(
                tenantId: $tenantId,
                branchId: $branchId,
                requiredCapabilities: $this->payload['required_capabilities'] ?? $spec['capabilities'],
                audienceMode: $this->payload['audience_mode'] ?? $spec['audience_mode'],
                patientId: $patientId,
                targetDoctorIds: $this->payload['target_doctor_ids'] ?? [],
                specificUserIds: $this->payload['specific_user_ids'] ?? [],
                actorUserId: $actorUserId,
                suppressActor: (bool) ($this->payload['suppress_actor'] ?? $spec['suppress_actor']),
                includeOrgAdmins: (bool) ($this->payload['include_org_admins'] ?? $spec['include_org_admins'])
            );

            if ($recipients->isEmpty()) {
                return;
            }

            $dedupBase = (string) ($this->payload['dedup_base_key'] ?? "{$eventType}:{$tenantId}:{$branchId}:{$resourceType}:{$resourceId}");
            $ttlDays = (int) ($this->payload['ttl_days'] ?? $spec['ttl_days']);
            $expiresAt = now()->addDays(max(1, $ttlDays))->toISOString();

            foreach ($recipients as $recipient) {
                $user = $recipient['user'];
                $canViewPatient = (bool) $recipient['can_view_patient_name'];

                $body = $canViewPatient
                    ? (string) ($this->payload['body'] ?? '')
                    : (string) ($this->payload['body_redacted'] ?? $this->payload['body'] ?? '');

                $data = array_filter([
                    'branch_id' => $branchId,
                    'category' => $this->payload['category'] ?? $spec['category'],
                    'priority' => $this->payload['priority'] ?? $spec['priority'],
                    'severity' => $this->payload['severity'] ?? $this->priorityToSeverity($this->payload['priority'] ?? $spec['priority']),
                    'title' => (string) ($this->payload['title'] ?? 'Clinic Update'),
                    'body' => $body,
                    'patient_id' => $canViewPatient ? $patientId : null,
                    'patient_name' => $canViewPatient ? ($this->payload['patient_name'] ?? null) : null,
                    'schedule_label' => $this->payload['schedule_label'] ?? null,
                    'schedule_due_date' => $this->payload['schedule_due_date'] ?? null,
                    'action_label' => $this->payload['action_label'] ?? null,
                    'action_url' => $actionItemId && str_contains($eventType, 'overdue')
                        ? "/app/notifications?tab=actions&task_id={$actionItemId}"
                        : ($this->payload['action_url'] ?? null),
                    'action_item_id' => $actionItemId,
                    'dedup_key' => substr(hash('sha256', "{$dedupBase}:u{$user->id}"), 0, 64),
                    'expires_at' => $expiresAt,
                ], fn ($v) => $v !== null);

                $notification = $orchestrator->dispatchInApp(
                    tenantId: $tenantId,
                    userId: (int) $user->id,
                    type: $eventType,
                    referenceType: $resourceType,
                    referenceId: $resourceId,
                    data: $data
                );

                $eventCategory = (string) ($this->payload['category'] ?? $spec['category']);
                $excludedEvents = (array) config('notifications.web_push.excluded_events', []);
                $eligibleCategories = (array) config('notifications.web_push.eligible_categories', []);

                if (
                    ! in_array($eventType, $excludedEvents, true)
                    && in_array($eventCategory, $eligibleCategories, true)
                ) {
                    $orchestrator->dispatchPush(
                        tenantId: $tenantId,
                        userIds: [(int) $user->id],
                        category: $eventCategory,
                        referenceId: $resourceId,
                        notificationId: (int) $notification->id,
                        branchId: $branchId,
                        respectPreferences: true,
                        priority: (string) ($data['priority'] ?? $spec['priority'] ?? 'normal')
                    );
                }
            }
        });
        } finally {
            if ($prevContext !== null) {
                TenantContext::set($prevContext);
            } else {
                TenantContext::clear();
            }
        }
    }

    private function priorityToSeverity(string $priority): string
    {
        return match ($priority) {
            'urgent' => 'urgent',
            'high' => 'warning',
            default => 'info',
        };
    }
}
