<?php

namespace App\Console\Commands;

use App\Domains\Notification\Services\ActionItemService;
use App\Domains\Notification\Services\DomainNotificationDispatcher;
use App\Domains\Notification\Services\NotificationRecipientResolver;
use App\Models\ActionItem;
use App\Models\Notification;
use App\Models\PatientAvailabilityInvitation;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

class EvaluateAvailabilityInvitationsCommand extends Command
{
    protected $signature = 'availability:evaluate-followups
        {--dry-run : Preview eligible invitations without creating tasks or notifications}';

    protected $description = 'Evaluate unanswered availability invitations at 72h (Day 3), 168h (Day 7 overdue), and expiration windows using UTC elapsed time.';

    public function handle(
        ActionItemService $actionItemService,
        NotificationRecipientResolver $recipientResolver,
        DomainNotificationDispatcher $dispatcher
    ): int {
        $dryRun = (bool) $this->option('dry-run');
        $lock = null;

        if (! $dryRun) {
            $lock = Cache::lock('scheduler:availability_followups', (int) config('notifications.scheduler_lock_seconds', 300));
            if (! $lock->get()) {
                $this->info('Skipped availability evaluation: lock held by another worker.');

                return self::SUCCESS;
            }
        }

        try {
            $nowUtc = CarbonImmutable::now('UTC');
            $day3Cutoff = $nowUtc->subHours((int) config('notifications.availability_day3_hours', 72));
            $day7Cutoff = $nowUtc->subHours((int) config('notifications.availability_day7_hours', 168));
            $chunkSize = (int) config('notifications.scheduler_chunk_size', 100);

            $stats = ['expired' => 0, 'day3' => 0, 'day7' => 0];

            PatientAvailabilityInvitation::withoutGlobalScopes()
                ->with(['patient' => fn ($q) => $q->withoutGlobalScope(\App\Scopes\TenantScope::class)])
                ->where('status', PatientAvailabilityInvitation::STATUS_PENDING)
                ->whereNull('revoked_at')
                ->whereNull('used_at')
                ->where(function ($q) use ($nowUtc, $day3Cutoff): void {
                    $q->where('expires_at', '<=', $nowUtc)
                        ->orWhere('created_at', '<=', $day3Cutoff);
                })
                ->chunkById($chunkSize, function ($invitations) use (
                    $dryRun,
                    $nowUtc,
                    $day3Cutoff,
                    $day7Cutoff,
                    $actionItemService,
                    $recipientResolver,
                    $dispatcher,
                    &$stats
                ): void {
                    foreach ($invitations as $invitation) {
                        $expiresAt = $invitation->expires_at ? CarbonImmutable::parse($invitation->expires_at, 'UTC') : null;
                        $createdAt = CarbonImmutable::parse($invitation->created_at, 'UTC');
                        $isExpired = $expiresAt !== null && $expiresAt->lessThanOrEqualTo($nowUtc);

                        // Separate token security expiration from Day-7 (168h) overdue staff escalation:
                        // Standard 7-day tokens expire at exact 168h; evaluate Day-7 escalation and expire token safely.
                        if ($createdAt->lessThanOrEqualTo($day7Cutoff)) {
                            $stats['day7']++;
                            if ($isExpired) {
                                $stats['expired']++;
                            }
                            if (! $dryRun) {
                                $this->handleDay7Overdue($invitation, $isExpired, $actionItemService, $recipientResolver, $dispatcher);
                            }

                            continue;
                        }

                        if ($isExpired) {
                            $stats['expired']++;
                            if (! $dryRun) {
                                $this->handleExpired($invitation, $dispatcher);
                            }

                            continue;
                        }

                        if ($createdAt->lessThanOrEqualTo($day3Cutoff)) {
                            $stats['day3']++;
                            if (! $dryRun) {
                                $this->handleDay3FollowUp($invitation, $actionItemService, $recipientResolver, $dispatcher);
                            }
                        }
                    }
                });

            $this->info("Availability follow-up evaluation complete: expired={$stats['expired']}, day3={$stats['day3']}, day7={$stats['day7']}.");

            return self::SUCCESS;
        } finally {
            $lock?->release();
        }
    }

