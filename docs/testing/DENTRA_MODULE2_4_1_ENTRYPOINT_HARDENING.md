# DENTRA V2 — Module 2.4.1 Entrypoint Database Readiness Hardening

**Document ID:** `docs/testing/DENTRA_MODULE2_4_1_ENTRYPOINT_HARDENING.md`
**Phase:** Module 2.4.1 — Priority 6
**Date:** `2026-11-25`
**Status:** **IMPLEMENTED AND LOCALLY VERIFIED**

---

## 1. Root Cause Analysis

In [`docker/php/entrypoint.sh:98-115`](file:///home/zendrick/acprojects/Clinic/docker/php/entrypoint.sh#L98-L115), when `php-fpm` started with `RUN_MIGRATIONS="true"`, the script polled `php artisan db:monitor --max=100` for `MAX_TRIES=30` (`60s`), logged an error to `stderr` if still unreachable (`lines 109-111`), **and then fell straight through without exiting** into `php artisan migrate --force --no-interaction`.

---

## 2. Correction Applied

Updated [`docker/php/entrypoint.sh:100-116`](file:///home/zendrick/projects/Clinic/docker/php/entrypoint.sh#L100-L116):
- Parameterized retry limit cleanly via `MAX_TRIES="${DB_WAIT_MAX_TRIES:-30}"` (preserving `30` x `2s` = `60s` production/staging default).
- Used numeric comparison `[ "$COUNT" -ge "$MAX_TRIES" ]`.
- Added **`exit 1`** inside `if ! php artisan db:monitor --max=100 >/dev/null 2>&1; then` (`line 111`) so container boot aborts cleanly *before* attempting `php artisan migrate --force --no-interaction` when the database is unreachable.
- Verified [`docker-compose.dokploy.yml`](file:///home/zendrick/projects/Clinic/docker-compose.dokploy.yml#L96) sets `RUN_MIGRATIONS: "true"` only on `app` (`php-fpm`), while `worker` (`line 168`) and `scheduler` (`line 236`) both set `RUN_MIGRATIONS: "false"` and execute non-`php-fpm` commands (`php artisan queue:work` / `schedule:run`), preventing accidental worker/scheduler migrations.

---

## 3. Isolated Local Verification Results (`task-64261`)

*(Zero live staging or production database was touched or interrupted.)*

1. **Shell Syntax Check:** `sh -n docker/php/entrypoint.sh` -> exit `0`.
2. **Unreachable DB Simulation:**
   `docker exec -e DB_HOST=127.0.0.1 -e DB_PORT=59999 -e DB_WAIT_MAX_TRIES=1 -e RUN_MIGRATIONS=true dentra-web sh docker/php/entrypoint.sh php-fpm`
   - Output: `==> [Init] Waiting for database at 127.0.0.1:59999 (0/1)...` -> `==> [Init] ERROR: Database unreachable after 1 attempts. Aborting container startup before migrations.`
   - Exit Code: **`ENTRYPOINT_FAILFAST_EXIT=1`** (`migrate --force` never executed).
3. **Worker Non-Migration Simulation:**
   `docker exec -e RUN_MIGRATIONS=false dentra-web sh docker/php/entrypoint.sh echo "WORKER_SKIPPED_MIGRATE_OK"`
   - Output: `WORKER_SKIPPED_MIGRATE_OK`, exit `0` (migrations skipped).
   *(Side effect noted during isolated test inside `/app`: running `entrypoint.sh` stripped dev packages cleanly, immediately restored via `composer install` from `composer.lock` before full PHPUnit regression.)*
