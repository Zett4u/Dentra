# DENTRA V2 — Zero-Downtime Blue/Green Deployment Architecture

**Status:** Implemented & Isolated-Qualified (`infra/zero-downtime-blue-green`)  
**Rule Enforcement:** [dentra-zero-downtime-deployment.md](file:///tmp/dentra-blue-green-infra/.agents/rules/dentra-zero-downtime-deployment.md)

---

## 1. Architecture Comparison (Before vs After)

| Aspect | Legacy Single-Stack (`docker-compose.dokploy.yml`) | New Blue/Green Architecture |
|---|---|---|
| **Topology** | Single `dentra_staging` Compose project with hardcoded `container_name:` | Split: `docker-compose.state.yml` (long-lived state) + `docker-compose.edge.yml` (Traefik entrypoint) + `docker-compose.slot.yml` (`blue` & `green` stateless slots) |
| **Traffic Cutover** | In-place container recreation behind Traefik -> downtime/502s | Atomic Nginx Edge upstream switch (`nginx -t && nginx -s reload`) with `worker_shutdown_timeout 30s` |
| **Container DNS** | Single network | Slot-private `slot_net` (`web`/`app`/`sse` isolated per slot) + shared `backend_net` (`mysql`/`redis`) -> zero cross-slot DNS bleed |
| **Vite Assets** | Shared `app_public_build` pruned `rm -f` on boot -> browser chunk 404s | Slot-private `slot_public_build` + additive `shared_vite_assets` fallback (`@retained_assets`) + delayed `prune-assets --retain-hours 72` |
| **Schema Migrations** | `RUN_MIGRATIONS=true` on every `app` boot | `RUN_MIGRATIONS=false` by default on slots; explicit expand-and-contract gate inside release controller |
| **Readiness Gates** | `/up` only; `/health` ignored Redis failure; `worker`/`scheduler` lacked healthchecks | `/up`, `/health` (DB + Migrations + Redis fail-closed `503`), `/api/v1/health`, SSE `/healthz` (`503` when draining/disconnected), `worker` + `scheduler` healthchecks |
| **Graceful Drain** | Default stops | PHP-FPM `SIGQUIT` (`process_control_timeout=30s`), Nginx `SIGQUIT`, SSE `SIGTERM` reconnect hint + clean drain, Worker `SIGTERM` + `queue:restart`, Scheduler `trap` drain |

---

## 2. Container, Network & Volume Topology

```mermaid
flowchart LR
    Traefik["Traefik TLS Ingress (dokploy-network)"] --> Edge["edge (nginx:alpine, worker_shutdown_timeout 30s)"]
    Edge -->|Active Upstream| WebB["Blue: web (nginx) + slot_public_build"]
    Edge -.->|Standby / Next| WebG["Green: web (nginx) + slot_public_build"]

    subgraph BlueSlot["Slot: blue (slot_net)"]
        WebB --> AppB["blue app (php-fpm, SIGQUIT)"]
        WebB --> SseB["blue sse (node, SIGTERM)"]
        SseB --> WebB
    end

    subgraph GreenSlot["Slot: green (slot_net)"]
        WebG --> AppG["green app (php-fpm, SIGQUIT)"]
        WebG --> SseG["green sse (node, SIGTERM)"]
        SseG --> WebG
    end

    subgraph SharedState["Persistent Stateful Stack (backend_net)"]
        MySQL["MySQL 8.4 (mysql_data)"]
        Redis["Redis 7 (redis_data)"]
        Storage["app_storage volume"]
        Retained["shared_vite_assets volume"]
    end

    AppB & AppG & WebB & WebG --> Retained
    AppB & AppG --> Storage
    AppB & AppG & SseB & SseG --> Redis
    AppB & AppG --> MySQL
```

### Volumes
- **Long-Lived (`docker-compose.state.yml`):** `mysql_data`, `redis_data`, `app_storage`, `shared_vite_assets`.
- **Edge-Owned (`docker-compose.edge.yml`):** `edge_state` (`/etc/nginx/upstream-state/active-upstream.conf` & `active-slot`).
- **Slot-Scoped (`docker-compose.slot.yml`):** `slot_public`, `slot_public_build` (independent per `blue` and `green` stack).

---

## 3. Graceful Shutdown & Asset Continuity Mechanics

1. **PHP-FPM (`docker/php/zz-fpm.conf` + `docker-compose.slot.yml`):** `stop_signal: SIGQUIT`, `process_control_timeout = 30s` drains in-flight FastCGI calls before worker termination.
2. **Nginx Edge & Slot `web` (`docker/nginx/edge.conf`, `edge-entrypoint.sh`, `default.conf.template`):** `worker_shutdown_timeout 30s` ensures old Nginx workers continue serving open HTTP/SSE responses across `nginx -s reload`, while `SIGQUIT` drains gracefully on slot teardown.
3. **Node.js SSE Gateway (`docker/sse/server.mjs`):** `SIGTERM`/`SIGINT` flips `draining = true` (switching `/healthz` to `503`), transmits `calendar.rotate` / `: cycle_reconnect` to active streams so browsers automatically reconnect via Traefik -> Edge -> promoted slot with `Last-Event-ID`, then closes Redis sockets cleanly.
4. **Asset Continuity (`docker/php/entrypoint.sh` + `default.conf.template`):** Each slot maintains its own isolated `/var/www/html/public/build/manifest.json` while additively seeding `/var/www/shared-assets` (`.retention.tsv`). Any lazy-loaded chunk requested by an older browser tab after promotion resolves cleanly via `@retained_assets` (`HTTP 200`).
