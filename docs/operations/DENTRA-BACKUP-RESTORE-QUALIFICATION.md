# DENTRA V2 — Isolated Backup & Recovery Qualification Report

**Qualification Date:** `2026-12-07T04:16Z–04:19Z UTC` (`Command exited with code 0`)  
**Isolation Guarantee:** `0` connections or mounts touched any live VPS container or volume. All dumps, archives, and restores operated exclusively on disposable `dentra_rev_*` volumes.

---

## 1. Exact Backup & Restore Commands (Pre-Cutover Standard)

### Pre-Cutover Host Backup Creation (`[MUTATING - HOST BACKUP]`)
```bash
TS="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p /root/backups

docker exec -i dentra_staging_mysql sh -c \
  'mysqldump -u root -p"$MYSQL_ROOT_PASSWORD" --single-transaction --routines --triggers --events dentra_staging' \
  | gzip > "/root/backups/dentra_staging_pre_bg_${TS}.sql.gz"
sha256sum "/root/backups/dentra_staging_pre_bg_${TS}.sql.gz" > "/root/backups/dentra_staging_pre_bg_${TS}.sql.gz.sha256"

tar -C /var/lib/docker/volumes/dentra-staging-cr3whh_app_storage/_data \
  -czf "/root/backups/dentra_staging_app_storage_pre_bg_${TS}.tar.gz" .
sha256sum "/root/backups/dentra_staging_app_storage_pre_bg_${TS}.tar.gz" > "/root/backups/dentra_staging_app_storage_pre_bg_${TS}.tar.gz.sha256"
```

### Mandatory Verification Before Window Opens (`[READ-ONLY]`)
```bash
sha256sum -c "/root/backups/dentra_staging_pre_bg_${TS}.sql.gz.sha256"
gzip -t "/root/backups/dentra_staging_pre_bg_${TS}.sql.gz"
sha256sum -c "/root/backups/dentra_staging_app_storage_pre_bg_${TS}.tar.gz.sha256"
tar -tzf "/root/backups/dentra_staging_app_storage_pre_bg_${TS}.tar.gz" >/dev/null
```

---

## 2. Isolated Recovery Qualification Results (`dentra_rev_*`)

Source containers (`mysql:8.4`, `redis:7-alpine`, `dentra-rev-qual:ae50362d-bg-cd2c4484`) were seeded with all migrations, `3` tenants, `12` users, `4` patients, `5` appointments, `34` notifications, synthetic file `/var/www/html/storage/app/public/rev-probe.txt`, Redis key `dentra_rev_session_sentinel=alive-ok` (`BGSAVE`), plus synthetic MySQL routine (`_rev_ping_proc`), trigger (`_rev_tenant_trg`), and event (`_rev_noop_evt`) alongside DENTRA's built-in `enforce_immutable_central_auth_origin` trigger. Backups were then restored into **brand-new empty target volumes** (`dentra_rev_mysql_vol`, `dentra_rev_redis_vol`, `dentra_rev_storage_vol`).

| Verification Check | Observed Result | Outcome |
|---|---|---|
| Backup SHA-256 & archive tests | `rev_db.sql.gz: OK`, `rev_storage.tar.gz: OK`, `rev_redis.tar.gz: OK`, `gzip -t` + `tar -tzf` clean | **PASS** |
| Database tables restored | `tables=85` (exact `84` DENTRA tables + `1` test table `_rev_audit_log`) | **PASS** |
| Critical record parity | `tenants=3`, `users=12`, `patients=4`, `appointments=5` | **PASS** |
| Routines, triggers & events | `routines=1`, `triggers=2` (DENTRA built-in + synthetic), `events=1`; `CALL _rev_ping_proc(@c)` -> `3` | **PASS** |
| Laravel migration status post-restore | `php artisan migrate:status --pending` -> `No pending migrations` inside booted Blue slot | **PASS** |
| Redis persistence & key recovery | `dentra_rev_session_sentinel` returned `alive-ok` from `dentra_staging_state` Redis | **PASS** |
| Storage ownership, permissions & symlink | `rev-probe.txt` `33:33:644` (`www-data:www-data`), required `app/clinical_attachments`, `logs`, `framework/sessions` dirs present, `public/storage -> /var/www/html/storage/app/public` | **PASS** |

---

## 3. Live VPS Backup State Observed (`187.124.139.188` Read-Only)

- **Observed Latest Live DB Dump:** `/root/backups/dentra_staging_pre_notif_20261206_183455Z.sql.gz` (`376K`) + `.sha256` passed `sha256sum -c` & `gzip -t` (`OK`). However, it dates from **`2026-12-06T18:34:55Z`** (~9.5h prior to preflight) and the latest `/root/backups/dentra_staging_app_storage_pre_p72_20261125_231610Z.tar.gz.age` dates from **Nov 25** (11+ days old).
- **Mandatory Cutover Gate:** Operators MUST execute Section 1 fresh DB dump + `app_storage` archive immediately prior to stopping `dentra_staging_*` during the maintenance window.
