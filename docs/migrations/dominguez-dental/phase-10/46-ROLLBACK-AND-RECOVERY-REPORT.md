# Phase 10D — 46: Rollback & Disaster Recovery Verification Report

- **Verified Staging Pre-10D Backup:** `/root/phase10d_backups/staging_pre10d_20261203T100000Z/` (`Backup ID: PHASE10D-PRE-REPAIR-20261203T100000Z`)
- **Checksum Verification:** `sha256sum -c SHA256SUMS` -> `dentra_staging_db.sql.gz: OK` (`599b5c15e83418170e1fcc2b33846cd5ea13ad08f18d63b88b1a9759e38a706d`), `dentra_staging_private_attachments.tar.gz: OK` (`6145e44d887fb41cdcf5c598d56f6fc5ffb8b0fa50f4aed620ca960dcd463b1b`)

---

## 1. Option A — Audited Command-Level Selective Rollback (Rehearsal-Proven)

Both Phase 10C/10D reconciliation commands record structured `audit_event_id` metadata covering every inserted/updated row so Tenant `#27` can be rolled back cleanly without restoring unrelated staging tenants.

**Rehearsal Execution Proof (against isolated staging copy `clinic_v2_phpunit_p10d_rehearsal`):**
- Rehearsal apply generated:
  - Phase 10C clinical/plan reconciliation: `audit_event_id = 6567`
  - Invoice status reconciliation: `audit_event_id = 6568`
- Executed selective rollback commands in reverse order:
  ```bash
  php artisan dentra:reconcile-invoice-statuses --tenant=27 --rollback --audit-id=6568 --json
  php artisan dentra:reconcile-phase10c --tenant=27 --rollback --audit-id=6567 --json
  ```
- **Observed Post-Rollback State (Exact Pre-10D Baseline Match):**
  - `visit_treatment_ledgers`: `55` (down from `89`)
  - `visit_treatment_ledgers (paid_amount > 0)`: `0` (down from `65`)
  - `treatment_plan_items`: `0` (down from `220`)
  - `patient_tooth_records`: `16` (down from `32`)
  - `legacy_id_crosswalks`: `1,162` (down from `1,432`)
  - `invoices#110.payment_status`: `'unpaid'` (reverted cleanly)

---

## 2. Option B — Full Staging Database & Private Attachments Restore

If application deployment or schema rollback is also needed on `hostinger-dokploy`:

1. Restore verified `dentra_staging` SQL dump (`323K`, `restore_verified: true`):
   ```bash
   gunzip -c /root/phase10d_backups/staging_pre10d_20261203T100000Z/dentra_staging_db.sql.gz \
     | docker exec -i dentra_staging_mysql mysql -u<staging_user> -p<staging_pass> dentra_staging
   ```
2. Restore private attachments archive (`505K`, only if storage touched):
   ```bash
   tar -xzf /root/phase10d_backups/staging_pre10d_20261203T100000Z/dentra_staging_private_attachments.tar.gz -C /path/to/staging_storage_private
   ```
3. Re-deploy previous git commit (`56c3e6c` baseline prior to local Phase 10C/10D changes) if code revert is required.
