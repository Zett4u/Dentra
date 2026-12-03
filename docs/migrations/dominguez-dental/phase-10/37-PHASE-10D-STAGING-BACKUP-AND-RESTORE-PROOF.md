# Phase 10D — 37: Staging Backup & Restore Verification Proof

- **Backup ID:** `PHASE10D-PRE-REPAIR-20261203T100000Z`
- **Target System:** `dentra_staging` (`dentra_staging_mysql`, `mysql:8.4`) + `dentra_staging_app:/var/www/html/storage/app/private`
- **Backup Directory (`hostinger-dokploy`, `chmod 700`):** `/root/phase10d_backups/staging_pre10d_20261203T100000Z/`
- **Capture Timestamp:** `2026-12-03T02:02:47+00:00` (`10:02:47 PHT`)

---

## 1. Captured Artifacts & Verified SHA-256 Checksums

Command executed:
```bash
cd /root/phase10d_backups/staging_pre10d_20261203T100000Z && sha256sum -c SHA256SUMS
```

| File | Size | SHA-256 | Checksum Verification |
|---|---:|---|---|
| `dentra_staging_db.sql.gz` | `323K` | `599b5c15e83418170e1fcc2b33846cd5ea13ad08f18d63b88b1a9759e38a706d` | **`OK`** |
| `dentra_staging_private_attachments.tar.gz` | `505K` | `6145e44d887fb41cdcf5c598d56f6fc5ffb8b0fa50f4aed620ca960dcd463b1b` | **`OK`** |
| `backup_manifest.json` | `477B` | `restore_verified: true` | Stored `chmod 600` |

---

## 2. Independent Ephemeral `mysql:8.4` Restore Proof (`--network none`, `--rm`)

Restored `dentra_staging_db.sql.gz` into a fresh ephemeral `mysql:8.4` container (`restore_check` database) with zero network access; container destroyed cleanly upon completion.

| Entity Verified in Restored Copy | Count |
|---|---:|
| `patients` (`tenant_id = 27`) | `201` |
| `patient_visits` (`tenant_id = 27`) | `72` |
| `visit_treatment_ledgers` (`tenant_id = 27`) | `55` |
| `patient_tooth_records` (`tenant_id = 27`) | `16` |
| `invoices` (`tenant_id = 27`) | `100` |
| `payment_transactions` (`tenant_id = 27`) | `58` |
| `patient_packages` (`tenant_id = 27`) | `22` |
| `package_payments` (`tenant_id = 27`) | `37` |
| `legacy_id_crosswalks` (`tenant_id = 27`) | `1,162` |
| `patients` (`tenant_id = 15`, baseline untouched) | `0` |
| `patients` (`tenant_id = 6`, baseline untouched) | `1` |

Private attachment archive verified: `./tenants/27/encounters/84/legacy_6_1000022197.jpg` (plus `8` pre-existing staging files across Tenants `#3` and `#17`). Zero mutations performed on `dentra_staging` or Legacy V1 production.
