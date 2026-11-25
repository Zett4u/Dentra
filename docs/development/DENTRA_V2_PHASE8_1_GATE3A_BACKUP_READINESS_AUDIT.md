# DENTRA V2 — Phase 8.1 Gate 3A: Read-Only Staging Server & Backup Readiness Audit

**Server:** `srv2107308` (`187.124.139.188`)  
**Dokploy Compose Project:** `dentra-staging-cr3whh` (`/etc/dokploy/compose/dentra-staging-cr3whh`)  
**Domain:** `https://clinicstaging.xoftwarex.com`  
**Mode:** Read-Only Audit (Zero mutations performed)

---

## Gate Summary

| Item | Classification | Summary |
|---|---|---|
| **1. Server Access** | **PASS** | SSH via `SSH_AUTH_SOCK=~/.ssh/agent.sock` (`root@srv2107308`); Ubuntu `24.04.5 LTS`, Docker `29.9.1`, Compose `v5.6.0` |
| **2. Container Health** | **PASS** | All `6` `dentra_staging_*` containers running; `app`, `web`, `mysql`, `redis` healthy |
| **3. Persistent Volumes** | **PASS** | Active MySQL & Storage mounts verified via `docker inspect` |
| **4. Restic Snapshots** | **FAIL / NOT CONFIGURED** | `/usr/bin/restic` installed, but zero Restic repos, cron jobs, or systemd timers configured |
| **5. Dokploy / Pre-Deploy Backups** | **NOT VERIFIED (Stale)** | Latest manual backups in `/root/backups/` are from `2026-11-15` (11 days old); fresh backup required |
| **6. MySQL Backup Readiness** | **PASS (Ready)** | `dentra_staging_mysql` (`mysql:8.4`, `245M` volume) healthy and ready for `mysqldump --single-transaction --routines --triggers --events` |
| **7. App-Storage Backup Readiness** | **PASS (Ready)** | Actual mounted volume is **`dentra-staging-cr3whh_app_storage`** (NOT `dentra_staging_app_storage`) |
| **8. Disk Capacity** | **PASS** | `363G` available of `387G` (`7%` used on `/dev/sda1`) |
| **9. Deployment Branch & Revision** | **PASS** | `staging` at `91e4961e410dc4adb951094e8484337cd9cb7f68` |

---

## Detailed Findings

### 1–2. Server & Container Health Inventory
- **Server Time (UTC):** `Wed Nov 25 23:08:20 UTC 2026`
- **Containers:**
  - `dentra_staging_app` — `Up 17 hours (healthy)` (`dentra-staging-cr3whh-app`)
  - `dentra_staging_web` — `Up 36 hours (healthy)` (`nginx:alpine`)
  - `dentra_staging_worker` — `Up 30 minutes` (`dentra-staging-cr3whh-worker`)
  - `dentra_staging_scheduler` — `Up 17 hours` (`dentra-staging-cr3whh-scheduler`)
  - `dentra_staging_mysql` — `Up 2 weeks (healthy)` (`mysql:8.4`)
  - `dentra_staging_redis` — `Up 2 weeks (healthy)` (`redis:7-alpine`)

### 3. Persistent Volume Inventory (Observed Mounts)
- `dentra_staging_mysql` -> `/var/lib/mysql` = **`dentra-staging-cr3whh_dentra_staging_mysql_data`** (`245M`)
- `dentra_staging_app` -> `/var/www/html/storage` = **`dentra-staging-cr3whh_app_storage`** (distinct from unmounted `dentra_staging_app_storage` `860K`!)
- `dentra_staging_app` -> `/var/www/html/public` = `dentra-staging-cr3whh_app_public`
- `dentra_staging_app` -> `/var/www/html/public/build` = `dentra-staging-cr3whh_app_public_build`
- `dentra_staging_redis` -> `dentra-staging-cr3whh_dentra_staging_redis_data` (`28M`)

### 4–7. Restic & Backup Findings
- **Restic:** `/usr/bin/restic` binary exists, but no `/etc/restic`, `/root/.config/restic`, cron entries, or systemd units exist — explaining the login warning `No verified Restic backup snapshots found.`
- **Existing Manual Backups (`/root/backups/`):** Most recent staging DB backup is `dentra_staging_pre_ws1_019_20261115_034718.sql.gz` (`84K`, Nov 15). No current backup covers Nov 15–26.
- **Ready Pre-Deploy Backup Target:**
  1. Atomic `mysqldump` from `dentra_staging_mysql` (`--single-transaction --routines --triggers --events --set-gtid-purged=OFF`) -> `/root/backups/dentra_staging_pre_p72_<timestamp>.sql.gz`
  2. Read-only Alpine tar archive of **`dentra-staging-cr3whh_app_storage`** -> `/root/backups/dentra_staging_app_storage_pre_p72_<timestamp>.tar.gz`
  3. Generate & verify `.sha256` checksums and non-empty archive readability (`gzip -t` / `tar -tzf`).

### 9. Deployment Branch & Revision
- Directory: `/etc/dokploy/compose/dentra-staging-cr3whh/code`
- Branch: **`staging`**
- `HEAD`: **`91e4961e410dc4adb951094e8484337cd9cb7f68`** (`91e4961 docs: finalize module 1-2 closure evidence`)

### 10. Risks & Recommended Next Steps
- **Important Catch:** Always back up **`dentra-staging-cr3whh_app_storage`** (actual mounted volume), not `dentra_staging_app_storage`.
- **Next Step (Awaiting Operator Approval):** Authorize **Gate 3B** to create and checksum-verify the fresh MySQL + `dentra-staging-cr3whh_app_storage` pre-deploy backup in `/root/backups/`, followed by Gate 4–7 staging promotion.
