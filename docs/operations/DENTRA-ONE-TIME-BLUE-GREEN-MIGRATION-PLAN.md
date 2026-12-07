# DENTRA V2 — One-Time Migration Plan (Single-Stack to Blue/Green)

**Baseline Target:** Legacy `dentra-staging-cr3whh` (`ae50362d`) -> Blue/Green (`state` + `edge` + `blue`/`green` slots)  
**Zero-Downtime Honesty Notice:** While **subsequent releases** on Blue/Green achieve 100% zero downtime, this **one-time infrastructure split requires a planned ~30–90 second maintenance window** to cleanly transfer `dentra_staging_mysql` and `dentra_staging_redis` onto the persistent `docker-compose.state.yml` stack without corrupting shared InnoDB/Redis data volumes.

---

## Pre-Conditions Required Before Scheduling Maintenance Window

1. **Apply Remediations to `infra/zero-downtime-blue-green`:**
   - Add `external: true` named volume overrides (`DENTRA_MYSQL_VOLUME`, `DENTRA_REDIS_VOLUME`, `DENTRA_STORAGE_VOLUME`) in `docker-compose.state.yml` & `docker-compose.slot.yml` pointing to live `dentra-staging-cr3whh_*` volumes.
   - Resolve Traefik router strategy (disable duplicate labels or align `dentra-staging-cr3whh.yml` dynamic route to a stable `dentra_staging_edge` hostname/alias on `dokploy-network`, adding HTTP `:80 -> redirect-to-https@file` parity).
   - Verify target `DENTRA_ENV_FILE=/etc/dokploy/compose/dentra-staging-cr3whh/code/.env` parity against parent `.env`.
2. **Confirm Maintenance Window & Explicit Human Approval.**

---

## 10-Step Proposed One-Time Transition Sequence

| Step | Action | Downtime? | Verification & Rollback at Step |
|---|---|---|---|
| **1. Pre-Cutover Backups & Row Baseline** | Run verified `mysqldump --single-transaction --routines --triggers --events` -> `/root/backups/dentra_staging_pre_zdt_<TS>.sql.gz` + `.sha256`, `tar -czf` backup of `dentra-staging-cr3whh_app_storage`, record `information_schema` table/row counts & `migrate:status`. | **NO** | Verify `gzip -t`, `sha256sum -c`, `tar -tzf`, `failed_jobs=0`. Rollback: N/A (read-only). |
| **2. Build Blue Image & Stage Volume Prep** | Build `dentra-app:ae50362d-blue` (`docker build --build-arg BUILD_REV=ae50362d`), create `dentra_staging_shared_vite_assets` volume (`chown 33:33`), and additively copy the `102` Vite assets (`014def8e6a67`) from `dentra-staging-cr3whh_app_public_build` into `shared_vite_assets`. | **NO** | Verify `zdt` image `.built_rev` and asset file count (`102`) in `shared_vite_assets`. Rollback: remove temp image/new empty asset volume. |
| **3. Announce Brief Cutover Window & Quiesce Legacy Write Path** | Wait for `jobs=0`, gracefully stop `dentra_staging_scheduler`, `dentra_staging_worker`, `dentra_staging_notification_worker`, `dentra_staging_web`, `dentra_staging_app`, `dentra_staging_sse`, then cleanly stop `dentra_staging_redis` & `dentra_staging_mysql` (ensuring clean InnoDB shutdown + Redis `BGSAVE`/AOF flush). | **YES (~30–90s starts here)** | Rollback: `docker start dentra_staging_mysql dentra_staging_redis ... dentra_staging_web`. |
| **4. Launch Stateful Stack Adopting Live Volumes** | Boot `docker-compose.state.yml` (`up -d --wait`) configured with `external: true` pointing strictly to `dentra-staging-cr3whh_dentra_staging_mysql_data`, `dentra-staging-cr3whh_dentra_staging_redis_data`, `dentra-staging-cr3whh_app_storage`, and `dentra_staging_shared_vite_assets`. | **YES (window continues)** | Verify `state-mysql` `84` tables / `12.73 MB` intact & `state-redis` keys/AOF preserved! Rollback: stop `state` stack, `docker start dentra_staging_*`. |
| **5. Boot Blue Slot (`ae50362d-blue`)** | Launch `DENTRA_SLOT=blue APP_IMAGE=dentra-app:ae50362d-blue docker compose -f docker-compose.slot.yml up -d --wait` (`RUN_MIGRATIONS=false`). | **YES (window continues)** | Wait for all 6 Blue containers (`app`, `web`, `sse`, `worker`, `notification_worker`, `scheduler`) healthy; verify `/health` `200`, `/healthz` `200`. Rollback: stop `blue` & `state`, restart `dentra_staging_*`. |
| **6. Boot Edge Switcher (`blue` Active)** | Launch `DENTRA_INITIAL_SLOT=blue docker compose -f docker-compose.edge.yml up -d --wait`. | **YES (window continues)** | Verify `http://127.0.0.1:8096/health` via loopback or `docker exec edge wget ... http://127.0.0.1/health` returns `200` + `X-Dentra-Slot: blue`. |
| **7. Switch Traefik Authoritatively to `edge`** | Atomically update `/etc/dokploy/traefik/dynamic/dentra-staging-cr3whh.yml` upstream `http://dentra_staging_web:80` -> `http://dentra_staging_edge:80` (with competing `dentra_staging_web` stopped/removed from `dokploy-network`). | **Cutover completes (~0s Traefik watch reload)** | Verify external `GET https://clinicstaging.xoftwarex.com/health` (`200`, `X-Dentra-Slot: blue`), `/login`, TLS cert intact. **Traffic restored!** Rollback: revert `dentra-staging-cr3whh.yml` + start legacy containers. |
| **8. Synthetic Smoke & SSE/Queue Validation on Blue** | Test synthetic login, Inbox/Action Center/Follow-Ups, SSE stream (`/api/v1/sse`), and existing Vite chunk delivery (`014def8e6a67`). | **NO** | Confirm `0` 5xx/fatal errors in `blue` logs. |
| **9. First True Zero-Downtime Green Test Promotion** | Build candidate `green` (e.g., `integrate/ui-notifications-followups` `cf28f09`), run `zero-downtime-release.sh deploy --sha cf28f09 --image dentra-app:cf28f09` with continuous availability probes confirming **0 dropped requests** during Blue -> Green cutover! | **NO (`0` downtime)** | Verify `X-Dentra-Slot: green`, session continuity, retained Blue chunks `200`, SSE & worker health. Rollback: `zero-downtime-release.sh rollback`. |
| **10. Decommission Unused Legacy Containers & Lock Dokploy** | Keep backups safely in `/root/backups/`; remove stopped `dentra_staging_*` legacy container definitions (NEVER removing `dentra-staging-cr3whh_*` adopted volumes!) and freeze Dokploy auto/manual Compose overwrites. Clean up old empty orphaned `dentra_staging_*` (`4K`) volumes separately if human approves. | **NO** | Verify `docker ps` shows only `state`, `edge`, `blue`, `green`; run `guard-check`. |
