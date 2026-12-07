# DENTRA V2 — Isolated Zero-Downtime Blue/Green Qualification Report

**Branch Evaluated:** `infra/zero-downtime-blue-green` (branched from `origin/staging` `ae50362d`)  
**Harness:** Isolated Docker qualification environment (`dentra_zdt_qual_*`, MySQL 8.4 + Redis 7 + Traefik-compatible Nginx Edge + Blue Slot + Green Slot + Playwright Chromium)  
**Test Execution Timestamp:** `2026-12-07T01:28Z–01:33Z UTC` (`Command exited with code 0`)

---

## 1. Continuous Availability & Telemetry Results (`zdt-metrics.json`)

Continuous HTTP probes ran every `150ms` concurrently across `/health`, `/login`, and old Blue hashed Vite chunk (`/build/assets/zdt-blue-only.js`) throughout Blue steady state, failed negative guard checks, Green container boot + readiness, atomic Blue -> Green edge cutover, Green steady state, SSE/worker execution, AND atomic Green -> Blue rollback:

| Metric | Observed Result |
|---|---|
| Total HTTP Probe Cycles | **`531`** (`1,593` individual HTTP checks) |
| Failed `/health` Probes (`!= 200`) | **`0`** (`100.00%` availability) |
| Failed `/login` Probes (`!= 200`) | **`0`** (`100.00%` availability) |
| Failed Old Blue Asset Probes (`!= 200`) | **`0`** (`100.00%` availability via `@retained_assets`) |
| Probes Served by `blue` (`X-Dentra-Slot: blue`) | **`341`** |
| Probes Served by `green` (`X-Dentra-Slot: green`) | **`190`** |
| Probe Latency (`min` / `p95` / `max`) | **`33ms` / `214ms` / `740ms`** |

---

## 2. Phase 8 Qualification Scenario Matrix (A–L)

| ID | Scenario | Outcome | Verified Evidence |
|---|---|---|---|
| **A** | Blue serves traffic | **PASS** | `/health` `200`, `X-Dentra-Slot: blue`, Playwright auth login succeeds |
| **B** | Green starts independently | **PASS** | `dentra_zdt_qual_green` booted all 6 containers concurrently alongside `blue` |
| **C** | Blue remains available while Green boots | **PASS** | `341` Blue probes `100%` HTTP `200` during negative guards & Green startup |
| **D** | Green readiness, health & smoke checks pass | **PASS** | `/up`, `/health` (DB+Migrations+Redis), `/api/v1/health`, SSE `/healthz`, SHA `.built_rev`, fatal log scan, and pre-cutover `/login` smoke all passed before switch |
| **E** | Atomic traffic promotion to Green | **PASS** | `edge` switched cleanly via `nginx -t && nginx -s reload` (`X-Dentra-Slot: green`), `0` dropped probes |
| **F** | Existing authenticated users continue uninterrupted | **PASS** | Browser logged in on Blue navigated `/app/follow-ups` & `/app/notifications` on Green without re-login |
| **G** | Blue remains warm & healthy after promotion | **PASS** | `verify-slot --slot blue --sha ae50362d-blue` succeeded after Green promotion |
| **H** | Rollback & negative guard protection | **PASS** | Wrong `--sha` blocked, failing `--smoke-cmd` blocked leaving `blue` active, and `rollback --slot blue` restored `X-Dentra-Slot: blue` with `0` failed probes |
| **I** | MySQL & Redis data preserved | **PASS** | Stateful `tenants=3`, `patients=4`, `users=12` preserved identically across promotion & rollback |
| **J** | Old Vite hashed assets remain `HTTP 200` on Green | **PASS** | `zdt-blue-only.js` served `200` through Green Nginx (`@retained_assets`); `zdt-green-only.js` served `200`; `prune-assets --dry-run` verified retention guard |
| **K** | SSE delivery & isolation preserved on promoted slot | **PASS** | Browser `EventSource` on `/api/v1/sse` received `notification.created` `#9901` exactly once (`sseSingleDeliveryOnGreen: 1`) |
| **L** | Queue worker reliability & zero loss/duplication | **PASS** | `EvaluateRemindersJob` dispatched after Green cutover drained `queues:default` to `0` with `failed_jobs: 0` |

---

## 3. Remaining Prerequisites Before Live VPS Cutover

1. **One-Time Live VPS Topology Transition:** Hostinger VPS (`187.124.139.188`) currently runs single-stack `docker-compose.dokploy.yml`. Moving from single-stack to Blue/Green requires a planned, human-authorized one-time cutover to separate `docker-compose.state.yml` (adopting existing `dentra_staging_mysql_data`, `dentra_staging_redis_data`, `app_storage`), launch `docker-compose.edge.yml`, and point Traefik cleanly to `edge`.
2. **Dokploy `autoDeploy` Verification:** Confirm Dokploy application `dentra-staging` (`Zu2ZUWc4tpETFZ4x7NdBu`) build/webhook configuration triggers only `scripts/deploy/zero-downtime-release.sh` or manual release execution rather than legacy in-place Compose recreation.
