# DENTRA V2 — Zero-Downtime Deployment Runbook

**Controller:** [zero-downtime-release.sh](file:///tmp/dentra-blue-green-infra/scripts/deploy/zero-downtime-release.sh)  
**Target Topology:** `docker-compose.state.yml` + `docker-compose.edge.yml` + `docker-compose.slot.yml`

---

## 1. Pre-Deployment Checklist (Mandatory Before Every Release)

1. Confirm explicit human approval for the target branch/commit and environment.
2. Confirm clean Git state, CI/tests passing, and zero unapproved destructive migrations in `database/migrations/`.
3. Verify stateful backup baseline (`mysqldump --single-transaction --routines --triggers --events` + `app_storage` archive) on host prior to any schema change.
4. Validate runtime env contract and static infrastructure guards (`--dry-run` is strictly read-only and never prints secret values):
   ```bash
   ENV_FILE="/etc/dokploy/compose/dentra-staging-cr3whh/code/.env"
   ./scripts/deploy/zero-downtime-release.sh verify-env --env-file "${ENV_FILE}"
   ./scripts/deploy/zero-downtime-release.sh guard-check --env-file "${ENV_FILE}"
   ```

---

## 2. Step-by-Step Zero-Downtime Promotion

### Step 1: Build Immutable Application Image Tagged with Exact Release SHA
```bash
RELEASE_SHA="$(git rev-parse --short=12 HEAD)"
docker build --build-arg BUILD_REV="${RELEASE_SHA}" -t "dentra-app:${RELEASE_SHA}" -f docker/php/Dockerfile .
```

### Step 2: Dry-Run Guard, External Volume & Migration Check
```bash
./scripts/deploy/zero-downtime-release.sh deploy \
  --sha "${RELEASE_SHA}" \
  --image "dentra-app:${RELEASE_SHA}" \
  --env-file "${ENV_FILE}" \
  --dry-run
```
- Confirms `DENTRA_MYSQL_VOLUME`, `DENTRA_REDIS_VOLUME`, and `DENTRA_STORAGE_VOLUME` resolve identically to the intended external volumes across `state` and both slots, checks Traefik router isolation, validates env keys (`SET:sha8=<8hex>`), and inspects pending migrations. Destructive DDL (`dropColumn`, `Schema::drop`, `renameColumn`, `DROP TABLE/COLUMN`) is **automatically blocked**.

### Step 3: Boot Inactive Slot, Verify Readiness, Smoke Test & Atomically Promote
```bash
./scripts/deploy/zero-downtime-release.sh deploy \
  --sha "${RELEASE_SHA}" \
  --image "dentra-app:${RELEASE_SHA}" \
  --env-file "${ENV_FILE}" \
  --smoke-cmd 'docker exec "$(docker compose --env-file "$DENTRA_ENV_FILE" -f docker-compose.edge.yml ps -q edge)" wget -q -O- "http://web-${TARGET_SLOT}:80/login" | grep -qi "html"'
```
What the controller guarantees automatically:
1. Acquires `flock` deploy lock (prevents concurrent deployments; OS releases lock cleanly if caller dies).
2. Validates external volumes exist on Docker host and `BUILD_REV` inside `"dentra-app:${RELEASE_SHA}"` matches `--sha`.
3. Starts ONLY the inactive slot (`green` if `blue` is active, or vice versa) while active traffic remains uninterrupted.
4. Waits for `app`, `web`, `sse`, `worker`, `notification_worker`, and `scheduler` Docker healthchecks to pass.
5. Probes inactive slot `/up`, `/health` (DB + Migrations + Redis), `/api/v1/health`, `/login`, SSE `/healthz`, verifies redacted `APP_KEY` / HMAC `SSE_SECRET` parity (`sha8`), and scans logs for fatal/SQL errors.
6. Runs `--smoke-cmd` before changing traffic routing.
7. Atomically writes `map` config into `active-upstream.conf` (saving `.prev`), runs `nginx -t && nginx -s reload` inside `edge`, and confirms `X-Dentra-Slot` reflects the promoted slot — automatically restoring `.prev` on any reload or header check failure.
8. Triggers `php artisan queue:restart` and pauses standby `scheduler` while leaving the previous slot's `web`/`app`/`sse`/`worker` **warm** for instant rollback.

---

## 3. Initial Cold Bootstrap (`init-state`, Scheduled Cutover Only)

For initial single-stack-to-Blue/Green host setup (never during routine deploys):
```bash
./scripts/deploy/zero-downtime-release.sh init-state --env-file "${ENV_FILE}"
```
- Fails closed unless legacy MySQL/Redis containers mounting `DENTRA_MYSQL_VOLUME` / `DENTRA_REDIS_VOLUME` are already stopped (`check_no_concurrent_db_mount`), creates/chowns only `shared_vite_assets`, starts `state` (`mysql`, `redis`) and `edge`.

---

## 4. Post-Deployment Monitoring & Deferred Asset Pruning

Monitor for at least the stabilization window:
- `GET /health` & `GET /api/v1/health` (`HTTP 200`, `status: ok`, expected `X-Dentra-Slot`)
- Active container health (`./scripts/deploy/zero-downtime-release.sh status --env-file "${ENV_FILE}"`)
- Application/worker logs (`laravel.log` owned `www-data:www-data`, queue `failed_jobs`, SSE connections)

Once stable beyond browser asset retention window (`72h` default):
```bash
./scripts/deploy/zero-downtime-release.sh prune-assets --retain-hours 72 --env-file "${ENV_FILE}" --dry-run
./scripts/deploy/zero-downtime-release.sh prune-assets --retain-hours 72 --env-file "${ENV_FILE}"
```
