# DENTRA — Staging Deployment Runbook

**Release Scope:** Google Calendar Overlap + Appointment UX + Patient Package Lifecycle (`feat/google-style-calendar-overlap` merged into `staging`)  
**Migration Included:** `database/migrations/2026_12_04_000002_add_lifecycle_audit_columns_to_patient_packages_table.php`  
**Target Environment:** `https://clinicstaging.xoftwarex.com` (Dokploy)  

---

## 1. Pre-Deployment Checklist (Mandatory Before Deploy)

1. **Verify Verified `staging` Commit:** Confirm remote `origin/staging` matches the verified merge commit SHA from the release report.
2. **Database Backup:** Take and verify a fresh MySQL dump of the staging database before applying any schema changes:
   ```bash
   mysqldump --single-transaction --routines --triggers -u <user> -p <staging_db> > dentra_staging_pre_20261204_backup.sql
   ```
3. **Inspect Pending Migrations:** Run non-mutating check on staging:
   ```bash
   php artisan migrate:status
   ```
   Confirm `2026_12_04_000002_add_lifecycle_audit_columns_to_patient_packages_table` is listed as `Pending` (or `Ran` if already applied; the migration is idempotent via `Schema::hasColumn()`).

---

## 2. Deployment Steps

1. Pull the verified `staging` branch / trigger authorized Dokploy build from `staging`.
2. Run additive migration (non-destructive):
   ```bash
   php artisan migrate --force
   ```
3. Verify schema columns on `patient_packages`:
   - `cancelled_at` (`timestamp`, nullable)
   - `cancelled_by_user_id` (`bigint unsigned`, nullable, FK `users.id`, `nullOnDelete`)
   - `cancellation_reason` (`varchar(500)`, nullable)
   - `voided_at` (`timestamp`, nullable)
   - `voided_by_user_id` (`bigint unsigned`, nullable, FK `users.id`, `nullOnDelete`)
   - `void_reason` (`varchar(500)`, nullable)
4. Ensure production/staging Vite manifest (`public/build/manifest.json`) matches the latest build (`npm run build` / baked Docker image) and clear application caches:
   ```bash
   php artisan optimize:clear
   php artisan config:cache
   php artisan route:cache
   php artisan view:cache
   ```

---

## 3. Post-Deploy Smoke Verification (Synthetic Test Records Only)

1. **Calendar Overlap (Desktop & Mobile):**
   - Open `/app/calendar`, switch between Day View and Week View.
   - Verify overlapping 1h/2h/3h cards render side-by-side without `+N more` collapse in Day View and without horizontal panning on 1–5 simultaneous appointments at `390×844`.
   - Verify Open Time row and extended operating hours render properly.
2. **Appointment Drawer & Modals:**
   - Open Create Appointment & Reschedule Appointment: verify unified white header and clean layout.
   - Open Appointment Details (`Details` + `Billing & Payments`), test Confirm / Check-In / Cancel on a disposable test appointment, then remove synthetic records.
3. **Patient Package Lifecycle:**
   - Open a disposable test patient's `Packages` tab, verify active package / `More Actions` (`View Membership History`, `Cancel Membership`, and `Void Membership` visible only to `billing.void_invoice`-authorized roles such as Owner/Admin).
   - Confirm staff without `billing.void_invoice` cannot invoke `POST /app/patients/packages/{id}/void` (`403`).
4. **Check Logs:** Confirm zero HTTP 500 or missing-column SQL errors in Laravel logs (`storage/logs/laravel.log`).
