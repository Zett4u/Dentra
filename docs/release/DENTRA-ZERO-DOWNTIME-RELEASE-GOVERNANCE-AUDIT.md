# DENTRA Zero-Downtime Release & Deployment Governance Audit

**Candidate Branch:** `integrate/ui-notifications-followups` (worktree `/tmp/dentra-ui-integration`)  
**Code HEAD:** `cf28f09de091b102d72c2e3472ce4880b5343f15`  
**Docs Prior HEAD:** `ffcc3f50169884dc658f8675797883a0c8e6cbc8`  
**Base Staging Commit (`origin/staging`):** `ae50362d0bafc4beed929b177a60bd333af3c55a`  
**Target Environment:** Staging (`https://clinicstaging.xoftwarex.com`, Dokploy `dentra-staging`, VPS `187.124.139.188`)  
**Authorization Status:** READ-ONLY GOVERNANCE AUDIT — NO PUSH, MERGE, RESTART, OR DEPLOY AUTHORIZED

---

## 1. Persistent Rule Enforcement Verification

Permanent zero-downtime deployment rule written and read back in:
- `/home/zendrick/projects/Clinic/.agents/rules/dentra-zero-downtime-deployment.md` (persistent Antigravity workspace rule)
- `/tmp/dentra-ui-integration/.agents/rules/dentra-zero-downtime-deployment.md` (version-controlled on `integrate/ui-notifications-followups`)

*(Note: No separate Antigravity persistent-memory write API exists in this tool environment; Antigravity loads project-level persistent rules automatically from `.agents/rules/*.md`.)*

---

## 2. Phase 1 & Phase 2 — Infrastructure Topology & Zero-Downtime Validation

Inspection of `docker-compose.dokploy.yml`, `docker/php/entrypoint.sh`, `docker/php/Dockerfile`, `docker/nginx/default.conf`, `docker/php/zz-fpm.conf`, and `docker/sse/server.mjs`:

| Capability Required | Current `docker-compose.dokploy.yml` Topology | Zero-Downtime Compliant? | Exact Gap |
|---|---|---|---|
| **>= 2 independent app instances / Blue-Green pair** | Single `web` (`dentra_staging_web`), single `app` (`dentra_staging_app`), single `sse` (`dentra_staging_sse`), single `worker`, single `notification_worker`, single `scheduler`. All services hardcode explicit `container_name:`. | **NO** | Fixed `container_name` prevents side-by-side slot startup or replica scaling; Compose recreates containers in place. |
| **Traffic router / switch between old & new** | Single Traefik label router on `web` (`dentra-staging-web` -> port `80` on `dokploy-network`). | **NO** | No blue/green slot services, canary weighting, or readiness-gated Traefik backend swap. |
| **Readiness & liveness checks** | `web`: `wget -q --spider http://127.0.0.1/up`; `app`: `fsockopen(127.0.0.1, 9000) && artisan db:monitor`; `sse`: `http://127.0.0.1:8080/healthz`; `notification_worker`: `/proc/*/cmdline` check; `worker` & `scheduler`: **none**. | **PARTIAL** | `worker` & `scheduler` lack healthchecks; `web` health uses `/up` rather than full DB/Redis readiness (`/health`). |
| **Keep old release serving until green healthy** | `docker compose up -d` replaces `dentra_staging_web` and `dentra_staging_app` in place; `app` runs `config:cache`, `event:cache`, and `migrate --force` during startup before FPM serves. | **NO** | Recreating `app`/`web` interrupts live requests (`502`/`503`/reset) during container rebuild/recreation and boot init. |
| **Graceful connection draining** | Nginx `default.conf` resolves `app:9000` / `sse:8080` dynamically (`resolver 127.0.0.11 valid=10s`), `server.mjs` closes client sockets on `req/res close`, no explicit `SIGTERM`/`STOPSIGNAL SIGQUIT` PHP-FPM drain orchestration or SSE cycle notice before shutdown. | **NO** | Active HTTP requests, FastCGI calls, and SSE streams drop abruptly when containers stop/recreate. |
| **Safe Vite asset continuity across rollout** | `entrypoint.sh` syncs `public-image-dist/build` into shared `app_public_build` and **deletes** old hashed assets (`rm -f`) on boot (`lines 28-36`). | **NO** | Overlapping browsers or Blue/Green containers sharing `app_public_build` suffer 404 hashed chunk failures when old assets are pruned. |
| **Safe queue worker replacement** | `worker` and `notification_worker` share `app_storage`; neither sends `artisan queue:restart` cleanly prior to replacement nor separates versioned payloads if jobs change. | **PARTIAL** | Safe for this frontend-only release (no job payload changes), not automated for backend job schema evolution. |
| **Shared Session / Cache / Storage / DB** | `SESSION_DRIVER=redis`, `CACHE_STORE=redis`, `QUEUE_CONNECTION=redis`, `app_storage` volume (`storage/app/...`), MySQL 8.4 internal bridge. | **YES** (for state externalization) | Session/Cache/DB/Storage are properly externalized to Redis, MySQL, and `app_storage`. |

