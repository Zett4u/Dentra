# DENTRA V2 — One-Time Migration Plan (Single-Stack to Blue/Green)

**Baseline Target:** Legacy `dentra-staging-cr3whh` (`ae50362d`) -> Remediated Blue/Green (`state` + `edge` + `blue`/`green` slots)  
**Zero-Downtime Honesty Notice:** While **all subsequent Blue/Green releases** achieve 100% zero downtime (`334/334` probe cycles = `1,002` checks, `0` errors verified in isolation), this **one-time infrastructure split still requires a planned ~30–90 second maintenance window** to cleanly transfer `dentra_staging_mysql` and `dentra_staging_redis` onto `docker-compose.state.yml` without concurrently mounting shared InnoDB/AOF volumes.

---

## Pre-Conditions Verification Status

1. **Infrastructure Remediations on `infra/zero-downtime-blue-green` -> `COMPLETE & QUALIFIED IN ISOLATION`:**
   - External volume adoption (`DENTRA_MYSQL_VOLUME`, `DENTRA_REDIS_VOLUME`, `DENTRA_STORAGE_VOLUME`) declared `external: true` and fail-closed in `docker-compose.state.yml` & `docker-compose.slot.yml`.
   - Traefik zero-collision configuration (`DENTRA_EDGE_TRAEFIK_ENABLE=false`, alias `dentra_staging_edge`, non-colliding fallback routers, `dentra-staging-edge.yml.example`) verified under `traefik:v3.6.25`.
   - Authoritative `DENTRA_ENV_FILE=/etc/dokploy/compose/dentra-staging-cr3whh/code/.env` contract verified (`verify-env` fail-closed + redacted SHA-8 checks; note parent `.env` on VPS drifted on `MAIL_DELIVERY_MODE=allowlist` and missing `MAIL_EHLO_DOMAIN` vs `code/.env` `operational`/`xoftwarex.com`).
   - Edge cold-boot/reboot dynamic DNS `map` + `resolver 127.0.0.11` and `user: "33:33"` worker/scheduler `laravel.log` protection applied and qualified (`20/20`).
2. **Pre-Cutover Env & Maintenance Sign-Off (`HUMAN GATE`):**
   - Run `./scripts/deploy/zero-downtime-release.sh verify-env --env-file /etc/dokploy/compose/dentra-staging-cr3whh/code/.env` read-only on host before starting Step 1.
   - Confirm explicit human maintenance window approval before stopping legacy MySQL/Redis.

---

## 10-Step One-Time Transition Sequence (Pre-Rehearsed in `dentra_rem_*` Isolation)

