# WS1-017 — Known Limitations & Scope Boundaries

1. **`CR-2026-12-16-01` (`--only-tenant-id=27`) Remains Unimplemented (Intentional Boundary):**
   - `CR-2026-12-16-04` fixes general 86-table schema parity (`DentraMigrationIntegrityInspector`) and relational integrity for `appointment_reschedule_requests`.
   - `DentraStagingToProductionMigrationService` does **not** yet implement selective `--only-tenant-id=27` filtering/extraction (`CR-2026-12-16-01`). If the owner/clinic selects **Option C** (`dentra_staging` Tenant 27 selective promotion instead of the **Option B** `2026-12-02` clean legacy snapshot), `CR-2026-12-16-01` still requires implementation and clinic disposition of duplicate patient `email_lookup_hmac` rows and post-Dec-2 staging records.

2. **`reviewed_by_user_id` Integrity Rule:**
   - The four primary scoping/domain rules requested in `CR-2026-12-16-04` (`tenant_id -> tenants`, `branch_id -> branches`, `appointment_id -> appointments`, `patient_id -> patients`) plus cross-branch/patient alignment are explicitly enforced in `DentraMigrationIntegrityInspector`. `reviewed_by_user_id -> users` and `appointment_token_id -> appointment_tokens` rely on InnoDB foreign keys (`SET NULL ON DELETE`), with `appointment_tokens` scrubbed as ephemeral during migration.

3. **Unrelated Date-Sensitive Test & Local Freeze:**
   - This change is committed locally to `fix/ws1-017-migration-inspector-parity` only. It has **not** been pushed, merged into `release/dentra-staging-ui-consolidated`, or deployed to live staging or production (`LIVE STAGING AND PRODUCTION FREEZE PRESERVED`).
   - Any pre-existing date-offset sensitivity in unrelated baseline tests (observed on Thursday UTC/Manila boundary in `AppointmentCapacityAndDurationTest`) is recorded verbatim in `TEST-RESULTS.md` and left untouched.
