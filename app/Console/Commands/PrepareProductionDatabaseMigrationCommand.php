<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Domains\Security\Services\DentraStagingToProductionMigrationService;
use Illuminate\Console\Command;

class PrepareProductionDatabaseMigrationCommand extends Command
{
    protected $signature = 'dentra:migration:prepare-production
        {--storage-source= : Required path to read-only source storage/app directory}
        {--storage-dest= : Required distinct destination storage/app directory}
        {--manifest-out= : Optional path to write sanitized JSON manifest (chmod 0600)}
        {--target-url= : Explicit HTTPS target origin for this run}
        {--expected-db= : Optional expected database name verified against connected SELECT DATABASE()}
        {--identity-map= : Optional path to explicit Xoftware X org/subject JSON reconciliation map}
        {--dry-run : Execute full non-mutating validation, integrity, and checksum reconciliation check}
        {--strict-storage : Fail closed if unreferenced orphan private files exist in storage}
        {--rehearsal : Execute strictly in isolated disposable rehearsal mode}
        {--authorize-production : Explicit authorization flag required for live production migration}
        {--force : Required confirmation flag when APP_ENV=production}';

    protected $description = 'Fail-closed re-keying of DENTRA V2 staging DB and encrypted storage assets to independent production keys';

    public function handle(DentraStagingToProductionMigrationService $service): int
    {
        if (app()->environment('staging')) {
            $this->error('Refusing to run production migration tooling inside staging environment.');

            return self::FAILURE;
        }

        $isRehearsal = (bool) $this->option('rehearsal');
        $authorizeProduction = (bool) $this->option('authorize-production');

        if ($isRehearsal === $authorizeProduction) {
            $this->error('Specify exactly one mode: --rehearsal (isolated disposable rehearsal) or --authorize-production (explicit live production authorization).');

            return self::FAILURE;
        }

        $mode = $isRehearsal
            ? DentraStagingToProductionMigrationService::MODE_REHEARSAL
            : DentraStagingToProductionMigrationService::MODE_PRODUCTION;

        if ($authorizeProduction && ! app()->environment('production')) {
            $this->error('Production migration authorization requires APP_ENV=production. Current environment: '.app()->environment().'.');

            return self::FAILURE;
        }

        if (app()->environment('production') && ! $this->option('force')) {
            $this->error('Pass --force to execute migration command in APP_ENV=production.');

            return self::FAILURE;
        }

        $targetUrl = trim((string) ($this->option('target-url') ?? ''));
        if ($targetUrl === '') {
            $this->error('Missing explicit --target-url HTTPS origin. Silent APP_URL fallback is prohibited.');

            return self::FAILURE;
        }
        $expectedDb = trim((string) ($this->option('expected-db') ?? ''));

        $sourceKeys = [];
        $destKeys = [];
        foreach (DentraStagingToProductionMigrationService::REQUIRED_KEYS as $keyId) {
            $sourceVal = $this->readRuntimeEnv("MIGRATION_SOURCE_{$keyId}");
            if ($sourceVal === '') {
                $this->error("Missing explicit MIGRATION_SOURCE_{$keyId} environment variable. Source migration keys must be provided explicitly.");

                return self::FAILURE;
            }
            $sourceKeys[$keyId] = $sourceVal;

            // Runtime APP_KEY / crypto config fallback is prohibited so migration keys cannot silently target wrong keys
            $destVal = $this->readRuntimeEnv("MIGRATION_DEST_{$keyId}");
            if ($destVal === '') {
                $this->error("Missing explicit MIGRATION_DEST_{$keyId} environment variable. Runtime key fallback is prohibited.");

                return self::FAILURE;
            }
            $destKeys[$keyId] = $destVal;
        }

        $storageSource = trim((string) ($this->option('storage-source') ?? ''));
        $storageDest = trim((string) ($this->option('storage-dest') ?? ''));

        if ($storageSource === '') {
            $this->error('Missing required --storage-source directory path.');

            return self::FAILURE;
        }

        if ($storageDest === '') {
            $this->error('Missing required --storage-dest directory path. Destination never defaults to source.');

            return self::FAILURE;
        }

        $manifestOutOpt = $this->option('manifest-out');
        $manifestPath = is_string($manifestOutOpt) && trim($manifestOutOpt) !== ''
            ? trim($manifestOutOpt)
            : null;

        $identityMapOpt = $this->option('identity-map');
        $identityMap = null;
        if (is_string($identityMapOpt) && trim($identityMapOpt) !== '') {
            $mapPath = trim($identityMapOpt);
            if (is_link($mapPath) || ! is_file($mapPath) || ! is_readable($mapPath)) {
                $this->error("Invalid or unreadable --identity-map file '{$mapPath}'.");

                return self::FAILURE;
            }
            $decodedMap = json_decode((string) file_get_contents($mapPath), true);
            if (! is_array($decodedMap)) {
                $this->error("Invalid JSON in --identity-map file '{$mapPath}'.");

                return self::FAILURE;
            }
            $identityMap = $decodedMap;
        }

        try {
            if ($manifestPath !== null) {
                // Pre-validate/prepare secure 0700 manifest directory BEFORE mutating storage or DB
                $this->ensureSecureManifestDirectory($manifestPath);
            }

            $result = $service->executeWithOptions(
                $sourceKeys,
                $destKeys,
                $targetUrl,
                $storageSource,
                $storageDest,
                $mode,
                $authorizeProduction,
                $expectedDb !== '' ? $expectedDb : null,
                [
                    'dry_run' => (bool) $this->option('dry-run'),
                    'strict_orphan_storage' => (bool) $this->option('strict-storage'),
                    'identity_map' => $identityMap,
                    'source_app_key_string' => $sourceKeys['APP_KEY'],
                    'dest_app_key_string' => $destKeys['APP_KEY'],
                ]
            );

            $json = json_encode($result, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
            if ($manifestPath !== null) {
                $this->writeManifestSecurely($manifestPath, $json.PHP_EOL);
            }
        } catch (\RuntimeException $e) {
            $this->error($e->getMessage());

            return self::FAILURE;
        }

        $this->line($json);

        return self::SUCCESS;
    }

    /**
     * Validate the manifest file path & every existing/missing ancestor down to dirname($manifestPath)
     * BEFORE storage or DB mutation: rejects symlinks (including dangling), non-regular targets
     * (dirs, FIFOs, sockets, device nodes), hardlinked/permissive/foreign files, and unsafe ancestors.
     */
    private function ensureSecureManifestDirectory(string $manifestPath): void
    {
        if (str_contains($manifestPath, "\0") || str_contains($manifestPath, '\\')) {
            throw new \RuntimeException('Unsafe manifest output file path rejected.');
        }

        if (! str_starts_with($manifestPath, '/')) {
            throw new \RuntimeException('Manifest output path must be an explicit absolute path.');
        }

        $segments = explode('/', ltrim($manifestPath, '/'));
        foreach ($segments as $segment) {
            if ($segment === '' || $segment === '.' || $segment === '..') {
                throw new \RuntimeException('Unsafe manifest output path traversal or empty segment rejected.');
            }
        }

        if (count($segments) < 2) {
            throw new \RuntimeException('Manifest output file cannot reside directly in filesystem root.');
        }

        $euid = function_exists('posix_geteuid') ? posix_geteuid() : null;

        // Check leaf path first with is_link() & lstat() before file_exists() so dangling symlinks and special files fail preflight.
        $this->assertExistingManifestTargetIsSafe($manifestPath, $euid);

        $outDir = dirname($manifestPath);
        $dirSegments = array_slice($segments, 0, -1);

        $previousUmask = umask(0077);
        try {
            $prefix = '';
            $lastIndex = count($dirSegments) - 1;
            foreach ($dirSegments as $idx => $segment) {
                $prefix .= '/'.$segment;
                $isTargetDir = $idx === $lastIndex;

                if (is_link($prefix)) {
                    throw new \RuntimeException("Refusing symlink component in manifest path: '{$prefix}'.");
                }

                if (file_exists($prefix)) {
                    if (! is_dir($prefix)) {
                        throw new \RuntimeException("Manifest path component '{$prefix}' is not a directory.");
                    }
                    $this->assertManifestDirSecurity($prefix, $isTargetDir, $euid);
                } else {
                    if (! @mkdir($prefix, 0700, false) && ! is_dir($prefix)) {
                        throw new \RuntimeException("Unable to create manifest output directory '{$prefix}'.");
                    }
                    if (is_link($prefix)) {
                        throw new \RuntimeException("Refusing symlink component in manifest path: '{$prefix}'.");
                    }
                    $this->assertManifestDirSecurity($prefix, true, $euid);
                }
            }

            clearstatcache(true, $outDir);
            $realOutDir = realpath($outDir);
            if ($realOutDir === false || $realOutDir !== $outDir || is_link($outDir)) {
                throw new \RuntimeException("Manifest output directory '{$outDir}' failed canonical path verification.");
            }
            $this->assertManifestDirSecurity($realOutDir, true, $euid);

            // Re-verify existing regular target canonical path after directory traversal
            $leafStat = $this->assertExistingManifestTargetIsSafe($manifestPath, $euid);
            if ($leafStat !== null) {
                $realLeaf = realpath($manifestPath);
                if ($realLeaf === false || $realLeaf !== $manifestPath) {
                    throw new \RuntimeException("Manifest output file '{$manifestPath}' failed canonical path verification.");
                }
            }
        } finally {
            umask($previousUmask);
        }
    }

    /**
     * @return array<int|string, int>|null
     */
    private function assertExistingManifestTargetIsSafe(string $manifestPath, ?int $euid): ?array
    {
        clearstatcache(true, $manifestPath);
        if (is_link($manifestPath)) {
            throw new \RuntimeException("Refusing symlink or dangling symlink manifest target: '{$manifestPath}'.");
        }

        $lstat = @lstat($manifestPath);
        if ($lstat === false) {
            return null;
        }

        if (($lstat['mode'] & 0170000) !== 0100000) {
            throw new \RuntimeException("Refusing non-regular manifest output target (directory, FIFO, socket, or device): '{$manifestPath}'.");
        }

        if (($lstat['nlink'] ?? 0) !== 1) {
            throw new \RuntimeException("Refusing hard-linked manifest output file '{$manifestPath}' (nlink=".($lstat['nlink'] ?? 0).').');
        }

        if ($euid !== null && ($lstat['uid'] ?? -1) !== $euid) {
            throw new \RuntimeException("Manifest output file '{$manifestPath}' owner mismatch.");
        }

        if ((($lstat['mode'] ?? 0) & 0077) !== 0) {
            throw new \RuntimeException("Manifest output file '{$manifestPath}' must restrict group/world permissions (expected 0600).");
        }

        return $lstat;
    }

    private function assertManifestDirSecurity(string $dir, bool $requireStrict0700, ?int $euid): void
    {
        clearstatcache(true, $dir);
        $perms = fileperms($dir);
        if ($perms === false) {
            throw new \RuntimeException("Unable to read permissions for manifest directory '{$dir}'.");
        }
        $modeBits = $perms & 07777;
        $owner = fileowner($dir);
        if ($euid !== null && $owner === false) {
            throw new \RuntimeException("Unable to determine owner for manifest directory '{$dir}'.");
        }

        if ($requireStrict0700) {
            if (($modeBits & 0077) !== 0) {
                throw new \RuntimeException("Manifest output directory '{$dir}' must restrict group/world permissions (expected 0700).");
            }
            if ($euid !== null && $owner !== $euid) {
                throw new \RuntimeException("Manifest output directory '{$dir}' owner mismatch.");
            }

            return;
        }

        // Only root-owned sticky system temp directories (/tmp, /var/tmp) may have 0022 write bits on ancestors.
        $isStickySystemTmp = in_array($dir, ['/tmp', '/var/tmp'], true) && $owner === 0 && ($modeBits & 01000) !== 0;
        if (! $isStickySystemTmp && ($modeBits & 0022) !== 0) {
            throw new \RuntimeException("Manifest ancestor directory '{$dir}' must not be group/world-writable.");
        }

        if ($euid !== null && $owner !== $euid && ! ($euid !== 0 && $owner === 0)) {
            throw new \RuntimeException("Manifest ancestor directory '{$dir}' owner mismatch.");
        }
    }

    private function writeManifestSecurely(string $manifestPath, string $payload): void
    {
        $this->ensureSecureManifestDirectory($manifestPath);
        $euid = function_exists('posix_geteuid') ? posix_geteuid() : null;

        $previousUmask = umask(0177);
        $fh = null;
        try {
            // Pure-PHP fopen() lacks O_NOFOLLOW; mitigate local swaps with pre-flight checks, 0700 parent dir, lock, and lstat/fstat inode check.
            $fh = @fopen($manifestPath, 'cb');
            if ($fh === false || ! flock($fh, LOCK_EX)) {
                throw new \RuntimeException("Failed opening manifest file '{$manifestPath}' securely.");
            }

            clearstatcache(true, $manifestPath);
            $lstat = @lstat($manifestPath);
            $fstat = fstat($fh);
            if (
                $lstat === false
                || $fstat === false
                || (($lstat['mode'] & 0170000) !== 0100000)
                || (($fstat['mode'] & 0170000) !== 0100000)
                || $lstat['ino'] !== $fstat['ino']
                || $lstat['dev'] !== $fstat['dev']
                || ($lstat['nlink'] ?? 0) !== 1
                || ($fstat['nlink'] ?? 0) !== 1
                || (($lstat['mode'] & 0077) !== 0)
                || (($fstat['mode'] & 0077) !== 0)
                || ($euid !== null && (($lstat['uid'] ?? -1) !== $euid || ($fstat['uid'] ?? -1) !== $euid))
            ) {
                throw new \RuntimeException("Manifest output file '{$manifestPath}' failed regular-file metadata/inode verification.");
            }

            if (! @chmod($manifestPath, 0600)) {
                throw new \RuntimeException("Failed enforcing 0600 permissions on manifest file '{$manifestPath}'.");
            }

            if (! ftruncate($fh, 0) || fwrite($fh, $payload) !== strlen($payload) || ! fflush($fh)) {
                throw new \RuntimeException("Failed writing manifest file '{$manifestPath}'.");
            }

            clearstatcache(true, $manifestPath);
            $perms = fileperms($manifestPath);
            if ($perms === false || ($perms & 0077) !== 0) {
                throw new \RuntimeException("Manifest file '{$manifestPath}' failed 0600 permission verification.");
            }
        } finally {
            if (is_resource($fh)) {
                @flock($fh, LOCK_UN);
                @fclose($fh);
            }
            umask($previousUmask);
        }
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
