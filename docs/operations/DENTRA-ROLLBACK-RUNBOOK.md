# DENTRA V2 — Zero-Downtime Rollback Runbook

**Principle:** Application rollback switches Edge traffic back to the warm standby slot cleanly **without touching or restoring the MySQL database schema**.

---

## 1. When to Roll Back
Trigger rollback immediately if post-promotion monitoring detects any of:
- `/health` or `/api/v1/health` returning `503` / degraded
- Elevated HTTP `5xx` responses or fatal PHP/JS errors in logs
- Broken authentication, tenant/branch isolation anomaly, SSE failure, or queue job failures

---

## 2. Execute Instant Traffic Reversal
```bash
./scripts/deploy/zero-downtime-release.sh rollback
```
*(Or specify `--slot blue|green` explicitly; add `--dry-run` to preview.)*

What `rollback` executes:
1. Acquires `flock` deployment lock.
2. Starts `scheduler` on the warm standby slot if paused, waits for all 6 slot services (`app`, `web`, `sse`, `worker`, `notification_worker`, `scheduler`) to confirm Docker `healthy`.
3. Re-verifies standby slot `/up`, `/health` (DB + Migrations + Redis), `/api/v1/health`, `/login`, and SSE `/healthz`.
4. Atomically updates `active-upstream.conf` in `edge`, verifies `nginx -t`, runs `nginx -s reload` (zero dropped active requests via `worker_shutdown_timeout 30s`), and confirms `X-Dentra-Slot` points back cleanly.
5. Pauses `scheduler` on the rejected slot cleanly.

---

## 3. Post-Rollback Verification Checklist
- `GET /health` -> `HTTP 200`, `X-Dentra-Slot` matches restored slot.
- Active browser sessions remain authenticated via shared Redis `SESSION_DRIVER=redis`.
- Retained Vite chunks (`/build/assets/...`) continue serving `HTTP 200` via `shared_vite_assets`.
- Queue workers and SSE reconnect cleanly (`failed_jobs` remains `0`).
- **Database Rollback Prohibition:** Never run `migrate:rollback` or restore a database snapshot during an application slot rollback unless explicitly assessed and approved in a separate incident recovery plan.
