# DENTRA V2 — Live VPS Persistent Volume & Data Adoption Map

**Target Host:** `187.124.139.188` (`srv2107308`)  
**Implementation Status:** **`REMEDIATED & ISOLATED-QUALIFIED`** (`docker-compose.state.yml` + `docker-compose.slot.yml` + `scripts/deploy/zero-downtime-release.sh`)

---

## 1. Volume Inventory & Orphan Warning (`VERIFIED` Read-Only on VPS)

Live inspection on `srv2107308` identified **two** distinct sets of volumes:
- **Active Production/Staging Data (`dentra-staging-cr3whh_*`):** Mounted by all 8 live `dentra_staging_*` containers.
- **Orphaned Empty/Stale Volumes (`dentra_staging_*`):** Unmounted historical leftovers (`4.0K` empty DB/Redis/build, `860K` stale storage). **Must NOT be adopted.**

---

## 2. Exact Remediated Volume Adoption Contract

| Existing Live Volume | Live Mount & Size (`VERIFIED`) | Remediated Blue/Green Contract | Remediation & Guard Status |
|---|---|---|---|
| `dentra-staging-cr3whh_dentra_staging_mysql_data` | `dentra_staging_mysql:/var/lib/mysql` (`rw=true`, **`255M`**, 84 tables / `12.73 MB` logical) | `docker-compose.state.yml` `volumes.mysql_data` (`external: true`, `name: ${DENTRA_MYSQL_VOLUME:-dentra-staging-cr3whh_dentra_staging_mysql_data}`) | **`REMEDIATED & QUALIFIED`:** Wrong/missing volume fails closed (`PASS Test 2/3`); `check_no_concurrent_db_mount()` blocks start while legacy `mysql` runs; legacy MySQL restart verified intact (`PASS Test 20`). |
| `dentra-staging-cr3whh_dentra_staging_redis_data` | `dentra_staging_redis:/data` (`rw=true`, **`58M`**, `aof_enabled=1`, `noeviction`) | `docker-compose.state.yml` `volumes.redis_data` (`external: true`, `name: ${DENTRA_REDIS_VOLUME:-dentra-staging-cr3whh_dentra_staging_redis_data}`) | **`REMEDIATED & QUALIFIED`:** Sessions & Redis streams preserved seamlessly across Blue->Green promotion & rollback. |
| `dentra-staging-cr3whh_app_storage` | `/var/www/html/storage` (`46M`, `www-data:www-data`, `drwxrwxr-x`) | External volume `DENTRA_STORAGE_VOLUME` (`dentra-staging-cr3whh_app_storage`) shared between `state` contract & `blue`/`green` slots (`web` `ro`, `app`/`worker`/`notification_worker`/`scheduler` `rw`) | **`REMEDIATED & QUALIFIED`:** Destructive `storage_init` replaced by non-destructive `shared_assets_init`; workers/scheduler pinned to `user: "33:33"` + `laravel.log` `0664` (`www-data`) prevents root log-ownership locks. |
| `dentra-staging-cr3whh_app_public` | `dentra_staging_app` (`rw`) & `web` (`ro`) `/var/www/html/public` (`6.5M`) | Replaced by slot-private `slot_public` (`blue` and `green` each own isolated volumes) | **`QUALIFIED`:** Eliminates cross-slot `index.php` / symlink races. |
| `dentra-staging-cr3whh_app_public_build` | `/var/www/html/public/build` (`4.2M`, `102` assets, `.built_rev=014def8e6a67`) | Slot-private `slot_public_build` + shared additive `shared_vite_assets` (`DENTRA_SHARED_ASSETS_VOLUME`) | **`REMEDIATED & QUALIFIED`:** Pre-cutover legacy chunks (`zdt-legacy-014def.js`), Blue chunks (`zdt-blue-only.js`), and Green chunks (`zdt-green-only.js`) all returned `HTTP 200` on promoted Green (`@retained_assets`). |

---

## 3. Compatibility Assessments (`VERIFIED` on VPS + Isolated)

- **Database & Redis Parity (`VERIFIED`):** Live VPS MySQL `8.4.13` (`log_bin_trust_function_creators=ON`, `256M` buffer pool, `0` pending migrations) and Redis `7-alpine` (`appendonly yes`, `maxmemory 256mb`, `noeviction`) match `docker-compose.state.yml` exactly.
- **Compose Resolution Parity (`VERIFIED`):** `docker compose config` validated `DENTRA_MYSQL_VOLUME`, `DENTRA_REDIS_VOLUME`, and `DENTRA_STORAGE_VOLUME` identically across `state`, `blue`, and `green`.
