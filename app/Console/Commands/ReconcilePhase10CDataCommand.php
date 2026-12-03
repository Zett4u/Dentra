<?php

namespace App\Console\Commands;

use App\Domains\Migration\Services\LegacyMigrationService;
use App\Domains\Migration\Services\LegacySqlDumpParser;
use App\Models\Branch;
use App\Models\LegacyIdCrosswalk;
use App\Models\Patient;
use App\Models\PatientToothRecord;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TreatmentPlanItem;
use App\Models\VisitTreatmentLedger;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

class ReconcilePhase10CDataCommand extends Command
{
    protected $signature = 'dentra:reconcile-phase10c
                            {--tenant= : Required numeric tenant ID}
                            {--branch= : Optional numeric branch ID fallback}
                            {--source= : Legacy V1 SQL dump path (.sql or .sql.gz)}
                            {--batch=PHASE10C-DOMINGUEZ-RECONCILE : Crosswalk batch tag for new inserts}
                            {--apply : Persist changes inside a transaction (omit for read-only --dry-run preview)}
                            {--rollback : Roll back an applied Phase 10C reconciliation audit event}
                            {--audit-id= : Required with --rollback: SecurityAuditEvent ID to reverse}
                            {--json : Output machine-readable JSON summary}';

    protected $description = 'Tenant-scoped, idempotent, reversible Phase 10C clinical & plan recovery (card-only sessions, ledger paid_amount sync, and treatment_plan_items import).';

