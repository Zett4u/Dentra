# DENTRA V2 — Live VPS Zero-Downtime Migration Readiness Audit

**Audit Date:** `2026-12-07T01:38Z–01:42Z UTC`  
**Target Host:** Hostinger VPS `srv2107308` (`187.124.139.188`, SSH alias `hostinger-dokploy`)  
**Audited Infra Branch:** `infra/zero-downtime-blue-green` @ `e44a9a51651f66bb88be77637467c18fc3d84059` (`/tmp/dentra-blue-green-infra`)  
**Execution Mode:** Strictly read-only inspection (`0` container changes, `0` volume/network edits, `0` DB mutations, `0` pushes/deploys, zero secrets exposed)  
**Final Readiness Classification:** **`B — Ready after specific remediations`**

---

## 1. Phase 1 — `infra/zero-downtime-blue-green` (`e44a9a5`) Audit & Discrepancies

- **Verified Working in Isolation (`e44a9a5`):**
  - `guard-check`, `deploy --dry-run`, `rollback --dry-run` pass cleanly (`VERIFIED`).
  - `docker-compose.slot.yml` eliminates hardcoded `container_name:`, isolates `web`/`app`/`sse` inside `slot_net`, keeps `RUN_MIGRATIONS=false` by default, mounts `shared_vite_assets` + `@retained_assets` Nginx fallback, configures `SIGQUIT`/`SIGTERM` drain, adds `worker` + `scheduler` healthchecks, and passes `531/531` continuous HTTP probes (`0` errors) in isolated `dentra_zdt_qual_*` (`VERIFIED`).
- **Discrepancies Found Against Live VPS Reality:**
  1. **External Volume Naming Mismatch (`CRITICAL`, `VERIFIED`):** `docker-compose.state.yml` and `docker-compose.slot.yml` reference `${DENTRA_STACK_PREFIX}_mysql_data`, `_redis_data`, `_app_storage` as stack-owned local volumes. Live VPS persistent volumes use Dokploy project prefix `dentra-staging-cr3whh_*` (`dentra-staging-cr3whh_dentra_staging_mysql_data`, `_redis_data`, `_app_storage`), while empty stale `dentra_staging_*` volumes (`4.0K`/`860K`) already sit on disk. Launching `docker-compose.state.yml` unmodified would attach **empty DB/Redis volumes**.
  2. **Traefik HTTP Redirect & Router Overlap (`CRITICAL`, `VERIFIED`):** Live VPS routes `clinicstaging.xoftwarex.com` via `/etc/dokploy/traefik/dynamic/dentra-staging-cr3whh.yml` + Dokploy injected domain labels on `dentra_staging_web`. Meanwhile `docker-compose.edge.yml` only declares `websecure` router `dentra-staging-web`, omitting an HTTP `:80 -> redirect-to-https@file` router and colliding in router name with `dentra-staging-cr3whh.yml`.
  3. **Env File Split on VPS (`HIGH`, `VERIFIED` from live runtime + repo docs):** Running containers resolve `MAIL_DELIVERY_MODE=operational`, `session_secure=true`, `APP_URL=https://clinicstaging.xoftwarex.com` from `code/.env`, whereas parent `/etc/dokploy/compose/dentra-staging-cr3whh/.env` (`2671B`) historically drifted (`allowlist`). `DENTRA_ENV_FILE` must target `code/.env` cleanly after parity check.
  4. **One-Time Cutover Downtime Reality (`VERIFIED`):** Transitioning MySQL and Redis out of legacy `dentra-staging-cr3whh` into `docker-compose.state.yml` cannot run two MySQL daemons against one `/var/lib/mysql` volume concurrently; it requires a brief scheduled one-time maintenance window (~30–90s).

---

## 2. Phase 2 — Read-Only Live VPS Inventory (`187.124.139.188`)

### Host Capacity & Engine (`VERIFIED`)
- **Docker Engine:** `Docker version 29.9.1, build dfc520d`
- **Docker Compose:** `Docker Compose version v5.6.0`
- **Disk (`/dev/sda1`):** `387G` total, `24G` used, **`363G` available (`7%` used)**
- **RAM / Swap / CPU / Uptime:** `31Gi` RAM (`7.4Gi` used, `8.1Gi` free, `16Gi` buff/cache, **`23Gi` available**), `0B` swap, `8` vCPU cores, uptime `38 days 15:02`, load `0.58`
- **Other Co-Hosted Stacks on Same VPS (`VERIFIED`):** `dokploy` (`v0.30.10`), `dokploy-traefik` (`v3.6.25`), `dokploy-postgres` (`postgres:16`), `xoftware-staging-xzffls` (`xwx_staging_*`), `leadflow-stack-vvahjv`, `flexzone-legacy-*`

### Existing `dentra-staging-cr3whh` Containers & Health (`VERIFIED`)
- Checked-out code in `/etc/dokploy/compose/dentra-staging-cr3whh/code`: branch `staging` @ `ae50362d0bafc4beed929b177a60bd333af3c55a`.