    private function handleExpired(
        PatientAvailabilityInvitation $invitation,
        DomainNotificationDispatcher $dispatcher
    ): void {
        $transitioned = DB::transaction(function () use ($invitation): ?PatientAvailabilityInvitation {
            $locked = PatientAvailabilityInvitation::withoutGlobalScopes()
                ->lockForUpdate()
                ->find($invitation->id);

            if (! $locked || $locked->status !== PatientAvailabilityInvitation::STATUS_PENDING || $locked->revoked_at !== null || $locked->used_at !== null) {
                return null;
            }

            $locked->update(['status' => PatientAvailabilityInvitation::STATUS_EXPIRED]);

            return $locked->fresh();
        });

        if ($transitioned) {
            $dispatcher->dispatchAvailabilityEvent($transitioned, 'availability.expired', null, ['sync' => true]);
        }
    }

    private function handleDay3FollowUp(
        PatientAvailabilityInvitation $invitation,
        ActionItemService $actionItemService,
        NotificationRecipientResolver $recipientResolver,
        DomainNotificationDispatcher $dispatcher
    ): void {
        $locked = DB::transaction(function () use ($invitation): ?PatientAvailabilityInvitation {
            $row = PatientAvailabilityInvitation::withoutGlobalScopes()
                ->lockForUpdate()
                ->find($invitation->id);

            if (! $row || $row->status !== PatientAvailabilityInvitation::STATUS_PENDING || $row->revoked_at !== null || $row->used_at !== null) {
                return null;
            }

            return $row;
        });

        if (! $locked) {
            return;
        }

        $tenantId = (int) $locked->tenant_id;
        $branchId = (int) $locked->branch_id;

        if ($this->isStageAlreadyHandled($tenantId, (int) $locked->id, 'availability.unanswered_day3')) {
            return;
        }

        $actionItemId = null;
        if (! $this->hasCompletedTaskForInvitation($tenantId, (int) $locked->id)) {
            $assignedDoctorId = $this->resolveAuthorizedAssignedUser($locked, $recipientResolver);
            $item = $actionItemService->createOrGetActive([
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'queue_key' => 'availability_followup',
                'item_type' => 'availability_unanswered',
                'resource_type' => 'availability_invitation',
                'resource_id' => (int) $locked->id,
                'patient_id' => (int) $locked->patient_id,
                'required_capability' => 'appointments.create',
                'priority' => 'high',
                'ownership_mode' => 'hybrid',
                'assigned_user_id' => $assignedDoctorId,
                'title' => 'Day 3 follow-up: unanswered availability invitation',
                'summary' => 'Patient has not responded after 72 hours.',
                'dedup_key' => "avail_followup:{$tenantId}:{$locked->id}",
                'due_at' => CarbonImmutable::parse($locked->created_at, 'UTC')->addHours(168),
                'metadata' => [
                    'invitation_id' => (int) $locked->id,
                    'stage' => 'day3_72h',
                ],
            ]);
            $actionItemId = (int) $item->id;
        }

        if ($actionItemId !== null) {
            $dispatcher->dispatchAvailabilityEvent($locked, 'availability.unanswered_day3', null, [
                'sync' => true,
                'action_item_id' => $actionItemId,
            ]);
        }
    }

