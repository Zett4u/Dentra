<?php

namespace Tests\Unit\Deployment;

use Tests\TestCase;

class ProductionComposeEncryptionKeysTest extends TestCase
{
    public function test_production_compose_declares_independent_services_and_fail_closed_keys(): void
    {
        $composePath = base_path('docker-compose.production.yml');
        $this->assertFileExists($composePath);

        $yaml = file_get_contents($composePath);
        $this->assertIsString($yaml);

        // Must declare independent production containers, volumes, and network
        foreach ([
            'dentra_prod_mysql',
            'dentra_prod_redis',
            'dentra_prod_app',
            'dentra_prod_worker',
            'dentra_prod_notification_worker',
            'dentra_prod_scheduler',
            'dentra_prod_sse',
            'dentra_prod_web',
            'dentra_prod_backend_net',
            'dentra_prod_mysql_data',
            'dentra_prod_redis_data',
            'dentra_prod_app_storage',
        ] as $resource) {
            $this->assertStringContainsString($resource, $yaml, "Missing independent resource: {$resource}");
        }

        // Must never reference staging hosts, databases, or containers
        foreach (['clinicstaging', 'staging.xoftwarex.com', 'dentra_staging', 'dentra_staging_'] as $forbidden) {
            $this->assertStringNotContainsString($forbidden, $yaml, "Forbidden staging reference present: {$forbidden}");
        }

        // Must route to production central host and OIDC issuer
        $this->assertStringContainsString('Host(`clinic.xoftwarex.com`)', $yaml);
        $this->assertStringContainsString('https://xoftwarex.com', $yaml);
        $this->assertStringContainsString('https://clinic.xoftwarex.com/auth/xoftware-callback', $yaml);

        // Must fail-closed on APP_KEY, all 10 domain/patient/clinical keys, VAPID, DB, Redis, and Mail
        foreach ([
            'APP_KEY:?APP_KEY is required in production',
            'EMAIL_ENC_KEY_V1:?EMAIL_ENC_KEY_V1 is required in production',
            'EMAIL_LOOKUP_KEY_V1:?EMAIL_LOOKUP_KEY_V1 is required in production',
            'PHONE_ENC_KEY_V1:?PHONE_ENC_KEY_V1 is required in production',
            'PHONE_LOOKUP_KEY_V1:?PHONE_LOOKUP_KEY_V1 is required in production',
            'CLINICAL_ENC_KEY_V1:?CLINICAL_ENC_KEY_V1 is required in production',
            'PATIENT_EMAIL_ENC_KEY_V1:?PATIENT_EMAIL_ENC_KEY_V1 is required in production',
            'PATIENT_EMAIL_LOOKUP_KEY_V1:?PATIENT_EMAIL_LOOKUP_KEY_V1 is required in production',
            'PATIENT_PHONE_ENC_KEY_V1:?PATIENT_PHONE_ENC_KEY_V1 is required in production',
            'PATIENT_PHONE_LOOKUP_KEY_V1:?PATIENT_PHONE_LOOKUP_KEY_V1 is required in production',
            'PATIENT_EMERGENCY_PHONE_ENC_KEY_V1:?PATIENT_EMERGENCY_PHONE_ENC_KEY_V1 is required in production',
            'VAPID_PUBLIC_KEY:?VAPID_PUBLIC_KEY is required in production',
            'VAPID_PRIVATE_KEY:?VAPID_PRIVATE_KEY is required in production',
            'DB_PASSWORD:?DB_PASSWORD is required in production',
            'DB_ROOT_PASSWORD:?DB_ROOT_PASSWORD is required in production',
            'REDIS_PASSWORD:?REDIS_PASSWORD is required in production',
            'SSE_GATEWAY_SECRET:',
        ] as $requiredGuard) {
            $this->assertStringContainsString($requiredGuard, $yaml, "Missing fail-closed guard: {$requiredGuard}");
        }

        // All runtime app/worker/scheduler services must declare container healthchecks
        $this->assertGreaterThanOrEqual(8, substr_count($yaml, "\n    healthcheck:"), 'Missing container healthcheck on worker, scheduler, or clamav service');

        // WS1-023 / CR-2026-12-17-05: ClamAV must match WS2-075 CVE-hardened digest, 2500M RAM, and dropped capabilities in both prod & staging Compose
        $expectedDigest = 'clamav/clamav@sha256:6499b2b67d8f64e00fd994aa21d6967219f8e161b2bec0aaed091f4d7d0925f8';
        $this->assertStringContainsString($expectedDigest, $yaml);
        $this->assertStringContainsString('memory: 2500M', $yaml);
        foreach (['cap_drop:', '- ALL', '- CHOWN', '- DAC_OVERRIDE', '- FOWNER', '- SETGID', '- SETUID', 'no-new-privileges:true'] as $capRule) {
            $this->assertStringContainsString($capRule, $yaml, "Missing ClamAV privilege rule in production Compose: {$capRule}");
        }

        $stagingComposePath = base_path('docker-compose.dokploy.yml');
        $this->assertFileExists($stagingComposePath);
        $stagingYaml = file_get_contents($stagingComposePath);
        $this->assertIsString($stagingYaml);
        $this->assertStringContainsString('dentra_staging_clamav', $stagingYaml);
        $this->assertStringContainsString($expectedDigest, $stagingYaml);
        $this->assertStringContainsString('no-new-privileges:true', $stagingYaml);
    }
}
