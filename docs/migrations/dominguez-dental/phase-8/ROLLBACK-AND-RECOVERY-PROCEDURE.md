# Rollback and Recovery Procedure

**Scope:** Controlled rollback for `dominguez-dental-aesthetic` migration batches on `clinicstaging` (`dentra-staging-cr3whh`) and full DB/storage disaster recovery using Phase 8 verified backups.

## 1. Per-Batch Application Rollback (`dentra:migrate-legacy --rollback`)
Verified deterministically in `Slice7LegacySqlMigrationParityTest` and `Phase7DominguezMigrationRemediationTest` (`rolled_back: true`):
```bash
# Preview batch rollback first (zero writes)
docker exec -u www-data dentra_staging_app php artisan dentra:migrate-legacy \
  --rollback \
  --tenant=dominguez-dental-aesthetic \
  --batch=<BATCH_ID> \
  --dry-run --json

# Execute batch rollback cleanly (removes created schedules, queue counters, audit logs,
# billing, clinical records, patients, unshared attachments, preferences, and newly created workforce users)
docker exec -u www-data dentra_staging_app php artisan dentra:migrate-legacy \
  --rollback \
  --tenant=dominguez-dental-aesthetic \
  --batch=<BATCH_ID> \
  --json
```
Preserves all pre-existing tenants (including Tenant `#15`) and pre-existing shared records (`reused_existing = true`).

## 2. Full Staging Database & Storage Restore (Emergency Recovery)
**Backup Path:** `/root/phase8_backups/dominguez_prep_20261202T215103Z`
1. Verify integrity:
   ```bash
   sha256sum -c /root/phase8_backups/dominguez_prep_20261202T215103Z/SHA256SUMS
   ```
2. Stop mutating workers (`docker compose stop app worker scheduler`).
3. Restore staging MySQL snapshot cleanly:
   ```bash
   gzip -dc /root/phase8_backups/dominguez_prep_20261202T215103Z/dest_dentra_staging_db.sql.gz \
     | docker exec -i dentra_staging_mysql mysql -uroot -p"${MYSQL_ROOT_PASSWORD}" dentra_staging
   ```
4. Restore staging private/public storage volume cleanly if needed (`dest_dentra_staging_storage.tar.gz`).
5. Restart `app`, `worker`, `scheduler` and confirm `MAIL_MAILER=log` + `/api/v1/health` `HTTP 200`.

## 3. Source Preservation Guarantee
Source database (`dominguez-dental-db`) and attachment volume (`dominguez_visit_attachments`) are read-only sources; source backup (`source_dominguez_db.sql.gz` & `source_dominguez_attachments.tar.gz`) remains archived independently at `chmod 600`.
