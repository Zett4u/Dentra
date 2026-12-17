# WS1-017 — Executive Summary (`CR-2026-12-16-04`)

**Task:** `WS1-017` — DENTRA Migration Inspector Parity Fix & Release Verification  
**Change Request:** `CR-2026-12-16-04`  
**Development Branch:** `fix/ws1-017-migration-inspector-parity` (worktree `/home/zendrick/projects/Clinic-ws1-017`)  
**Release Baseline:** `be1b76257e49eca4fcf121cdbecd270d2672e2fc` (`Clinic-ui-release` @ `release/dentra-staging-ui-consolidated`)  
**Deployment Status:** `NOT DEPLOYED — LIVE STAGING AND PRODUCTION FREEZE PRESERVED`

## Summary

The DENTRA migration baseline at `be1b76257e49eca4fcf121cdbecd270d2672e2fc` executes 99 database migrations yielding **86 base tables**, whereas `App\Domains\Security\Services\DentraMigrationIntegrityInspector` still expected **85 tables** (`68` persistent, `16` ephemeral, `1` system). As a result, `assertKnownSchema()` failed closed on table #86 (`appointment_reschedule_requests`, introduced in `2026_12_15_000002_create_appointment_reschedule_requests_table.php`), causing `19 failed` assertions across `DentraFullMigrationEngineeringTest` and `DentraStagingToProductionMigrationTest`.

This fix updates `DentraMigrationIntegrityInspector` in an isolated WS1 branch without altering `Clinic-ui-release`, dirty work in `/home/zendrick/projects/Clinic`, or WS2 migration tooling:

1. Registers `appointment_reschedule_requests` in `PERSISTENT_TABLES` (`68 -> 69` persistent; `85 -> 86` total tables).
2. Adds and schema-verifies all four foreign-key rules (`tenant_id -> tenants`, `branch_id -> branches`, `appointment_id -> appointments`, `patient_id -> patients`, all non-nullable; with `sameTenant = true` for `branch_id`, `appointment_id`, `patient_id`).
3. Enforces cross-branch (`branch_id == appointments.branch_id`) and patient-appointment alignment (`patient_id == appointments.patient_id`) inside `verifyRelationalIntegrity()`.
4. Preserves unknown-table detection (`Unclassified schema table(s) detected`) and enforces missing-table fail-closed detection (`Missing expected schema table(s) detected`) in `assertKnownSchema()`.
5. Expands `DentraFullMigrationEngineeringTest` to test valid `appointment_reschedule_requests` migration preservation (`appointment_token_id` nullified when `appointment_tokens` is scrubbed), orphan FKs, cross-tenant FKs, cross-branch violations, patient mismatches, unknown tables, and missing tables.

## `CR-2026-12-16-04` vs `CR-2026-12-16-01` Separation

- **`CR-2026-12-16-04` (Completed Here):** Unblocks the general DENTRA 86-table migration integrity inspector gate for both clean legacy baselines (**Option B**) and full-DB staging-to-production migrations.
- **`CR-2026-12-16-01` (Out of Scope / Intentionally Excluded):** Selective `--only-tenant-id=27` Scope A extraction/re-keying remains separate and unimplemented here; it stays gated on written clinic/owner selection of **Option C** vs **Option B** and related clinical record dispositions.
