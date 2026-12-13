<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Domains\Subscription\Services\CentralEntitlementClient;
use App\Domains\Tenant\Services\TenantProvisioningService;
use App\Models\SatellitePairingTrust;
use App\Models\Tenant;
use Illuminate\Console\Command;

class ReconcileCentralTenantsCommand extends Command
{
    protected $signature = 'tenants:reconcile-central
                            {--org-uuid= : Specific Central organization UUID to reconcile}
                            {--owner-sub= : Optional Central OIDC subject of the organization owner}
                            {--owner-email= : Optional email of the organization owner}
                            {--org-name= : Optional organization display name when bootstrapping}
                            {--dry-run : Review intended changes without modifying database}';

    protected $description = 'Safely reconcile Central subscriber organizations and legacy contracts with DENTRA clinic tenants';

    public function handle(
        CentralEntitlementClient $entitlementClient,
        TenantProvisioningService $provisioningService
    ): int {
        $this->info('Starting Authoritative Central Subscriber & Tenant Reconciliation...');

        if (! filter_var(config('services.xoftware_x.enabled', false), FILTER_VALIDATE_BOOLEAN) && ! $this->option('org-uuid')) {
            $this->info('Skipped: Xoftware Central integration is disabled (XOFTWARE_INTEGRATION_ENABLED=false).');

            return Command::SUCCESS;
        }

        $trust = SatellitePairingTrust::current();
        if (! $trust || empty($trust->deployment_uuid)) {
            $this->error('[-] Error: Satellite deployment is not paired with Central.');

            return Command::FAILURE;
        }

        $this->line("  ✓ Satellite Deployment: {$trust->deployment_uuid} (Issuer: {$trust->central_issuer})");

        $targetOrgUuid = $this->option('org-uuid');
        $dryRun = (bool) $this->option('dry-run');

        if ($dryRun) {
            $this->warn('  [!] DRY-RUN MODE: No database records will be modified.');
        }

        $orgUuidsToProcess = [];
        if ($targetOrgUuid) {
            $orgUuidsToProcess[] = (string) $targetOrgUuid;
        } else {
            // Reconcile existing tenants linked to Central orgs
            $existing = Tenant::whereNotNull('xoftware_org_id')->pluck('xoftware_org_id')->all();
            $orgUuidsToProcess = array_unique($existing);
        }

        if (empty($orgUuidsToProcess)) {
            $this->warn('No organization UUIDs specified or found to reconcile.');

            return Command::SUCCESS;
        }

        $this->info('Processing '.count($orgUuidsToProcess).' organization(s)...');

        $successCount = 0;
        $failedCount = 0;

        foreach ($orgUuidsToProcess as $orgUuid) {
            $this->line('------------------------------------------------------------------');
            $this->line("Inspecting Central Org UUID: [{$orgUuid}]");

            $result = $provisioningService->reconcileOrganization(
                organizationUuid: $orgUuid,
                dryRun: $dryRun,
                ownerSub: $this->option('owner-sub') ? (string) $this->option('owner-sub') : null,
                ownerEmail: $this->option('owner-email') ? (string) $this->option('owner-email') : null,
                orgNameOverride: $this->option('org-name') ? (string) $this->option('org-name') : null,
            );

            if ($result['status'] === 'reconciled' || $result['status'] === 'dry_run_ready') {
                $successCount++;
                $this->info("  [✓] Status: {$result['status']}");
                $this->line("      Tenant: #{$result['tenant_id']} [{$result['tenant_name']}] (New: ".($result['is_new'] ? 'YES' : 'NO').')');
                $this->line("      Plan: {$result['plan_code']}");
                $this->line("      Owner: User #{$result['owner_id']} [{$result['owner_email']}]");
                $this->line("      Message: {$result['message']}");
            } else {
                $failedCount++;
                $this->error("  [-] Status: {$result['status']}");
                $this->line("      Message: {$result['message']}");
            }
        }

        $this->line('------------------------------------------------------------------');
        $this->info("Reconciliation complete. Succeeded: {$successCount}, Failed/Skipped: {$failedCount}");

        return $failedCount === 0 ? Command::SUCCESS : Command::FAILURE;
    }
}
