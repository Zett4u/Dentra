# DENTRA V2 — Module 2.2 Database Backup & Restore Validation Report

**Document ID:** `docs/testing/DENTRA_MODULE2_2_DATABASE_BACKUP_RESTORE_REPORT.md`
**Phase:** Module 2.2 — Phase B (`B1`–`B4`)
**Date:** 2026-11-25
**Local Backup & Restore Verdict:** **`PASS`** *(Local Synthetic Test DB Only)*
**Staging Backup Verdict:** **`STAGING BACKUP: NOT VERIFIED — AUTHORIZED STAGING OPERATION REQUIRED`**

> [!WARNING]
> **Critical Distinction:** A successful local database backup and scratch restore on `dentra-s0-mysql` (`clinic_v2_testing`) does **NOT** verify or substitute for live staging database backup readiness on `dentra_staging_mysql`.

---

## B1. Existing Backup & Storage Mechanisms Inspection

- **Database Engine & Version:** Observed locally in `dentra-s0-mysql`: **MySQL `8.4.11`**; staging compose ([`docker-compose.dokploy.yml:271-290`](file:///home/zendrick/projects/Clinic/docker-compose.dokploy.yml#L271-L290)) specifies **`mysql:8.4`**, container `dentra_staging_mysql`, database `${DB_DATABASE:-dentra_staging}` on isolated bridge `dentra_staging_backend_net` (zero host port publishing), persisted on Docker volume `dentra_staging_mysql_data`.
- **Entrypoint Behavior ([`docker/php/entrypoint.sh:98-115`](file:///home/zendrick/projects/Clinic/docker/php/entrypoint.sh#L98-L115)):** `app` container boot executes `php artisan migrate --force --no-interaction` when `RUN_MIGRATIONS=true` (enabled in `docker-compose.dokploy.yml:96`), **without an automated pre-migration `mysqldump` snapshot hook**.
- **Documented Backup Location & Retention:** [`DENTRA_STAGING_THREE_CLINIC_DATA_MANIFEST.md:9`](file:///home/zendrick/projects/Clinic/DENTRA_STAGING_THREE_CLINIC_DATA_MANIFEST.md#L9) documents `/root/backups/dentra_staging/dentra_staging_pre_seed_clean_20261106_124349.sql` (dated **Nov 6, 2026 — 19 days stale** relative to `2026-11-25`). No automated off-host backup script, backup encryption-at-rest policy, or formal retention schedule was found in the repository.
- **Routine / Trigger / View Metadata:** Local schema (`clinic_v2_testing`) contains `80` tables, `694` indexes, `230` foreign keys, `0` stored routines, `0` triggers, and `0` views; `--single-transaction --routines --triggers --events --hex-blob` preserves all metadata cleanly when present.
- **Application Uploads & Private Storage:** [`docker-compose.dokploy.yml:145,213,352`](file:///home/zendrick/projects/Clinic/docker-compose.dokploy.yml#L145) mounts `app_storage:/var/www/html/storage` across `app`, `worker`, `scheduler`, and `web` (read-only on Nginx) for clinical attachments (`storage/app/clinical_attachments`), private exports (`storage/app/private`), and logs (`storage/logs`). Database dumps alone do **not** back up uploaded clinical attachments in `app_storage`.

---

## B2. Isolated Local Backup Exercise (`clinic_v2_testing`)

Executed cleanly without touching existing files or printing any credentials (`MYSQL_PWD` read from running container env inside `sh -c`):
- **Source Database Identity:** `clinic_v2_testing` inside local container `dentra-s0-mysql` (`mysql:8.4.11`, synthetic test data)
- **Backup Start / End:** `2026-11-25T00:04:38+08:00` -> `2026-11-25T00:04:39+08:00` (dump trailer `-- Dump completed on 2026-11-24 16:04:39` UTC)
- **Backup Artifact Path:** [`/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/scratch/clinic_v2_testing_backup_20261125.sql`](file:///home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/scratch/clinic_v2_testing_backup_20261125.sql)
- **Exact Command:** `docker exec dentra-s0-mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysqldump -u root --single-transaction --routines --triggers --events --hex-blob clinic_v2_testing' > .../clinic_v2_testing_backup_20261125.sql`
- **Exit Code:** `0` (`DUMP_EXIT=0`)
- **File Size:** `1,226,054` bytes (`1.2M`)
- **SHA-256 Checksum:** `fa87b5ae0dee698642f0b6882474b6ad46e813f3568cd7809b7cda37227de36b`
- **Routines & Triggers Included:** `--routines --triggers --events` passed (`0` routines / `0` triggers exist in source schema; `events`/triggers preserved if added later)

---

## B3. Isolated Local Scratch Restore Test (`dentra_mod22_scratch_20261125`)

- **Scratch Schema Creation:** `CREATE DATABASE dentra_mod22_scratch_20261125 CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci` -> Exit `0`
- **Restore Execution:** `2026-11-25T00:04:39+08:00` -> `2026-11-25T00:04:45+08:00`, Exit `0` (`RESTORE_EXIT=0`)
- **Source vs. Restored Scratch Schema Parity Verification:**

| Check Metric | Source (`clinic_v2_testing`) | Restored Scratch (`dentra_mod22_scratch_20261125`) | Parity Result |
|---|---|---|---|
| Total Tables (`information_schema.tables`) | `80` | `80` | **EXACT MATCH** |
| Total Indexes (`information_schema.statistics`) | `694` | `694` | **EXACT MATCH** |
| Foreign Keys (`table_constraints`) | `230` | `230` | **EXACT MATCH** |
| `tenants` rows | `2` | `2` | **EXACT MATCH** |
| `users` rows | `7` | `7` | **EXACT MATCH** |
| `patients` rows | `6` | `6` | **EXACT MATCH** |
| `patient_visits` rows | `24` | `24` | **EXACT MATCH** |
| `invoices` rows | `5` | `5` | **EXACT MATCH** |
| `payment_transactions` rows | `3` | `3` | **EXACT MATCH** |
| `security_audit_events` rows | `4549` | `4549` | **EXACT MATCH** |
| Sample Forensic Query (`invoices WHERE id = 5`) | `5 \| INV-20261124-0001 \| 30.00 \| finalized \| paid` | `5 \| INV-20261124-0001 \| 30.00 \| finalized \| paid` | **VERIFIED** |

- **Isolation & Cleanup:** Verified zero staging/production pointers. Dropped `dentra_mod22_scratch_20261125` cleanly (`DROP_EXIT=0`) after verification; `SHOW DATABASES` confirmed only `clinic_v2_phpunit_test`, `clinic_v2_testing`, and MySQL internal schemas remain.

---

## B4. Staging Backup Readiness & Authorized Staging Runbook

**`STAGING BACKUP: NOT VERIFIED — AUTHORIZED STAGING OPERATION REQUIRED`**

Prior to any future authorized staging deployment, the designated operator must execute:

1. **Snapshot `dentra_staging` DB (`dentra_staging_mysql`):**
   ```bash
   STAMP="$(date +%Y%m%d_%H%M%S)"
   mkdir -p /root/backups/dentra_staging
   docker exec dentra_staging_mysql sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysqldump -u root --single-transaction --routines --triggers --events --hex-blob dentra_staging' \
     | gzip -9 > "/root/backups/dentra_staging/dentra_staging_pre_mod2_${STAMP}.sql.gz"
   sha256sum "/root/backups/dentra_staging/dentra_staging_pre_mod2_${STAMP}.sql.gz" \
     > "/root/backups/dentra_staging/dentra_staging_pre_mod2_${STAMP}.sql.gz.sha256"
   ```
2. **Snapshot `app_storage` Volume:** Archive Docker volume `app_storage` alongside the DB dump (`tar -czf ...`) so clinical attachments and DB stay point-in-time aligned.
3. **Authorized Scratch Restore Verification (Never Overwrite `dentra_staging`):**
   ```bash
   SCRATCH="dentra_staging_restore_verify_${STAMP}"
   docker exec dentra_staging_mysql sh -c "MYSQL_PWD=\"\$MYSQL_ROOT_PASSWORD\" mysql -u root -e \"CREATE DATABASE \\\`${SCRATCH}\\\`;\""
   gunzip -c "/root/backups/dentra_staging/dentra_staging_pre_mod2_${STAMP}.sql.gz" \
     | docker exec -i dentra_staging_mysql sh -c "MYSQL_PWD=\"\$MYSQL_ROOT_PASSWORD\" mysql -u root \"${SCRATCH}\""
   # Verify table/FK/invoice/tenant counts on ${SCRATCH}, then:
   docker exec dentra_staging_mysql sh -c "MYSQL_PWD=\"\$MYSQL_ROOT_PASSWORD\" mysql -u root -e \"DROP DATABASE \\\`${SCRATCH}\\\`;\""
   ```
4. **Encryption & Retention Recommendation:** Encrypt staging/production off-box backups at rest (e.g., `age`/`gpg` KMS-managed key) and establish automated daily encrypted backups with 14–30 day retention.
