<?php

namespace App\Console\Commands;

use App\Services\Audit\SecurityAuditService;
use App\Models\Invoice;
use App\Models\PaymentTransaction;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class ReconcileInvoiceStatusesCommand extends Command
{
    protected $signature = 'dentra:reconcile-invoice-statuses
                            {--tenant= : Required numeric tenant ID to scope reconciliation}
                            {--invoice-ids= : Optional comma-separated V2 invoice IDs to target}
                            {--apply : Persist canonical status updates inside a transaction (omit for safe --dry-run preview)}
                            {--dry-run : Preview canonical status updates without mutating database (default unless --apply is passed)}
                            {--rollback : Restore prior payment_status values from a recorded audit event}
                            {--audit-id= : Required with --rollback: SecurityAuditEvent ID to reverse}
                            {--json : Output structured JSON report}';

    protected $description = 'Tenant-scoped, invoice-scoped reversible reconciliation of invoices.payment_status against verified payment transactions.';

    public function handle(SecurityAuditService $auditService): int
    {
        $tenantId = (int) $this->option('tenant');
        if ($tenantId <= 0) {
            $this->error('Required option --tenant=<id> missing or invalid.');

            return self::FAILURE;
        }

        Tenant::findOrFail($tenantId);

        if ((bool) $this->option('rollback')) {
            return $this->handleRollback($tenantId, $auditService);
        }

        $dryRun = (bool) $this->option('dry-run') || ! (bool) $this->option('apply');
        $invoiceIdsOpt = trim((string) $this->option('invoice-ids'));
        $targetIds = $invoiceIdsOpt !== ''
            ? array_values(array_filter(array_map('intval', explode(',', $invoiceIdsOpt)), fn ($id) => $id > 0))
            : [];

        $query = Invoice::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->with(['payments' => fn ($q) => $q->withoutGlobalScopes()->where('tenant_id', $tenantId)])
            ->orderBy('id');

        if (! empty($targetIds)) {
            $query->whereIn('id', $targetIds);
        }

        $changes = [];
        $txUpdates = [];
        foreach ($query->get() as $inv) {
            // Only remediate DB invoice headers backed by verified payment transactions (never alter 39 header-only legacy rows)
            if ($inv->payments->isEmpty()) {
                continue;
            }

            $verifiedPaid = $inv->resolvedVerifiedPaid();
            $canonicalStatus = Invoice::resolveCanonicalPaymentStatus(
                (string) $inv->invoice_status,
                (float) $inv->total_amount,
                $verifiedPaid,
                (string) $inv->payment_status
            );

            if ((string) $inv->payment_status !== $canonicalStatus && in_array($canonicalStatus, ['paid', 'partial', 'unpaid'], true)) {
                $changes[] = [
                    'invoice_id' => (int) $inv->id,
                    'invoice_number' => (string) $inv->invoice_number,
                    'previous_payment_status' => (string) $inv->payment_status,
                    'new_payment_status' => $canonicalStatus,
                    'total_amount' => round((float) $inv->total_amount, 2),
                    'verified_paid' => $verifiedPaid,
                    'balance_due' => round((float) $inv->balance_due, 2),
                ];
            }

            foreach ($inv->payments as $tx) {
                $curNew = strtolower(trim((string) $tx->new_payment_status));
                if ($curNew === '') {
                    $txUpdates[] = [
                        'transaction_id' => (int) $tx->id,
                        'invoice_id' => (int) $inv->id,
                        'payment_number' => (string) $tx->payment_number,
                        'previous_new_payment_status' => (string) $tx->new_payment_status,
                        'updated_new_payment_status' => $canonicalStatus,
                    ];
                }
            }
        }

        $auditEventId = null;
        if (! $dryRun && (! empty($changes) || ! empty($txUpdates))) {
            DB::transaction(function () use ($tenantId, $changes, $txUpdates, $auditService, &$auditEventId): void {
                foreach ($changes as $c) {
                    Invoice::withoutGlobalScopes()
                        ->where('tenant_id', $tenantId)
                        ->where('id', $c['invoice_id'])
                        ->update(['payment_status' => $c['new_payment_status']]);
                }

                foreach ($txUpdates as $tx) {
                    PaymentTransaction::withoutGlobalScopes()
                        ->where('tenant_id', $tenantId)
                        ->where('id', $tx['transaction_id'])
                        ->update(['new_payment_status' => $tx['updated_new_payment_status']]);
                }

                $auditService->logSecurityEvent(
                    actorType: 'system',
                    actorId: 0,
                    action: 'billing.invoice_status_reconciled',
                    tenantId: $tenantId,
                    resourceType: 'tenant',
                    resourceId: $tenantId,
                    context: [
                        'invoice_changes' => $changes,
                        'transaction_status_updates' => $txUpdates,
                    ]
                );
                $auditEventId = SecurityAuditEvent::where('tenant_id', $tenantId)
                    ->where('action', 'billing.invoice_status_reconciled')
                    ->latest('id')
                    ->value('id');
            });
        }

        $report = [
            'tenant_id' => $tenantId,
            'dry_run' => $dryRun,
            'invoice_changes_count' => count($changes),
            'transaction_status_updates_count' => count($txUpdates),
            'audit_event_id' => $auditEventId,
            'invoice_changes' => $changes,
            'transaction_status_updates' => $txUpdates,
        ];

        $this->line(json_encode($report, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));

        return self::SUCCESS;
    }

    private function handleRollback(int $tenantId, SecurityAuditService $auditService): int
    {
        $auditId = (int) $this->option('audit-id');
        if ($auditId <= 0) {
            $this->error('Required option --audit-id=<id> missing for --rollback.');

            return self::FAILURE;
        }

        $event = SecurityAuditEvent::where('tenant_id', $tenantId)
            ->where('id', $auditId)
            ->where('action', 'billing.invoice_status_reconciled')
            ->first();

        if (! $event) {
            $this->error("Reconciliation audit event #{$auditId} not found for tenant #{$tenantId}.");

            return self::FAILURE;
        }

        $ctx = (array) ($event->context ?? []);
        $invoiceChanges = (array) ($ctx['invoice_changes'] ?? []);
        $txUpdates = (array) ($ctx['transaction_status_updates'] ?? []);

        DB::transaction(function () use ($tenantId, $invoiceChanges, $txUpdates, $auditService, $auditId): void {
            foreach ($invoiceChanges as $c) {
                Invoice::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('id', (int) $c['invoice_id'])
                    ->update(['payment_status' => (string) $c['previous_payment_status']]);
            }

            foreach ($txUpdates as $tx) {
                PaymentTransaction::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('id', (int) $tx['transaction_id'])
                    ->update(['new_payment_status' => (string) $tx['previous_new_payment_status']]);
            }

            $auditService->logSecurityEvent(
                actorType: 'system',
                actorId: 0,
                action: 'billing.invoice_status_reconciliation_rolled_back',
                tenantId: $tenantId,
                resourceType: 'security_audit_event',
                resourceId: $auditId,
                context: [
                    'restored_invoices' => count($invoiceChanges),
                    'restored_transactions' => count($txUpdates),
                ]
            );
        });

        $this->line(json_encode([
            'rolled_back' => true,
            'tenant_id' => $tenantId,
            'audit_id' => $auditId,
            'restored_invoices' => count($invoiceChanges),
            'restored_transactions' => count($txUpdates),
        ], JSON_PRETTY_PRINT));

        return self::SUCCESS;
    }
}
