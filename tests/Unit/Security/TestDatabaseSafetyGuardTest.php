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
                $this->assertStringContainsString('FAIL-CLOSED: Unsafe database host', $e->getMessage());
            }
        }
    }
}
