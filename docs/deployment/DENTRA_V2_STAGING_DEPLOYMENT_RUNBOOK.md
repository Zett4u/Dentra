# DENTRA V2 — Controlled Staging Deployment Preparation & Execution Runbook

**Prepared:** 2026-11-25 15:05+08:00  
**Revision:** Runbook Remediation & Recovery Safety Revision (`FINDING-BKP-01`, `MIG-01/02`, `SQL-01`, `INT-01`, `PW-01`)  
**Preparation Verdict:** **`DOCUMENTATION REMEDIATION COMPLETE — LIVE GATES STILL REQUIRED`**  
**Deployment Status:** **NOT AUTHORIZED — DO NOT DEPLOY WITHOUT EXPLICIT OWNER APPROVAL**

> [!IMPORTANT]
> **Provenance Notice:** All local verification results (`911/911` PHPUnit, `291/291` Vitest, `0` TypeScript errors, `3588`-module Vite build, MySQL `8.4.11` trigger tests) and Git remote checks (`origin/staging` at `91e4961e410dc4adb951094e8484337cd9cb7f68`) were produced by the Antigravity engineering workflow. The owner has not independently verified the GitHub remote or Dokploy host directly.

---

## 1. Release Identity

| Attribute | Verified Value |
| :--- | :--- |
| **Repository** | `Clinic` / DENTRA V2 |
| **Branch** | `staging` |
| **Expected Commit (`HEAD`)** | `91e4961e410dc4adb951094e8484337cd9cb7f68` |
| **Expected Remote (`origin/staging`)** | `91e4961e410dc4adb951094e8484337cd9cb7f68` (`0` ahead, `0` behind) |
| **Release Commits** | `64a1551768d95e6ea423be6943c16d5cf87fe6ad` (Group 4a, 18 files)<br>`723c526fc910481417b6c8bc5d5ac5adf19d83fc` (Group 4b, 16 files)<br>`91e4961e410dc4adb951094e8484337cd9cb7f68` (Group 4c, 76 files) |
| **Lockfiles Present** | `composer.lock`, `package-lock.json`, `pnpm-lock.yaml` |
| **Excluded Evidence** | `98` PNGs under `docs/testing/evidence/` (never committed/pushed) |

---

## 2. Deployment Readiness Matrix

| Gate | Item | Classification | Evidence / Notes |
| :--- | :--- | :--- | :--- |
| **Gate 0** | Release commits on `origin/staging` (`91e4961`) | **PASS** | Local & remote synchronized (`DIV=0 0`) |
| **Gate 0** | Local regression (`911` PHPUnit, `291` Vitest, `0` TS, `3588` Vite, `3/3` trigger) | **PASS** | Persisted post-edit outputs verified |
| **Gate 1** | Live staging MySQL `8.4`, `log_bin_trust_function_creators=1`, `TRIGGER` (no `SUPER`) | **NOT VERIFIED** | Requires live read-only owner check on staging MySQL (`FINDING-SQL-01`) |
| **Gate 2** | Staging DB + `app_storage` backup & isolated scratch restore drill | **NOT VERIFIED** | Requires live execution with dynamic volume discovery & row-count proof (`FINDING-BKP-01`) |
| **Gate 3** | Owner deployment & migration authorization (`BLK-STG-01`) | **OWNER APPROVAL REQUIRED** | Note: `docker-compose.dokploy.yml:96` sets `RUN_MIGRATIONS: "true"`, so Gates 1–2 MUST pass before container start |
| **Gate 4** | Extended security & integration checklist (positive + negative cases) | **NOT VERIFIED** | Requires live staging execution with synthetic accounts (`FINDING-INT-01`) |
| **Gate 5** | TLS, Redis, workers, scheduler, `/dev/session-login` 404, `/up`, `/api/v1/health` | **NOT VERIFIED** | Requires live staging verification |
| **Gate 6** | Isolated Playwright QA (`APP_ENV=testing`, Chromium-capable host, 6 viewports) | **BLOCKED** (local WSL) | WSL lacks `libnspr4.so`/`libnss3.so`; `/dev/session-login` is `404` in `staging` (`FINDING-PW-01`) |

---

## 3. MySQL `8.4` Read-Only Verification Plan (`FINDING-SQL-01`)