**Phase 2 Determination:** **Zero-downtime deployment CANNOT be achieved with the current single-stack in-place `docker-compose.dokploy.yml` topology.** Deploying `integrate/ui-notifications-followups` via standard Dokploy Compose `Deploy` would execute an in-place container rebuild/replacement causing temporary downtime and asset replacement risk.

---

## 3. Phase 3 — Database Migration Safety Assessment

- `git diff --name-only origin/staging..HEAD -- database/` in `/tmp/dentra-ui-integration` = **empty (`0` migrations)**.
- Expand-and-contract check: **Not triggered** — zero schema changes, column drops, renames, triggers, or backfill seeders exist between `origin/staging` (`ae50362d`) and `cf28f09`/`HEAD`. Old (`ae50362d`) and new (`cf28f09`) PHP/DB behavior is **100% schema-compatible**.
- Note operational safeguard in `entrypoint.sh`: `RUN_MIGRATIONS: "true"` runs `php artisan migrate --force` on every `app` boot (which will be a no-op for this release once verified via `migrate:status`, but must remain gated behind pre-deploy DB backup + `migrate:status` audit).

---

## 4. Phase 4 & 6 & 7 — Target Blue-Green Upgrade Architecture & Rollback Plan

To satisfy DENTRA's permanent Zero-Downtime Rule before deploying **this or any future release**:

1. **Recommended Upgrade (Minimal Safe Blue-Green Architecture on Dokploy / Traefik):**
   - Separate stateful backing services (`mysql`, `redis`, `app_storage`) into an independent persistent compose project (`dentra_staging_state`), OR keep them outside stateless app slot teardown on an externalized Docker network (`dentra_staging_backend_net`).
   - Run two stateless slot stacks (`dentra-staging-blue` and `dentra-staging-green`), each containing its own `web` + `app` + `sse` + slot-scoped `public_build` (remove shared `container_name:` collisions and remove destructive cross-slot asset deletion).
   - Gate traffic promotion on `GET /health` (`HTTP 200`, `database: ok`, `migrations: ok`, `cache_queue: ok`) and `/up` (`200`), plus synthetic auth/UI/SSE smoke verification against the standby Green slot URL/header before flipping Traefik routing atomically to Green.
   - Keep the Blue slot warm through the post-deployment observation window (HTTP error rates, `/health`, Inbox/Action Center/Follow-Ups/Recalls, SSE reconnect, worker queues).
2. **Tested Rollback Procedure (Zero-Downtime Design):**
   - Since zero DB migrations are present in `cf28f09`, rollback is an atomic reverse traffic switch back to Blue (`ae50362d` image) preserving Redis sessions (`SESSION_DRIVER=redis`), queues, and MySQL state without schema rollback.
   - Until Blue-Green slots are provisioned on Dokploy (`187.124.139.188`), Dokploy manual rollback (`Redeploy` previous commit `ae50362d` or prior image tag) still incurs a single-container restart window and therefore fails zero-downtime criteria.

---

## 5. Git, Push & Health Evidence

- **Git Remote:** `origin -> https://github.com/Zett4u/Dentra.git` (nothing pushed; `origin/staging` remains `ae50362d`).
- **Dokploy Auto-Deploy Governance Note:** Repository release docs contain conflicting historical settings for Dokploy application `dentra-staging` (`Zu2ZUWc4tpETFZ4x7NdBu`, path `/etc/dokploy/compose/dentra-staging-cr3whh`) — earlier M-series/scheduling docs recorded `autoDeploy = true` on `refs/heads/staging`, while `DENTRA-NOTIFICATION-STAGING-RELEASE-REPORT.md` recorded `autoDeploy = false`. Per governance policy, **assume pushing to `origin/staging` MAY trigger deployment until verified read-only in Dokploy UI/VPS config before any push**.
- **CI Workflow (`.github/workflows/ci.yml`):** Triggers only on `push`/`pull_request` for `[ main, master, develop ]` (not `staging`) and executes `pint --test` + `php artisan test --env=testing` on MySQL 8.4. It does not run `tsc`, `eslint`, `vitest`, or `vite build`.
- **Read-Only Live Staging Probes (2026-12-07T00:21:53Z):**
  - `GET https://clinicstaging.xoftwarex.com/up` -> `HTTP/2 200`
  - `GET https://clinicstaging.xoftwarex.com/health` -> `HTTP/2 200` (`status: "ok"`, `database: "ok"`, `migrations: "ok"`, `cache_queue: "ok"`, `mail_delivery: "ready"`)
  - `GET https://clinicstaging.xoftwarex.com/api/v1/health` -> `HTTP/2 200` (`status: "ok"`)
- **Stop Conditions Triggered for Deployment:**
  1. Single-container in-place replacement in `docker-compose.dokploy.yml` cannot guarantee zero downtime.
  2. Dokploy `autoDeploy` runtime setting on `dentra-staging` is not directly verified live in this read-only local session.
  3. Explicit human deployment authorization has not been granted.
