# WS1-017 — Release Reconciliation (`be1b76257e49`)

## Baseline Compatibility & Isolation

- **Source Release Reference:** `/home/zendrick/projects/Clinic-ui-release` (`release/dentra-staging-ui-consolidated` @ `be1b76257e49eca4fcf121cdbecd270d2672e2fc`) — inspected and confirmed `0` dirty files (`git status --short` empty, untouched throughout execution).
- **Main Governance Working Tree Preserved:** `/home/zendrick/projects/Clinic` (`feature/dentra-notification-center` @ `3b8ad96`) retained all `214` pre-existing dirty/untracked entries untouched.
- **Dedicated Branch:** `fix/ws1-017-migration-inspector-parity` in `/home/zendrick/projects/Clinic-ws1-017`, branched directly from `be1b76257e49eca4fcf121cdbecd270d2672e2fc` (clean 3-file implementation diff + `WS1-017-MIGRATION-INSPECTOR-PARITY` docs).

## Isolated MySQL Fresh / Rollback / Re-Apply Cycle (`clinic_ws1_017_rollback_test`)

Executed in `dentra-s0-mysql` (MySQL 8.4) via `dentra-app:48bb7bb4136b`:

1. `artisan migrate:fresh --force` -> `exit=0`, `99` migrations applied:
   - `assertKnownSchema()` -> `{"total_tables":86,"persistent":69,"ephemeral":16,"system":1}`
   - `verifyRelationalIntegrity()` -> `{"rules_checked":64,"polymorphic_checked":0,"orphan_violations":0}`
   - `appointment_reschedule_requests` FKs verified: `6` (`appointment_id`, `appointment_token_id`, `branch_id`, `patient_id`, `reviewed_by_user_id`, `tenant_id`).
2. `artisan migrate:rollback --step=3 --force` -> `exit=0`, `96` migrations remain (`appointment_reschedule_requests` cleanly dropped):
   - `assertKnownSchema()` failed closed as expected: `Missing expected schema table(s) detected (fail-closed schema guard): appointment_reschedule_requests`.
3. `artisan migrate --force` -> `exit=0`, `99` migrations applied:
   - `assertKnownSchema()` -> `{"total_tables":86,"persistent":69,"ephemeral":16,"system":1}`.
4. `artisan migrate:rollback --force` (last batch rollback) -> `exit=0`, `85` base tables remain cleanly.
5. `artisan migrate --force` -> `exit=0`, `99` migrations restored, `86` base tables, `fks_equal=true` (`6` FKs), `7` expected indexes (`PRIMARY` + 2 composite + 4 secondary FK indexes), zero duplicates.
6. Temporary schema `clinic_ws1_017_rollback_test` dropped cleanly (`DROP DATABASE`).
