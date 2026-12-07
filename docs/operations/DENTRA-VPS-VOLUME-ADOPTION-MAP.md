# DENTRA V2 — Live VPS Persistent Volume & Data Adoption Map

**Target Host:** `187.124.139.188` (`srv2107308`)  
**Inspection Date:** `2026-12-07T01:39Z UTC` (`VERIFIED` via `docker inspect` & `du -sh` on host `/var/lib/docker/volumes/`)

---

## 1. Volume Inventory & Orphan Warning (`VERIFIED`)

Live inspection revealed **two** distinct sets of DENTRA volumes on `srv2107308`:
- **Active Production/Staging Data (`dentra-staging-cr3whh_*`):** Mounted by all 8 live `dentra_staging_*` containers.
- **Orphaned Empty/Stale Volumes (`dentra_staging_*`):** Unmounted historical leftovers (`4.0K` empty DB/Redis/build, `860K` stale storage). **Must NOT be accidentally adopted.**

---

## 2. Exact Volume Adoption Table

| Existing Volume | Current Mount & Size (`VERIFIED`) | Proposed New Mount (Blue/Green) | Exact Adoption Method | Risk & Mitigation |
|---|---|---|---|---|
| `dentra-staging-cr3whh_dentra_staging_mysql_data` | `dentra_staging_mysql:/var/lib/mysql` (`rw=true`, **`255M`**, 84 tables / `12.73 MB` logical) | `state-mysql:/var/lib/mysql` (`rw=true`) | Update `docker-compose.state.yml` `volumes.mysql_data` to `external: true` with `name: ${DENTRA_MYSQL_VOLUME:-dentra-staging-cr3whh_dentra_staging_mysql_data}`. Take verified `mysqldump` first, cleanly stop `dentra_staging_mysql`, then start `state-mysql`. | **HIGH if unfixed:** Current `state.yml` creates empty `dentra_staging_mysql_data`! Never run two `mysqld` containers against one volume concurrently (~30s switch pause required). |
| `dentra-staging-cr3whh_dentra_staging_redis_data` | `dentra_staging_redis:/data` (`rw=true`, **`58M`**, `aof_enabled=1`, `noeviction`) | `state-redis:/data` (`rw=true`) | Update `docker-compose.state.yml` `volumes.redis_data` to `external: true` with `name: ${DENTRA_REDIS_VOLUME:-dentra-staging-cr3whh_dentra_staging_redis_data}`. Flush/stop `dentra_staging_redis` cleanly (`BGSAVE`/clean `SIGTERM`) before starting `state-redis`. | **MEDIUM:** AOF persistence preserves Redis sessions/queues across clean restart; mismatching volume creates blank Redis and logs out active users. |
| `dentra-staging-cr3whh_app_storage` | `app/web/worker/notification_worker/scheduler -> /var/www/html/storage` (`46M`, `www-data:www-data`, `drwxrwxr-x`) | Both Blue & Green `app/worker/notification_worker/scheduler -> /var/www/html/storage` (`rw`), `web -> /var/www/html/storage` (`ro`) | Update `docker-compose.state.yml` & `docker-compose.slot.yml` `app_storage` to `external: true` with `name: ${DENTRA_STORAGE_VOLUME:-dentra-staging-cr3whh_app_storage}`. | **LOW–MEDIUM:** Both slots share `storage/app` clinical uploads, logs, and symlinks (`www-data:www-data`). `storage_init` (`chown 33:33`) already matches uid `33` (`www-data`, `VERIFIED`). |
| `dentra-staging-cr3whh_app_public` | `dentra_staging_app` (`rw`) & `web` (`ro`) `/var/www/html/public` (`6.5M`) | Retired (replaced by slot-private `slot_public`) | **Do not share across Blue/Green.** Each slot populates its own private `slot_public` from `/var/www/public-image-dist`. Copy any non-code public uploads if present (clinical attachments belong in `app_storage`, not `public`, `VERIFIED` symlinks point to `storage`). | **LOW:** Slot-private `slot_public` prevents `index.php` or `manifest.json` races during deploy. |
| `dentra-staging-cr3whh_app_public_build` | `dentra_staging_app` (`rw`) & `web` (`ro`) `/var/www/html/public/build` (`4.2M`, `102` assets, `.built_rev=014def8e6a67`) | Replaced by slot-private `slot_public_build` + shared additive `shared_vite_assets` | **Seed before legacy teardown:** Copy `dentra-staging-cr3whh_app_public_build/assets/*` into the new `shared_vite_assets` volume (with current epoch in `.retention.tsv`) before stopping `dentra_staging_web`, ensuring active browser tabs on `014def8e6a67` experience zero chunk 404s when Blue starts. | **MEDIUM:** Skipping seed causes cached pre-cutover browsers fetching lazy chunks on Blue/Green to hit `404`. |

---

## 3. Compatibility Assessments (`VERIFIED` / `INFERRED`)

- **Database Compatibility (`VERIFIED`):** `dentra_staging` runs MySQL `8.4.13` with `log_bin_trust_function_creators=ON`, `84` tables, `0` pending migrations, matching `docker-compose.state.yml` (`mysql:8.4`, `--log-bin-trust-function-creators=1`).
- **Redis Persistence (`VERIFIED`):** `dentra_staging_redis` uses `appendonly yes`, `maxmemory 256mb`, `maxmemory-policy noeviction` (`1.79M` used), matching `docker-compose.state.yml`. Sessions (`SESSION_DRIVER=redis`, `SESSION_DOMAIN=null`), cache (`APP_NAME="DENTRA V2 Staging"` -> stable prefix), and queues (`worker` + `notification_worker`) remain compatible across `blue` and `green`.
- **File Storage & Permissions (`VERIFIED`):** `/var/www/html/storage` on live VPS is owned by `www-data:www-data` (`drwxrwxr-x`), matching `php:8.3-fpm` uid `33:33` and `entrypoint.sh` `chown -R www-data:www-data`.
