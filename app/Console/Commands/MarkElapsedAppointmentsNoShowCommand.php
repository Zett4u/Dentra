<?php

namespace App\Console\Commands;

use App\Domains\Appointment\Services\CalendarChangePublisher;
use App\Models\Appointment;
use App\Models\AppointmentStatusHistory;
use App\Models\Branch;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\WalkInIntake;
use App\Scopes\TenantScope;
use App\Services\Audit\SecurityAuditService;
use Carbon\CarbonImmutable;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class MarkElapsedAppointmentsNoShowCommand extends Command
{
    /** @var list<string> */
    private const ELIGIBLE_APPOINTMENT_STATUSES = [
        'pending_confirmation',
        'confirmed',
    ];

    /** @var list<string> */
    private const BLOCKING_VISIT_STATUSES = [
        'open',
        'completed',
        'interrupted',
    ];

    /** @var list<string> */
    private const BLOCKING_QUEUE_TICKET_STATUSES = [
        'pending',
        'waiting',
        'current',
        'done',
    ];

    /** @var list<string> */
    private const BLOCKING_WALK_IN_STATUSES = [
        'pending_intake',
        'queued',
        'completed',
    ];

    protected $signature = 'appointments:mark-elapsed-no-show
        {--tenant= : Optional tenant ID to scope processing}
        {--branch= : Optional branch ID to scope processing}
        {--dry-run : Preview elapsed appointments without mutating}';

    protected $description = 'Transition past-day unarrived appointments (pending_confirmation, confirmed) without an active/interrupted/completed visit, queue ticket, or walk-in arrival to no_show with an immutable status history audit record.';

    public function handle(
        CalendarChangePublisher $changePublisher,
        SecurityAuditService $auditService
    ): int {
        $tenantOption = $this->option('tenant');
        $branchOption = $this->option('branch');
        $dryRun = (bool) $this->option('dry-run');

        $branchesQuery = Branch::withoutGlobalScope(TenantScope::class)->where('status', 'active');
        if ($tenantOption !== null && $tenantOption !== '') {
            $branchesQuery->where('tenant_id', (int) $tenantOption);
        }
        if ($branchOption !== null && $branchOption !== '') {
            $branchesQuery->where('id', (int) $branchOption);
        }

        $branches = $branchesQuery->get();
        $tenantTimezones = Tenant::query()
            ->whereIn('id', $branches->pluck('tenant_id')->unique()->all())
            ->pluck('timezone', 'id');

        $transitionedCount = 0;

        foreach ($branches as $branch) {
            $timezone = $this->resolveBranchTimezone($branch, $tenantTimezones->get($branch->tenant_id));
            $today = CarbonImmutable::now($timezone)->toDateString();

            Appointment::withoutGlobalScope(TenantScope::class)
                ->where('tenant_id', $branch->tenant_id)
                ->where('branch_id', $branch->id)
                ->whereIn('status', self::ELIGIBLE_APPOINTMENT_STATUSES)
                ->where('appointment_day', '<', $today)
                ->whereDoesntHave('visits', function ($q): void {
                    $q->withoutGlobalScope(TenantScope::class)
                        ->whereIn('status', self::BLOCKING_VISIT_STATUSES);
                })
                ->whereDoesntHave('queueTickets', function ($q): void {
                    $q->withoutGlobalScope(TenantScope::class)
                        ->whereIn('status', self::BLOCKING_QUEUE_TICKET_STATUSES);
                })
                ->whereDoesntHave('walkInIntakes', function ($q): void {
                    $q->withoutGlobalScope(TenantScope::class)
                        ->whereIn('intake_status', self::BLOCKING_WALK_IN_STATUSES);
                })
                ->whereNotExists(function ($q): void {
                    $q->select(DB::raw(1))
                        ->from('walk_in_intakes')
                        ->whereColumn('walk_in_intakes.tenant_id', 'appointments.tenant_id')
                        ->whereColumn('walk_in_intakes.branch_id', 'appointments.branch_id')
                        ->whereColumn('walk_in_intakes.patient_id', 'appointments.patient_id')
                        ->whereColumn('walk_in_intakes.arrival_day', 'appointments.appointment_day')
                        ->whereIn('walk_in_intakes.intake_status', self::BLOCKING_WALK_IN_STATUSES)
                        ->whereNull('walk_in_intakes.deleted_at');
                })
                ->chunkById(100, function ($candidates) use ($dryRun, $today, $changePublisher, $auditService, &$transitionedCount): void {
                    foreach ($candidates as $appointment) {
                        if ($dryRun) {
                            $transitionedCount++;
                            continue;
                        }

                        DB::transaction(function () use ($appointment, $today, $changePublisher, $auditService, &$transitionedCount): void {
                            $locked = Appointment::withoutGlobalScope(TenantScope::class)
                                ->where('id', $appointment->id)
                                ->lockForUpdate()
                                ->first();

                            if (! $locked || ! in_array($locked->status, self::ELIGIBLE_APPOINTMENT_STATUSES, true)) {
                                return;
                            }

                            $apptDayStr = $locked->appointment_day instanceof \DateTimeInterface
                                ? $locked->appointment_day->format('Y-m-d')
                                : substr((string) $locked->appointment_day, 0, 10);

                            if ($apptDayStr >= $today) {
                                return;
                            }

                            // Re-verify arrival/visit/ticket guards inside the row lock to prevent TOCTOU races
                            $hasBlockingVisit = PatientVisit::withoutGlobalScope(TenantScope::class)
                                ->where('tenant_id', $locked->tenant_id)
                                ->where('appointment_id', $locked->id)
                                ->whereIn('status', self::BLOCKING_VISIT_STATUSES)
                                ->exists();

                            if ($hasBlockingVisit) {
                                return;
                            }

                            $hasBlockingTicket = QueueTicket::withoutGlobalScope(TenantScope::class)
                                ->where('tenant_id', $locked->tenant_id)
                                ->where('appointment_id', $locked->id)
                                ->whereIn('status', self::BLOCKING_QUEUE_TICKET_STATUSES)
                                ->exists();

                            if ($hasBlockingTicket) {
                                return;
                            }

                            $hasPhysicalArrival = WalkInIntake::withoutGlobalScope(TenantScope::class)
                                ->where('tenant_id', $locked->tenant_id)
                                ->whereIn('intake_status', self::BLOCKING_WALK_IN_STATUSES)
                                ->where(function ($q) use ($locked, $apptDayStr): void {
                                    $q->where('appointment_id', $locked->id)
                                        ->orWhere(function ($q2) use ($locked, $apptDayStr): void {
                                            $q2->where('branch_id', $locked->branch_id)
                                                ->where('patient_id', $locked->patient_id)
                                                ->where('arrival_day', $apptDayStr);
                                        });
                                })
                                ->exists();

                            if ($hasPhysicalArrival) {
                                return;
                            }

                            $fromStatus = $locked->status;
                            $newRevision = ((int) $locked->revision) + 1;

                            $locked->status = 'no_show';
                            $locked->revision = $newRevision;
                            $locked->save();

                            $actorUserId = $this->resolveSafeActorUserId($locked);

                            if ($actorUserId !== null) {
                                AppointmentStatusHistory::withoutGlobalScope(TenantScope::class)->create([
                                    'tenant_id' => $locked->tenant_id,
                                    'branch_id' => $locked->branch_id,
                                    'appointment_id' => $locked->id,
                                    'from_status' => $fromStatus,
                                    'to_status' => 'no_show',
                                    'actor_user_id' => $actorUserId,
                                    'revision' => $newRevision,
                                    'reason_code' => 'ELAPSED_DAY_AUTO_NO_SHOW',
                                    'notes' => 'Automatically marked as no-show after appointment day elapsed without arrival or visit.',
                                    'created_at' => now(),
                                ]);
                            } else {
                                Log::warning('Skipping AppointmentStatusHistory write for auto no-show: no valid actor user found.', [
                                    'tenant_id' => (int) $locked->tenant_id,
                                    'branch_id' => (int) $locked->branch_id,
                                    'appointment_id' => (int) $locked->id,
                                ]);
                            }

                            $changePublisher->record(
                                (int) $locked->tenant_id,
                                (int) $locked->branch_id,
                                CalendarChangePublisher::NO_SHOW,
                                (int) $locked->id,
                                $newRevision,
                                null,
                                $apptDayStr,
                                $locked->dentist_user_id ? (int) $locked->dentist_user_id : null
                            );

                            $auditService->logSecurityEvent(
                                actorType: 'system',
                                actorId: $actorUserId,
                                action: 'appointment.no_show',
                                tenantId: (int) $locked->tenant_id,
                                resourceType: 'appointment',
                                resourceId: (int) $locked->id,
                                context: [
                                    'appointment_id' => (int) $locked->id,
                                    'tenant_id' => (int) $locked->tenant_id,
                                    'branch_id' => (int) $locked->branch_id,
                                    'dentist_user_id' => $locked->dentist_user_id ? (int) $locked->dentist_user_id : null,
                                    'patient_id' => (int) $locked->patient_id,
                                    'from_status' => $fromStatus,
                                    'to_status' => 'no_show',
                                    'revision' => $newRevision,
                                    'reason_code' => 'ELAPSED_DAY_AUTO_NO_SHOW',
                                ]
                            );

                            app(\App\Domains\Notification\Services\DomainNotificationDispatcher::class)
                                ->dispatchAppointmentEvent($locked, 'appointment.no_show');

                            $transitionedCount++;
                        });
                    }
                });
        }

        $this->info(sprintf(
            '%s %d elapsed appointment(s) as no_show.',
            $dryRun ? '[DRY-RUN] Would mark' : 'Marked',
            $transitionedCount
        ));

        return self::SUCCESS;
    }

    private function resolveBranchTimezone(Branch $branch, mixed $tenantTimezone): string
    {
        $branchTz = $branch->getAttribute('timezone');
        $candidate = (is_string($branchTz) && $branchTz !== '')
            ? $branchTz
            : ((is_string($tenantTimezone) && $tenantTimezone !== '') ? $tenantTimezone : ($branch->getTimezone() ?: 'Asia/Manila'));

        try {
            CarbonImmutable::now($candidate);

            return $candidate;
        } catch (\Throwable) {
            return 'Asia/Manila';
        }
    }

    private function resolveSafeActorUserId(Appointment $appointment): ?int
    {
        $bookedBy = (int) ($appointment->booked_by_user_id ?? 0);
        if ($bookedBy > 0) {
            return $bookedBy;
        }

        $dentistId = (int) ($appointment->dentist_user_id ?? 0);
        if ($dentistId > 0) {
            return $dentistId;
        }

        $activeMemberUserId = TenantMembership::query()
            ->where('tenant_id', $appointment->tenant_id)
            ->where('status', 'active')
            ->orderBy('id')
            ->value('user_id');

        if ($activeMemberUserId !== null && (int) $activeMemberUserId > 0) {
            return (int) $activeMemberUserId;
        }

        $anyMemberUserId = TenantMembership::query()
            ->where('tenant_id', $appointment->tenant_id)
            ->orderBy('id')
            ->value('user_id');

        if ($anyMemberUserId !== null && (int) $anyMemberUserId > 0) {
            return (int) $anyMemberUserId;
        }

        $fallbackUserId = User::query()->orderBy('id')->value('id');

        return $fallbackUserId !== null ? (int) $fallbackUserId : null;
    }
}