Distinguish three layers clearly before Gate 3:
1. **Docker Compose Configuration (Verified in File):** [`docker-compose.dokploy.yml`](file:///home/zendrick/projects/Clinic/docker-compose.dokploy.yml#L271-L287) specifies `image: mysql:8.4`, `--log-bin-trust-function-creators=1` (`line 280`), and `MYSQL_USER: ${DB_USERNAME:-dentra_staging_user}` (`line 286`, no `SUPER`).
2. **Running Container Configuration (Not Verified):** If `dentra_staging_mysql` was created before `line 280` existed, or if Dokploy uses an external MySQL host, the running process may not have `--log-bin-trust-function-creators=1`.
3. **Live MySQL Runtime Values (Owner Read-Only Checks Required Before Gate 3):**
   ```sql
   SHOW VARIABLES WHERE Variable_name IN ('version', 'log_bin', 'log_bin_trust_function_creators');
   SHOW GRANTS FOR 'dentra_staging_user'@'%';
   SHOW TRIGGERS LIKE 'users';
   ```
   - **Pass Criteria:** `version` is `8.4.x`; `log_bin_trust_function_creators` is `ON`; `dentra_staging_user` has `TRIGGER` (or `ALL PRIVILEGES ON dentra_staging.*`) and **NO `SUPER`**; `trg_users_immutable_central_auth_origin` does not conflict.
   - **If `OFF`:** Infrastructure owner (DBA/root) must configure `SET PERSIST log_bin_trust_function_creators = 1;` (or recreate MySQL after Gate 2 backup) — never grant `SUPER` to `dentra_staging_user`.

---

## 4. Volume Discovery, Backup & Isolated Scratch Restore Procedure (`FINDING-BKP-01`)

### A. Compose Volume Naming & Dynamic Discovery
- **Compose Project Name (`docker-compose.dokploy.yml:10`):** `name: dentra_staging`
- **Logical Volume Name (`docker-compose.dokploy.yml:352`):** `app_storage`
- **Expected Docker Volume Name:** `dentra_staging_app_storage` (unless Dokploy overrides `-p <project_slug>`).
- **Mandatory Pre-Backup Discovery (Never Guess):**
  ```bash
  # 1. Discover exact mounted volume name and host path from the live container:
  docker inspect dentra_staging_web --format '{{range .Mounts}}{{if eq .Destination "/var/www/html/storage"}}{{.Type}} {{.Name}} -> {{.Source}}{{end}}{{end}}'
  # Cross-check by Compose volume label:
  docker volume ls --filter label=com.docker.compose.volume=app_storage --format '{{.Name}}'
  # 2. Verify available disk space before writing backups (require >= 2x DB+storage size free):
  df -h /backups
  ```

### B. Atomic Backup & Checksum Verification (Pre-Deploy)
Write to `.tmp` first and rename only on `exit 0` so an interrupted backup is never treated as valid:

1. **Staging Database Dump:**
   - `--set-gtid-purged=OFF`: Appropriate when dumping from MySQL `8.4` for isolated scratch restoration where GTID replication state is not being cloned; avoids `SUPER` / `SET_ANY_DEFINER` errors on restore. *(Limitation: omits GTID purged metadata, which is not needed for standalone scratch verification.)*
   ```bash
   TS=$(date +%Y%m%d_%H%M%S)
   docker exec dentra_staging_mysql sh -c 'mysqldump --single-transaction --routines --triggers --events --set-gtid-purged=OFF -u root -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"' \
     | gzip > "/backups/dentra_staging_${TS}.sql.gz.tmp" \
     && mv "/backups/dentra_staging_${TS}.sql.gz.tmp" "/backups/dentra_staging_${TS}.sql.gz"
   sha256sum "/backups/dentra_staging_${TS}.sql.gz" > "/backups/dentra_staging_${TS}.sql.gz.sha256"
   sha256sum -c "/backups/dentra_staging_${TS}.sql.gz.sha256"
   ```
2. **`app_storage` Volume Archive (Preserving Ownership & Permissions via Read-Only Mount):**
   ```bash
   VOL_NAME=$(docker inspect dentra_staging_web --format '{{range .Mounts}}{{if eq .Destination "/var/www/html/storage"}}{{.Name}}{{end}}{{end}}')
   docker run --rm -v "${VOL_NAME}:/source:ro" -v /backups:/backups alpine \
     sh -c "tar -czpf /backups/dentra_app_storage_${TS}.tar.gz.tmp -C /source . && mv /backups/dentra_app_storage_${TS}.tar.gz.tmp /backups/dentra_app_storage_${TS}.tar.gz"
   sha256sum "/backups/dentra_app_storage_${TS}.tar.gz" > "/backups/dentra_app_storage_${TS}.tar.gz.sha256"
   sha256sum -c "/backups/dentra_app_storage_${TS}.tar.gz.sha256"
   ```

### C. Pre-Backup vs. Isolated Scratch Restore Verification
> [!CAUTION]
> Never restore over the active `dentra_staging` database or live `app_storage` volume.

1. Record pre-backup row counts (RPO baseline timestamp `$TS`):
   ```sql
   SELECT 'users' AS tbl, COUNT(*) AS cnt FROM users
   UNION ALL SELECT 'tenants', COUNT(*) FROM tenants
   UNION ALL SELECT 'invoices', COUNT(*) FROM invoices
   UNION ALL SELECT 'payment_transactions', COUNT(*) FROM payment_transactions
   UNION ALL SELECT 'security_audit_events', COUNT(*) FROM security_audit_events;
   ```
2. Restore `.sql.gz` into an isolated scratch DB (`dentra_staging_restore_drill`) and verify all 5 table counts match pre-backup counts, plus `SHOW TRIGGERS` / `SHOW ROUTINES`.
3. Extract `.tar.gz` into `/tmp/dentra_storage_drill_${TS}` (`tar -xzpf ...`), verify file count and ownership (`ls -la`), record **RTO** (restore duration) and **RPO** (`$TS`), then clean up scratch DB and `/tmp/dentra_storage_drill_${TS}`.

---

## 5. Migration Failure & Recovery Matrix (`FINDING-MIG-01`, `FINDING-MIG-02`)

Because MySQL `8.4` DDL (`Schema::table`) causes an **implicit commit**, Laravel cannot wrap DDL + DML backfill in a single atomic transaction, and `2026_11_25_000001` intentionally blocks `down()` in non-testing environments if `central_sso` users lack `external_identities` rows.

| Scenario | Expected DB State | Laravel `migrations` Row | Partial Schema / Data? | Normal `migrate:rollback` Safe? | Gate 2 DB Restore Required? | Owner Approval |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **1. Failure before `000001` begins** | Unchanged | None for `000001`/`000002` | No | N/A (nothing applied) | No | No |
| **2. Failure after `000001` DDL, before backfill** | `subject_user_id` & `auth_origin` (`NULL`) exist | Not recorded | **Yes (Schema)** | **No** (partial state; `000001` not recorded) | **Yes** (or inspect & restore Gate 2 dump) | **Yes** |
| **3. Failure during `000001` backfill** | `auth_origin` partially populated, some `NULL` | Not recorded | **Yes (Schema + Data)** | **No** (`down()` throws `RuntimeException` if orphaned `central_sso` exists) | **Yes (Mandatory)** | **Yes** |
| **4. Failure after `000001`, before `000002`** | `000001` complete; `trg_users_immutable_central_auth_origin` absent | `000001` recorded | No (`000001` complete; Eloquent immutability active) | **No** (`000001` `down()` blocked) | Only if aborting release; otherwise fix Gate 1 & run `000002` | **Yes** |
| **5. Failure during `000002` trigger creation** (e.g. `1419`) | `000001` complete; trigger absent | `000001` recorded; `000002` not recorded | No | N/A (`000002` failed cleanly) | No (fix Gate 1 `log_bin_trust_function_creators=1` & re-run `migrate`) | **Yes** |
| **6. Failure after both `000001` & `000002` complete** | Both complete; trigger active | Both recorded | No | `000002` `down()` is safe (drops only trigger); `000001` `down()` blocked | Yes if reverting `000001` schema/backfill | **Yes** |
| **7. App failure after successful migrations** | Both migrations complete | Both recorded | No | App image rollback only (keep `000001`/`000002` if backward-compatible, or restore Gate 2 DB) | Only if reverting schema | **Yes** |

### Explicit Database Rollback Decision Tree
1. **App-only regression (schema compatible):** Roll back container image + `php artisan optimize:clear` + restart worker; keep `000001`/`000002` in place.
2. **Trigger-only issue (`000002`):** Run `php artisan migrate:rollback --step=1 --force` (drops only `trg_users_immutable_central_auth_origin`; Eloquent `User::booted()` remains active).
3. **Any `000001` DDL/backfill anomaly or full schema revert:** **Do NOT run `migrate:rollback` on `000001`.** Freeze writes and restore the verified Gate 2 pre-deployment MySQL backup under explicit owner approval.

---

## 6. Sequential Deployment & Abort Checkpoints

1. **Pre-Checks:** Confirm `origin/staging == 91e4961e410dc4adb951094e8484337cd9cb7f68`, `GET /up` & `GET /api/v1/health` baseline.
2. **Gate 1 (Mandatory Pre-Deploy):** Verify live staging MySQL `8.4` `log_bin_trust_function_creators = ON` and `dentra_staging_user` `TRIGGER` grant (no `SUPER`). **Abort if `OFF` or `SUPER` is present.**
3. **Gate 2 (Mandatory Pre-Deploy):** Execute atomic DB + `app_storage` backup, verify SHA-256 checksums, and pass isolated scratch restore drill with matching row counts. **Abort if restore drill fails.**
4. **Gate 3 (`OWNER APPROVAL REQUIRED`):** Deploy `91e4961` via Dokploy (note: `RUN_MIGRATIONS: "true"` runs `000001` and `000002` on boot; verify via `php artisan migrate:status` and `SHOW TRIGGERS LIKE 'users'`), run `optimize:clear`, `config:cache`, `route:cache`, restart `dentra_staging_worker`, verify `dentra_staging_scheduler` logs, `/up`, and `/api/v1/health`.

---

## 7. Extended Security & Integration Acceptance Checklist (`FINDING-INT-01`)

Use **synthetic QA accounts and synthetic subscription records only** (zero real patient data):
1. **Valid OIDC Login:** Complete `/auth/xoftware-redirect` -> callback -> verify `oauth.callback.succeeded` (`actor_id = subject_user_id`) and `users.auth_origin = 'central_sso'`.
2. **Tampered OIDC `state` Rejection:** Submit mismatched `state` to `/auth/xoftware-callback` -> must fail closed to `/login` with `INVALID_OAUTH_STATE` and zero session creation.
3. **Invalid `nonce` / Invalid JWKS Signature Rejection:** Verify callback rejects tampered/untrusted JWT signatures and `nonce` mismatches.
4. **Valid Signed Webhook vs. Forged Ed25519 Webhook:** Valid signed subscription webhook updates `TenantSubscription`; forged Ed25519 signature returns `401`/`403` with zero state change.
5. **M2M Invalid Credential Rejection:** Request M2M endpoint with invalid/missing bearer token -> must return `401`/`403`.
6. **Subscription-State Enforcement:** Verify `active`, `trial`, `grace`, `suspended` (read-only), and `expired` (read-only) enforcement.
7. **`central_sso` Password Change Rejection:** Authenticated synthetic `central_sso` user posting to `POST /app/profile/password` -> must return validation error and log `user.password.update_rejected`.
8. **`/dev/session-login` Hard-Block:** `POST https://clinicstaging.xoftwarex.com/dev/session-login` -> **must return `404`**.
9. **`/api/v1/health` Depth Check:** Confirm JSON response verifies **both** `database` and `redis` connectivity (plus `/up` HTTP `200`, TLS certificate validity, `dentra_staging_worker` job execution, and `dentra_staging_scheduler` heartbeat).

---

## 8. Isolated Playwright QA Plan (`FINDING-PW-01`)

Because [`01-auth-onboarding-unpaid-subscription.spec.ts`](file:///home/zendrick/projects/Clinic/tests/e2e/modules/01-auth-onboarding-unpaid-subscription.spec.ts#L167-L185) and `02-context-rbac-verification-entitlements.spec.ts` use `POST /dev/session-login` (which is **permanently `404` in `APP_ENV=staging`**), post-closure Playwright must run against an **isolated `APP_ENV=testing` QA target**, never by re-enabling `/dev/session-login` in staging:

- **Environment:** Isolated `APP_ENV=testing` app container + dedicated `clinic_v2_testing` (or `clinic_v2_qa_test`) DB; zero connection to production or live staging data.
- **Data & Cleanup:** Synthetic users & synthetic subscription states only; reset/re-seed QA DB cleanly before/after run (`php artisan migrate:fresh --seed` on the isolated QA DB only).
- **Runner & Coverage:** Linux/Windows/CI host with Chromium OS libraries (`libnspr4.so`, `libnss3.so`) installed (`PLAYWRIGHT_BASE_URL=http://<qa-host>:<port>`), executing both specs across all `6` viewports (`360x800`, `390x844`, `430x932`, `768x1024`, `1024x768`, `1440x900`), authentication, RBAC, and subscription states.

---

## 9. Evidence Retention & Final Stop Condition

- Retain all Gate 1–6 logs, SHA-256 files, scratch restore row-count outputs, and Playwright reports under `docs/testing/` (never commit credentials, PHI, or `.png` artifacts).
- **Current State:** Module 1 and Module 2 remain frozen at `91e4961e410dc4adb951094e8484337cd9cb7f68`. Await explicit owner authorization for Gates 1–3.
