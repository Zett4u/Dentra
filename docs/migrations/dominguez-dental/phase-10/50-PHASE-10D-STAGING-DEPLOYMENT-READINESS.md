# Phase 10D — 50: Staging Deployment Readiness Report

- **Target Environment:** DENTRA Staging ONLY (`https://clinicstaging.xoftwarex.com`, `dentra_staging`)
- **Authorization Gate:** **`HOLD — AWAITING EXPLICIT OWNER APPROVAL`** (Steps 1–5.5 complete; zero live commits, pushes, deploys, migrations, or DB writes executed)
- **Legacy V1 Production (`https://dominguezdental.xoftwarex.com` / `dominguez-dental-db`):** **COMPLETELY OUT OF SCOPE & UNTOUCHED**
- **WS2 / Xoftware X:** **COMPLETELY OUT OF SCOPE & UNTOUCHED**

---

## 1. Pre-Deployment Verification Summary

| Readiness Control | Observed Verification Result | Status |
|---|---|---|
| Pre-10D Staging DB & Attachments Backup (`PHASE10D-PRE-REPAIR-20261203T100000Z`) | `/root/phase10d_backups/staging_pre10d_20261203T100000Z/` verified via `sha256sum -c SHA256SUMS` (`dentra_staging_db.sql.gz` `599b5c15...706d` `OK`, `dentra_staging_private_attachments.tar.gz` `6145e44d...b1b` `OK`, `restore_verified: true`) | **READY** |
| Target Staging Containers (`hostinger-dokploy`) | `dentra_staging_app`, `dentra_staging_worker`, `dentra_staging_scheduler` (`dentra-staging-cr3whh-*`), `dentra_staging_mysql` (`mysql:8.4`), `dentra_staging_redis`, `dentra_staging_web` | **VERIFIED** |
| Untouched Sibling Tenants (`dentra_staging`) | `Tenant #15` = `0` patients, `Tenant #6` = `1` patient; all reconciliation commands require `--tenant=27` | **VERIFIED** |
| Pre-Repair Live Staging Baseline | Read-only check confirmed live `dentra_staging` still pre-10D (`patients=201`, `ledgers=55`, `paid>0=0`, `teeth=16`, `has_plan_table=no`, `inv58=unpaid`, `inv110=unpaid`) | **UNMUTATED** |
| Staging Mail Safeguard (`docker-compose.dokploy.yml:98`) | `MAIL_MAILER: log` hard-locked in compose env + zero mailers inside Phase 10D reconciliation commands | **SAFE** |
| Authoritative Source Snapshot on VPS | `/root/phase9_backups/dominguez_cutover_20261203T080000Z/source_dominguez_db.sql.gz` (`PHASE9-DOMINGUEZ-20261203T080000Z`) | **AVAILABLE** |
| PHPUnit Required Suites (`11` suites) | **`66 passed (970 assertions)`** in `49.83s`, exit `0` | **PASS** |
| Vitest / TypeScript / Vite Build | Vitest **`5 files, 31/31 passed`** (`10.14s`, exit `0`), `tsc --noEmit` exit `0`, `vite build` exit `0` (`14.01s`) | **PASS** |
| Unrelated Pre-Existing Suite Documented | `PatientWorkspaceAndDccIntegrationTest` fails independently (`2 failed`, exit `2`, `32.55s`) at `CompleteClinicalEncounterAction.php:102` and `CheckInQueueTicketAction.php:49`; untouched | **DOCUMENTED** |
| Live Staging Browser Acceptance | **`NOT VERIFIED`** — executes only after Step 6 deploy + `--apply` | **PENDING STEP 6** |
| Production Cutover Readiness | **`NOT AUTHORIZED`** — staging-only milestone | **OUT OF SCOPE** |

---

## 2. Deployment & Reconciliation Execution Sequence (For Step 6 Only After Approval)

1. **Stage & Commit Only the 54 Curated Files from `49-PHASE-10D-GIT-COMMIT-MANIFEST.md`:**
   *(Do not `git add -A` so unrelated dirty workspace files remain excluded; push curated `staging` commit to origin once approved.)*
2. **Deploy Updated Application to Staging Containers Only:**
   Deploy to `dentra_staging_app`, `dentra_staging_worker`, `dentra_staging_scheduler` (alongside existing `dentra_staging_web` assets from Vite build inside container image). Do not touch `dominguez-dental-*` or WS2 services.
3. **Verify / Run Scoped Schema Migration Inside `dentra_staging_app`:**
   ```bash
   docker exec dentra_staging_app php artisan migrate --path=database/migrations/2026_12_03_000001_create_treatment_plan_items_table.php --force
   ```
4. **Copy Source Snapshot into `dentra_staging_app` `/tmp/` & Preview Read-Only Dry-Run First:**
   ```bash
   docker cp /root/phase9_backups/dominguez_cutover_20261203T080000Z/source_dominguez_db.sql.gz dentra_staging_app:/tmp/p10d_source.sql.gz
   docker exec dentra_staging_app php artisan dentra:reconcile-phase10c --tenant=27 --branch=29 --source=/tmp/p10d_source.sql.gz --json
   docker exec dentra_staging_app php artisan dentra:reconcile-invoice-statuses --tenant=27 --invoice-ids=58,110 --json
   ```
5. **Execute Approved Tenant-Scoped Apply (`--apply`) & Immediate Idempotency Re-Run:**
   ```bash
   docker exec dentra_staging_app php artisan dentra:reconcile-phase10c --tenant=27 --branch=29 --source=/tmp/p10d_source.sql.gz --apply --json
   docker exec dentra_staging_app php artisan dentra:reconcile-invoice-statuses --tenant=27 --invoice-ids=58,110 --apply --json
   # Re-run to confirm 0 new inserts/updates, then remove temporary /tmp/p10d_source.sql.gz:
   docker exec dentra_staging_app php artisan dentra:reconcile-phase10c --tenant=27 --branch=29 --source=/tmp/p10d_source.sql.gz --apply --json
   docker exec dentra_staging_app php artisan dentra:reconcile-invoice-statuses --tenant=27 --invoice-ids=58,110 --apply --json
   docker exec dentra_staging_app rm -f /tmp/p10d_source.sql.gz
   ```
6. **Verify Post-Apply Parity Across All `201` Patients + Sibling Tenant Isolation + Step 7 Browser Acceptance:**
   Confirm `Tenant #15 = 0`, `Tenant #6 = 1`, `PatientFinancialSummaryService` totals across `201` patients match `₱544,340.00` total outstanding (`0` false `'CREDIT'`), and execute interactive browser verification on `https://clinicstaging.xoftwarex.com`.

---

## 3. Rollback Plan (If Any Anomaly Occurs During Step 6)

1. Reverse recorded `SecurityAuditEvent` IDs in `dentra_staging_app`:
   ```bash
   docker exec dentra_staging_app php artisan dentra:reconcile-invoice-statuses --tenant=27 --rollback --audit-id=<INVOICE_AUDIT_ID> --json
   docker exec dentra_staging_app php artisan dentra:reconcile-phase10c --tenant=27 --rollback --audit-id=<PHASE10C_AUDIT_ID> --json
   ```
2. Or execute full pre-10D dump restore from `/root/phase10d_backups/staging_pre10d_20261203T100000Z/dentra_staging_db.sql.gz`.
