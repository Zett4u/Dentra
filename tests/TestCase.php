<?php

namespace Tests;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;

abstract class TestCase extends BaseTestCase
{
    use RefreshDatabase;

    /**
     * Fail-closed guard: ensure tests NEVER execute against development, staging, or production databases.
     * Must be called before any database refresh or migration occurs.
     */
    public static function enforceSafeTestDatabase(?string $overrideDb = null, ?string $overrideEnv = null, ?string $overrideHost = null): void
    {
        $env = $overrideEnv ?? (function_exists('app') ? app()->environment() : 'testing');
        if ($env !== 'testing') {
            throw new \RuntimeException("FAIL-CLOSED: Tests must strictly run in [testing] environment. Current environment is [{$env}].");
        }

        $connection = 'mysql';
        if (function_exists('app') && app()->has('config')) {
            $connection = config('database.default', 'mysql');
        }

        $database = $overrideDb;
        if ($database === null && function_exists('app') && app()->has('config')) {
            $database = config("database.connections.{$connection}.database");
        }

        if (empty($database)) {
            throw new \RuntimeException("FAIL-CLOSED: Test database name is empty or not configured on connection [{$connection}].");
        }

        // Specifically block dangerous production/staging/dev database patterns
        $prohibitedPatterns = [
            'clinic',
            'clinic_prod',
            'clinic_production',
            'clinic_staging',
            'clinic_stage',
            'clinic_dev',
            'clinic_development',
            'clinic_local',
            'xoftware',
            'xoftware_x',
            'flexzone',
            'flexzone_v2',
        ];

        $normalizedDb = strtolower(trim((string) $database));

        if (in_array($normalizedDb, $prohibitedPatterns, true)) {
            throw new \RuntimeException("FAIL-CLOSED: Prohibited database name [{$database}] detected! Tests are strictly forbidden from targeting non-test databases.");
        }

        // Host verification: block connection to remote cloud or production database instances
        $host = $overrideHost;
        if ($host === null && function_exists('app') && app()->has('config')) {
            $host = config("database.connections.{$connection}.host");
        }

        if (! empty($host)) {
            $normalizedHost = strtolower(trim((string) $host));
            $prohibitedHostFragments = [
                'rds.amazonaws.com',
                'cloudsql',
                'database.windows.net',
                'cleardb',
                'planetscale.net',
                'supabase.co',
                'prod.',
                'prod-',
                'production.',
                'production-',
                'staging.',
                'staging-',
                'live.',
                'live-',
            ];

            foreach ($prohibitedHostFragments as $fragment) {
                if (str_contains($normalizedHost, $fragment)) {
                    throw new \RuntimeException("FAIL-CLOSED: Unsafe database host [{$host}] detected! Tests are strictly forbidden from pointing to remote cloud, staging, or production database instances.");
                }
            }
        }

        // Allowed database criteria:
        // 1. sqlite :memory: or *_testing.sqlite
        // 2. MySQL / PostgreSQL ending strictly in '_testing' or '_test'
        $isSafeSqlite = ($connection === 'sqlite' && ($database === ':memory:' || str_ends_with($normalizedDb, '_testing.sqlite') || str_ends_with($normalizedDb, '_test.sqlite')));
        $isSafeRemote = (str_ends_with($normalizedDb, '_testing') || str_ends_with($normalizedDb, '_test'));

        if (! $isSafeSqlite && ! $isSafeRemote) {
            throw new \RuntimeException("FAIL-CLOSED: Test database safety guard blocked execution on database [{$database}]. Isolated test databases must end with [_testing] or [_test].");
        }
    }

    protected function beforeRefreshingDatabase()
    {
        self::enforceSafeTestDatabase();
    }

    protected function setUp(): void
    {
        parent::setUp();
        self::enforceSafeTestDatabase();
    }

    protected function tearDown(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        MockSubscriptionProvider::clearOverrides();

        parent::tearDown();
    }
}
