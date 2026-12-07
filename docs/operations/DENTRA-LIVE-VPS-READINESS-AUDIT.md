# DENTRA V2 — Live VPS Zero-Downtime Migration Readiness Audit

**Initial Audit Date:** `2026-12-07T01:38Z–01:42Z UTC` (`07f467b`)  
**Remediation & Re-Qualification Date:** `2026-12-07T02:58Z–03:03Z UTC` (`infra/zero-downtime-blue-green`)  
**Target Host:** Hostinger VPS `srv2107308` (`187.124.139.188`, SSH alias `hostinger-dokploy`)  
**Execution Mode:** Strictly read-only inspection on live VPS (`0` container changes, `0` volume/network edits, `0` DB mutations, `0` pushes/deploys, zero secrets exposed); `20/20` remediation qualification executed in isolated Docker + Traefik `v3.6.25` environment (`dentra_rem_*`).  
**Final Readiness Classification:** **`A — Remediated & Qualified in Isolation; Ready for Human-Approved One-Time Maintenance Cutover`** *(live VPS itself remains untouched awaiting human authorization)*

---

## 1. Audit Blockers & Remediation Verification Status

All 4 blockers identified at `07f467b` plus 2 additional production-critical issues uncovered during remediation qualification have been fixed on `infra/zero-downtime-blue-green` and verified in isolation:

1. **External Volume Naming Mismatch -> `REMEDIATED & ISOLATED-QUALIFIED`:**
   - `docker-compose.state.yml` and `docker-compose.slot.yml` now declare `mysql_data`, `redis_data`, and `app_storage` as `external: true` defaulting to `dentra-staging-cr3whh_dentra_staging_mysql_data`, `dentra-staging-cr3whh_dentra_staging_redis_data`, and `dentra-staging-cr3whh_app_storage` (overridable via `DENTRA_MYSQL_VOLUME`, `DENTRA_REDIS_VOLUME`, `DENTRA_STORAGE_VOLUME`). Missing/incorrect external volumes fail closed; `storage_init` was replaced with non-destructive `shared_assets_init` (`--profile init`) touching only `/var/www/shared-assets`.
