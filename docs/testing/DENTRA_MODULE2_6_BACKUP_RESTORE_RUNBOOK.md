# DENTRA V2 — Module 2.6 Backup & Disaster Recovery Runbook

**Document ID:** `docs/testing/DENTRA_MODULE2_6_BACKUP_RESTORE_RUNBOOK.md`
**Phase:** Module 2.6 — Phase 6 (`BLK-STG-02` Operational Recovery Standard)
**Date:** `2026-11-25`
**Verification Status:**
- **Local `clinic_v2_testing` dump + scratch restore proof:** Verified in Module 2.4 (`1.2M`, `80/80` tables, `230/230` FKs, `451` indexes; recorded evidence only).
- **Live Staging Backup & Restore (`dentra_staging` / `app_storage`):** **`NOT VERIFIED — REQUIRES EXPLICIT OWNER AUTHORIZATION & VPS ACCESS`**. Do not assume local scratch restore proves staging readiness.

---

## 1. Protected Backup Inventory & Encryption Dependencies

Before **any** staging container rebuild, `migrate --force`, or deployment on `clinicstaging.xoftwarex.com`, the authorized release operator must capture and verify checksums for:

| Asset Scope | Location / Container | Contents Protected | Encryption / Signing Key Dependency *(Must Be Backed Up Off-Host)* |
|---|---|---|---|
| **Staging MySQL DB** | `dentra_staging_mysql` (`dentra_staging`) | Tenants, branches, users, encrypted patients, visits, SOAP/ledger/odontogram, packages, invoices, payments, audit logs | `APP_KEY`, `EMAIL_ENC_KEY_V1`, `EMAIL_LOOKUP_KEY_V1`, `PHONE_ENC_KEY_V1`, `PHONE_LOOKUP_KEY_V1`, `CLINICAL_ENC_KEY_V1`, `PATIENT_EMAIL_ENC_KEY_V1`, `PATIENT_EMAIL_LOOKUP_KEY_V1`, `PATIENT_PHONE_ENC_KEY_V1`, `PATIENT_PHONE_LOOKUP_KEY_V1`, `PATIENT_EMERGENCY_PHONE_ENC_KEY_V1` |
| **Application Storage & Uploads** | Docker volume `app_storage` (`/var/www/html/storage`) | `storage/app/private` (exports/PDFs), `storage/app/clinical_attachments` (patient clinical images/PDFs), `storage/app/public` (branding logos), logs | Encrypted attachment paths referenced by `visit_attachments` DB rows; losing `app_storage` without `dentra_staging` causes broken medical documents, and restoring DB without matching `APP_KEY` / `PATIENT_*_KEY_V1` renders ciphertexts unreadable. |
| **Environment & Deployment Config** | Dokploy Project Environment + [`docker-compose.dokploy.yml`](file:///home/zendrick/projects/Clinic/docker-compose.dokploy.yml) | Deployed Git SHA, Dokploy service env vars (`XOFTWARE_CLIENT_SECRET`, `XOFTWARE_WEBHOOK_SECRET`, `TRUSTED_PROXIES`, `LOG_STACK`, `CORS_ALLOWED_ORIGINS`) | Store offline encrypted backup in owner password manager / encrypted vault *(never in Git or Obsidian vault)*. |

---

## 2. Pre-Deploy Staging Backup Procedure *(Execute Only After Owner Authorization)*

1. **Snapshot Database Atomically:**
   ```bash
   STAMP="$(date +%F_%H%M%S)"
   docker exec dentra_staging_mysql sh -c 'exec mysqldump -u root -p"$MYSQL_ROOT_PASSWORD" --single-transaction --routines --triggers --events --hex-blob --set-gtid-purged=OFF dentra_staging' | gzip -9 > "/root/backups/dentra_staging_${STAMP}.sql.gz"
   sha256sum "/root/backups/dentra_staging_${STAMP}.sql.gz" > "/root/backups/dentra_staging_${STAMP}.sql.gz.sha256"
   ```
2. **Snapshot `app_storage` & Public Branding Uploads:**
   ```bash
   docker run --rm -v dentra_staging_app_storage:/src:ro -v /root/backups:/out alpine tar -czf "/out/dentra_app_storage_${STAMP}.tar.gz" -C /src app/public app/private app/clinical_attachments
   sha256sum "/root/backups/dentra_app_storage_${STAMP}.tar.gz" > "/root/backups/dentra_app_storage_${STAMP}.tar.gz.sha256"
   ```
3. **Export Sanitized Deploy Manifest (No Secret Values):** Record deployed Git SHA (`git rev-parse HEAD`), container image IDs, and key variable names checksum/presence only; confirm `.env` encrypted off-host backup exists.
4. **Copy Backup Artifacts Off-Host:** Sync `.sql.gz`, `.tar.gz`, and `.sha256` files to off-VPS encrypted object storage before restarting `app`.

---

## 3. Pre-Deploy Scratch Restore Verification Protocol *(Mandatory Before Go-Live)*

A backup file on disk is unverified until restored into an isolated scratch target:
1. Validate checksums (`sha256sum -c`).
2. Create isolated schema `dentra_staging_scratch_restore` on staging MySQL (never touch live `dentra_staging`).
3. Decompress and import `.sql.gz` cleanly (`exit 0`).
4. Verify table count (`information_schema.tables`), foreign key count (`table_constraints`), row counts on critical tables (`tenants`, `users`, `patients`, `invoices`, `payment_transactions`, `patient_packages`, `patient_visits`), and `migrations` max batch match `dentra_staging`.
5. Test tarball readability (`tar -tzf ... | wc -l`) and extract a sample test artifact into `/tmp/restore_verify` (`0` errors, remove `/tmp/restore_verify`).
6. Drop temporary scratch schema (`DROP DATABASE dentra_staging_scratch_restore;`) immediately after capturing pass evidence.

---

## 4. Ownership & Rollback Criteria

- **Recovery Ownership:** Infrastructure/DevOps Release Operator (authorized by Project Owner) executes backup/restore; DB & Application Lead verifies row integrity and `/api/v1/health`.
- **Mandatory Rollback Triggers:**
  1. `php artisan migrate --force` fails or container crashes on startup after deploy (`entrypoint.sh` exits `1`).
  2. `/api/v1/health` returns `503` or login/OIDC callback fails across valid `QA-CLINIC-A` credentials.
  3. Any corruption, missing record, invalid cipher decryption, or unexpected balance discrepancy across smoke-checked financial/clinical records.
  4. **Action:** Immediately halt UAT traffic, restore `dentra_staging_${STAMP}.sql.gz` + `dentra_app_storage_${STAMP}.tar.gz`, pin Dokploy to the pre-deploy approved SHA (`91cca38`), and verify `/api/v1/health` + smoke read checks.
