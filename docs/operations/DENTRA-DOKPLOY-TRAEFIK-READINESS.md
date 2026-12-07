# DENTRA V2 — Dokploy & Traefik Readiness Audit

**Audit Date:** `2026-12-07T01:40Z UTC`  
**VPS Host:** `187.124.139.188` (`dokploy/dokploy:v0.30.10`, `traefik:v3.6.25`, `dokploy-postgres` PostgreSQL 16)

---

## 1. Dokploy Configuration & Deployment Trigger Audit (`VERIFIED`)

Non-secret query against `dokploy-postgres` `compose` & `domain` & `deployment` tables:
- **Compose Application Record:**
  - `composeId`: `Zu2ZUWc4tpETFZ4x7NdBu`
  - `name`: `dentra-staging` | `appName`: `dentra-staging-cr3whh`
  - `sourceType`: `github` | `branch`: **`staging`**
  - **`autoDeploy`: `f` (`false`)** (`triggerType`: `push`, `watchPaths`: empty, `isolatedDeployment`: `f`)
  - `composePath`: **`./docker-compose.dokploy.yml`**
  - `composeStatus`: `done`
- **Registered Domain Record:** `host = clinicstaging.xoftwarex.com`, `port = 80`, `https = true`, `certificateType = letsencrypt`, `serviceName = web`.
- **Recent Deployments:** Latest deployment `trPOL4VtBudba96p9jjr2` (`2026-12-06T18:54:11Z`) deployed `ae50362` (`fix(notifications): resolve Redis streams and worker healthcheck`).

### Operational Consequence (`VERIFIED` + `INFERRED`)
1. **Git pushes to `origin/staging`:** With `autoDeploy = false`, pushing commits directly to `origin/staging` does **not** currently auto-trigger a Dokploy compose deploy (`VERIFIED` in `compose` table — though webhook secret/GitHub App config was intentionally not queried, and `autoDeploy` could be toggled back in Dokploy UI at any time, so push approvals remain mandatory).
2. **Dokploy UI "Deploy" Button Risk:** Because `composePath = ./docker-compose.dokploy.yml`, clicking "Deploy" in Dokploy **completely bypasses** `scripts/deploy/zero-downtime-release.sh` and triggers legacy single-container in-place recreation (`dentra_staging_*`)!
   - **Required Governance Mitigation:** During/after Blue-Green cutover, either retire/pause automatic Compose recreation inside `dentra-staging-cr3whh` (managing Blue/Green strictly via CLI release controller or a custom Dokploy Server/Webhook deploy script invoking `zero-downtime-release.sh`) so Dokploy UI cannot accidentally recreate legacy containers on port/domain collision.

---

## 2. Traefik Static & Dynamic Routing Audit (`VERIFIED`)

Inspected `/etc/dokploy/traefik/traefik.yml`, `/etc/dokploy/traefik/dynamic/dentra-staging-cr3whh.yml`, `/etc/dokploy/traefik/dynamic/middlewares.yml`, and `docker inspect dentra_staging_web`:

- **Traefik Providers (`traefik.yml`):**
  1. `docker`: `exposedByDefault: false`, `watch: true`, `network: dokploy-network`
  2. `swarm`: `exposedByDefault: false`, `watch: true`
  3. `file`: `directory: /etc/dokploy/traefik/dynamic`, `watch: true`
- **Entrypoints & TLS (`traefik.yml`):**
  - `web` (`:80`) used for ACME `httpChallenge` + `redirect-to-https` middleware (`middlewares.yml`: `redirectScheme: https, permanent: true`).
  - `websecure` (`:443`, HTTP/3 advertised) using `letsencrypt` certResolver backed by `/etc/dokploy/traefik/dynamic/acme.json` (`78936` bytes).
- **Current Routing Redundancy / Conflict Risk (`VERIFIED`):**
  - **File Provider (`/etc/dokploy/traefik/dynamic/dentra-staging-cr3whh.yml`):** Routes `Host(clinicstaging.xoftwarex.com)` on `web` (redirect) and `websecure` (TLS) -> **`http://dentra_staging_web:80`**!
  - **Container Docker Labels (`dentra_staging_web`):** Carry BOTH Dokploy-injected routers (`dentra-staging-cr3whh-3-web` / `-websecure`) AND repo labels (`dentra-staging-web`).
  - **Legacy vs Edge Conflict:**
    1. `docker-compose.edge.yml` declares ONLY `traefik.http.routers.dentra-staging-web` on `websecure` (missing `:80 -> redirect-to-https@file`), and **shares the router name `dentra-staging-web` with `/etc/dokploy/traefik/dynamic/dentra-staging-cr3whh.yml`**!
    2. Leaving `dentra-staging-cr3whh.yml` pointing to `http://dentra_staging_web:80` after `dentra_staging_web` stops would cause Traefik to return `502` or split traffic across legacy and edge routers!

### Recommended Zero-Conflict Traefik Transition (`VERIFIED` Mechanism)
- Because `traefik.yml` watches `/etc/dokploy/traefik/dynamic` (`watch: true`), **keep `/etc/dokploy/traefik/dynamic/dentra-staging-cr3whh.yml` as the single authoritative Traefik router** (`web` redirect + `websecure` Let's Encrypt), disable competing Docker Traefik labels (`traefik.enable=false` on `edge` or clean removal of Dokploy domain label / legacy `dentra_staging_web`), and atomically update `dentra-staging-cr3whh.yml` server target:
  - **Pre-cutover:** `url: "http://dentra_staging_web:80"`
  - **Cutover (`edge` already healthy):** `url: "http://dentra_staging_edge:80"` (or service DNS `http://edge:80` if dedicated container name/alias on `dokploy-network`, e.g., `dentra_staging_edge`) -> Traefik reloads dynamically without dropping TLS certs (`acme.json`) or restarting Traefik!
  - *(Note: Verify zero conflicting hostnames across sibling dynamic files like `xoftware-staging-xzffls.yml` and `dominguez-dental.yml` — `grep` confirmed only `dentra-staging-cr3whh.yml` references `clinicstaging.xoftwarex.com`.)*
