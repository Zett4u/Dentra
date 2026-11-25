# DENTRA V2 — Module 2.4 Backup & Restore Readiness (`BLK-STG-02`)

**Document ID:** `docs/testing/DENTRA_MODULE2_4_BACKUP_RESTORE_READINESS.md`
**Phase:** Module 2.4 — Phase B (`BLK-STG-02`)
**Date:** `2026-11-25`
**Classification:** Local backup & scratch restore **VERIFIED PASS** | Staging backup & restore **NOT VERIFIED — REQUIRES EXTERNAL VPS ACCESS & OWNER AUTHORIZATION**

---

## 1. Local Backup & Isolated Scratch Restore Execution (`2026-11-25`)

Executed non-destructively against local `dentra-s0-mysql` (`clinic_v2_testing`) into an isolated scratch schema (`dentra_mod24_scratch`) without modifying `clinic_v2_testing`:

| Step | Command / Scope | Result & Observed Output | Status |
|---|---|---|---|
| **B1. Logical Backup** | `mysqldump -u root -p"$MYSQL_ROOT_PASSWORD" --single-transaction --routines --triggers --events --hex-blob --set-gtid-purged=OFF clinic_v2_testing` -> scratch file `clinic_v2_testing_mod24_backup.sql` | File size `1.2M` (`ls -lh`), SHA-256: `8e0a465d4c451cdc9bb635deb8102a93a058b2c40e330c85a64817ab5eba2e56`, exit `0` | **VERIFIED PASS** |
| **B2. Isolated Scratch Restore** | Created `dentra_mod24_scratch` (`utf8mb4_unicode_ci`) and loaded `clinic_v2_testing_mod24_backup.sql` | Restored cleanly, exit `0` | **VERIFIED PASS** |
| **B3. Structural & Row Parity** | Compared `information_schema.tables`, `table_constraints` (FKs), `STATISTICS`, and sample tables between `clinic_v2_testing` and `dentra_mod24_scratch` | `src_tables=80` / `dst_tables=80`; `src_fks=230` / `dst_fks=230`; `src_indexes=451` / `dst_indexes=451` distinct `(TABLE_NAME, INDEX_NAME)`; `scratch_tenants=2`, `scratch_invoices=5` | **VERIFIED PASS** |
| **B3b. Laravel Query Check** | Configured temporary `mysql` connection target to `dentra_mod24_scratch` (with temporary least-privilege `SELECT` grant, revoked immediately after) and queried via Laravel Query Builder | Initial least-privilege check proved `dentra_tester` is properly scoped out of ungranted schemas (`SQLSTATE[HY000] [1044]`); with temporary `SELECT`, read `LARAVEL_SCRATCH_USERS=7`, `LARAVEL_SCRATCH_PATIENTS=6`, `invoices.id=5` (`INV-20261124-0001`, `30.00`/`30.00`/`0.00`, `finalized`/`paid`) | **VERIFIED PASS** |
| **B4. Scratch Cleanup** | `REVOKE SELECT ON dentra_mod24_scratch.* ...; DROP DATABASE IF EXISTS dentra_mod24_scratch; SHOW DATABASES;` | `dentra_mod24_scratch` removed cleanly; only `clinic_v2_testing` & `clinic_v2_phpunit_test` remain alongside MySQL system schemas | **VERIFIED PASS** |

---

## 2. Deployment Risk Finding (`entrypoint.sh` Auto-Migration)

Inspected [`docker/php/entrypoint.sh:98-115`](file:///home/zendrick/projects/Clinic/docker/php/entrypoint.sh#L98-L115) and [`docker-compose.dokploy.yml:96`](file:///home/zendrick/projects/Clinic/docker-compose.dokploy.yml#L96):
- `app` container defaults `RUN_MIGRATIONS: "true"`, automatically running `php artisan migrate --force --no-interaction` on container start.
- **Defect / Risk Observed (`entrypoint.sh:109-114`):** If MySQL fails to become reachable within 30 retries (`60s`), `entrypoint.sh` prints an error to `stderr` (`line 110`) **but does not exit** before invoking `php artisan migrate --force`.
- **Mitigation:** Pre-deploy staging DB (`dentra_staging`) + `app_storage` backup and scratch restore test **must** complete before any container restart/deployment, and `entrypoint.sh` should fail fast (`exit 1`) on DB unreachability in a future infra hardening patch (not edited without deploy approval).

---

## 3. Staging Backup & Storage Procedure (External Action Required)

> [!IMPORTANT]
> Local `clinic_v2_testing` backup proves dump/restore tooling integrity locally, **not** live staging readiness. Live staging DB (`dentra_staging`) and `app_storage` backups remain **`NOT VERIFIED — REQUIRES EXTERNAL VPS ACCESS`**.

Authorized staging operator checklist prior to any staging deployment:
1. Run `mysqldump --single-transaction --routines --triggers --events --hex-blob dentra_staging > dentra_staging_predeploy_$(date +%F_%H%M).sql.gz` and record `.sha256`.
2. Archive `app_storage` volume (`storage/app/private`, `storage/app/clinical_attachments`, `storage/app/public`) with `tar -czf` + `.sha256`.
3. Verify scratch restore into a temporary schema (`dentra_staging_scratch`), compare table/FK/row counts, then `DROP DATABASE dentra_staging_scratch`.
4. Store encrypted/off-host backup copy outside VPS primary disk before authorizing Dokploy redeploy.
5. Configure recurring off-host automated daily backups (Dokploy S3 backup / `cron` + off-host sync) with weekly restore drill cadence.
