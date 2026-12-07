# DENTRA V2 — Dokploy & Traefik Readiness Audit

**Host:** `187.124.139.188` (`dokploy/dokploy:v0.30.10`, `traefik:v3.6.25`, `dokploy-postgres` PostgreSQL 16)  
**Remediation Status:** **`REMEDIATED & ISOLATED-QUALIFIED`** (`docker-compose.edge.yml`, `docker/traefik/dentra-staging-edge.yml.example`, `scripts/deploy/zero-downtime-release.sh`)

---

## 1. Dokploy Configuration & Manual Deploy Governance (`VERIFIED`)

Non-secret query against `dokploy-postgres` (`compose`, `domain`, `deployment` tables on live VPS):
- **Compose Record:** `composeId = Zu2ZUWc4tpETFZ4x7NdBu`, `name = dentra-staging`, `appName = dentra-staging-cr3whh`, `branch = staging`, **`autoDeploy = f` (`false`)**, `composePath = ./docker-compose.dokploy.yml`, `composeStatus = done`.
- **Domain Record:** `host = clinicstaging.xoftwarex.com`, `port = 80`, `https = true`, `certificateType = letsencrypt`, `serviceName = web`.
- **Latest Live Deployment:** `trPOL4VtBudba96p9jjr2` (`2026-12-06T18:54:11Z`, `ae50362`).

### Governance Risks & Required Human Controls (`VERIFIED`)
1. **Git Pushes:** With `autoDeploy = f`, pushing commits does not currently trigger an automated Dokploy deploy, though Dokploy UI settings remain mutable and require push restraint until authorized.
2. **Dokploy UI "Deploy" Button Risk:** Clicking "Deploy" in Dokploy executes `./docker-compose.dokploy.yml`, **bypassing** `scripts/deploy/zero-downtime-release.sh` and triggering legacy single-container recreation!
   - **Mandatory Post-Cutover Governance:** Either retire/pause Compose auto-recreation inside `dentra-staging-cr3whh` or reconfigure Dokploy to invoke `scripts/deploy/zero-downtime-release.sh` rather than `docker-compose.dokploy.yml`.

---

## 2. Traefik Static, Dynamic & Edge Routing Architecture (`REMEDIATED & QUALIFIED`)

Live Traefik inspection (`187.124.139.188`) confirmed 3 providers (`docker` with `exposedByDefault: false` on `dokploy-network`, `swarm`, and `file` watching `/etc/dokploy/traefik/dynamic` every ~1s), entrypoint `web` (`:80` + `redirect-to-https@file` middleware), and `websecure` (`:443` + `letsencrypt` `/etc/dokploy/traefik/dynamic/acme.json`).

### Remediations Applied on `infra/zero-downtime-blue-green`
1. **Zero Duplicate Router Collisions (`docker-compose.edge.yml`):**
   - `DENTRA_EDGE_TRAEFIK_ENABLE` defaults to **`false`**, leaving `/etc/dokploy/traefik/dynamic/dentra-staging-cr3whh.yml` as the single authoritative Traefik router (`dentra-staging-web` HTTP `:80` redirect + `dentra-staging-web-secure` HTTPS `:443` Let's Encrypt TLS).
   - Fallback Docker labels (used only when explicitly enabled in standalone tests) use non-colliding router names `dentra-edge-http` (`web` + `redirect-to-https@file`) and `dentra-edge-https` (`websecure` + `letsencrypt`).
2. **Stable Edge Network Alias & Atomic Dynamic Target:**
   - `edge` registers alias `${DENTRA_EDGE_ALIAS:-dentra_staging_edge}` on both `backend_net` and `dokploy-network`.
   - [dentra-staging-edge.yml.example](file:///tmp/dentra-blue-green-infra/docker/traefik/dentra-staging-edge.yml.example) documents the exact target change (`http://dentra_staging_web:80` -> `http://dentra_staging_edge:80`).
3. **Automated Safety Guards (`check_traefik_safety()` in `zero-downtime-release.sh`):**
   - Rejects legacy router name reuse (`dentra-staging-web`, `dentra-staging-cr3whh-3-web`) in `docker-compose.edge.yml`.
   - Blocks concurrent `traefik.enable=true` on legacy `dentra_staging_web` and `edge`.

### Isolated Traefik `v3.6.25` Verification Results (`PASS`)
- `Test 5 (HTTP -> HTTPS Redirect)`: `GET http://127.0.0.1:8097/health` (`Host: clinicstaging.xoftwarex.com`) -> **`HTTP 301` -> `https://clinicstaging.xoftwarex.com/health`**.
- `Test 6 (TLS Termination & Edge Alias Routing)`: `GET https://127.0.0.1:8443/health` (SNI `clinicstaging.xoftwarex.com`) -> **`HTTP 200`**, `CN=clinicstaging.xoftwarex.com`, `X-Dentra-Slot: blue` (switching atomically to `green` and rolling back to `blue` with **`0` dropped requests out of `334` probe cycles**).
- `Test 7 (Duplicate Router Collision Rejection)`: verified fail-closed rejection when `dentra-staging-web` label name is injected into `edge` config.
