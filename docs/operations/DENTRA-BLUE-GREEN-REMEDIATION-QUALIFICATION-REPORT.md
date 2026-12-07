# DENTRA V2 — Blue/Green Live-Infrastructure Remediation & Qualification Report

**Branch Evaluated:** `infra/zero-downtime-blue-green` (from `origin/staging` `ae50362d`, audit baseline `07f467b`)  
**Remediation Qualification Executed:** `2026-12-07T02:58Z–03:03Z UTC` (`Command exited with code 0`)  
**Scope Split:**  
- **Live VPS (`187.124.139.188`):** Strictly read-only inspection (`0` containers/volumes/networks/Traefik/DB files modified; `https://clinicstaging.xoftwarex.com/health` verified `HTTP 200`).  
- **Isolated Qualification (`dentra_rem_*` + `traefik:v3.6.25`):** Full 20-case live-VPS topology reproduction including simulated legacy MySQL/Redis/Web containers, Traefik v3 dynamic file provider + HTTP->HTTPS redirect + TLS SNI `clinicstaging.xoftwarex.com`, Blue -> Green promotion under `150ms` continuous HTTPS probes, Playwright browser auth/session continuity, retained legacy `014def` & Blue/Green Vite chunks, SSE delivery, queue execution, `flock` lock guard, failed Edge reload preservation, atomic rollback, and legacy topology restart rollback.  
**Final Readiness Classification:** **`A — Remediated & Qualified in Isolation; Ready for Human-Approved One-Time Maintenance Cutover on Staging VPS`**

---

## 1. Remediations Implemented (On `infra/zero-downtime-blue-green`)

1. **External Volume Adoption (`docker-compose.state.yml`, `docker-compose.slot.yml`):**
   - `mysql_data`, `redis_data`, and `app_storage` explicitly set to `external: true` defaulting to `dentra-staging-cr3whh_dentra_staging_mysql_data`, `dentra-staging-cr3whh_dentra_staging_redis_data`, and `dentra-staging-cr3whh_app_storage` (`DENTRA_MYSQL_VOLUME`, `DENTRA_REDIS_VOLUME`, `DENTRA_STORAGE_VOLUME`).
   - Replaced `storage_init` with non-destructive `shared_assets_init` (`--profile init`) so `app_storage` permissions are never blindly mutated at init.