    private function handleDay7Overdue(
        PatientAvailabilityInvitation $invitation,
        bool $markExpired,
        ActionItemService $actionItemService,
        NotificationRecipientResolver $recipientResolver,
        DomainNotificationDispatcher $dispatcher
    ): void {
        $locked = DB::transaction(function () use ($invitation, $markExpired): ?PatientAvailabilityInvitation {
            $row = PatientAvailabilityInvitation::withoutGlobalScopes()
                ->lockForUpdate()
                ->find($invitation->id);

            if (! $row || $row->status !== PatientAvailabilityInvitation::STATUS_PENDING || $row->revoked_at !== null || $row->used_at !== null) {
                return null;
            }

            if ($markExpired) {
                $row->update(['status' => PatientAvailabilityInvitation::STATUS_EXPIRED]);
            }

            return $row->fresh();
        });

        if (! $locked) {
            return;
        }

        $tenantId = (int) $locked->tenant_id;
        $branchId = (int) $locked->branch_id;

        // Completed tasks must not be resurrected by the scheduler for the same invitation.
        if ($this->hasCompletedTaskForInvitation($tenantId, (int) $locked->id)) {
            return;
        }

        $assignedDoctorId = $this->resolveAuthorizedAssignedUser($locked, $recipientResolver);
        $item = $actionItemService->createOrGetActive([
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
            'queue_key' => 'availability_followup',
            'item_type' => 'availability_unanswered',
            'resource_type' => 'availability_invitation',
            'resource_id' => (int) $locked->id,
            'patient_id' => (int) $locked->patient_id,
            'required_capability' => 'appointments.create',
            'priority' => 'urgent',
            'ownership_mode' => 'hybrid',
            'assigned_user_id' => $assignedDoctorId,
            'title' => 'Day 7 overdue: unanswered availability invitation',
            'summary' => $markExpired
                ? '7-day availability token expired without response; escalated to branch team queue for re-invite.'
                : 'Invitation unanswered after 168 hours; escalated to branch team queue.',
            'dedup_key' => "avail_followup:{$tenantId}:{$locked->id}",
            'due_at' => CarbonImmutable::parse($locked->created_at, 'UTC')->addHours(168),
            'metadata' => [
                'invitation_id' => (int) $locked->id,
                'stage' => 'day7_168h_overdue',
                'token_expired' => $markExpired,
            ],
        ]);

        if ($item->status !== 'overdue' || $item->escalated_at === null) {
            $item = $actionItemService->escalateOverdue(
                $item,
                CarbonImmutable::now('UTC'),
                'Escalated automatically at 168 elapsed hours (Day 7).'
            );
        }

        if (! $this->isStageAlreadyHandled($tenantId, (int) $locked->id, 'availability.unanswered_day7_overdue')) {
            $dispatcher->dispatchAvailabilityEvent($locked, 'availability.unanswered_day7_overdue', null, [
                'sync' => true,
                'action_item_id' => (int) $item->id,
            ]);
        }
    }

    private function hasCompletedTaskForInvitation(int $tenantId, int $invitationId): bool
    {
        return ActionItem::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('resource_type', 'availability_invitation')
            ->where('resource_id', $invitationId)
            ->where('item_type', 'availability_unanswered')
            ->where('status', 'completed')
            ->exists();
    }

    private function isStageAlreadyHandled(int $tenantId, int $invitationId, string $eventType): bool
    {
        return Notification::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('type', $eventType)
            ->where('reference_type', 'availability_invitation')
            ->where('reference_id', $invitationId)
            ->exists();
    }

    private function resolveAuthorizedAssignedUser(
        PatientAvailabilityInvitation $invitation,
        NotificationRecipientResolver $recipientResolver
    ): ?int {
        $candidateId = $invitation->invited_by_user_id ? (int) $invitation->invited_by_user_id : null;
        if (! $candidateId) {
            return null;
        }

        $user = \App\Models\User::find($candidateId);
        if (! $user) {
            return null;
        }

        $branchOk = $recipientResolver->authorizeUserForBranch(
            $user,
            (int) $invitation->tenant_id,
            (int) $invitation->branch_id,
            ['appointments.create', 'appointments.view']
        );

        if (! $branchOk) {
            return null;
        }

        $tenantRole = \App\Models\TenantMembership::withoutGlobalScopes()
            ->where('tenant_id', (int) $invitation->tenant_id)
            ->where('user_id', $candidateId)
            ->where('status', 'active')
            ->whereNull('revoked_at')
            ->value('role');

        if ($tenantRole === 'doctor' && ! $recipientResolver->isDoctorAssignedToPatient(
            (int) $invitation->tenant_id,
            (int) $invitation->branch_id,
            (int) $invitation->patient_id,
            $candidateId
        )) {
            return null;
        }

        return $candidateId;
    }
}
