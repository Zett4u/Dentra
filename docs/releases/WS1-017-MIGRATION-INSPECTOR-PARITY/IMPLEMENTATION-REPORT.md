# WS1-017 — Implementation Report (`CR-2026-12-16-04`)

## Modified Files

1. `app/Domains/Security/Services/DentraMigrationIntegrityInspector.php`
   - Updated `PERSISTENT_TABLES` docblock count (`68` -> `69`) and inserted `'appointment_reschedule_requests'` directly after `'appointment_status_histories'`.
   - Added the four verified foreign-key rules to `FOREIGN_KEY_RULES`:
     - `['appointment_reschedule_requests', 'tenant_id', 'tenants', false, false]`
     - `['appointment_reschedule_requests', 'branch_id', 'branches', false, true]`
     - `['appointment_reschedule_requests', 'appointment_id', 'appointments', false, true]`
     - `['appointment_reschedule_requests', 'patient_id', 'patients', false, true]`
   - Hardened `assertKnownSchema()` to fail closed on missing expected tables (`Missing expected schema table(s) detected (fail-closed schema guard): ...`) in addition to preserving unknown-table rejection (`Unclassified schema table(s) detected (fail-closed schema guard): ...`).
   - Added explicit cross-branch and patient-alignment validation for `appointment_reschedule_requests` joined to `appointments` inside `verifyRelationalIntegrity()`:
     - Fails closed if `arr.branch_id != a.branch_id` (`Cross-branch foreign key violation detected`).
     - Fails closed if `a.patient_id IS NULL` or `arr.patient_id != a.patient_id` (`Relational integrity failure`).

2. `app/Domains/Security/Services/DentraStagingToProductionMigrationService.php`
   - Updated `PRESERVED_COUNT_TABLES` docblock comment (`68` -> `69`). No runtime logic change required because `PRESERVED_COUNT_TABLES` directly references `DentraMigrationIntegrityInspector::PERSISTENT_TABLES`, and `appointment_reschedule_requests` contains no encrypted envelopes or HMAC lookup columns.
   - Confirmed `appointment_reschedule_requests.appointment_token_id` uses `nullOnDelete()` against `appointment_tokens`, so when `sanitizeStagingOnlyArtifacts()` deletes from ephemeral table `appointment_tokens`, MySQL cleanly sets `appointment_token_id = NULL` without breaking `FOREIGN_KEY_CHECKS=1`.

3. `tests/Feature/DentraFullMigrationEngineeringTest.php`
   - Updated catalog assertions to `69` persistent, `16` ephemeral, `1` system, `86` total tables (`test_complete_86_table_catalog_covers_full_schema_and_detects_unknown_and_missing_tables`).
   - Added isolated SQLite `:memory:` probe proving `assertKnownSchema()` fails closed when `appointment_reschedule_requests` is absent.
   - Updated full multi-tenant migration test (`test_full_multi_tenant_migration_consents_identity_reconciliation_dry_run_and_idempotent_retry`) to seed an `Appointment`, a used `AppointmentToken`, and an `AppointmentRescheduleRequest`, proving `appointment_reschedule_requests` count parity (`1`) is preserved while `appointment_tokens` (`0`) is scrubbed and `appointment_token_id` becomes `NULL`.
   - Added `test_appointment_reschedule_requests_enforces_four_fk_rules_and_tenant_branch_isolation()` covering valid state, 4 orphan FK cases, 3 cross-tenant cases, cross-branch case, and mismatched-patient case.
