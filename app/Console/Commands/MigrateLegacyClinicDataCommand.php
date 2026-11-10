<?php

namespace App\Console\Commands;

use App\Domains\Migration\Services\LegacyMigrationService;
use App\Models\Branch;
use App\Models\Tenant;
use App\Models\TenantMembership;
use Carbon\Carbon;
use Illuminate\Console\Command;
use JsonException;
use Throwable;

class MigrateLegacyClinicDataCommand extends Command
{
    protected $signature = 'dentra:migrate-legacy
                            {--source= : Path to Legacy V1 SQL dump file (clinic_db.sql)}
                            {--attachments-root= : Root directory containing Legacy V1 private/visit_attachments files}
                            {--tenant= : Target DENTRA V2 tenant ID or slug}
                            {--branch= : Target DENTRA V2 branch ID or slug}
                            {--batch= : Explicit migration batch ID (used for live import or --rollback)}
                            {--backup-proof= : Verified pre-import backup file path (required on live staging/production imports)}
                            {--dry-run : Parse, validate, checksum, and reconcile without writing to the database or copying files}
                            {--sanitize : Mask and synthesize PII for non-production acceptance}
                            {--rollback : Roll back a previously imported migration batch via legacy_id_crosswalks}
                            {--use-sample-dataset : Explicit opt-in to run against the built-in 2-patient synthetic dataset}
                            {--json : Output reconciliation or rollback report as JSON}';

    protected $description = 'Parse Legacy V1 clinic_db.sql, map/re-encrypt entities with crosswalks & attachments, reconcile totals, or roll back by batch.';

