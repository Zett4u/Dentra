# DENTRA V2 — Zero-Downtime Deployment Runbook

**Controller:** [zero-downtime-release.sh](file:///tmp/dentra-blue-green-infra/scripts/deploy/zero-downtime-release.sh)  
**Target Topology:** `docker-compose.state.yml` + `docker-compose.edge.yml` + `docker-compose.slot.yml`

---

## 1. Pre-Deployment Checklist (Mandatory Before Every Release)

1. Confirm explicit human approval for the target branch/commit and environment.
2. Confirm clean Git state, CI/tests passing, and zero destructive migrations in `database/migrations/` beyond current deployed SHA.
3. Verify stateful backup baseline (`mysqldump --single-transaction --routines --triggers --events` + `app_storage` archive) on host prior to any schema change.
4. Validate static infrastructure guards (`--dry-run` is read-only):
   ```bash
   ./scripts/deploy/zero-downtime-release.sh guard-check
   ```

---

## 2. Step-by-Step Zero-Downtime Promotion

### Step 1: Build Immutable Application Image Tagged with Exact Release SHA
```bash
RELEASE_SHA="$(git rev-parse --short=12 HEAD)"
docker build --build-arg BUILD_REV="${RELEASE_SHA}" -t "dentra-app:${RELEASE_SHA}" -f docker/php/Dockerfile .
```

### Step 2: Dry-Run Guard & Migration Check
```bash
./scripts/deploy/zero-downtime-release.sh deploy \
  --sha "${RELEASE_SHA}" \
  --image "dentra-app:${RELEASE_SHA}" \
  --dry-run
```
- If `php artisan migrate:status --pending` shows pending migrations, inspect every pending file cleanly for expand-and-contract compatibility, execute approved pre-cutover `php artisan migrate --force` (after DB backup), or pass `--migrations-approved` only after explicit human sign-off. Destructive DDL (`dropColumn`, `Schema::drop`, `renameColumn`, `DROP TABLE/COLUMN`) is **automatically blocked**.

### Step 3: Boot Inactive Slot, Verify Readiness, Smoke Test & Atomically Promote
```bash
./scripts/deploy/zero-downtime-release.sh deploy \
  --sha "${RELEASE_SHA}" \
  --image "dentra-app:${RELEASE_SHA}" \
  --smoke-cmd 'docker exec "$(docker compose -f docker-compose.edge.yml ps -q edge)" wget -q -O- "http://web-${TARGET_SLOT}:80/login" | grep -qi "html"'
```
What the controller guarantees automatically:
1. Acquires `flock` deploy lock (prevents concurrent deployments).
2. Validates `BUILD_REV` inside `"dentra-app:${RELEASE_SHA}"` matches `--sha`.
3. Starts ONLY the inactive slot (`green` if `blue` is active, or vice versa) while active traffic remains uninterrupted.
4. Waits for `app`, `web`, `sse`, `worker`, `notification_worker`, and `scheduler` Docker healthchecks to pass.
5. Probes inactive slot `/up`, `/health` (DB + Migrations + Redis), `/api/v1/health`, `/login`, SSE `/healthz`, and scans logs for fatal/SQL errors.
6. Runs `--smoke-cmd` before changing traffic routing.
7. Atomically writes `active-upstream.conf`, runs `nginx -t && nginx -s reload` inside `edge`, and confirms `X-Dentra-Slot` reflects the promoted slot.
8. Triggers `php artisan queue:restart` and pauses standby `scheduler` while leaving the previous slot's `web`/`app`/`sse`/`worker` **warm** for instant rollback.

---

## 3. Post-Deployment Monitoring & Deferred Asset Pruning

Monitor for at least the stabilization window:
- `GET /health` & `GET /api/v1/health` (`HTTP 200`, `status: ok`)
- Active container health (`./scripts/deploy/zero-downtime-release.sh status`)
- Application/worker logs (`laravel.log`, queue `failed_jobs`, SSE connections)

Once stable beyond browser asset retention window (`72h` default):
```bash
# Dry-run first:
./scripts/deploy/zero-downtime-release.sh prune-assets --retain-hours 72 --dry-run
# Execute prune (never deletes files referenced by active Blue/Green manifest.json):
./scripts/deploy/zero-downtime-release.sh prune-assets --retain-hours 72
```
