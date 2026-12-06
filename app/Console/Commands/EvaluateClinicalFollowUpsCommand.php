<?php

namespace App\Console\Commands;

use App\Domains\Notification\Services\ActionItemService;
use App\Domains\Notification\Services\DomainNotificationDispatcher;
use App\Models\ActionItem;
use App\Models\ClinicalFollowUp;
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
            $today = CarbonImmutable::now('UTC')->toDateString();
            $soonCutoff = CarbonImmutable::now('UTC')->addDay()->toDateString();
            $chunkSize = (int) config('notifications.scheduler_chunk_size', 100);
            $count = 0;

            ClinicalFollowUp::withoutGlobalScopes()
                ->with(['patient' => fn ($q) => $q->withoutGlobalScope(\App\Scopes\TenantScope::class)])
                ->whereNotIn('status', ['completed', 'declined', 'cancelled'])
                ->whereNull('linked_appointment_id')
                ->where('recommended_due_date', '<=', $soonCutoff)
                ->chunkById($chunkSize, function ($rows) use ($dryRun, $today, $actionItemService, $dispatcher, &$count): void {
                    foreach ($rows as $followUp) {
                        $dueStr = $followUp->recommended_due_date instanceof \DateTimeInterface
                            ? $followUp->recommended_due_date->format('Y-m-d')
                            : substr((string) $followUp->recommended_due_date, 0, 10);

                        $isOverdue = $dueStr < $today;
                        $count++;

                        if ($dryRun) {
                            continue;
                        }

                        if ($isOverdue) {
                            $existingTask = ActionItem::withoutGlobalScopes()
                                ->where('tenant_id', (int) $followUp->tenant_id)
                                ->where('resource_type', 'clinical_follow_up')
                                ->where('resource_id', (int) $followUp->id)
                                ->whereIn('status', ActionItem::ACTIVE_STATUSES)
                                ->first();

                            if ($existingTask && $existingTask->status !== 'overdue') {
                                $actionItemService->escalateOverdue($existingTask, now(), 'Clinical follow-up passed recommended due date.');
                            }
                        }

                        $dispatcher->dispatchClinicalFollowUpEvent(
                            $followUp,
                            $isOverdue ? 'followup.overdue' : 'followup.due_soon',
                            ['sync' => true]
                        );
                    }
                });

            $this->info("Evaluated {$count} due/overdue clinical follow-ups.");

            return self::SUCCESS;
        } finally {
            $lock?->release();
        }
    }
}
