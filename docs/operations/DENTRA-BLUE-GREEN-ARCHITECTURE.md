# DENTRA V2 — Zero-Downtime Blue/Green Deployment Architecture

**Status:** Remediated & Isolated-Qualified (`infra/zero-downtime-blue-green`)  
**Rule Enforcement:** [dentra-zero-downtime-deployment.md](file:///tmp/dentra-blue-green-infra/.agents/rules/dentra-zero-downtime-deployment.md)

---

## 1. Architecture Comparison (Before vs After)

| Aspect | Legacy Single-Stack (`docker-compose.dokploy.yml`) | Remediated Blue/Green Architecture |
|---|---|---|
| **Topology** | Single `dentra-staging-cr3whh` Compose project with hardcoded `container_name:` | Split: `docker-compose.state.yml` (external-volume stateful stack) + `docker-compose.edge.yml` (Traefik target `dentra_staging_edge`) + `docker-compose.slot.yml` (`blue` & `green` stateless slots) |
| **Persistent Volumes** | Stack-owned `dentra-staging-cr3whh_*` | Explicitly `external: true` (`DENTRA_MYSQL_VOLUME`, `DENTRA_REDIS_VOLUME`, `DENTRA_STORAGE_VOLUME`) failing closed if omitted or missing; non-destructive `shared_assets_init` (`--profile init`) touches only `shared_vite_assets` |
| **Traefik & TLS Ingress** | `dentra_staging_web` targeted by both `/etc/dokploy/traefik/dynamic/dentra-staging-cr3whh.yml` & container labels | `edge` exposes alias `dentra_staging_edge` on `dokploy-network` with `DENTRA_EDGE_TRAEFIK_ENABLE=false` by default behind authoritative file provider (preserving Let's Encrypt TLS + HTTP->HTTPS redirect without duplicate router collision); fallback Docker routers use non-colliding `dentra-edge-http` / `dentra-edge-https` |
| **Traffic Cutover & Reboot Safety** | In-place container recreation behind Traefik -> downtime/502s | Dynamic Nginx `map $server_port $dentra_active_upstream` + Docker embedded DNS `resolver 127.0.0.11 valid=5s ipv6=off` (`edge.conf`) allows `edge` to boot before/alongside slots and switch slots atomically via `nginx -t && nginx -s reload` + `worker_shutdown_timeout 30s`, restoring `.prev` config automatically if reload fails |
| **Runtime Env Contract** | Duplicated compose `environment:` defaults could override `code/.env` | Authoritative `DENTRA_ENV_FILE` (`required: true`, defaulting to `/etc/dokploy/compose/dentra-staging-cr3whh/code/.env`); `x-slot-env` carries only slot metadata (`DENTRA_SLOT`, `DENTRA_RELEASE_SHA`, `RUN_MIGRATIONS`, `RUN_ASSET_RETENTION_SYNC`) validated fail-closed via `verify-env` |
| **Vite Assets & Permissions** | Shared `app_public_build` pruned `rm -f` on boot; root workers could create root-owned `laravel.log` | Slot-private `slot_public_build` + additive `shared_vite_assets` (`@retained_assets`) + delayed `prune-assets --retain-hours 72`; `worker`, `notification_worker`, and `scheduler` pinned to `user: "33:33"` (`www-data`) + `entrypoint.sh` creates `laravel.log` as `33:33` (`0664`) |
| **Schema Migrations & Readiness** | `RUN_MIGRATIONS=true` on boot; `/health` ignored Redis | `RUN_MIGRATIONS=false` by default on slots; `/up`, `/health` (DB + Migrations + Redis `503`), `/api/v1/health`, SSE `/healthz`, `worker`/`scheduler` healthchecks, plus non-concurrent DB mount & `flock` deploy lock guards |

---

## 2. Container, Network & Volume Topology

```mermaid
flowchart LR
    Traefik["Traefik v3.6.25 (dentra-staging-cr3whh.yml: TLS + HTTP->HTTPS)"] --> Edge["edge / dentra_staging_edge (nginx:alpine, resolver 127.0.0.11)"]
    Edge -->|Active map| WebB["Blue: web (nginx) + slot_public_build"]
    Edge -.->|Standby| WebG["Green: web (nginx) + slot_public_build"]

    subgraph BlueSlot["Slot: blue (slot_net)"]
        WebB --> AppB["blue app (php-fpm, SIGQUIT)"]
        WebB --> SseB["blue sse (node, SIGTERM)"]
        WorkersB["blue worker + notif_worker + scheduler (uid 33:33)"]
    end

    subgraph GreenSlot["Slot: green (slot_net)"]
        WebG --> AppG["green app (php-fpm, SIGQUIT)"]
        WebG --> SseG["green sse (node, SIGTERM)"]
        WorkersG["green worker + notif_worker + scheduler (uid 33:33)"]
    end

    subgraph SharedState["Stateful Stack (backend_net)"]
        MySQL["MySQL 8.4 (external DENTRA_MYSQL_VOLUME)"]
        Redis["Redis 7 (external DENTRA_REDIS_VOLUME)"]
        Storage["External DENTRA_STORAGE_VOLUME"]
        Retained["shared_vite_assets volume"]
    end

    AppB & AppG & WebB & WebG --> Retained
    AppB & AppG & WorkersB & WorkersG --> Storage
    AppB & AppG & SseB & SseG & WorkersB & WorkersG --> Redis
    AppB & AppG & WorkersB & WorkersG --> MySQL
```

### Volumes
- **External Adopted (`docker-compose.state.yml` & `docker-compose.slot.yml`):**
  - `DENTRA_MYSQL_VOLUME` -> default `dentra-staging-cr3whh_dentra_staging_mysql_data` (`external: true`)
  - `DENTRA_REDIS_VOLUME` -> default `dentra-staging-cr3whh_dentra_staging_redis_data` (`external: true`)
  - `DENTRA_STORAGE_VOLUME` -> default `dentra-staging-cr3whh_app_storage` (`external: true`)
- **Shared Asset History:** `DENTRA_SHARED_ASSETS_VOLUME` (initialized cleanly by `shared_assets_init` without mutating `app_storage`).
- **Edge-Owned (`docker-compose.edge.yml`):** `edge_state` (`/etc/nginx/upstream-state/active-upstream.conf`, `.prev`, and `active-slot`).
- **Slot-Scoped (`docker-compose.slot.yml`):** `slot_public`, `slot_public_build` (independent per `blue` and `green` stack).

---

## 3. Graceful Shutdown & Asset Continuity Mechanics

1. **PHP-FPM (`docker/php/zz-fpm.conf` + `docker-compose.slot.yml`):** `stop_signal: SIGQUIT`, `process_control_timeout = 30s` drains in-flight FastCGI calls before worker termination.
2. **Nginx Edge & Slot `web` (`docker/nginx/edge.conf`, `edge-entrypoint.sh`, `default.conf.template`):** `worker_shutdown_timeout 30s` drains active HTTP/SSE workers across `nginx -s reload`, while `map` + `resolver 127.0.0.11` prevents cold-boot startup failure when backend slots are absent or restarting.
3. **Node.js SSE Gateway (`docker/sse/server.mjs`):** `SIGTERM`/`SIGINT` flips `draining = true` (switching `/healthz` to `503`), transmits `calendar.rotate` / `: cycle_reconnect` so `EventSource` reconnects via Traefik -> Edge -> promoted slot with `Last-Event-ID`, and verifies `APP_KEY` / HMAC `SSE_SECRET` parity pre-promotion.
4. **Asset Continuity & Storage Ownership (`docker/php/entrypoint.sh` + `docker-compose.slot.yml`):** Workers/scheduler run as `33:33` (`www-data`) so logs created on rollover never lock `php-fpm` out, while `@retained_assets` serves prior Vite chunks (`HTTP 200`) across overlapping browser sessions.
