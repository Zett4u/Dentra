# WS1-017 — Test & Verification Results (`CR-2026-12-16-04`)

## 1. Before Fix (Baseline `be1b76257e49` Reproduction)

- **Command:** `php -d memory_limit=512M artisan test --filter="DentraFullMigrationEngineering|DentraStagingToProductionMigration|Phase7DominguezMigration|Slice7LegacySqlMigration"`
- **Exit Code:** `0` / collision reported `19 failed, 14 warnings (430 assertions)` (`DentraFullMigrationEngineeringTest` `4/4` failed; `DentraStagingToProductionMigrationTest` `15/18` failed) with `RuntimeException: Unclassified schema table(s) detected (fail-closed schema guard): appointment_reschedule_requests at DentraMigrationIntegrityInspector.php:253`.

## 2. After Final Edit — Targeted & Integrity Verification (All Passing)

| Check / Suite | Exact Command | Tests | Assertions | Result | Exit Code |
|---|---|---|---|---|---|
| PHP Syntax Check | `php -l app/Domains/Security/Services/DentraMigrationIntegrityInspector.php` | 1 file | — | PASS | `0` |
| Code Style (`Pint`) | `vendor/bin/pint --test app/Domains/Security/Services/DentraMigrationIntegrityInspector.php app/Domains/Security/Services/DentraStagingToProductionMigrationService.php tests/Feature/DentraFullMigrationEngineeringTest.php` | 3 files | — | PASS | `0` |
| Migration Parity & Rollback Acceptance | `php -d memory_limit=512M vendor/bin/phpunit --filter="DentraFullMigrationEngineering\|DentraStagingToProductionMigration\|Phase7DominguezMigration\|Slice7LegacySqlMigration"` | `34/34` | `583` | PASS | `0` |
| Combined Migration + Tenant/Branch Isolation + Rescheduling Suites | `php -d memory_limit=512M vendor/bin/phpunit --filter="DentraFullMigrationEngineeringTest\|DentraStagingToProductionMigrationTest\|Phase10CDataIntegrityRecoveryTest\|MultitenantIsolationMatrixTest\|TenantIsolationTest\|BranchIsolationTest\|PatientAppointmentRescheduleTest\|ConcurrentPatientRescheduleTest\|OpenTimeAndParityReschedulingTest\|ReschedulingDynamicHoursAndTimePreservationTest\|AppointmentLifecycleTest"` | `92/92` | `869` | PASS | `0` |
| Unit Test Suite | `php -d memory_limit=512M vendor/bin/phpunit tests/Unit` | `43/43` | `237` | PASS | `0` |

## 3. Isolated MySQL Fresh / Rollback / Re-Apply Verification (`clinic_ws1_017_rollback_test`)

- `migrate:fresh --force` -> `exit=0`, `99` migrations applied, `assertKnownSchema()` returned `{"total_tables":86,"persistent":69,"ephemeral":16,"system":1}`, `verifyRelationalIntegrity()` returned `{"rules_checked":64,"polymorphic_checked":0,"orphan_violations":0}`, `6` FKs on `appointment_reschedule_requests`.
- `migrate:rollback --step=3 --force` -> `exit=0`, `96` migrations remain; `assertKnownSchema()` failed closed (`Missing expected schema table(s) detected (fail-closed schema guard): appointment_reschedule_requests`).
- `migrate --force` -> `exit=0`, `99` migrations restored, `86` base tables.
- `migrate:rollback --force` -> `exit=0`, `85` base tables remain; `migrate --force` -> `exit=0`, `99` migrations, `86` base tables, `fks_equal=true` (`6` FKs), `7` expected indexes, zero duplicates.

## 4. Full DENTRA Regression Suite (`clinic_v2_phpunit_test`, `be1b762` Vendor)

- **Command:** `php -d memory_limit=512M vendor/bin/phpunit`
- **Result:** `Tests: 1262, Assertions: 11575, Errors: 1, Failures: 10` (`1,251 / 1,262` passed).
- **Pre-existing Baseline `be1b762` Items Observed (Unrelated to `WS1-017`):**
  - `1` Error: `Tests\Feature\Appointments\AppointmentCapacityAndDurationTest::test_exhaustive_mixed_duration_combinations_and_capacity_tiers` (`CreateAppointmentAction.php:447`, pre-existing Thursday date-offset collision on `2026-12-17`).
  - `9` HTTP `500` Failures (`ClinicOnboardingAndBrandingTest::test_last_active_owner_cannot_be_revoked`, `AsyncPasswordResetAndQueueReconciliationTest::test_clinic_staff_password_reset_dispatches_async_job`, `UniversalAsyncEmailDeliveryTest` x2, `ClinicalDataExportIntegrityTest` x2, `PatientDirectoryTest::test_org_admin_with_bypass_can_view_patients_across_all_branches`, `PatientEditingAndDuplicateTest::test_authorized_clinic_administrator_can_update_patient`, `SecurityHeadersTest::test_all_http_responses_enforce_owasp_asvs_browser_security_headers`) caused by pre-existing `ResolveBranchContext.php:100` (`ErrorException: Undefined variable $branch`) in `be1b762`.
  - `1` Count Failure: `Tests\Feature\Appointment\Workstream3LifecycleAndEmailTest::test_rescheduling_confirmed_appointment_returns_to_pending_invalidates_reminders_and_blocks_stale_jobs` (`line 533`, `Failed asserting that 2 is identical to 1`).
