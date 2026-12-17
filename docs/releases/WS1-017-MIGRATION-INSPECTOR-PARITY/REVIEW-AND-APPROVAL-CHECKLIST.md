# WS1-017 — Review & Approval Checklist (`CR-2026-12-16-04`)

## WS1 Engineering Gates

- [x] **Baseline Verified:** Branched cleanly from `be1b76257e49eca4fcf121cdbecd270d2672e2fc`; protected `/home/zendrick/projects/Clinic-ui-release` (`0` dirty) and `/home/zendrick/projects/Clinic` (`214` dirty entries) preserved untouched.
- [x] **Failure Reproduced:** Confirmed `19 failed` on unmodified `be1b762` due to `appointment_reschedule_requests` (`85` expected vs `86` actual).
- [x] **Minimal Schema-Accurate Fix:** Registered `appointment_reschedule_requests` in `PERSISTENT_TABLES` (`68 -> 69`, total `86`), added all 4 verified `NOT NULL` FK rules, plus cross-branch/patient-alignment checks and missing-table fail-closed guard.
- [x] **Scope Separation Respected:** Zero `--only-tenant-id=27` (`CR-2026-12-16-01`) code added; zero WS2 tooling modified.
- [x] **Targeted & Rollback Tests Passed:** `34/34` (`583` assertions), `92/92` (`869` assertions), `43/43` unit (`237` assertions), `pint --test` (`3` files), and isolated MySQL `fresh`/`rollback`/`migrate` passed.

## Required Pending Reviewer / Governance Approvals (Before Release or Production Migration)

- [ ] **WS1 Peer / Owner Code Review:** Approve branch `fix/ws1-017-migration-inspector-parity` for merge into protected `release/dentra-staging-ui-consolidated` when deployment freeze is lifted.
- [ ] **Separate Freeze Exception / Staging Acceptance:** Do not push, merge, or deploy while `LIVE STAGING AND PRODUCTION FREEZE` remains active.
- [ ] **Option B vs Option C Clinic/Owner Decision (External Blocker):** Clinic representative & owner must choose cleanly between **Option B (`Dec 2` legacy snapshot)** and **Option C (`dentra_staging Tenant 27` promotion, which requires `CR-2026-12-16-01` implementation + duplicate HMAC cleanup)** before WS2 executes production migration.
- [ ] **WS1 Bug Triage Note (Separate PR if Needed):** Note pre-existing `ResolveBranchContext.php:100` (`$branch` undefined) in `be1b762` observed during full-suite regression (out of scope for `CR-2026-12-16-04`).
