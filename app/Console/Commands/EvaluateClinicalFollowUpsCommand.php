<?php

namespace App\Console\Commands;

use App\Domains\Notification\Services\ActionItemService;
use App\Domains\Notification\Services\DomainNotificationDispatcher;
use App\Domains\Notification\Services\NotificationRecipientResolver;
use App\Models\ActionItem;
use App\Models\ClinicalFollowUp;
use App\Models\Notification;
use App\Models\TenantMembership;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Cache;

class EvaluateClinicalFollowUpsCommand extends Command
{
    protected $signature = 'followups:evaluate-clinical
        {--dry-run : Preview due/overdue clinical recalls without mutating}';

    protected $description = 'Emit due-soon and overdue notifications/Action Items for active clinical follow-up recalls.';

    public function handle(
        ActionItemService $actionItemService,
        NotificationRecipientResolver $recipientResolver,
        DomainNotificationDispatcher $dispatcher
    ): int {
        $dryRun = (bool) $this->option('dry-run');
        $lock = null;

        if (! $dryRun) {
            $lock = Cache::lock('scheduler:clinical_followups', (int) config('notifications.scheduler_lock_seconds', 300));
            if (! $lock->get()) {
                return self::SUCCESS;
            }
        }

        try {
            // Query broadly (+2d UTC) then evaluate exact clinic/branch local date per row.
            $broadCutoff = CarbonImmutable::now('UTC')->addDays(2)->toDateString();
            $chunkSize = (int) config('notifications.scheduler_chunk_size', 100);
            $count = 0;

            ClinicalFollowUp::withoutGlobalScopes()
                ->with([
                    'patient' => fn ($q) => $q->withoutGlobalScope(\App\Scopes\TenantScope::class),
                    'branch' => fn ($q) => $q->withoutGlobalScope(\App\Scopes\TenantScope::class),
                    'tenant',
                ])
                ->whereNotIn('status', ['completed', 'declined', 'cancelled'])
                ->whereNull('linked_appointment_id')
                ->where('recommended_due_date', '<=', $broadCutoff)
                ->chunkById($chunkSize, function ($rows) use ($dryRun, $actionItemService, $recipientResolver, $dispatcher, &$count): void {
                    foreach ($rows as $followUp) {
                        $tz = $followUp->branch?->getTimezone()
                            ?? ($followUp->tenant?->timezone ?: 'Asia/Manila');
                        $localNow = CarbonImmutable::now($tz);
                        $localToday = $localNow->toDateString();
                        $localTomorrow = $localNow->addDay()->toDateString();

                        $dueStr = $followUp->recommended_due_date instanceof \DateTimeInterface
                            ? $followUp->recommended_due_date->format('Y-m-d')
                            : substr((string) $followUp->recommended_due_date, 0, 10);

                        if ($dueStr > $localTomorrow) {
                            continue;
                        }

                        $isOverdue = $dueStr < $localToday;
                        $count++;

                        if ($dryRun) {
                            continue;
                        }

                        $tenantId = (int) $followUp->tenant_id;
                        $eventType = $isOverdue ? 'followup.overdue' : 'followup.due_soon';

                        // Do not recreate a task that staff already completed for this same due cycle.
                        $alreadyCompletedSameCycle = ActionItem::withoutGlobalScopes()
                            ->where('tenant_id', $tenantId)
                            ->where('resource_type', 'clinical_follow_up')
                            ->where('resource_id', (int) $followUp->id)
                            ->where('item_type', 'clinical_followup_outreach')
                            ->where('status', 'completed')
                            ->where(function ($q) use ($dueStr, $followUp): void {
                                $q->where('metadata->due_date', $dueStr);
                                if ($followUp->updated_at) {
                                    $q->orWhere('completed_at', '>=', $followUp->updated_at);
                                }
                            })
                            ->exists();

                        if ($alreadyCompletedSameCycle) {
                            continue;
                        }

                        $existingTask = ActionItem::withoutGlobalScopes()
                            ->where('tenant_id', $tenantId)
                            ->where('resource_type', 'clinical_follow_up')
                            ->where('resource_id', (int) $followUp->id)
                            ->whereIn('status', ActionItem::ACTIVE_STATUSES)
                            ->first();

                        if ($existingTask && $isOverdue && $existingTask->status !== 'overdue') {
                            $existingTask = $actionItemService->escalateOverdue($existingTask, now(), 'Clinical follow-up passed recommended due date.');
                        }

                        $alreadyNotifiedStage = Notification::withoutGlobalScopes()
                            ->where('tenant_id', $tenantId)
                            ->where('type', $eventType)
                            ->where('reference_type', 'clinical_follow_up')
                            ->where('reference_id', (int) $followUp->id)
                            ->where('data->schedule_due_date', $dueStr)
                            ->exists();

                        if ($alreadyNotifiedStage && $existingTask) {
                            continue;
                        }

                        $validatedAssigneeId = $this->resolveValidatedAssignee($followUp, $recipientResolver);

                        $actionItemSpec = [
                            'queue_key' => 'clinical_recall',
                            'item_type' => 'clinical_followup_outreach',
                            'required_capability' => 'reminders.manage',
                            'priority' => $isOverdue ? 'urgent' : 'normal',
                            'status' => $isOverdue ? 'overdue' : 'open',
                            'escalated_at' => $isOverdue ? now() : null,
                            'title' => $isOverdue ? "Overdue recall — {$dueStr}" : "Clinical recall due — {$dueStr}",
                            'summary' => 'Clinical recall outreach scheduled.',
                            'dedup_key' => "clinical_recall:{$tenantId}:{$followUp->id}",
                            'due_at' => $followUp->recommended_due_date,
                            'assigned_user_id' => $validatedAssigneeId,
                            'metadata' => [
                                'due_date' => $dueStr,
                                'stage' => $isOverdue ? 'overdue' : 'due_soon',
                            ],
                        ];

                        $dispatcher->dispatchClinicalFollowUpEvent(
                            $followUp,
                            $eventType,
                            [
                                'sync' => true,
                                'action_item' => $actionItemSpec,
                                'action_item_id' => $existingTask ? (int) $existingTask->id : null,
                                'schedule_due_date' => $dueStr,
                            ]
                        );
                    }
                });

            $this->info("Evaluated {$count} due/overdue clinical follow-ups.");

            return self::SUCCESS;
        } finally {
            $lock?->release();
        }
    }

    private function resolveValidatedAssignee(
        ClinicalFollowUp $followUp,
        NotificationRecipientResolver $recipientResolver
    ): ?int {
        $candidateId = $followUp->responsible_user_id ? (int) $followUp->responsible_user_id : null;
        if (! $candidateId) {
            return null;
        }

        $user = User::find($candidateId);
        if (! $user) {
            return null;
        }

        $tenantId = (int) $followUp->tenant_id;
        $branchId = (int) $followUp->branch_id;

        if (! $recipientResolver->authorizeUserForBranch($user, $tenantId, $branchId, ['reminders.manage', 'appointments.create'])) {
            return null;
        }

        $membershipRole = TenantMembership::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('user_id', $candidateId)
            ->where('status', 'active')
            ->whereNull('revoked_at')
            ->value('role');

        if ($membershipRole === 'doctor' && ! $recipientResolver->isDoctorAssignedToPatient(
            $tenantId,
            $branchId,
            (int) $followUp->patient_id,
            $candidateId
        )) {
            return null;
        }

        return $candidateId;
    }
}
