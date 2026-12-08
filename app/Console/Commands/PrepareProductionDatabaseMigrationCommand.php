<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Domains\Security\Services\DentraStagingToProductionMigrationService;
use Illuminate\Console\Command;

class PrepareProductionDatabaseMigrationCommand extends Command
{
    protected $signature = 'dentra:migration:prepare-production
        {--storage-source= : Path to source storage/app directory}
        {--storage-dest= : Path to destination storage/app directory}
        {--manifest-out= : Optional path to write sanitized JSON manifest}
        {--target-url= : Production base HTTPS URL (defaults to config app.url)}
        {--force : Required confirmation flag when APP_ENV=production}';

    protected $description = 'Fail-closed re-keying of DENTRA V2 staging DB and encrypted storage assets to independent production keys';

    public function handle(DentraStagingToProductionMigrationService $service): int
    {
        if (app()->environment('staging')) {
            $this->error('Refusing to run production migration tooling inside staging environment.');

            return self::FAILURE;
        }

        if (app()->environment('production') && ! $this->option('force')) {
            $this->error('Pass --force to execute production database migration in APP_ENV=production.');

            return self::FAILURE;
        }

        $targetUrl = trim((string) ($this->option('target-url') ?: $this->readRuntimeEnv('APP_URL') ?: config('app.url', '')));

        $sourceKeys = [];
        $destKeys = [];
        foreach (DentraStagingToProductionMigrationService::REQUIRED_KEYS as $keyId) {
            $sourceKeys[$keyId] = $this->readRuntimeEnv("MIGRATION_SOURCE_{$keyId}");
            $destEnv = $this->readRuntimeEnv("MIGRATION_DEST_{$keyId}");
            if ($destEnv !== '') {
                $destKeys[$keyId] = $destEnv;
            } else {
                $destKeys[$keyId] = $keyId === 'APP_KEY'
                    ? ($this->readRuntimeEnv('APP_KEY') ?: (string) config('app.key', ''))
                    : ($this->readRuntimeEnv($keyId) ?: (string) config("crypto.keys.{$keyId}", ''));
            }
        }

        $storageSource = $this->option('storage-source');
        $storageDest = $this->option('storage-dest');

        $result = $service->execute(
            $sourceKeys,
            $destKeys,
            $targetUrl,
            is_string($storageSource) && $storageSource !== '' ? $storageSource : null,
            is_string($storageDest) && $storageDest !== '' ? $storageDest : null
        );

        $json = json_encode($result, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        $manifestOut = $this->option('manifest-out');
        if (is_string($manifestOut) && trim($manifestOut) !== '') {
            $outDir = dirname($manifestOut);
            if (! is_dir($outDir)) {
                mkdir($outDir, 0770, true);
            }
            file_put_contents($manifestOut, $json.PHP_EOL);
        }

        $this->line($json);

        return self::SUCCESS;
    }

    /**
     * Read environment variables directly so config:cache in production never masks runtime MIGRATION_* secrets.
     */
    private function readRuntimeEnv(string $name): string
    {
        $val = getenv($name);
        if (is_string($val) && trim($val) !== '') {
            return trim($val);
        }
        if (isset($_SERVER[$name]) && is_string($_SERVER[$name]) && trim($_SERVER[$name]) !== '') {
            return trim($_SERVER[$name]);
        }
        if (isset($_ENV[$name]) && is_string($_ENV[$name]) && trim($_ENV[$name]) !== '') {
            return trim($_ENV[$name]);
        }

        return '';
    }
}