| Step | Action | Downtime? | Verification & Rollback at Step |
|---|---|---|---|
| **1. Env Verification & Pre-Cutover Backups** | Run `zero-downtime-release.sh verify-env` & `guard-check` against `code/.env`; take verified `mysqldump --single-transaction --routines --triggers --events` -> `/root/backups/dentra_staging_pre_zdt_<TS>.sql.gz` + `.sha256`, archive `dentra-staging-cr3whh_app_storage`, record table/row baseline & `migrate:status`. | **NO** | Verify `gzip -t`, `sha256sum -c`, `tar -tzf`, `failed_jobs=0`. Rollback: N/A (read-only). |
| **2. Build Blue Image & Stage Shared Assets** | Build `dentra-app:ae50362d-blue` (`docker build --build-arg BUILD_REV=ae50362d`), initialize `dentra_staging_shared_vite_assets` via `docker-compose.state.yml --profile init run --rm shared_assets_init`, and copy the `102` Vite assets (`014def8e6a67`) from `dentra-staging-cr3whh_app_public_build` into `shared_vite_assets` (preserved `33:33`). | **NO** | Verify `.built_rev` and asset count (`102`). Rollback: remove staging temp volume/image. |
| **3. Open Brief Cutover Window & Quiesce Legacy Stack** | Wait for `jobs=0`, cleanly stop `dentra_staging_scheduler`, `dentra_staging_worker`, `dentra_staging_notification_worker`, `dentra_staging_web`, `dentra_staging_app`, `dentra_staging_sse`, then cleanly stop `dentra_staging_redis` & `dentra_staging_mysql` (ensuring clean InnoDB & AOF flush; `init-state` refuses to start while these run). | **YES (~30–90s starts)** | Rollback: `docker start dentra_staging_mysql dentra_staging_redis ... dentra_staging_web`. |
| **4. Launch Stateful Stack & Edge via Controller** | Run `./scripts/deploy/zero-downtime-release.sh init-state --env-file /etc/dokploy/compose/dentra-staging-cr3whh/code/.env` (confirms external volumes exist, confirms zero concurrent DB mounts, boots `state` & `edge` with dynamic `map` resolver). | **YES (window continues)** | Verify `state-mysql` `84` tables / `12.73 MB` intact & `state-redis` AOF preserved (`Test 20` proven). Rollback: stop `state`/`edge`, `docker start dentra_staging_*`. |
| **5. Boot & Verify Blue Slot (`ae50362d-blue`)** | Launch `DENTRA_SLOT=blue APP_IMAGE=dentra-app:ae50362d-blue DENTRA_RELEASE_SHA=ae50362d-blue docker compose --env-file ... -f docker-compose.slot.yml up -d --wait`, then run `zero-downtime-release.sh verify-slot --slot blue --sha ae50362d-blue`. | **YES (window continues)** | Confirms all 6 Blue services healthy, `/health` `200`, SSE `/healthz` `200`, redacted `APP_KEY:SSE_SECRET` parity, `0` fatal logs. |
| **6. Switch Edge Target in Edge State (`blue`)** | Verify Edge responds `HTTP 200` + `X-Dentra-Slot: blue` on loopback (`http://127.0.0.1:8096/health`). | **YES (window continues)** | Confirms `edge` proxies `web-blue:80` cleanly before external DNS/Traefik flip. |
| **7. Atomically Repoint Traefik File Provider to `edge`** | Update `/etc/dokploy/traefik/dynamic/dentra-staging-cr3whh.yml` upstream `http://dentra_staging_web:80` -> `http://dentra_staging_edge:80` (matching [dentra-staging-edge.yml.example](file:///tmp/dentra-blue-green-infra/docker/traefik/dentra-staging-edge.yml.example)). | **Cutover ends (~1s Traefik file watch)** | Verify external `GET https://clinicstaging.xoftwarex.com/health` (`200`, `X-Dentra-Slot: blue`) & Let's Encrypt TLS intact. Rollback: revert `dentra-staging-cr3whh.yml`, stop `blue`/`state`/`edge`, start legacy stack. |
| **8. Synthetic Smoke & SSE/Queue Validation on Blue** | Test synthetic login, Inbox/Action Center/Follow-Ups, SSE stream (`/api/v1/sse`), and existing Vite chunk delivery (`014def8e6a67`). | **NO** | Confirm `0` 5xx/fatal errors in `blue` logs. |
| **9. First True Zero-Downtime Green Test Promotion** | Build candidate `green`, run `zero-downtime-release.sh deploy --sha <sha> --image dentra-app:<sha> --env-file ...` under continuous health probes confirming **0 dropped requests** during Blue -> Green cutover. | **NO (`0` downtime)** | Verify `X-Dentra-Slot: green`, session continuity, retained `014def` & Blue chunks `200`, SSE & queue health. Rollback: `zero-downtime-release.sh rollback`. |
| **10. Decommission Legacy Containers & Lock Dokploy Governance** | Retain verified backups in `/root/backups/`; retire stopped `dentra_staging_*` legacy container definitions (NEVER deleting adopted `dentra-staging-cr3whh_*` volumes!) and pause/update Dokploy Compose config (`Zu2ZUWc4tpETFZ4x7NdBu`) so UI/webhooks never invoke `docker-compose.dokploy.yml`. | **NO** | Verify `docker ps` shows only `state`, `edge`, `blue`, `green`; run `guard-check`. |
