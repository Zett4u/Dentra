<?php

namespace App\Console\Commands;

use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Services\Audit\SecurityAuditService;
use Carbon\Carbon;
use Illuminate\Console\Command;

class ReconcileQueueCommand extends Command
{
    /**
     * The name and signature of the console command.
     *
     * @var string
     */
    protected $signature = 'clinic:reconcile-queue
                            {--report-only : Audit and report queue discrepancies without mutating statuses}
                            {--tenant= : Scope reconciliation to a specific tenant ID}
                            {--branch= : Scope reconciliation to a specific branch ID}';

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = 'Audit stale queue tickets, unfinalized clinical encounters, and operatory discrepancies';

    public function handle(SecurityAuditService $auditService): int
    {
        $reportOnly = (bool) $this->option('report-only') || true; // Fail-safe default to report-only
        $tenantId = $this->option('tenant') ? (int) $this->option('tenant') : null;
        $branchId = $this->option('branch') ? (int) $this->option('branch') : null;

        $this->info('Starting DENTRA V2 Queue Lifecycle Audit & Reconciliation...');
        $today = Carbon::today()->toDateString();

        // 1. Identify stale 'current' tickets from prior dates or seated over 8 hours
        $staleCurrentQuery = QueueTicket::withoutGlobalScopes()
            ->where('status', 'current')
            ->where(function ($q) use ($today) {
                $q->where('queue_date', '<', $today)
                    ->orWhere('started_at', '<', now()->subHours(8));
            });

        if ($tenantId) {
            $staleCurrentQuery->where('tenant_id', $tenantId);
        }
        if ($branchId) {
            $staleCurrentQuery->where('branch_id', $branchId);
        }

        $withRelations = [
            'dentist' => fn ($q) => $q->withoutGlobalScopes(),
            'patient' => fn ($q) => $q->withoutGlobalScopes(),
            'tenant',
            'branch' => fn ($q) => $q->withoutGlobalScopes(),
        ];

        $staleCurrentTickets = $staleCurrentQuery->with($withRelations)->get();

        // 2. Identify abandoned 'waiting' tickets from prior dates
        $staleWaitingQuery = QueueTicket::withoutGlobalScopes()
            ->where('status', 'waiting')
            ->where('queue_date', '<', $today);

        if ($tenantId) {
            $staleWaitingQuery->where('tenant_id', $tenantId);
        }
        if ($branchId) {
            $staleWaitingQuery->where('branch_id', $branchId);
        }

        $staleWaitingTickets = $staleWaitingQuery->with($withRelations)->get();

        // 3. Compile report rows
        $reportRows = [];
        $unfinalizedEncounterCount = 0;

        foreach ($staleCurrentTickets as $ticket) {
            $visit = null;
            if ($ticket->visit_id) {
                $visit = PatientVisit::withoutGlobalScopes()->find($ticket->visit_id);
            }

            if ($visit && $visit->status === 'open') {
                $unfinalizedEncounterCount++;
            }

            $reportRows[] = [
                'ID' => $ticket->id,
                'Code' => $ticket->queue_code,
                'Date' => $ticket->queue_date,
                'Tenant' => $ticket->tenant?->name ?? "Tenant {$ticket->tenant_id}",
                'Doctor' => $ticket->dentist?->name ?? 'Unassigned',
                'Status' => 'current',
                'Visit Status' => $visit ? $visit->status : 'None',
                'Issue' => $visit && $visit->status === 'open' ? 'UNFINALIZED ENCOUNTER' : 'STALE SEATED TICKET',
            ];
        }

        foreach ($staleWaitingTickets as $ticket) {
            $reportRows[] = [
                'ID' => $ticket->id,
                'Code' => $ticket->queue_code,
                'Date' => $ticket->queue_date,
                'Tenant' => $ticket->tenant?->name ?? "Tenant {$ticket->tenant_id}",
                'Doctor' => 'N/A',
                'Status' => 'waiting',
                'Visit Status' => 'None',
                'Issue' => 'UNSERVED WAITING TICKET (PAST DAY)',
            ];
        }

        // Log security audit record for operational governance
        $auditService->logSecurityEvent(
            actorType: 'system',
            actorId: 0,
            action: 'queue.reconciliation_audit',
            tenantId: $tenantId ?: 0,
            resourceType: 'queue_reconciliation',
            resourceId: $today,
            context: [
                'stale_current_count' => $staleCurrentTickets->count(),
                'stale_waiting_count' => $staleWaitingTickets->count(),
                'unfinalized_visit_count' => $unfinalizedEncounterCount,
                'mode' => 'report_only',
                'flagged_ticket_ids' => array_column($reportRows, 'ID'),
            ]
        );

        if (empty($reportRows)) {
            $this->info('No queue discrepancies or stale operatory sessions detected. All queues clean.');

            return self::SUCCESS;
        }

        $this->table(
            ['ID', 'Queue Code', 'Date', 'Tenant', 'Doctor', 'Ticket Status', 'Visit Status', 'Finding'],
            $reportRows
        );

        $this->warn('Total Discrepancies: '.count($reportRows)." (Unfinalized Visits: {$unfinalizedEncounterCount})");

        $this->line('Notice: Automatic mutation is disabled by clinic governance. Human staff review is required.');

        return self::SUCCESS;
    }
}