    public function handle(LegacyMigrationService $migrationService): int
    {
        $dryRun = (bool) $this->option('dry-run');
        $sanitize = (bool) $this->option('sanitize');
        $rollback = (bool) $this->option('rollback');
        $useSample = (bool) $this->option('use-sample-dataset');
        $sourcePath = $this->option('source');
        $attachmentsRoot = $this->option('attachments-root');
        $batchOption = $this->option('batch');
        $backupProof = $this->option('backup-proof');
        $tenantOption = $this->option('tenant');
        $branchOption = $this->option('branch');
        $asJson = (bool) $this->option('json');

        $tenant = $tenantOption
            ? Tenant::where('id', $tenantOption)->orWhere('slug', $tenantOption)->first()
            : Tenant::orderBy('id')->first();

        if (! $tenant && (! $dryRun || $rollback)) {
            $this->error('No target tenant found. Specify --tenant=<id|slug>.');

            return self::FAILURE;
        }

        // Handle deterministic batch rollback mode
        if ($rollback) {
            if ($sourcePath || $useSample) {
                $this->error('Cannot combine --rollback with --source or --use-sample-dataset.');

                return self::FAILURE;
            }

            try {
                $report = $migrationService->rollbackBatch(
                    tenantId: (int) $tenant->id,
                    batchId: is_string($batchOption) && trim($batchOption) !== '' ? trim($batchOption) : null,
                    dryRun: $dryRun
                );
            } catch (Throwable $e) {
                $this->error("Rollback failed: {$e->getMessage()}");

                return self::FAILURE;
            }

            if ($asJson) {
                $this->line(json_encode($report, JSON_PRETTY_PRINT));

                return ($report['rolled_back'] ?? false) ? self::SUCCESS : self::FAILURE;
            }

            if (! ($report['rolled_back'] ?? false)) {
                if (! empty($report['partial_failure'])) {
                    $this->error(sprintf(
                        'Partial rollback: database rolled back cleanly (%d crosswalks cleared, %d files deleted), but %d physical attachment file(s) failed deletion: %s',
                        (int) ($report['crosswalks_removed'] ?? 0),
                        (int) ($report['files_deleted'] ?? 0),
                        count($report['failed_files'] ?? []),
                        implode(', ', $report['failed_files'] ?? [])
                    ));
                } else {
                    $this->warn((string) ($report['message'] ?? 'No rollback executed.'));
                }

                return self::FAILURE;
            }

            $modeLabel = $dryRun ? 'DRY-RUN ROLLBACK' : 'EXECUTED ROLLBACK';
            $this->info("=== DENTRA V2 Legacy Migration Rollback [{$modeLabel}] ===");
            $this->line("Tenant: {$tenant->name} (#{$tenant->id}) | Batch: {$report['batch_id']}");
            $rows = [];
            foreach ($report['deleted_counts'] as $table => $cnt) {
                $rows[] = [$table, $cnt];
            }
            if (! empty($rows)) {
                $this->table(['V2 Table', 'Rows Removed'], $rows);
            }
            $this->info("Attachment files removed: {$report['files_deleted']} | Crosswalk links cleared: {$report['crosswalks_removed']}");

            return self::SUCCESS;
        }

        // Fail closed when neither --source nor explicit --use-sample-dataset is provided (DEF-S7-01 fix)
        if (empty($sourcePath) && ! $useSample) {
            $this->error('Missing migration input: specify --source=/path/to/clinic_db.sql (or --rollback, or explicit --use-sample-dataset).');

            return self::FAILURE;
        }

        if (! empty($sourcePath) && $useSample) {
            $this->error('Cannot combine --source with --use-sample-dataset.');

            return self::FAILURE;
        }

        // Pre-import structured backup manifest proof guard
        $backupProofSha256 = null;
        $backupManifest = null;
        if (! $dryRun && ! $useSample && app()->environment(['staging', 'production']) && empty($backupProof)) {
            $this->error('BACKUP_PROOF_REQUIRED: Live SQL migration on staging/production requires --backup-proof=/path/to/backup_manifest.json.');

            return self::FAILURE;
        }
        if (! empty($backupProof)) {
            try {
                $backupManifest = $this->validateBackupManifest(
                    (string) $backupProof,
                    is_string($sourcePath) && trim($sourcePath) !== '' ? trim($sourcePath) : null
                );
                $backupProofSha256 = (string) $backupManifest['manifest_sha256'];
            } catch (Throwable $e) {
                $this->error($e->getMessage());

                return self::FAILURE;
            }
        }

        $branch = $tenant
            ? ($branchOption
                ? Branch::withoutGlobalScopes()->where('tenant_id', $tenant->id)->where(function ($q) use ($branchOption) {
                    $q->where('id', $branchOption)->orWhere('slug', $branchOption);
                })->first()
                : Branch::withoutGlobalScopes()->where('tenant_id', $tenant->id)->orderBy('id')->first())
            : null;

        if (! $branch && ! $dryRun) {
            $this->error("No target branch found for tenant {$tenant?->name}.");

            return self::FAILURE;
        }

        $tenantId = (int) ($tenant?->id ?? 1);
        $branchId = (int) ($branch?->id ?? 1);
        $tenantName = $tenant?->name ?? 'Dry-Run Virtual Clinic Tenant';
        $branchName = $branch?->name ?? 'Dry-Run Virtual Main Branch';

        $doctorMembership = $tenant
            ? TenantMembership::where('tenant_id', $tenant->id)
                ->whereIn('role', ['doctor', 'org_owner', 'admin'])
                ->orderByRaw("FIELD(role, 'doctor', 'org_owner', 'admin')")
                ->first()
            : null;

        $doctorId = (int) ($doctorMembership?->user_id ?? 1);

        try {
            if ($useSample) {
                $dataset = $migrationService->sampleLegacyDataset();
                $report = $migrationService->migrateDataset(
                    tenantId: $tenantId,
                    branchId: $branchId,
                    defaultDoctorId: $doctorId,
                    legacyPayload: $dataset,
                    dryRun: $dryRun,
                    sanitize: $sanitize,
                    batchId: is_string($batchOption) && trim($batchOption) !== '' ? trim($batchOption) : null
                );
            } else {
                $report = $migrationService->migrateFromSqlDump(
                    tenantId: $tenantId,
                    branchId: $branchId,
                    defaultDoctorId: $doctorId,
                    sqlPath: (string) $sourcePath,
                    attachmentsRoot: is_string($attachmentsRoot) && trim($attachmentsRoot) !== '' ? trim($attachmentsRoot) : null,
                    dryRun: $dryRun,
                    sanitize: $sanitize,
                    batchId: is_string($batchOption) && trim($batchOption) !== '' ? trim($batchOption) : null,
                    backupManifest: $backupManifest
                );
            }
        } catch (Throwable $e) {
            $this->error("Migration failed: {$e->getMessage()}");

            return self::FAILURE;
        }

        if ($backupProofSha256 !== null) {
            $report['backup_proof_sha256'] = $backupProofSha256;
        }
        if ($backupManifest !== null) {
            $report['backup_manifest'] = $backupManifest;
        }

        if ($asJson) {
            $this->line(json_encode($report, JSON_PRETTY_PRINT));

            return $report['reconciled'] ? self::SUCCESS : self::FAILURE;
        }

        $modeLabel = $dryRun ? 'DRY-RUN (Zero Writes)' : 'LIVE IDEMPOTENT SQL IMPORT';
        $this->info("=== DENTRA V2 Legacy V1 Migration & Reconciliation [{$modeLabel}] ===");
        $this->line("Target Tenant: {$tenantName} (#{$tenantId}) | Branch: {$branchName} (#{$branchId}) | Batch: {$report['batch_id']}");
        if (! empty($report['source_file_sha256'])) {
            $this->line(sprintf(
                'Source SQL: %s (%s bytes, tables=%d, sha256=%s)',
                basename((string) $report['source_path']),
                number_format((int) $report['source_file_bytes']),
                (int) $report['schema_tables_count'],
                $report['source_file_sha256']
            ));
        }
        if ($backupProofSha256 !== null && $backupManifest !== null) {
            $this->line(sprintf(
                'Backup Manifest: id=%s | db=%s | env=%s | restore_verified=%s | sha256=%s',
                $backupManifest['backup_id'],
                $backupManifest['database_name'],
                $backupManifest['source_environment'],
                $backupManifest['isolated_restore_verified'] ? 'YES' : 'NO',
                $backupProofSha256
            ));
        }

        $rows = [];
        foreach ($report['counts'] as $entity => $stat) {
            $rows[] = [
                $entity,
                $stat['source'],
                $stat['migrated'],
                $stat['updated_idempotent'],
            ];
        }
        $this->table(['Entity', 'Source Count', 'Newly Migrated', 'Updated (Idempotent)'], $rows);

        if (! empty($report['attachments_report'])) {
            $att = $report['attachments_report'];
            $this->line(sprintf(
                'Attachments Verification: source=%d | on_disk=%d | copied=%d | missing_on_disk=%d | orphan_visit=%d | size_mismatch=%d',
                $att['source_total'],
                $att['verified_on_disk'],
                $att['copied'],
                $att['missing_on_disk'],
                $att['orphan_visit'],
                $att['size_mismatches']
            ));
        }

        $fin = $report['financials'];
        $this->info(sprintf(
            'Invoices Financial Reconciliation: Fees ₱%s -> ₱%s | Paid ₱%s -> ₱%s | Balance ₱%s -> ₱%s | Reconciled: %s',
            number_format($fin['source_total_fees'], 2),
            number_format($fin['migrated_total_fees'], 2),
            number_format($fin['source_total_paid'], 2),
            number_format($fin['migrated_total_paid'], 2),
            number_format($fin['source_total_balance'], 2),
            number_format($fin['migrated_total_balance'], 2),
            $report['reconciled'] ? 'YES' : 'NO'
        ));

        if (isset($fin['source_package_contracts_total'])) {
            $this->line(sprintf(
                'Packages & Payments: Contracts ₱%s -> ₱%s | Remaining ₱%s -> ₱%s | PkgPayments ₱%s -> ₱%s | PayTx ₱%s -> ₱%s',
                number_format($fin['source_package_contracts_total'], 2),
                number_format($fin['migrated_package_contracts_total'], 2),
                number_format($fin['source_package_remaining_total'], 2),
                number_format($fin['migrated_package_remaining_total'], 2),
                number_format($fin['source_package_payments_total'], 2),
                number_format($fin['migrated_package_payments_total'], 2),
                number_format($fin['source_payment_transactions_total'], 2),
                number_format($fin['migrated_payment_transactions_total'], 2)
            ));
        }

        if (! empty($report['conflicts'])) {
            foreach ($report['conflicts'] as $conflict) {
                $this->error("CONFLICT: {$conflict}");
            }
        }

        if (! empty($report['anomaly_summary'])) {
            $anomalyRows = [];
            foreach ($report['anomaly_summary'] as $code => $cnt) {
                $anomalyRows[] = [$code, $cnt];
            }
            $this->table(['Detected Legacy Anomaly / Orphan Code', 'Count'], $anomalyRows);
        }

        return $report['reconciled'] ? self::SUCCESS : self::FAILURE;
    }

