<?php

namespace Tests\Unit\Security;

use PHPUnit\Framework\TestCase as BaseUnitTestCase;
use RuntimeException;
use Tests\TestCase;

class TestDatabaseSafetyGuardTest extends BaseUnitTestCase
{
    /**
     * Positive test: an isolated database ending in _testing in testing environment passes.
     */
    public function test_safe_test_database_is_permitted(): void
    {
        // Should execute without throwing an exception
        TestCase::enforceSafeTestDatabase('clinic_v2_testing', 'testing');
        TestCase::enforceSafeTestDatabase('clinic_testing', 'testing');
        TestCase::enforceSafeTestDatabase('tenant_isolation_test', 'testing');
        $this->assertTrue(true);
    }

    /**
     * Negative test: explicitly prohibited production and staging database names fail closed.
     */
    public function test_prohibited_production_and_staging_databases_are_blocked(): void
    {
        $prohibited = [
            'clinic',
            'clinic_prod',
            'clinic_production',
            'clinic_staging',
            'clinic_stage',
            'clinic_dev',
            'clinic_development',
            'clinic_local',
            'xoftware_x',
            'flexzone_v2',
        ];

        foreach ($prohibited as $dbName) {
            try {
                TestCase::enforceSafeTestDatabase($dbName, 'testing');
                $this->fail("Expected RuntimeException for prohibited database [{$dbName}] was not thrown.");
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('FAIL-CLOSED: Prohibited database name', $e->getMessage());
            }
        }
    }

    /**
     * Negative test: arbitrary databases not ending with _testing or _test fail closed.
     */
    public function test_non_test_suffix_database_is_blocked(): void
    {
        $unsafe = [
            'dentra_live',
            'dentra_backup',
            'production_data',
            'arbitrary_db',
        ];

        foreach ($unsafe as $dbName) {
            try {
                TestCase::enforceSafeTestDatabase($dbName, 'testing');
                $this->fail("Expected RuntimeException for database without test suffix [{$dbName}] was not thrown.");
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('FAIL-CLOSED: Test database safety guard blocked execution', $e->getMessage());
            }
        }
    }

    /**
     * Negative test: execution in production, staging, or local environment fails closed.
     */
    public function test_non_testing_environment_is_blocked(): void
    {
        $unsafeEnvs = ['production', 'staging', 'local', 'development'];

        foreach ($unsafeEnvs as $env) {
            try {
                TestCase::enforceSafeTestDatabase('clinic_v2_testing', $env);
                $this->fail("Expected RuntimeException for unsafe environment [{$env}] was not thrown.");
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('FAIL-CLOSED: Tests must strictly run in [testing] environment', $e->getMessage());
            }
        }
    }

    /**
     * Negative test: empty database name fails closed.
     */
    public function test_empty_database_name_is_blocked(): void
    {
        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('FAIL-CLOSED: Test database name is empty');

        TestCase::enforceSafeTestDatabase('', 'testing');
    }

    /**
     * Positive test: approved test hosts are permitted.
     */
    public function test_approved_test_hosts_are_permitted(): void
    {
        $approved = [
            '127.0.0.1',
            'localhost',
            '::1',
            'mysql',
            'dentra-s0-mysql',
        ];

        foreach ($approved as $host) {
            TestCase::enforceSafeTestDatabase('clinic_v2_testing', 'testing', $host);
            $this->assertTrue(true);
        }
    }

    /**
     * Negative test: unapproved or unknown hosts fail closed.
     */
    public function test_unapproved_and_unknown_hosts_are_blocked(): void
    {
        $unknownHosts = [
            '192.168.1.100',
            '10.0.0.15',
            'unknown-internal-db.corp',
            'db.example.com',
            'custom-vps.net',
        ];

        foreach ($unknownHosts as $host) {
            try {
                TestCase::enforceSafeTestDatabase('clinic_v2_testing', 'testing', $host);
                $this->fail("Expected RuntimeException for unapproved host [{$host}] was not thrown.");
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('FAIL-CLOSED: Unsafe or unapproved database host', $e->getMessage());
            }
        }
    }

    /**
     * Negative test: remote cloud, staging, or production hosts are strictly blocked.
     */
    public function test_unsafe_cloud_and_production_hosts_are_blocked(): void
    {
        $unsafeHosts = [
            'prod-db.internal.clinic.app',
            'clinic-cluster.rds.amazonaws.com',
            'prod.mysql.database.azure.com',
            'production.internal.xoftware.org',
            'staging.db.cloudsql.google.com',
            'db.live.service.net',
            'app.supabase.co',
            'aws.connect.planetscale.net',
        ];

        foreach ($unsafeHosts as $host) {
            try {
                TestCase::enforceSafeTestDatabase('clinic_v2_testing', 'testing', $host);
                $this->fail("Expected RuntimeException for unsafe host [{$host}] was not thrown.");
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('FAIL-CLOSED: Unsafe', $e->getMessage());
            }
        }
    }