2. **Traefik HTTP Redirect, TLS & Router Overlap -> `REMEDIATED & ISOLATED-QUALIFIED`:**
   - `docker-compose.edge.yml` exposes stable alias `dentra_staging_edge` on both `backend_net` and `dokploy-network`, sets `DENTRA_EDGE_TRAEFIK_ENABLE=false` by default behind authoritative `/etc/dokploy/traefik/dynamic/dentra-staging-cr3whh.yml` (so HTTP->HTTPS redirect + Let's Encrypt TLS remain intact with zero router collision), renames fallback Docker routers to `dentra-edge-http` / `dentra-edge-https`, and adds `docker/traefik/dentra-staging-edge.yml.example`. Verified with real `traefik:v3.6.25` in isolation (`301` HTTP->HTTPS + `200` TLS SNI `CN=clinicstaging.xoftwarex.com`).
3. **Env File Split (`code/.env` vs parent `.env`) -> `REMEDIATED & ISOLATED-QUALIFIED`:**
   - Read-only redacted SHA-8 comparison on live VPS proved `21/23` inspected keys match between `/etc/dokploy/compose/dentra-staging-cr3whh/code/.env` and parent `.env` (`APP_KEY` `sha8=c5d7daa7`, `SSE_GATEWAY_SECRET` `MISSING` on both — runtime SSE secret `sha8=d224a705` derived via HMAC-SHA256 from `APP_KEY` on both `app` and `sse`, `REDIS_PASSWORD` `sha8=5d76619e`, `DB_PASSWORD` `sha8=d9c8c3a8`, `EMAIL_ENC_KEY_V1` `sha8=ee143b40`, `PATIENT_EMAIL_ENC_KEY_V1` `sha8=dd16dc47`), while parent `.env` drifted on **2 keys**: `MAIL_DELIVERY_MODE` (`operational` in `code/.env` vs `allowlist` in parent `.env`) and `MAIL_EHLO_DOMAIN` (`xoftwarex.com` in `code/.env` vs `MISSING` in parent `.env`). `DENTRA_ENV_FILE` (`required: true`) now targets `code/.env` authoritatively without `x-app-env` silent overrides, enforced via `zero-downtime-release.sh verify-env` & `verify_slot_readiness()` redacted parity check.
4. **One-Time Cutover Downtime Reality & Dual-Mount Guard -> `VERIFIED & GUARDED`:**
   - Separating MySQL and Redis out of legacy `dentra-staging-cr3whh` requires a brief planned one-time maintenance window (~30–90s) because two MySQL/Redis daemons cannot mount one data volume concurrently. `zero-downtime-release.sh init-state` enforces `check_no_concurrent_db_mount()` fail-closed before booting `state`. *(All subsequent deploys are 100% zero downtime: `334/334` continuous HTTPS probe cycles = `1,002` checks, `0` errors across Traefik v3.)*
5. **Additional Fixes Uncovered & Remediated During Qualification:**
   - **Edge Cold-Boot / Reboot DNS Ordering (`edge.conf`, `edge-entrypoint.sh`, `zero-downtime-release.sh`):** Switched from static `upstream` (which failed Nginx startup when `web-blue` did not yet exist during `init-state`) to `map $server_port $dentra_active_upstream` + `resolver 127.0.0.11 valid=5s ipv6=off`.
   - **`laravel.log` Root-Ownership 500 Race (`docker-compose.slot.yml`, `entrypoint.sh`):** Pinned `worker`, `notification_worker`, and `scheduler` to `user: "33:33"` (`www-data`) and pre-created `storage/logs/laravel.log` as `33:33` (`0664`) on `app` startup.

---

## 2. Read-Only Live VPS Inventory (`187.124.139.188`)

*(Strictly observed read-only; live host remains untouched.)*

### Host Capacity & Engine (`VERIFIED`)
- **Docker Engine:** `Docker version 29.9.1, build dfc520d` | **Docker Compose:** `Docker Compose version v5.6.0`
- **Disk (`/dev/sda1`):** `387G` total, `24G` used, **`363G` available (`7%` used)**
- **RAM / CPU:** `31Gi` RAM (`23Gi` available), `8` vCPU cores
- **Co-Hosted Stacks:** `dokploy` (`v0.30.10`), `dokploy-traefik` (`v3.6.25`), `dokploy-postgres` (`postgres:16`), `xoftware-staging-xzffls`, `leadflow-stack-vvahjv`, `flexzone-legacy-*`

### Existing `dentra-staging-cr3whh` Containers & Data (`VERIFIED`)
- Checked-out code in `/etc/dokploy/compose/dentra-staging-cr3whh/code`: branch `staging` @ `ae50362d0bafc4beed929b177a60bd333af3c55a`.
- Running containers (`8`): `dentra_staging_web`, `dentra_staging_app`, `dentra_staging_sse`, `dentra_staging_worker`, `dentra_staging_notification_worker`, `dentra_staging_scheduler`, `dentra_staging_mysql` (`8.4.13`, `84` tables, `12.73 MB` / `255M` volume, `No pending migrations`, `failed_jobs=0`), `dentra_staging_redis` (`7-alpine`, `58M` volume, `aof_enabled=1`, `noeviction`).
- Live storage & build: `/var/www/html/storage` = `46M` (`www-data:www-data`, `drwxrwxr-x`), `/var/www/html/public/build` = `4.2M` (`102` assets, `.built_rev = 014def8e6a67`).
- Live public health (`GET https://clinicstaging.xoftwarex.com/health`): **`HTTP 200`** (`status: ok`, verified untouched post-remediation).

---

## 3. Deliverables Index

1. [DENTRA-BLUE-GREEN-REMEDIATION-QUALIFICATION-REPORT.md](file:///tmp/dentra-blue-green-infra/docs/operations/DENTRA-BLUE-GREEN-REMEDIATION-QUALIFICATION-REPORT.md)
2. [DENTRA-VPS-VOLUME-ADOPTION-MAP.md](file:///tmp/dentra-blue-green-infra/docs/operations/DENTRA-VPS-VOLUME-ADOPTION-MAP.md)
3. [DENTRA-DOKPLOY-TRAEFIK-READINESS.md](file:///tmp/dentra-blue-green-infra/docs/operations/DENTRA-DOKPLOY-TRAEFIK-READINESS.md)
4. [DENTRA-ONE-TIME-BLUE-GREEN-MIGRATION-PLAN.md](file:///tmp/dentra-blue-green-infra/docs/operations/DENTRA-ONE-TIME-BLUE-GREEN-MIGRATION-PLAN.md)
5. [DENTRA-LIVE-MIGRATION-FAILURE-MODE-ANALYSIS.md](file:///tmp/dentra-blue-green-infra/docs/operations/DENTRA-LIVE-MIGRATION-FAILURE-MODE-ANALYSIS.md)
6. [DENTRA-BLUE-GREEN-ARCHITECTURE.md](file:///tmp/dentra-blue-green-infra/docs/operations/DENTRA-BLUE-GREEN-ARCHITECTURE.md)
7. [DENTRA-ZERO-DOWNTIME-DEPLOYMENT-RUNBOOK.md](file:///tmp/dentra-blue-green-infra/docs/operations/DENTRA-ZERO-DOWNTIME-DEPLOYMENT-RUNBOOK.md)
8. [DENTRA-ROLLBACK-RUNBOOK.md](file:///tmp/dentra-blue-green-infra/docs/operations/DENTRA-ROLLBACK-RUNBOOK.md)

**STOP Notice:** Live VPS infrastructure remains 100% untouched. Remediations are qualified in isolated Docker + Traefik v3; proceed to live cutover only after explicit human sign-off for the ~30–90s maintenance window.
