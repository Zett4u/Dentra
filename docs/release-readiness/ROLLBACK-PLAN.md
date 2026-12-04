# DENTRA — Staging Rollback Plan

**Release Scope:** Google Calendar Overlap + Appointment UX + Patient Package Lifecycle  
**Previous Known-Good Staging Baseline:** `80b72a12c9507440fa72724adf4677a894a5f1b7`  

---

## 1. Decision Matrix

- **Frontend / UI Regression Only (No Package Cancel/Void DB Writes Yet):**
  Revert application code / Dokploy deployment to previous image or `git revert -m 1 <merge_commit_sha>` and rebuild assets (`npm run build`). Leave the additive `patient_packages` columns in place (zero runtime impact on `80b72a1` because new columns are nullable).
- **Full Code + Schema Rollback (Only if Zero Lifecycle Audit Data Needs Preservation):**
  1. Put staging in maintenance mode: `php artisan down`.
  2. Roll back migration `2026_12_04_000002_add_lifecycle_audit_columns_to_patient_packages_table`:
     ```bash
     php artisan migrate:rollback --step=1 --force
     ```
     *Note:* `down()` drops foreign keys (`voided_by_user_id`, `cancelled_by_user_id`) and columns (`void_reason`, `voided_at`, `cancellation_reason`, `cancelled_at`). Any populated cancellation/void audit data written after deploy will be discarded by this step — back up `patient_packages` before running `migrate:rollback` if post-deploy audit rows were recorded.
  3. Restore `80b72a1` code/container and clear caches:
     ```bash
     php artisan optimize:clear
     ```
  4. Bring staging back online: `php artisan up`.

---

## 2. Emergency DB Restore Fallback

If unexpected data corruption occurs:
1. `php artisan down`
2. Restore pre-deployment dump taken in the runbook (`dentra_staging_pre_20261204_backup.sql`).
3. Re-deploy `80b72a1` application build, run `php artisan optimize:clear`, verify health & login, and `php artisan up`.

---

## 3. Data Integrity Guarantee

- Neither `PatientPackageLifecycleService::cancel()` nor `void()` deletes `PackagePayment`, `Invoice`, `PaymentTransaction`, or `VisitTreatmentLedger` rows. Rolling back UI/controller endpoints leaves historical ledger & payment balances intact (`PatientPackage::status = 'CANCELLED'` remains safely excluded by `80b72a1`'s `PatientFinancialSummaryService`; any `VOIDED` rows created post-deploy should be reviewed or backed up before downgrading `PatientFinancialSummaryService`).