2. **Traefik v3 Conflict Prevention & Edge Alias (`docker-compose.edge.yml`, `docker/traefik/dentra-staging-edge.yml.example`):**
   - Exposed stable alias `DENTRA_EDGE_ALIAS=dentra_staging_edge` on `backend_net` and `dokploy-network`.
   - Set `DENTRA_EDGE_TRAEFIK_ENABLE=false` by default behind authoritative `/etc/dokploy/traefik/dynamic/dentra-staging-cr3whh.yml` (preserving HTTP->HTTPS redirect & Let's Encrypt TLS cleanly), with non-colliding `dentra-edge-http` / `dentra-edge-https` standalone routers when enabled.
3. **Authoritative `.env` Contract & Non-Overriding Slot Config (`docker-compose.slot.yml`, `scripts/deploy/zero-downtime-release.sh`):**
   - Removed duplicated `MAIL_*`, `APP_URL`, `DB_*`, `REDIS_*` defaults from `x-slot-env` so `DENTRA_ENV_FILE` (`/etc/dokploy/compose/dentra-staging-cr3whh/code/.env`, `required: true`) is authoritative.
   - Added `verify-env`, `validate_env_contract()` (emitting `SET:sha8=<8hex>` only, zero secret disclosure), and redacted `APP_KEY:SSE_SECRET` `sha8` parity checks.
4. **Release Controller Guards & Recovery (`scripts/deploy/zero-downtime-release.sh`):**
   - Added `init-state`, `check_no_concurrent_db_mount()`, `validate_external_volumes_config()`, `check_traefik_safety()`, and automatic `.prev` upstream config restoration if `nginx -t` / `nginx -s reload` fails.
5. **Two Additional Infra Bugs Caught & Fixed During Qualification Execution:**
   - **Nginx Edge Cold-Boot / Reboot DNS Ordering (`docker/nginx/edge.conf`, `edge-entrypoint.sh`, `zero-downtime-release.sh`):** Replaced static `upstream` block (which crashed Nginx when `web-blue` wasn't running yet at `init-state`) with `map $server_port $dentra_active_upstream` + `resolver 127.0.0.11 valid=5s ipv6=off`.
   - **`laravel.log` Root-Ownership 500 Race (`docker-compose.slot.yml`, `docker/php/entrypoint.sh`):** Pinned `worker`, `notification_worker`, and `scheduler` to `user: "33:33"` (`www-data`) and initialized `storage/logs/laravel.log` as `33:33` (`0664`) on `app` boot so workers never create root-owned log files that lock out `php-fpm`.

---

## 2. Redacted Live VPS `code/.env` vs Parent `.env` Parity Report (`VERIFIED` Read-Only)

*(No secret values printed or stored; SHA-8 hashes of values only.)*

| Runtime Key / Check | `/etc/dokploy/compose/dentra-staging-cr3whh/code/.env` | Parent `dentra-staging-cr3whh/.env` | Parity / Action |
|---|---|---|---|
| `APP_KEY` | `SET:sha8=c5d7daa7` | `SET:sha8=c5d7daa7` | **MATCH** (Runtime `app` & `sse` also match `APP_KEY=c5d7daa7`, `sse_secret_sha8=d224a705`) |
| `SSE_GATEWAY_SECRET` | `MISSING` *(derived HMAC)* | `MISSING` *(derived HMAC)* | **MATCH** (`app` & `sse` derive identical HMAC `sha8=d224a705`) |
| `DB_PASSWORD` / `REDIS_PASSWORD` | `sha8=d9c8c3a8` / `sha8=5d76619e` | `sha8=d9c8c3a8` / `sha8=5d76619e` | **MATCH** |
| `EMAIL_ENC_KEY_V1` / `PATIENT_EMAIL_ENC_KEY_V1` | `sha8=ee143b40` / `sha8=dd16dc47` | `sha8=ee143b40` / `sha8=dd16dc47` | **MATCH** |
| Core Runtime (`APP_ENV`, `APP_URL`, `SESSION_DRIVER`, `SESSION_SECURE_COOKIE`, `CACHE_STORE`, `QUEUE_CONNECTION`, etc. — 15 keys) | Matching live config (`staging`, `https://clinicstaging.xoftwarex.com`, `redis`, `true`) | Identical (`15/15`) | **MATCH** (`21/23` total inspected keys match) |
| **`MAIL_DELIVERY_MODE`** | **`operational`** | **`allowlist`** | **DRIFTED ON PARENT `.env` — `code/.env` is authoritative** |
| **`MAIL_EHLO_DOMAIN`** | **`xoftwarex.com`** | **`MISSING`** | **DRIFTED ON PARENT `.env` — `code/.env` is authoritative** |

---

## 3. Isolated 20-Case Qualification Results (`remediation-20-metrics.json`)

| # | Test Case | Result | Observed Evidence |
|---|---|---|---|
| **1** | External volume adoption (`state` + `blue` + `green`) | **PASS** | `state`, `blue`, and `green` mounted `dentra_rem_legacy_*` without data loss (`tenants=3` preserved). |
| **2–3** | Wrong / missing external volume fail-closed | **PASS** | `DENTRA_MYSQL_VOLUME=nonexistent_bad_mysql_vol` exited non-zero; `docker volume inspect` confirmed zero replacement volume created. |
| **4** | Compose config parity (`state`, `blue`, `green`) | **PASS** | `guard-check`, `deploy --dry-run`, `rollback --dry-run` verified exact identical resolved volume names (`dentra-staging-cr3whh_*`). |
| **5** | Traefik HTTP -> HTTPS redirect | **PASS** | `traefik:v3.6.25` returned **`301` -> `https://clinicstaging.xoftwarex.com/health`**. |
| **6** | Traefik TLS termination & Edge alias routing | **PASS** | HTTPS returned **`200`**, `CN=clinicstaging.xoftwarex.com`, `X-Dentra-Slot: blue`. |
| **7** | Duplicate Traefik router collision rejection | **PASS** | Injecting `dentra-staging-web` router label rejected fail-closed before container start. |
| **8** | Env contract missing key rejection & redacted output | **PASS** | Stripping `MAIL_DELIVERY_MODE` failed `verify-env`; valid run printed `SET:sha8=...` with zero secrets. |
| **9** | Cold-boot `init-state` & concurrent DB mount block | **PASS** | Blocked while `dentra_rem_legacy_mysql` ran; succeeded after stopping legacy MySQL/Redis. |
| **10–11** | Continuous HTTPS zero-downtime Blue -> Green promotion | **PASS** | **`334/334`** probe cycles (`1,002` HTTPS requests: `/health`, `/login`, legacy asset): **`0` failures** (`blueServed=193`, `greenServed=141`, `min=20ms`, `p95=130ms`, `max=457ms`). |
| **12** | Playwright authenticated session continuity across cutover | **PASS** | Logged in on Blue (`/app/notifications`), navigated `/app/follow-ups` on promoted Green without re-login. |
| **13** | Legacy `014def` + Blue + Green Vite asset retention | **PASS** | `/build/assets/zdt-legacy-014def.js`, `zdt-blue-only.js`, & `zdt-green-only.js` all returned **`200`** through Green via Traefik TLS. |
| **14** | Live SSE single delivery on promoted Green | **PASS** | Browser `EventSource` received `notification.created` `#9902` **exactly once** (`1`). |
| **15** | Queue worker reliability (`EvaluateRemindersJob`) | **PASS** | Drained `queues:default` to `pending: 0` with `failed: 0`. |
| **16** | Release SHA & `--smoke-cmd` pre-promotion gate | **PASS** | Green promotion verified `ae50362d-blue` / `green-rc-01`, redacted `APP_KEY:SSE_SECRET` parity (`6d909f04:e640f261`), and `--smoke-cmd`. |
| **17** | Atomic rollback Green -> Blue under live TLS probes | **PASS** | `rollback --slot blue` restored `X-Dentra-Slot: blue` & Playwright `/app/follow-ups` with `0` failed probes. |
| **18** | Concurrent deploy `flock` lock & crash release | **PASS** | Overlapping deploy blocked (`holds lock`); release after holder exit verified. |
| **19** | Failed Edge reload preservation | **PASS** | Injecting invalid Nginx syntax into `active-upstream.conf` aborted `nginx -t` (`exit 42`), restored `.prev`, and kept Traefik TLS serving `green` `200`. |
| **20** | Legacy topology rollback simulation | **PASS** | Stopped `blue`/`green`/`state`, restarted `dentra_rem_legacy_mysql` on `dentra_rem_legacy_mysql_data`, confirmed `tenants=3` intact. |

*(Post-run hygiene confirmed `0` leftover `dentra_rem*` / `dentra_zdt*` containers, volumes, networks, or `dentra-zdt-qual` images on Docker host.)*

---

## 4. Remaining Human-Gated Pre-Cutover Checklist

1. **Maintain Read-Only Discipline Until Authorized:** No branch was pushed, merged, or deployed to the VPS.
2. **Schedule ~30–90s One-Time Maintenance Window:** Required solely for the initial MySQL/Redis container ownership transfer from legacy `dentra-staging-cr3whh` to `docker-compose.state.yml`.
3. **Seed Live `014def` Vite Chunks Before Legacy Teardown:** Copy the `102` current chunks (`014def8e6a67`) from `dentra-staging-cr3whh_app_public_build` into `shared_vite_assets` during Step 2.
4. **Lock Dokploy Governance (`Zu2ZUWc4tpETFZ4x7NdBu`):** Ensure Dokploy UI does not accidentally run legacy `./docker-compose.dokploy.yml` after Blue/Green cutover.
