# WS1-017 — Automated Test & Verification Results

All tests executed on isolated Docker MySQL 8.4 (`dentra-s0-mysql`) + Redis (`dentra-s0-redis`) using `dentra-app:48bb7bb4136b` (PHP 8.3.37, `-d memory_limit=512M`).

## 1. Pre-Fix Reproduction (Unmodified `be1b76257e49`)

```bash
php -d memory_limit=512M artisan test --filter="DentraFullMigrationEngineering|DentraStagingToProductionMigration|Phase7DominguezMigration|Slice7LegacySqlMigration"
```

- **Exit Code:** `0` (`artisan test` summary printed `19 failed, 14 warnings (430 assertions)`)
- **Result:**
  - `DentraFullMigrationEngineeringTest`: `0/4` PASS (`4/4` FAIL — `Unclassified schema table(s) detected (fail-closed schema guard): appointment_reschedule_requests`)
  - `DentraStagingToProductionMigrationTest`: `3/18` PASS, `15/18` FAIL (`appointment_reschedule_requests`)
  - `Phase7DominguezMigrationRemediationTest`: `2/2` PASS (with Collision stderr warnings)
  - `Slice7LegacySqlMigrationParityTest`: `9/9` PASS (with Collision stderr warnings)

## 2. Post-Fix Targeted Migration Acceptance Suite

```bash
php -d memory_limit=512M vendor/bin/phpunit --filter="DentraFullMigrationEngineering|DentraStagingToProductionMigration|Phase7DominguezMigration|Slice7LegacySqlMigration"
```

- **Exit Code:** **`0`**
- **Result:** **`OK (34 tests, 583 assertions)`** (`DentraFullMigrationEngineeringTest` `5/5`, `DentraStagingToProductionMigrationTest` `18/18`, `Phase7DominguezMigrationRemediationTest` `2/2`, `Slice7LegacySqlMigrationParityTest` `9/9`)

## 3. Post-Fix Migration + Tenant/Branch Isolation + Rescheduling Multi-Suite Run

```bash
php -d memory_limit=512M vendor/bin/phpunit --filter="DentraFullMigrationEngineeringTest|DentraStagingToProductionMigrationTest|Phase10CDataIntegrityRecoveryTest|MultitenantIsolationMatrixTest|TenantIsolationTest|BranchIsolationTest|PatientAppointmentRescheduleTest|ConcurrentPatientRescheduleTest|OpenTimeAndParityReschedulingTest|ReschedulingDynamicHoursAndTimePreservationTest|AppointmentLifecycleTest"
```

- **Exit Code:** **`0`**
- **Result:** **`OK (92 tests, 869 assertions)`**

## 4. Full Unit Suite (`tests/Unit`)

```bash
php -d memory_limit=512M vendor/bin/phpunit tests/Unit
```

- **Exit Code:** **`0`**
- **Result:** **`OK (43 tests, 237 assertions)`**

## 5. Full Repository Regression Suite (`vendor/bin/phpunit`, `be1b762` Vendor)

```bash
php -d memory_limit=512M vendor/bin/phpunit
```

- **Exit Code:** **`2`**
- **Result:** **`1,251 / 1,262` PASS (`11,575` assertions), `1` Error, `10` Failures** (`WebPushNotificationTest` `10/10` PASS).
- **Root-Cause Breakdown of Pre-Existing `be1b762` Baseline Non-Passing Tests (Unrelated to `CR-2026-12-16-04`):**
  - `9` Failures (HTTP 500): `app/Http/Middleware/ResolveBranchContext.php:100` (`ErrorException: Undefined variable $branch`) in `ClinicOnboardingAndBrandingTest::test_last_active_owner_cannot_be_revoked`, `AsyncPasswordResetAndQueueReconciliationTest::test_clinic_staff_password_reset_dispatches_async_job`, `UniversalAsyncEmailDeliveryTest` (2 methods), `ClinicalDataExportIntegrityTest` (2 methods), `PatientDirectoryTest::test_org_admin_with_bypass_can_view_patients_across_all_branches`, `PatientEditingAndDuplicateTest::test_authorized_clinic_administrator_can_update_patient`, and `SecurityHeadersTest::test_all_http_responses_enforce_owasp_asvs_browser_security_headers`.
  - `1` Failure: `Workstream3LifecycleAndEmailTest::test_rescheduling_confirmed_appointment_returns_to_pending_invalidates_reminders_and_blocks_stale_jobs:533` (`Failed asserting that 2 is identical to 1`).
  - `1` Error: `AppointmentCapacityAndDurationTest::test_exhaustive_mixed_duration_combinations_and_capacity_tiers` (`CreateAppointmentAction.php:447`, pre-existing Thursday date-offset overlap on `2026-12-17`).
- **Migration / Inspector / Isolation / Rescheduling Regressions:** **`0`**.

## 6. Syntax & Style Checks

- `php -l app/Domains/Security/Services/DentraMigrationIntegrityInspector.php`: `No syntax errors detected` (`exit 0`).
- `vendor/bin/pint --test` on all 3 modified PHP files: `PASS` (`3 files`, `exit 0`).