    public function handle(LegacySqlDumpParser $parser, LegacyMigrationService $migrationService): int
    {
        $tenantId = (int) $this->option('tenant');
        if ($tenantId <= 0) {
            $this->error('Required option --tenant=<id> is missing or invalid.');

            return self::FAILURE;
        }

        $tenant = Tenant::findOrFail($tenantId);

        if ((bool) $this->option('rollback')) {
            return $this->handleRollback($tenantId);
        }

        if (! Schema::hasTable('treatment_plan_items')) {
            $this->error('Table treatment_plan_items does not exist yet. Run php artisan migrate first.');

            return self::FAILURE;
        }

        $sourcePath = trim((string) $this->option('source'));
        if ($sourcePath === '' || ! is_file($sourcePath)) {
            $this->error('Required --source=<sql_dump_path> is missing or unreadable.');

            return self::FAILURE;
        }

        $apply = (bool) $this->option('apply');
        $batchId = trim((string) ($this->option('batch') ?: 'PHASE10C-DOMINGUEZ-RECONCILE'));
        $branchId = (int) ($this->option('branch') ?: Branch::withoutGlobalScopes()->where('tenant_id', $tenantId)->value('id'));

        $tempSqlPath = null;
        try {
            $parsePath = $sourcePath;
            if (str_ends_with(strtolower($sourcePath), '.gz')) {
                $tempSqlPath = tempnam(sys_get_temp_dir(), 'p10c_sql_');
                if ($tempSqlPath === false) {
                    $this->error('Unable to allocate temporary file for .sql.gz decompression.');

                    return self::FAILURE;
                }
                $gz = gzopen($sourcePath, 'rb');
                $out = fopen($tempSqlPath, 'wb');
                if (! $gz || ! $out) {
                    $this->error('Unable to decompress legacy SQL snapshot.');

                    return self::FAILURE;
                }
                while (! gzeof($gz)) {
                    fwrite($out, gzread($gz, 1024 * 512));
                }
                gzclose($gz);
                fclose($out);
                $parsePath = $tempSqlPath;
            }

            $parsed = $parser->parseFile($parsePath);
        } finally {
            if ($tempSqlPath && is_file($tempSqlPath)) {
                @unlink($tempSqlPath);
            }
        }

        $tables = $parsed['tables'] ?? $parsed;
        $rawCards = $tables['treatment_cards'] ?? [];
        $rawSessions = $tables['treatment_sessions'] ?? [];
        $rawSessionItems = $tables['treatment_session_items'] ?? [];
        $rawPlanItems = $tables['treatment_plan_items'] ?? [];

        // Load existing tenant crosswalks
        $crosswalks = LegacyIdCrosswalk::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->get();

        $patMap = [];
        $wfMap = [];
        $visitMap = [];
        $tsiLedgerMap = [];
        $toothXwalkMap = [];
        $planXwalkMap = [];

        foreach ($crosswalks as $cw) {
            match ($cw->source_table) {
                'users_patient' => $patMap[(string) $cw->source_id] = (int) $cw->v2_id,
                'users_workforce' => $wfMap[(string) $cw->source_id] = (int) $cw->v2_id,
                'patient_visits' => $visitMap[(string) $cw->source_id] = (int) $cw->v2_id,
                'treatment_session_items' => $tsiLedgerMap[(string) $cw->source_id] = (int) $cw->v2_id,
                'treatment_session_items_tooth' => $toothXwalkMap[(string) $cw->source_id] = (int) $cw->v2_id,
                'treatment_plan_items' => $planXwalkMap[(string) $cw->source_id] = (int) $cw->v2_id,
                default => null,
            };
        }

        $fallbackDoctorId = ! empty($wfMap)
            ? (int) reset($wfMap)
            : (int) DB::table('tenant_memberships')->where('tenant_id', $tenantId)->value('user_id');

        $cardPatientMap = [];
        foreach ($rawCards as $card) {
            if (! empty($card['id']) && ! empty($card['patient_id'])) {
                $cardPatientMap[(string) $card['id']] = (string) $card['patient_id'];
            }
        }

        $sessionsById = [];
        foreach ($rawSessions as $sess) {
            if (! empty($sess['id'])) {
                $sessionsById[(string) $sess['id']] = $sess;
            }
        }

        $tpiById = [];
        foreach ($rawPlanItems as $pRow) {
            if (! empty($pRow['id'])) {
                $tpiById[(string) $pRow['id']] = $pRow;
            }
        }

        // Prepare remediation plan sets
        $missingSessionLedgers = [];
        $missingToothRecords = [];
        $ledgerPaidUpdates = [];
        $planUpserts = [];
        $planItemToSessionLedgerKey = [];

        foreach ($rawSessionItems as $idx => $tsi) {
            $tsiId = (string) ($tsi['id'] ?? '');
            $sid = (string) ($tsi['session_id'] ?? '');
            $session = $sessionsById[$sid] ?? null;
            if (! $session || $tsiId === '') {
                continue;
            }

            $cardId = (string) ($session['card_id'] ?? '');
            $legacyPatId = $cardPatientMap[$cardId] ?? (string) ($session['patient_id'] ?? '');
            $v2PatientId = $patMap[$legacyPatId] ?? null;
            if (! $v2PatientId) {
                continue;
            }

            $planItemIdStr = (string) ($tsi['plan_item_id'] ?? '');
            if ($planItemIdStr !== '') {
                $planItemToSessionLedgerKey[$planItemIdStr] = $tsiId;
            }

            $linkedPlan = $planItemIdStr !== '' ? ($tpiById[$planItemIdStr] ?? null) : null;
            $stdFee = round((float) ($tsi['standard_fee'] ?? 0), 2);
            $actualFee = round((float) ($tsi['actual_charged_fee'] ?? $stdFee), 2);
            $grossFee = $stdFee > 0 ? $stdFee : $actualFee;
            $discountAmt = $stdFee > $actualFee ? max(0.0, round($stdFee - $actualFee, 2)) : 0.00;
            $netFee = max(0.0, round($grossFee - $discountAmt, 2));
            $expectedPaid = $linkedPlan
                ? min($netFee, max(0.0, round((float) ($linkedPlan['paid'] ?? 0), 2)))
                : 0.00;

            $existingLedgerId = $tsiLedgerMap[$tsiId] ?? null;
            if ($existingLedgerId) {
                $existingRow = VisitTreatmentLedger::withoutGlobalScopes()->where('tenant_id', $tenantId)->find($existingLedgerId);
                if ($existingRow && abs((float) $existingRow->paid_amount - $expectedPaid) >= 0.01 && (float) $existingRow->paid_amount == 0.0) {
                    $ledgerPaidUpdates[] = [
                        'ledger_id' => $existingLedgerId,
                        'patient_id' => $v2PatientId,
                        'source_tsi_id' => $tsiId,
                        'old_paid_amount' => round((float) $existingRow->paid_amount, 2),
                        'new_paid_amount' => $expectedPaid,
                    ];
                }
            } else {
                $doctorId = $wfMap[(string) ($session['doctor_id'] ?? '')] ?? $fallbackDoctorId;
                $toothRaw = ($tsi['tooth_number'] ?? '') !== '' ? trim((string) $tsi['tooth_number']) : null;
                $toothRes = $toothRaw !== null ? $migrationService->resolveToothToken($toothRaw) : null;
                $origin = "Migrated from Legacy treatment_sessions (card-only session #{$sid})";
                $remarks = ($toothRes && $toothRes['status'] === 'converted_universal')
                    ? "[Universal '{$toothRaw}' -> FDI {$toothRes['fdi_tooth']}] {$origin}"
                    : $origin;

                $legacyVisitId = (string) ($session['visit_id'] ?? '');
                $v2VisitId = $legacyVisitId !== '' ? ($visitMap[$legacyVisitId] ?? null) : null;

                $missingSessionLedgers[] = [
                    'source_tsi_id' => $tsiId,
                    'patient_id' => $v2PatientId,
                    'visit_id' => $v2VisitId,
                    'doctor_id' => $doctorId,
                    'ledger_date' => $migrationService->parseDate($session['session_date'] ?? null) ?? now()->toDateString(),
                    'tooth_number' => $toothRaw,
                    'finding' => (string) ($tsi['procedure_name'] ?? 'Legacy Procedure'),
                    'remarks' => $remarks,
                    'fee' => $grossFee,
                    'discount_amount' => $discountAmt,
                    'paid_amount' => $expectedPaid,
                    'sort_order' => 200 + $idx,
                ];

                if ($toothRes && in_array($toothRes['status'], ['fdi', 'converted_universal'], true) && ! isset($toothXwalkMap[$tsiId])) {
                    $toothNo = (int) $toothRes['fdi_tooth'];
                    $missingToothRecords[] = [
                        'source_tsi_id' => $tsiId,
                        'patient_id' => $v2PatientId,
                        'visit_id' => $v2VisitId,
                        'tooth_number' => $toothNo,
                        'dentition_type' => $toothNo >= 51 ? 'primary' : 'permanent',
                        'procedure_name' => Str::limit((string) ($tsi['procedure_name'] ?? 'Legacy Procedure'), 191, ''),
                        'notes' => $toothRes['status'] === 'converted_universal'
                            ? "Converted from Universal '{$toothRaw}' -> FDI {$toothNo} | Migrated from Legacy treatment_session_items"
                            : 'Migrated from Legacy treatment_session_items',
                        'recorded_by_user_id' => $doctorId,
                        'recorded_at' => $migrationService->parseDateTime($session['session_date'] ?? null) ?? now(),
                    ];
                }
            }
        }

        foreach ($rawPlanItems as $pRow) {
            $tpiId = (string) ($pRow['id'] ?? '');
            $v2PatientId = $patMap[(string) ($pRow['patient_id'] ?? '')] ?? null;
            if (! $v2PatientId || $tpiId === '') {
                continue;
            }
            if (isset($planXwalkMap[$tpiId])) {
                continue;
            }

            $rawStatus = strtolower(trim((string) ($pRow['status'] ?? '')));
            $normalizedStatus = match ($rawStatus) {
                'completed', 'done' => 'completed',
                'scheduled' => 'scheduled',
                'cancelled' => 'cancelled',
                '' => 'archived',
                default => 'pending',
            };
            $fee = round((float) ($pRow['standard_fee'] ?? $pRow['fee'] ?? 0), 2);
            if ($fee <= 0 && (float) ($pRow['fee'] ?? 0) > 0) {
                $fee = round((float) $pRow['fee'], 2);
            }
            $discPct = round((float) ($pRow['discount_percent'] ?? 0), 2);
            $discAmt = round((float) ($pRow['discount'] ?? 0), 2);
            if ($discAmt <= 0 && $discPct > 0 && $fee > 0) {
                $discAmt = round($fee * ($discPct / 100), 2);
            }
            $netAmt = max(0.0, round($fee - min($fee, $discAmt), 2));
            $paidAmt = max(0.0, round((float) ($pRow['paid'] ?? 0), 2));
            $balAmt = max(0.0, round((float) ($pRow['balance'] ?? max(0.0, $netAmt - $paidAmt)), 2));

            $rawTooth = trim((string) ($pRow['tooth_number'] ?? $pRow['tooth'] ?? ''));
            $toothToken = $rawTooth !== '' ? $rawTooth : null;
            $visitCompletedId = ! empty($pRow['visit_id_completed']) && isset($visitMap[(string) $pRow['visit_id_completed']])
                ? $visitMap[(string) $pRow['visit_id_completed']]
                : null;
            $sourceTsiId = $planItemToSessionLedgerKey[$tpiId] ?? null;
            $docId = ! empty($pRow['updated_by_user_id']) ? ($wfMap[(string) $pRow['updated_by_user_id']] ?? $fallbackDoctorId) : $fallbackDoctorId;

            $planUpserts[] = [
                'legacy_plan_item_id' => (int) $tpiId,
                'source_tsi_id' => $sourceTsiId,
                'attrs' => [
                    'tenant_id' => $tenantId,
                    'branch_id' => $branchId ?: null,
                    'patient_id' => $v2PatientId,
                    'doctor_id' => $docId,
                    'visit_id_completed' => $visitCompletedId,
                    'linked_ledger_id' => $sourceTsiId ? ($tsiLedgerMap[$sourceTsiId] ?? null) : null,
                    'legacy_card_id' => ! empty($pRow['card_id']) ? (int) $pRow['card_id'] : null,
                    'legacy_plan_item_id' => (int) $tpiId,
                    'planned_date' => $migrationService->parseDate($pRow['planned_date'] ?? null),
                    'completed_date' => $migrationService->parseDate($pRow['completed_date'] ?? null),
                    'procedure_name' => Str::limit((string) ($pRow['procedure_name'] ?? $pRow['treatment'] ?? 'Planned Procedure'), 255, ''),
                    'finding' => ! empty($pRow['finding']) ? (string) $pRow['finding'] : null,
                    'tooth_number' => $toothToken,
                    'raw_tooth_token' => $toothToken,
                    'fee' => $fee,
                    'discount_percent' => $discPct,
                    'discount_amount' => min($fee, $discAmt),
                    'net_amount' => $netAmt,
                    'paid_amount' => $paidAmt,
                    'balance' => $balAmt,
                    'status' => $normalizedStatus,
                    'raw_legacy_status' => $pRow['status'] ?? null,
                    'is_selected_for_visit' => ((int) ($pRow['is_selected_for_visit'] ?? 0)) === 1,
                    'notes' => ! empty($pRow['notes']) ? (string) $pRow['notes'] : null,
                ],
            ];
        }

        $report = [
            'mode' => $apply ? 'applied' : 'dry_run',
            'tenant_id' => $tenantId,
            'tenant_name' => $tenant->name,
            'batch' => $batchId,
            'missing_session_ledgers_to_insert' => count($missingSessionLedgers),
            'missing_tooth_records_to_insert' => count($missingToothRecords),
            'existing_ledgers_paid_to_backfill' => count($ledgerPaidUpdates),
            'treatment_plan_items_to_insert' => count($planUpserts),
            'ledger_paid_delta_total' => round(array_sum(array_map(fn ($u) => $u['new_paid_amount'] - $u['old_paid_amount'], $ledgerPaidUpdates)), 2),
            'audit_event_id' => null,
        ];

        if ($apply) {
            $createdLedgerIds = [];
            $createdToothIds = [];
            $createdPlanIds = [];
            $createdCrosswalkIds = [];

            DB::transaction(function () use (
                $tenantId,
                $branchId,
                $batchId,
                $missingSessionLedgers,
                $missingToothRecords,
                $ledgerPaidUpdates,
                $planUpserts,
                &$tsiLedgerMap,
                &$createdLedgerIds,
                &$createdToothIds,
                &$createdPlanIds,
                &$createdCrosswalkIds,
                &$report
            ) {
                foreach ($missingSessionLedgers as $row) {
                    $ledger = VisitTreatmentLedger::withoutGlobalScopes()->create([
                        'tenant_id' => $tenantId,
                        'branch_id' => $branchId ?: null,
                        'patient_id' => $row['patient_id'],
                        'doctor_id' => $row['doctor_id'],
                        'visit_id' => $row['visit_id'],
                        'ledger_date' => $row['ledger_date'],
                        'tooth_number' => $row['tooth_number'],
                        'finding' => $row['finding'],
                        'remarks' => $row['remarks'],
                        'fee' => $row['fee'],
                        'discount_amount' => $row['discount_amount'],
                        'paid_amount' => $row['paid_amount'],
                        'previous_balance' => 0.00,
                        'status' => 'completed',
                        'tdy' => true,
                        'signed_by_user_id' => $row['doctor_id'],
                        'sort_order' => $row['sort_order'],
                        'is_deleted' => false,
                    ]);
                    $createdLedgerIds[] = (int) $ledger->id;
                    $tsiLedgerMap[$row['source_tsi_id']] = (int) $ledger->id;

                    $cw = LegacyIdCrosswalk::withoutGlobalScopes()->create([
                        'tenant_id' => $tenantId,
                        'branch_id' => $branchId ?: null,
                        'source_system' => LegacyMigrationService::SOURCE_SYSTEM,
                        'source_table' => 'treatment_session_items',
                        'source_id' => $row['source_tsi_id'],
                        'v2_table' => 'visit_treatment_ledgers',
                        'v2_id' => (int) $ledger->id,
                        'migration_batch' => $batchId,
                        'source_checksum' => hash('sha256', "p10c:tsi:{$row['source_tsi_id']}:{$row['patient_id']}"),
                    ]);
                    $createdCrosswalkIds[] = (int) $cw->id;
                }

                foreach ($missingToothRecords as $oRow) {
                    $rec = PatientToothRecord::withoutGlobalScopes()->create([
                        'tenant_id' => $tenantId,
                        'branch_id' => $branchId ?: null,
                        'patient_id' => $oRow['patient_id'],
                        'visit_id' => $oRow['visit_id'],
                        'tooth_number' => $oRow['tooth_number'],
                        'dentition_type' => $oRow['dentition_type'],
                        'surface' => 'whole',
                        'condition' => 'restored',
                        'treatment_status' => 'completed',
                        'procedure_name' => $oRow['procedure_name'],
                        'notes' => $oRow['notes'],
                        'recorded_by_user_id' => $oRow['recorded_by_user_id'],
                        'recorded_at' => $oRow['recorded_at'],
                        'is_active' => true,
                    ]);
                    $createdToothIds[] = (int) $rec->id;

                    $cw = LegacyIdCrosswalk::withoutGlobalScopes()->create([
                        'tenant_id' => $tenantId,
                        'branch_id' => $branchId ?: null,
                        'source_system' => LegacyMigrationService::SOURCE_SYSTEM,
                        'source_table' => 'treatment_session_items_tooth',
                        'source_id' => $oRow['source_tsi_id'],
                        'v2_table' => 'patient_tooth_records',
                        'v2_id' => (int) $rec->id,
                        'migration_batch' => $batchId,
                        'source_checksum' => hash('sha256', "p10c:tooth:{$oRow['source_tsi_id']}:{$oRow['tooth_number']}"),
                    ]);
                    $createdCrosswalkIds[] = (int) $cw->id;
                }

                foreach ($ledgerPaidUpdates as $upd) {
                    VisitTreatmentLedger::withoutGlobalScopes()
                        ->where('tenant_id', $tenantId)
                        ->where('id', $upd['ledger_id'])
                        ->update(['paid_amount' => $upd['new_paid_amount']]);
                }

                foreach ($planUpserts as $pItem) {
                    $attrs = $pItem['attrs'];
                    if (! empty($pItem['source_tsi_id']) && isset($tsiLedgerMap[$pItem['source_tsi_id']])) {
                        $attrs['linked_ledger_id'] = $tsiLedgerMap[$pItem['source_tsi_id']];
                    }
                    $plan = TreatmentPlanItem::withoutGlobalScopes()->create($attrs);
                    $createdPlanIds[] = (int) $plan->id;

                    $cw = LegacyIdCrosswalk::withoutGlobalScopes()->create([
                        'tenant_id' => $tenantId,
                        'branch_id' => $branchId ?: null,
                        'source_system' => LegacyMigrationService::SOURCE_SYSTEM,
                        'source_table' => 'treatment_plan_items',
                        'source_id' => (string) $pItem['legacy_plan_item_id'],
                        'v2_table' => 'treatment_plan_items',
                        'v2_id' => (int) $plan->id,
                        'migration_batch' => $batchId,
                        'source_checksum' => hash('sha256', "p10c:tpi:{$pItem['legacy_plan_item_id']}:{$attrs['patient_id']}"),
                    ]);
                    $createdCrosswalkIds[] = (int) $cw->id;
                }

                $audit = SecurityAuditEvent::create([
                    'tenant_id' => $tenantId,
                    'actor_type' => 'system',
                    'actor_id' => 0,
                    'action' => 'phase10c.reconciliation.applied',
                    'resource_type' => 'tenant',
                    'resource_id' => $tenantId,
                    'status' => 'success',
                    'context' => [
                        'batch' => $batchId,
                        'created_ledger_ids' => $createdLedgerIds,
                        'created_tooth_ids' => $createdToothIds,
                        'created_plan_ids' => $createdPlanIds,
                        'created_crosswalk_ids' => $createdCrosswalkIds,
                        'ledger_paid_updates' => $ledgerPaidUpdates,
                    ],
                ]);
                $report['audit_event_id'] = (int) $audit->id;
            });
        }

        if ((bool) $this->option('json')) {
            $this->line((string) json_encode($report, JSON_PRETTY_PRINT));
        } else {
            $this->info(sprintf(
                '[%s] Tenant #%d: +%d card-only ledger rows, +%d tooth rows, %d existing ledger paid_amount updates (+₱%s), +%d treatment_plan_items.',
                strtoupper($report['mode']),
                $tenantId,
                $report['missing_session_ledgers_to_insert'],
                $report['missing_tooth_records_to_insert'],
                $report['existing_ledgers_paid_to_backfill'],
                number_format($report['ledger_paid_delta_total'], 2),
                $report['treatment_plan_items_to_insert']
            ));
            if ($report['audit_event_id']) {
                $this->info("Recorded SecurityAuditEvent ID: {$report['audit_event_id']} (reversible via --rollback --audit-id={$report['audit_event_id']})");
            }
        }

        return self::SUCCESS;
    }

