# DENTRA V2 — Staging Rollback Plan

**Date:** 2026-11-25  
**Target Environment:** Staging (`https://clinicstaging.xoftwarex.com`, Dokploy compose project `dentra_staging` on `187.124.139.188`)  
**Frozen Staging Baseline:** `91e4961e410dc4adb951094e8484337cd9cb7f68`

---

## 1. Pre-Deploy Backup Requirement
Before promoting any commit to staging, execute the atomic MySQL + `app_storage` backup and scratch restore drill documented in [DENTRA_V2_STAGING_DEPLOYMENT_RUNBOOK.md](file:///home/zendrick/projects/Clinic/docs/deployment/DENTRA_V2_STAGING_DEPLOYMENT_RUNBOOK.md#L58-L110):
- Dump `dentra_staging_mysql` with `--single-transaction --routines --triggers --events --set-gtid-purged=OFF`.
- Archive `dentra_staging_app_storage` via read-only Alpine mount.
- Verify `.sha256` checksums.

---

## 2. Application & Git Rollback Procedure
Because the P0–P6 stabilization changes on `development/module-3` include **0 new database migrations** (`git status --short database/` is clean), rolling back the application code is clean and non-destructive:
1. Checkout the previous verified staging commit (`91e4961e410dc4adb951094e8484337cd9cb7f68`) on the staging deployment directory / Dokploy branch.
2. Rebuild frontend assets (`npm ci && npm run build`) and clear Laravel caches (`php artisan optimize:clear`).
3. Recreate runtime containers while preserving `mysql` and `redis` volumes:
   ```bash
   docker compose -f docker-compose.dokploy.yml up -d --force-recreate app web worker scheduler
   ```
4. Verify `/up` / `/health` and `/login` return HTTP `200`.

---

## 3. Database Rollback (Only If Data/Backup Restore Is Needed)
1. Never run `migrate:fresh` or `db:wipe`.
2. Restore the pre-deploy `.sql.gz` dump into `dentra_staging_mysql` and `app_storage` `.tar.gz` into the storage volume only under operator supervision.
