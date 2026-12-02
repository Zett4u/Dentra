# Backup and Restore Verification Report

**Backup Directory (Restricted Host Path):** `/root/phase8_backups/dominguez_prep_20261202T215103Z`  
**Access Control:** Directory `chmod 700 root:root`, archive files `chmod 600 root:root`. Never stored in Git or public paths.  
**Live Overwrite Policy:** Zero writes to live source (`dominguez-dental-db`) or live staging (`dentra_staging_mysql`).

## 1. Backup Inventory & Checksums

| Target | Archive Filename | Size | SHA-256 Checksum |
|---|---|---:|---|
| Source DB (`dominguez-dental-db`) | `source_dominguez_db.sql.gz` | `188K` | `57df50309d93f107ee19601f86f4957584e3ffb6dc25fcb586aa35ce3ff566c4` |
| Source Attachments (`dominguez_visit_attachments`) | `source_dominguez_attachments.tar.gz` | `5.2M` | `b2f72fa08c88ea90855f3957b32cad6b3eefec38033a3a5f41b3bf1e97032296` |
| Staging DB (`dentra_staging_mysql`) | `dest_dentra_staging_db.sql.gz` | `180K` | `85599b8c1d68a0268ef555a52e41624fd326b50c13e1404e9bf9c3f4d300552e` |
| Staging Storage (`dentra-staging-cr3whh_app_storage`) | `dest_dentra_staging_storage.tar.gz` | `2.5M` | `76fad2451e86debd0007d227dfeb6b534b932d055052fbfa5227a7edf074998d` |

`sha256sum -c SHA256SUMS`: All 4 archives passed `OK`.

## 2. Isolated Restore Verification Results
- **Ephemeral Source DB Restore (`docker run --rm mariadb:11.8`):**
  - Restored `source_dominguez_db.sql.gz` cleanly: `src_users=207`, `src_appts=231`, `src_visits=65`, `src_invoices=100`, `src_attachments=3`, `src_notifications=976`. Ephemeral container destroyed cleanly (`--rm`).
- **Ephemeral Destination DB Restore (`docker run --rm mysql:8.4`):**
  - Restored `dest_dentra_staging_db.sql.gz` cleanly: `dst_tenants=23`, `dst_t15_name=Dominguez status=active`, `dst_t15_patients=0`, `dst_crosswalks=0`. Ephemeral container destroyed cleanly (`--rm`).
- **Isolated Archive Unpack (`/tmp/phase8_att_restore_verify`, immediately removed after check):**
  - `source_dominguez_attachments.tar.gz`: unpacked `14` files; verified `40/other_6aab6c8ddd781_40.jpg` matches live disk size (`159,305` bytes) and SHA-256 (`8ac06d7ad104e03ce2983f32056ac06676ccd9a59f58dd099b1431c0af0bac61`).
  - `dest_dentra_staging_storage.tar.gz`: unpacked `2` pre-existing tenant storage directories cleanly.

**Result:** **PASS**