| Container | Image | Status / Health | Restarts | Exact Mounts / Networks |
|---|---|---|---|---|
| `dentra_staging_web` | `nginx:alpine` | `Up 24 hours (healthy)` | `0` | `app_public` (ro), `app_storage` (ro), `app_public_build` (ro), `default.conf` (ro); nets: `..._default`, `..._backend_net`, `dokploy-network` |
| `dentra_staging_app` | `dentra-staging-cr3whh-app` | `Up 7 hours (healthy)` | `0` | `app_public` (rw), `app_storage` (rw), `app_public_build` (rw), `php.ini`, `zz-fpm.conf`; net: `..._backend_net` |
| `dentra_staging_sse` | `dentra-staging-cr3whh-sse` | `Up 7 hours (healthy)` | `0` | `docker/sse/server.mjs` (ro); net: `..._backend_net` |
| `dentra_staging_worker` | `dentra-staging-cr3whh-worker` | `Up 38 minutes` (`Health=none`) | `6` *(periodic `--max-time=3600` cycle, `INFERRED`)* | `app_storage` (rw), `php.ini`, `zz-fpm.conf`; net: `..._backend_net` |
| `dentra_staging_notification_worker` | `dentra-staging-cr3whh-notification_worker` | `Up 38 minutes (healthy)` | `6` *(periodic `--max-time=3600` cycle, `INFERRED`)* | `app_storage` (rw), `php.ini`, `zz-fpm.conf`; net: `..._backend_net` |
| `dentra_staging_scheduler` | `dentra-staging-cr3whh-scheduler` | `Up 7 hours` (`Health=none`) | `0` | `app_storage` (rw), `php.ini`, `zz-fpm.conf`; net: `..._backend_net` |
| `dentra_staging_mysql` | `mysql:8.4` | `Up 3 weeks (healthy)` | `0` | `dentra-staging-cr3whh_dentra_staging_mysql_data -> /var/lib/mysql`; net: `..._backend_net` (`172.16.13.3/24`) |
| `dentra_staging_redis` | `redis:7-alpine` | `Up 4 weeks (healthy)` | `0` | `dentra-staging-cr3whh_dentra_staging_redis_data -> /data`; net: `..._backend_net` (`172.16.13.2/24`) |

### Database, Redis, Storage & Public Endpoints (`VERIFIED`)
- **MySQL (`8.4.13`):** DB `dentra_staging`, `84` tables, `12.73 MB` data+index (`255M` volume), `log_bin=ON`, `log_bin_trust_function_creators=ON`, `innodb_buffer_pool_size=268435456` (`256M`), `php artisan migrate:status --pending` -> **`No pending migrations`**, `failed_jobs=0`, `jobs=0`.
- **Redis (`7-alpine`):** `used_memory_human=1.79M`, `maxmemory_human=256.00M`, `maxmemory_policy=noeviction`, `aof_enabled=1`, `rdb_last_bgsave_status=ok`.
- **Storage & Public Build:** `/var/www/html/storage` = `46M` (`www-data:www-data`, `drwxrwxr-x`), `/var/www/html/public/build` = `4.2M` (`102` asset files, `.built_rev = 014def8e6a67`).
- **Public TLS & Health (`2026-12-07T01:38:21Z`):**
  - TLS Cert: `CN=clinicstaging.xoftwarex.com`, Issuer `Let's Encrypt CN=YR2`, valid `Nov 3 2026 – Feb 1 2027` (`ACME HTTP challenge` via `traefik.yml`).
  - `GET https://clinicstaging.xoftwarex.com/up` -> `HTTP/2 200`
  - `GET https://clinicstaging.xoftwarex.com/health` -> `HTTP/2 200` (`status: ok`, `database: ok`, `migrations: ok`, `cache_queue: ok`, `mail_delivery: ready`, `webhook_verification_configured: true`)

---

## 3. Summary & Deliverables Index

Detailed domain analyses live in the accompanying Phase 7 documents:
1. [DENTRA-VPS-VOLUME-ADOPTION-MAP.md](file:///tmp/dentra-blue-green-infra/docs/operations/DENTRA-VPS-VOLUME-ADOPTION-MAP.md)
2. [DENTRA-DOKPLOY-TRAEFIK-READINESS.md](file:///tmp/dentra-blue-green-infra/docs/operations/DENTRA-DOKPLOY-TRAEFIK-READINESS.md)
3. [DENTRA-ONE-TIME-BLUE-GREEN-MIGRATION-PLAN.md](file:///tmp/dentra-blue-green-infra/docs/operations/DENTRA-ONE-TIME-BLUE-GREEN-MIGRATION-PLAN.md)
4. [DENTRA-LIVE-MIGRATION-FAILURE-MODE-ANALYSIS.md](file:///tmp/dentra-blue-green-infra/docs/operations/DENTRA-LIVE-MIGRATION-FAILURE-MODE-ANALYSIS.md)

**STOP Notice:** Live infrastructure remains 100% untouched. Remediate the 4 items in Section 1 on `infra/zero-downtime-blue-green` and obtain explicit human maintenance authorization before executing the one-time VPS cutover.