    private function handleRollback(int $tenantId): int
    {
        $auditId = (int) $this->option('audit-id');
        if ($auditId <= 0) {
            $this->error('Option --audit-id=<id> is required with --rollback.');

            return self::FAILURE;
        }

        $audit = SecurityAuditEvent::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('id', $auditId)
            ->where('action', 'phase10c.reconciliation.applied')
            ->firstOrFail();

        $ctx = is_array($audit->context) ? $audit->context : [];

        DB::transaction(function () use ($tenantId, $audit, $ctx) {
            if (! empty($ctx['created_plan_ids'])) {
                TreatmentPlanItem::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->whereIn('id', $ctx['created_plan_ids'])
                    ->delete();
            }
            if (! empty($ctx['created_tooth_ids'])) {
                PatientToothRecord::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->whereIn('id', $ctx['created_tooth_ids'])
                    ->delete();
            }
            if (! empty($ctx['created_ledger_ids'])) {
                VisitTreatmentLedger::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->whereIn('id', $ctx['created_ledger_ids'])
                    ->delete();
            }
            if (! empty($ctx['created_crosswalk_ids'])) {
                LegacyIdCrosswalk::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->whereIn('id', $ctx['created_crosswalk_ids'])
                    ->delete();
            }
            foreach ($ctx['ledger_paid_updates'] ?? [] as $upd) {
                VisitTreatmentLedger::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('id', (int) $upd['ledger_id'])
                    ->update(['paid_amount' => (float) $upd['old_paid_amount']]);
            }

            SecurityAuditEvent::create([
                'tenant_id' => $tenantId,
                'actor_type' => 'system',
                'actor_id' => 0,
                'action' => 'phase10c.reconciliation.rolled_back',
                'resource_type' => 'security_audit_event',
                'resource_id' => (int) $audit->id,
                'status' => 'success',
                'context' => ['reverted_audit_id' => (int) $audit->id],
            ]);
        });

        $this->info("Rolled back Phase 10C reconciliation audit #{$auditId} for Tenant #{$tenantId}.");

        return self::SUCCESS;
    }
}