    /**
     * Validate a structured JSON backup & isolated restoration proof manifest.
     *
     * @return array<string, mixed>
     */
    private function validateBackupManifest(string $manifestPath, ?string $sourcePath): array
    {
        if (! is_file($manifestPath) || ! is_readable($manifestPath) || filesize($manifestPath) === 0) {
            throw new \RuntimeException("Invalid or empty --backup-proof manifest file: {$manifestPath}");
        }
        if ((int) filesize($manifestPath) > 2_097_152) {
            throw new \RuntimeException("BACKUP_PROOF_INVALID: Manifest exceeds 2MB limit ({$manifestPath}).");
        }

        $raw = file_get_contents($manifestPath);
        if ($raw === false) {
            throw new \RuntimeException("BACKUP_PROOF_INVALID: Unable to read manifest {$manifestPath}.");
        }

        try {
            $data = json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
        } catch (JsonException $e) {
            throw new \RuntimeException("BACKUP_PROOF_INVALID: --backup-proof must be a valid structured JSON manifest ({$e->getMessage()}).");
        }

        if (! is_array($data) || array_is_list($data)) {
            throw new \RuntimeException('BACKUP_PROOF_INVALID: Backup manifest root must be a JSON object.');
        }

        $requiredStrings = [
            'backup_id',
            'source_environment',
            'database_name',
            'created_at',
            'restoration_target',
            'restoration_verified_at',
        ];
        foreach ($requiredStrings as $key) {
            if (! isset($data[$key]) || ! is_string($data[$key]) || trim($data[$key]) === '') {
                throw new \RuntimeException("BACKUP_PROOF_INVALID: Missing or empty required manifest field '{$key}'.");
            }
        }

        foreach (['created_at', 'restoration_verified_at'] as $dateKey) {
            try {
                $parsed = Carbon::parse((string) $data[$dateKey]);
                if ($parsed->greaterThan(now()->addMinutes(10))) {
                    throw new \RuntimeException("BACKUP_PROOF_INVALID: Manifest timestamp '{$dateKey}' cannot be in the future.");
                }
            } catch (\RuntimeException $e) {
                throw $e;
            } catch (Throwable) {
                throw new \RuntimeException("BACKUP_PROOF_INVALID: Invalid datetime for '{$dateKey}'.");
            }
        }

        $dbSha = strtolower(trim((string) ($data['db_dump_sha256'] ?? '')));
        if (! preg_match('/^[a-f0-9]{64}$/', $dbSha)) {
            throw new \RuntimeException("BACKUP_PROOF_INVALID: 'db_dump_sha256' must be a 64-character SHA-256 hex digest.");
        }

        if (! array_key_exists('attachments_included', $data) || ! is_bool($data['attachments_included'])) {
            throw new \RuntimeException("BACKUP_PROOF_INVALID: 'attachments_included' must be a boolean.");
        }

        $attArchiveSha = null;
        if ($data['attachments_included'] === true) {
            $attArchiveSha = strtolower(trim((string) ($data['attachments_archive_sha256'] ?? '')));
            if (! preg_match('/^[a-f0-9]{64}$/', $attArchiveSha)) {
                throw new \RuntimeException("BACKUP_PROOF_INVALID: 'attachments_archive_sha256' (64-char SHA-256) is required when attachments_included is true.");
            }
        } elseif (! isset($data['attachments_omission_reason']) && (($data['attachments_file_count'] ?? null) !== 0)) {
            throw new \RuntimeException("BACKUP_PROOF_INVALID: Non-attachment backups must specify 'attachments_omission_reason' or 'attachments_file_count': 0.");
        }

        if (($data['isolated_restore_verified'] ?? null) !== true) {
            throw new \RuntimeException("BACKUP_PROOF_INVALID: 'isolated_restore_verified' must strictly be true before live import.");
        }

        $summary = $data['restoration_summary'] ?? null;
        if ((! is_string($summary) || trim($summary) === '') && (! is_array($summary) || empty($summary))) {
            throw new \RuntimeException("BACKUP_PROOF_INVALID: Non-empty 'restoration_summary' documenting restore verification is required.");
        }

        if ($sourcePath !== null && is_file($sourcePath) && ! empty($data['source_sql_sha256'])) {
            $expectedSqlSha = strtolower(trim((string) $data['source_sql_sha256']));
            $actualSqlSha = strtolower((string) hash_file('sha256', $sourcePath));
            if ($expectedSqlSha !== $actualSqlSha) {
                throw new \RuntimeException("BACKUP_PROOF_SOURCE_MISMATCH: Manifest source_sql_sha256 ({$expectedSqlSha}) does not match --source SHA-256 ({$actualSqlSha}).");
            }
        }

        return [
            'backup_id' => trim((string) $data['backup_id']),
            'source_environment' => trim((string) $data['source_environment']),
            'database_name' => trim((string) $data['database_name']),
            'created_at' => trim((string) $data['created_at']),
            'db_dump_sha256' => $dbSha,
            'attachments_included' => (bool) $data['attachments_included'],
            'attachments_archive_sha256' => $attArchiveSha,
            'source_sql_sha256' => ! empty($data['source_sql_sha256']) ? strtolower(trim((string) $data['source_sql_sha256'])) : null,
            'isolated_restore_verified' => true,
            'restoration_target' => trim((string) $data['restoration_target']),
            'restoration_verified_at' => trim((string) $data['restoration_verified_at']),
            'manifest_sha256' => (string) hash_file('sha256', $manifestPath),
        ];
    }
}
