# WS1-023 (5) — Complete PHPUnit Execution Results (`DENTRA` + `Xoftware_X`)

---

## 1. DENTRA (`Clinic-ws1-023`, Isolated MySQL `8.4` + Redis `7`)

### A. Full PHPUnit Suite (`Unit` + `Feature` — Post-Code-Fix Run)
- **Command:** `php -d memory_limit=1G vendor/bin/phpunit --no-progress`
- **Commit Under Test:** `b80daf128c7bf751b6fcb3d1fd164e4f605b65a7` *(identical PHP, test, Composer, and Compose application tree to final `93864c9044be`; only 1 Alpine `apk upgrade` line in `docker/php/Dockerfile` changed for `93864c9`)*
- **Result:** **`OK (1286 tests, 11844 assertions)`**
- **Duration / Memory:** `09:39.499` · `153.00 MB`
- **Counts:** Passed: `1,286` · Errors: `0` · Failures: `0` · Skipped: `0` · Exit Code: `0`
- **Date-Determinism Fix Applied Earlier:** Three legacy tests (`UniversalEmailNonBlockingFailureAndAcceptanceTest`, `P5WorkflowCorrectionTest`, `Slice6FollowUpCenterParityTest`) originally failed solely because `2026-12-18 + 2 days` landed on Sunday `2026-12-20` when default clinic branch operating hours are closed. Those three test fixtures were updated to advance past Sunday, after which all `1,286` tests passed cleanly.

### B. Post-Dockerfile-Build Targeted Security & Compose Verification (`93864c9044be`)
- **Image Under Test:** `dentra-app:93864c9044be` (`sha256:c741f70b82939992357001410b826a11a6c41eef48a8591d6c0fb03e9942acf7`)
- **Command:**
  `php -d memory_limit=1G vendor/bin/phpunit --no-progress tests/Feature/Security/Ws1023SecurityHardeningTest.php tests/Feature/Security/ClinicalAttachmentMalwareScanTest.php tests/Unit/Deployment/ProductionComposeEncryptionKeysTest.php`
- **Result:** **`OK (14 tests, 167 assertions)`** · `01:26.905` · `62.50 MB` · Exit Code: `0`

### C. Earlier Targeted WS1-023 Security Suite Check
- Ran `Ws1023SecurityHardeningTest`, `ClinicalAttachmentMalwareScanTest`, `ProductionComposeEncryptionKeysTest`, `WebPushNotificationTest`, `PushSubscriptionTenantIsolationTest`, and `SecurityAuditEventImmutabilityTest` (**`OK (27 tests, 283 assertions)`**), plus Laravel Pint (`18` files clean).

---

## 2. Xoftware X (`Xoftware_X @ bf9b82d331ef99e7e703bc68dd83225073ba5814`, Read-Only Cross-Platform Run)

- **Environment:** Isolated copy (`git archive HEAD` + tracked `.env.production.example` + `.env.testing` + ephemeral `php artisan passport:keys --force`), isolated Redis `7` (`CACHE_STORE=redis`), and in-memory `mysql:8.4` (`tmpfs`, `--disable-log-bin --log-bin-trust-function-creators=1`). Zero modifications made to `/home/zendrick/projects/Xoftware_X`.
- **Unit Suite Verification:** **`OK (19 tests, 139 assertions)`** · `00:01.130` · Exit Code: `0`.
- **Complete Suite (`Unit` + `Feature`):**
  - **Command:** `php -d memory_limit=1G ./vendor/bin/phpunit`
  - **Duration / Memory:** `06:59.743` · `48.00 MB`
  - **Totals:** **`1,269` tests (`8,081` assertions)** — **`1,266` passed**, **`0` errors**, **`0` skipped**, **`3` pre-existing WS2 failures** (exit code `1`):
    1. `Tests\Feature\SatelliteDeploymentAndCatalogTest::test_06_production_localhost_rejection` (`L226`): Test expects substring `"Localhost"`, whereas `UrlSecurityValidator` returns `"Only secure HTTPS URLs are permitted in production and staging."`
    2. `Tests\Feature\SystemIntegrationAndPaymentTest::test_admin_can_register_system_node_with_unique_code` (`422` vs `201`): Blocked by `UrlSecurityValidator::assertSafeHost()` rejecting synthetic/non-resolving hostname in isolated offline Docker network.
    3. `Tests\Feature\SystemIntegrationAndPaymentTest::test_admin_can_run_simulated_system_health_check` (`L185`): Same `UrlSecurityValidator::assertSafeHost()` check (`"Outbound access to internal or cloud metadata hostnames is strictly prohibited."`).
- **WS1 Boundary Note:** In accordance with workstream ownership rules, WS1 made zero edits to `Xoftware_X`; these 3 isolated WS2 test/validator findings are documented for `WS2` / `WS3` triage.