    /**
     * Positive test: custom approved hosts via environment variable are permitted.
     */
    public function test_custom_allowed_hosts_via_environment_are_permitted(): void
    {
        putenv('TEST_DB_ALLOWED_HOSTS=custom-test-runner,isolated-mysql-container');

        TestCase::enforceSafeTestDatabase('clinic_v2_testing', 'testing', 'custom-test-runner');
        TestCase::enforceSafeTestDatabase('clinic_v2_testing', 'testing', 'isolated-mysql-container');
        $this->assertTrue(true);

        putenv('TEST_DB_ALLOWED_HOSTS');
    }

    /**
     * Negative test: prohibited database user accounts fail closed.
     */
    public function test_prohibited_database_user_accounts_are_blocked(): void
    {
        $prohibitedUsers = [
            'prod',
            'prod_user',
            'production',
            'production_admin',
            'live_user',
            'clinic_admin',
            'master',
            'master_db',
            'admin',
            'db_owner',
        ];

        foreach ($prohibitedUsers as $user) {
            try {
                TestCase::enforceSafeTestDatabase('clinic_v2_testing', 'testing', '127.0.0.1', $user);
                $this->fail("Expected RuntimeException for prohibited database user [{$user}] was not thrown.");
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('FAIL-CLOSED: Unsafe database user account', $e->getMessage());
            }
        }
    }

    /**
     * Positive test: approved test database usernames are permitted.
     */
    public function test_approved_database_user_accounts_are_permitted(): void
    {
        $approvedUsers = [
            'root',
            'dentra_test',
            'clinic_test',
            'test_user',
        ];

        foreach ($approvedUsers as $user) {
            TestCase::enforceSafeTestDatabase('clinic_v2_testing', 'testing', '127.0.0.1', $user);
            $this->assertTrue(true);
        }
    }

    /**
     * Negative test: verifyConnectedDatabaseInstance fails closed if connected DB is not a test DB.
     */
    public function test_verify_connected_database_instance_fails_closed_on_non_test_db(): void
    {
        $mockConn = \Mockery::mock(\Illuminate\Database\Connection::class);
        $mockConn->shouldReceive('getDriverName')->andReturn('mysql');
        $mockConn->shouldReceive('selectOne')
            ->with('SELECT DATABASE() AS current_db, CURRENT_USER() AS connected_user')
            ->andReturn((object) ['current_db' => 'clinic_production', 'connected_user' => 'dentra_test@localhost']);

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('FAIL-CLOSED: Active connected database [clinic_production] is not an authorized test database');

        TestCase::verifyConnectedDatabaseInstance($mockConn);
    }

    /**
     * Negative test: verifyConnectedDatabaseInstance fails closed if connected user is unsafe.
     */
    public function test_verify_connected_database_instance_fails_closed_on_unsafe_user(): void
    {
        $mockConn = \Mockery::mock(\Illuminate\Database\Connection::class);
        $mockConn->shouldReceive('getDriverName')->andReturn('mysql');
        $mockConn->shouldReceive('selectOne')
            ->with('SELECT DATABASE() AS current_db, CURRENT_USER() AS connected_user')
            ->andReturn((object) ['current_db' => 'clinic_v2_testing', 'connected_user' => 'prod_user@localhost']);

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('FAIL-CLOSED: Unsafe database user account [prod_user@localhost] detected');

        TestCase::verifyConnectedDatabaseInstance($mockConn);
    }

    /**
     * Positive test: verifyConnectedDatabaseInstance succeeds with authorized test db and credentials.
     */
    public function test_verify_connected_database_instance_passes_on_valid_test_db(): void
    {
        $mockConn = \Mockery::mock(\Illuminate\Database\Connection::class);
        $mockConn->shouldReceive('getDriverName')->andReturn('mysql');
        $mockConn->shouldReceive('selectOne')
            ->with('SELECT DATABASE() AS current_db, CURRENT_USER() AS connected_user')
            ->andReturn((object) ['current_db' => 'clinic_v2_testing', 'connected_user' => 'dentra_test@127.0.0.1']);

        TestCase::verifyConnectedDatabaseInstance($mockConn);
        $this->assertTrue(true);
    }
}
