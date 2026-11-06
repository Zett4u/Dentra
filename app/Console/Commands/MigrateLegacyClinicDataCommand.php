<?php

namespace App\Console\Commands;

use App\Domains\Migration\Services\LegacyMigrationService;
use App\Models\Branch;
use App\Models\Tenant;
use App\Models\TenantMembership;
use Illuminate\Console\Command;

class MigrateLegacyClinicDataCommand extends Command
{
    protected $signature = 'dentra:migrate-legacy
                            {--dry-run : Validate and reconcile Legacy V1 records without writing to the database}
                            {--sanitize : Mask and synthesize PII for staging acceptance}
                            {--tenant= : Target DENTRA V2 tenant ID or slug}
                            {--branch= : Target DENTRA V2 branch ID or slug}
                            {--json : Output reconciliation report as JSON}';

    protected $description = 'Deterministically migrate and reconcile Legacy V1 clinic data into a DENTRA V2 tenant/branch (--dry-run supported).';

    public function handle(LegacyMigrationService $migrationService): int
    {
        $dryRun = (bool) $this->option('dry-run');
        $sanitize = (bool) $this->option('sanitize');
        $tenantOption = $this->option('tenant');
        $branchOption = $this->option('branch');

        $tenant = $tenantOption
            ? Tenant::where('id', $tenantOption)->orWhere('slug', $tenantOption)->first()
            : Tenant::orderBy('id')->first();

        if (! $tenant && ! $dryRun) {
            $this->error('No target tenant found. Specify --tenant=<id|slug>.');
            return self::FAILURE;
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

        $dataset = $migrationService->sampleLegacyDataset();
        $report = $migrationService->migrateDataset(
            tenantId: $tenantId,
            branchId: $branchId,
            defaultDoctorId: $doctorId,
            legacyPayload: $dataset,
            dryRun: $dryRun,
            sanitize: $sanitize
        );

        if ($this->option('json')) {
            $this->line(json_encode($report, JSON_PRETTY_PRINT));
            return $report['reconciled'] ? self::SUCCESS : self::FAILURE;
        }

        $modeLabel = $dryRun ? 'DRY-RUN (Zero Database Writes)' : 'LIVE IDEMPOTENT IMPORT';
        $this->info("=== DENTRA V2 Legacy V1 Migration & Reconciliation [{$modeLabel}] ===");
        $this->line("Target Tenant: {$tenantName} (#{$tenantId}) | Branch: {$branchName} (#{$branchId})");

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

        $fin = $report['financials'];
        $this->info(sprintf(
            'Financial Reconciliation: Fees ₱%s -> ₱%s | Paid ₱%s -> ₱%s | Balance ₱%s -> ₱%s | Reconciled: %s',
            number_format($fin['source_total_fees'], 2),
            number_format($fin['migrated_total_fees'], 2),
            number_format($fin['source_total_paid'], 2),
            number_format($fin['migrated_total_paid'], 2),
            number_format($fin['source_total_balance'], 2),
            number_format($fin['migrated_total_balance'], 2),
            $report['reconciled'] ? 'YES' : 'NO'
        ));

        return $report['reconciled'] ? self::SUCCESS : self::FAILURE;
    }
}
