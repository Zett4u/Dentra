# DENTRA V2 — Zero-Downtime Rollback Runbook

**Principle:** Routine Blue/Green application rollback switches Edge traffic back to the warm standby slot cleanly **without touching or restoring the MySQL database schema**.  
**Current Standby Baseline:** `Blue` (`dentra-app:ae50362d-blue`, digest `sha256:47a2f380...`) retained warm with `app`, `web`, `sse`, `worker`, and `notification_worker` healthy while `Green` (`dentra-app:2dc8e0a-green`, digest `sha256:e2701e7b...`) serves live staging traffic.

---

## 1. When to Roll Back
Trigger rollback immediately if post-promotion monitoring detects any of:
- `/health` or `/api/v1/health` returning `503` / degraded
- Elevated HTTP `5xx` responses or fatal PHP/JS errors in logs
- Broken authentication (e.g., Xoftware OAuth callback mismatch), tenant/branch isolation anomaly, SSE failure, or queue job failures

*(Note: when passing `--external-url https://clinicstaging.xoftwarex.com` to `zero-downtime-release.sh deploy`, post-switch `/health` or `X-Dentra-Slot` mismatch triggers automatic edge reversal back to the prior active slot.)*

---

## 2. Execute Instant Application Slot Reversal
```bash
ENV_FILE="/etc/dokploy/compose/dentra-staging-cr3whh/code/.env"
./scripts/deploy/zero-downtime-release.sh rollback --env-file "${ENV_FILE}"
```
*(Or specify `--slot blue|green` explicitly; add `--dry-run` to preview.)*

What `rollback` executes:
1. Acquires `flock` deployment lock.
2. Starts `scheduler` on the warm standby slot if paused, waits for all 6 slot services (`app`, `web`, `sse`, `worker`, `notification_worker`, `scheduler`) to confirm Docker `healthy`.
3. Re-verifies standby slot `/up`, `/health` (DB + Migrations + Redis), `/api/v1/health`, `/login`, redacted `APP_KEY`/HMAC SSE parity, and SSE `/healthz`.
4. Atomically writes `active-upstream.conf` (`map $server_port $dentra_active_upstream`) while preserving `.prev`, verifies `nginx -t && nginx -s reload` (zero dropped active requests via `worker_shutdown_timeout 30s`), and confirms `X-Dentra-Slot` points back cleanly (automatically reverting to `.prev` if verification fails).
5. Pauses `scheduler` on the rejected slot cleanly.

---

## 3. One-Time Legacy Topology Reversal (Initial Cutover Window Only)

If an issue occurs during the initial one-time single-stack-to-Blue/Green migration **before** legacy `dentra-staging-cr3whh` containers are removed:
1. Revert `/etc/dokploy/traefik/dynamic/dentra-staging-cr3whh.yml` upstream from `http://dentra_staging_edge:80` back to `http://dentra_staging_web:80`.
2. Stop Blue/Green slots AND `docker-compose.state.yml` (`mysql` and `redis` MUST stop cleanly first so two daemons never mount one volume concurrently).
3. Start legacy `dentra_staging_mysql`, `dentra_staging_redis`, `dentra_staging_app`, `dentra_staging_sse`, `dentra_staging_web`, `dentra_staging_worker`, `dentra_staging_notification_worker`, `dentra_staging_scheduler`.

---

## 4. Post-Rollback Verification Checklist
- `GET /health` -> `HTTP 200`, `X-Dentra-Slot` matches restored slot.
- Active browser sessions remain authenticated via shared Redis `SESSION_DRIVER=redis`.
- Retained Vite chunks (`/build/assets/...`) continue serving `HTTP 200` via `shared_vite_assets`.
- Queue workers and SSE reconnect cleanly (`failed_jobs` remains `0`).
- **Database Rollback Prohibition:** Never run `migrate:rollback` or restore a database snapshot during an application slot rollback unless explicitly assessed and approved in a separate incident recovery plan.
