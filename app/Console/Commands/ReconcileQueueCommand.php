<?php

namespace App\Console\Commands;

use App\Domains\Queue\Services\OvernightQueueEncounterReconciler;
use App\Services\Audit\SecurityAuditService;
use Carbon\CarbonImmutable;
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
                            {--branch= : Scope reconciliation to a specific branch ID}
                            {--force : Also transition prior-day open encounters inside the midnight grace window}
                            {--grace-minutes=120 : Active clinical grace window (minutes) across midnight rollover}';

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = 'Safely reconcile prior-day stale queue tickets, unfinalized clinical encounters, and occupied dental chairs';

    public function handle(
        OvernightQueueEncounterReconciler $reconciler,
        SecurityAuditService $auditService
    ): int {
        $reportOnly = (bool) $this->option('report-only');
        $tenantId = $this->option('tenant') ? (int) $this->option('tenant') : null;
        $branchId = $this->option('branch') ? (int) $this->option('branch') : null;
        $force = (bool) $this->option('force');
        $graceMinutes = is_numeric($this->option('grace-minutes'))
            ? max(0, (int) $this->option('grace-minutes'))
            : 120;

        $this->info('Starting DENTRA V2 Queue & Overnight Encounter Lifecycle Reconciliation...');

        $summary = $reconciler->reconcileAll(
            tenantId: $tenantId,
            branchId: $branchId,
            dryRun: $reportOnly,
            force: $force,
            graceMinutes: $graceMinutes
        );

        $hasFindings = ! empty($summary['findings']);
        if ($reportOnly || $hasFindings) {
            $today = CarbonImmutable::now('Asia/Manila')->toDateString();
            $auditService->logSecurityEvent(
                actorType: 'system',
                actorId: 0,
                action: 'queue.reconciliation_audit',
                tenantId: $tenantId ?: 0,
                resourceType: 'queue_reconciliation',
                resourceId: $today,
                context: [
                    'mode' => $reportOnly ? 'report_only' : 'reconcile',
                    'branches_scanned' => $summary['branches_scanned'],
                    'interrupted_visits' => $summary['interrupted_visits'],
                    'reconciled_tickets' => $summary['reconciled_tickets'],
                    'released_chairs' => $summary['released_chairs'],
                    'updated_appointments' => $summary['updated_appointments'],
                    'protected_active' => $summary['protected_active'],
                    'flagged_ids' => array_column($summary['findings'], 'id'),
                ]
            );
        }

        if (! $hasFindings) {
            $this->info('No queue discrepancies or stale operatory sessions detected. All queues clean.');

            return self::SUCCESS;
        }

        $tableRows = array_map(static fn (array $f): array => [
            $f['type'] ?? '',
            $f['id'] ?? '',
            $f['queue_code'] ?? '-',
            $f['date'] ?? '',
            $f['tenant_id'] ?? '',
            $f['branch_id'] ?? '',
            $f['status'] ?? '',
            $f['issue'] ?? '',
        ], $summary['findings']);

        $this->table(
            ['Type', 'ID', 'Queue Code', 'Date', 'Tenant', 'Branch', 'Prior Status', 'Finding'],
            $tableRows
        );

        $this->info(sprintf(
            'Reconciliation summary (%s): Interrupted Visits=%d, Reconciled Tickets=%d, Released Chairs=%d, Updated Appointments=%d, Protected Midnight Active=%d.',
            $reportOnly ? 'report-only' : 'applied',
            $summary['interrupted_visits'],
            $summary['reconciled_tickets'],
            $summary['released_chairs'],
            $summary['updated_appointments'],
            $summary['protected_active']
        ));

        return self::SUCCESS;
    }
}
