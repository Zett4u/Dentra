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
    public static function enforceSafeTestDatabase(?string $overrideDb = null, ?string $overrideEnv = null, ?string $overrideHost = null, ?string $overrideUser = null): void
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

        // Host verification: strict allowlist for test database hosts
        $host = $overrideHost;
        if ($host === null && function_exists('app') && app()->has('config')) {
            $host = config("database.connections.{$connection}.host");
        }

        if ($host === null && $overrideDb !== null) {
            // When executing guard in unit isolation without booted app context
            $host = '127.0.0.1';
        }

        if ($connection !== 'sqlite' || ! empty($host)) {
            if (empty($host)) {
                throw new \RuntimeException("FAIL-CLOSED: Test database host is not configured for connection [{$connection}].");
            }

            $normalizedHost = strtolower(trim((string) $host));

            // Positive allowlist of authorized test hosts
            $allowedHosts = [
                '127.0.0.1',
                'localhost',
                '::1',
                'mysql',
                'dentra-s0-mysql',
            ];

            $extraAllowed = getenv('TEST_DB_ALLOWED_HOSTS') ?: (function_exists('env') ? env('TEST_DB_ALLOWED_HOSTS') : null);
            if (! empty($extraAllowed)) {
                $extraList = array_filter(array_map('trim', explode(',', strtolower((string) $extraAllowed))));
                $allowedHosts = array_merge($allowedHosts, $extraList);
            }

            if (! in_array($normalizedHost, $allowedHosts, true)) {
                throw new \RuntimeException("FAIL-CLOSED: Unsafe or unapproved database host [{$host}] detected! Tests must strictly target approved local/container test database hosts (e.g. 127.0.0.1, localhost, mysql, dentra-s0-mysql).");
            }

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

        // Dedicated credentials verification: prevent execution under production/administrative usernames
        $username = $overrideUser;
        if ($username === null && function_exists('app') && app()->has('config')) {
            $username = config("database.connections.{$connection}.username");
        }

        if (! empty($username)) {
            $normalizedUser = strtolower(trim((string) $username));
            $prohibitedUsers = [
                'prod',
                'production',
                'live',
                'clinic_admin',
                'master',
                'admin',
                'db_owner',
            ];

            foreach ($prohibitedUsers as $prohibited) {
                if ($normalizedUser === $prohibited || str_starts_with($normalizedUser, $prohibited . '_') || str_starts_with($normalizedUser, $prohibited . '@')) {
                    throw new \RuntimeException("FAIL-CLOSED: Unsafe database user account [{$username}] detected! Tests are strictly forbidden from executing under production or administrative credentials.");
                }
            }
        }
    }

    /**
     * Over-the-wire database verification: verifies the actual live PDO database and user identity
     * before any destructive operation, migration, or refresh is permitted.
     */
    public static function verifyConnectedDatabaseInstance(?\Illuminate\Database\Connection $connection = null): void
    {
        if ($connection === null && (! function_exists('app') || ! app()->has('db'))) {
            return;
        }

        $conn = $connection ?? app('db')->connection();
        $driver = $conn->getDriverName();

        if ($driver === 'sqlite') {
            $dbName = $conn->getDatabaseName();
            if ($dbName !== ':memory:' && ! str_ends_with($dbName, '_testing.sqlite') && ! str_ends_with($dbName, '_test.sqlite')) {
                throw new \RuntimeException("FAIL-CLOSED: Connected SQLite database [{$dbName}] is not an authorized test database.");
            }
            return;
        }

        if ($driver === 'mysql' || $driver === 'mariadb') {
            try {
                $result = $conn->selectOne('SELECT DATABASE() AS current_db, CURRENT_USER() AS connected_user');
                $currentDb = strtolower(trim((string) ($result->current_db ?? '')));
                $currentUser = strtolower(trim((string) ($result->connected_user ?? '')));

                if (empty($currentDb)) {
                    throw new \RuntimeException("FAIL-CLOSED: Active connected database name could not be verified via SELECT DATABASE().");
                }

                if (! str_ends_with($currentDb, '_testing') && ! str_ends_with($currentDb, '_test')) {
                    throw new \RuntimeException("FAIL-CLOSED: Active connected database [{$currentDb}] is not an authorized test database ending in _testing or _test.");
                }

                $prohibitedUserPatterns = ['prod', 'production', 'live', 'clinic_admin', 'master', 'admin', 'db_owner'];
                foreach ($prohibitedUserPatterns as $prohibited) {
                    if (str_starts_with($currentUser, $prohibited . '@') || $currentUser === $prohibited || str_starts_with($currentUser, $prohibited . '_')) {
                        throw new \RuntimeException("FAIL-CLOSED: Unsafe database user account [{$currentUser}] detected on active test connection.");
                    }
                }
            } catch (\Throwable $e) {
                if ($e instanceof \RuntimeException) {
                    throw $e;
                }
                throw new \RuntimeException("FAIL-CLOSED: Unable to securely verify connected database instance: " . $e->getMessage(), 0, $e);
            }
        }
    }

    protected function beforeRefreshingDatabase()
    {
        self::enforceSafeTestDatabase();
        self::verifyConnectedDatabaseInstance();
    }

    protected function refreshTestDatabase()
    {
        $conn = config('database.default', 'mysql');
        $activeDb = strtolower(trim((string) config("database.connections.{$conn}.database")));

        if (! \Illuminate\Foundation\Testing\RefreshDatabaseState::$migrated) {
            if (! \Illuminate\Support\Facades\Schema::hasTable('migrations')) {
                $this->artisan('migrate', ['--force' => true]);
            } elseif ($activeDb === 'clinic_v2_phpunit_test') {
                $this->artisan('migrate', ['--force' => true]);
            }

            $this->app[\Illuminate\Contracts\Console\Kernel::class]->setArtisan(null);
            \Illuminate\Foundation\Testing\RefreshDatabaseState::$migrated = true;
        }

        $this->beginDatabaseTransaction();
    }

    protected function setUp(): void
    {
        parent::setUp();
        self::enforceSafeTestDatabase();
        self::verifyConnectedDatabaseInstance();
    }

    private mixed $lastActingUserId = null;

    public function actingAs(\Illuminate\Contracts\Auth\Authenticatable $user, $guard = null)
    {
        // A real user switch is logout+login (fresh session); actingAs() keeps the old session, so mimic that here.
        if ($this->lastActingUserId !== null && $this->lastActingUserId !== $user->getAuthIdentifier()) {
            $this->flushSession();
        }
        $this->lastActingUserId = $user->getAuthIdentifier();

        // AuthenticateSession compares this hash; a real login stores it, actingAs() does not.
        $guardName = $guard ?? config('auth.defaults.guard', 'web');
        $password = $user->getAuthPassword();
        if ($password !== null && $password !== '') {
            $this->withSession(['password_hash_'.$guardName => $password]);
        }

        return parent::actingAs($user, $guard);
    }

    protected function tearDown(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        MockSubscriptionProvider::clearOverrides();

        parent::tearDown();
    }
}
