# WS1-017 — Review & Approval Checklist (`CR-2026-12-16-04`)

## Completed Technical Gates (Local WS1)

- [x] **Baseline Verified:** Branched cleanly from `be1b76257e49eca4fcf121cdbecd270d2672e2fc`; protected `/home/zendrick/projects/Clinic-ui-release` (`0` dirty) and `/home/zendrick/projects/Clinic` (`214` dirty/untracked entries) left untouched.
- [x] **Original Failure Reproduced:** Confirmed `19 failed` assertions on `appointment_reschedule_requests` (`Unclassified schema table(s) detected`).
- [x] **Table Inventory Accurate:** `appointment_reschedule_requests` registered in `PERSISTENT_TABLES` (`69` persistent + `16` ephemeral + `1` system = `86` total tables).
- [x] **Four FK & Alignment Rules Verified:** Added `tenant_id`, `branch_id`, `appointment_id`, `patient_id` rules (all `nullable = false`; `sameTenant = true` for branch/appointment/patient) plus cross-branch and patient-appointment alignment checks.
- [x] **Fail-Closed Guards Preserved:** Unknown-table and missing-table guards both active; no weakened assertions or `--only-tenant-id=27` scope creep.
- [x] **Automated Acceptance Passing:** `34/34` (`583` assertions) migration suite, `92/92` (`869` assertions) migration + isolation + rescheduling suite, `43/43` (`237` assertions) unit suite, `pint --test` PASS.
- [x] **Isolated MySQL Rollback Verified:** Fresh -> `--step=3` rollback (fail-closed verified) -> re-apply -> batch rollback -> full re-apply clean with identical FKs & indexes.

## Required Pending Approvals Before Any Staging / Production Action

- [ ] **WS1 Code Review:** Review commit on `fix/ws1-017-migration-inspector-parity` and approve merge/cherry-pick into `release/dentra-staging-ui-consolidated`.
- [ ] **Separate Baseline Defect Triage (`be1b762`):** WS1 review of pre-existing `ResolveBranchContext.php:100` (`Undefined variable $branch`) found in full-suite regression (separate from `CR-2026-12-16-04`).
- [ ] **Owner & Clinic Data Cutoff Decision (Option B vs Option C):** Required before WS2 production data cutover; `CR-2026-12-16-01` (`--only-tenant-id=27`) remains gated on Option C selection.
- [ ] **Freeze Lift & Deployment Authorization:** Live staging and production remain under freeze (`NOT DEPLOYED`).
