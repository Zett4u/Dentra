# DENTRA V2 — Final Pre-Deployment Owner Review and Evidence Verification

**Review Date:** 2026-11-25 15:00+08:00  
**Mode:** Strictly Read-Only Review (`0` deployments, `0` migrations, `0` code/compose/DB edits, `0` commits/pushes, `0` container restarts, `0` test executions)  
**Target Release:** Branch `staging` at `91e4961e410dc4adb951094e8484337cd9cb7f68`

---

## 1. Executive Verdict

**Final Verdict:** **`NOT READY — BLOCKERS REMAIN`**

While the local code, security hardening, and automated backend/frontend test evidence at `91e4961e410dc4adb951094e8484337cd9cb7f68` are strong, **live staging deployment must remain on hold** due to:
1. Unverified live staging MySQL `8.4` runtime setting (`log_bin_trust_function_creators=1`) and `TRIGGER` grants (`FINDING-SQL-01`),
2. An incorrect hardcoded Docker volume path in the draft runbook's `app_storage` backup command plus missing disk/GTID/row-count guards (`FINDING-BKP-01`),
3. Unexecuted Gate 2 staging backup and isolated scratch restore drill (`BLK-STG-02`),
4. Missing negative/integration assertions (`FINDING-INT-01`), and
5. Unexecuted post-closure Playwright acceptance and staging-env incompatibility of `/dev/session-login` fixtures (`FINDING-PW-01`).

---

## 2. Release Identity Evidence

| Check | Observed Value | Status |
| :--- | :--- | :--- |
| Current Branch | `staging` | **PASS** |
| Local `HEAD` | `91e4961e410dc4adb951094e8484337cd9cb7f68` | **PASS** |
| Remote `origin/staging` | `91e4961e410dc4adb951094e8484337cd9cb7f68` (`DIV=0 0`) | **PASS** (Antigravity-verified; owner has not independently verified remote) |
| Working Tree | `NON_EVIDENCE_DIRTY=1` (`docs/deployment/DENTRA_V2_STAGING_DEPLOYMENT_RUNBOOK.md` untracked; `0` source/test/config edits) | **PASS** |
| Lockfiles | `composer.lock`, `package-lock.json`, `pnpm-lock.yaml` present | **PASS** |
| Excluded Evidence | `98` PNGs under `docs/testing/evidence/` remain outside Git | **PASS** |

---

## 3. Migration Safety Findings

- **`FINDING-MIG-01` (Severity: Medium — Status: `RESOLVED IN DOCUMENTATION`) — Non-atomic DDL + Backfill in Migration `000001`**
  - **Evidence:** [`2026_11_25_000001_harden_central_identity_origin_and_audit_attribution.php`](file:///home/zendrick/projects/Clinic/database/migrations/2026_11_25_000001_harden_central_identity_origin_and_audit_attribution.php#L12-L85) executes `Schema::table` DDL (`lines 13–22`) before running `DB::table('users')->update(...)` backfill (`lines 25–85`). In MySQL `8.4`, DDL causes an implicit commit, so a failure mid-backfill would leave `subject_user_id` and `auth_origin` added without a `migrations` row.
  - **Resolution:** Documented 7-scenario Migration Failure & Recovery Matrix and explicit DB Rollback Decision Tree in [`DENTRA_V2_STAGING_DEPLOYMENT_RUNBOOK.md`](file:///home/zendrick/projects/Clinic/docs/deployment/DENTRA_V2_STAGING_DEPLOYMENT_RUNBOOK.md#L106-L124), requiring Gate 2 backup restoration (not `migrate:rollback`) for any `000001` DDL/backfill failure.
  - **Owner Approval Required:** Yes (Gate 2 + Gate 3).

- **`FINDING-MIG-02` (Severity: Low — Status: `RESOLVED IN DOCUMENTATION`) — Intentionally Guarded Rollback in `000001` vs. Clean Trigger Rollback in `000002`**
  - **Evidence:** [`2026_11_25_000001...php`](file:///home/zendrick/projects/Clinic/database/migrations/2026_11_25_000001_harden_central_identity_origin_and_audit_attribution.php#L90-L103) throws `RuntimeException` on `down()` in non-testing environments if any `central_sso` user lacks an `external_identities` row. Conversely, [`2026_11_25_000002...php`](file:///home/zendrick/projects/Clinic/database/migrations/2026_11_25_000002_enforce_immutable_central_auth_origin_trigger.php#L12-L48) is driver-gated (`mysql` only; SQLite safely skips), idempotent (`DROP TRIGGER IF EXISTS`), and `down()` removes only `trg_users_immutable_central_auth_origin` while `User::booted()` preserves Eloquent-level immutability.
  - **Resolution:** Documented explicit separation between `000002` rollback (`migrate:rollback --step=1`) and `000001` recovery (Gate 2 backup restore).
  - **Owner Approval Required:** Yes (for any DB restore).

---

## 4. Backup and Recovery Findings

- **`FINDING-BKP-01` (Severity: High — Status: `RESOLVED IN DOCUMENTATION / REQUIRES LIVE OWNER VERIFICATION`) — Hardcoded Volume Path Mismatch & Missing Backup Pre-Checks**
  - **Evidence:** [`docker-compose.dokploy.yml`](file:///home/zendrick/projects/Clinic/docker-compose.dokploy.yml#L10,L352) defines `name: dentra_staging` and logical volume `app_storage` (mounted at `/var/www/html/storage`), not `dentra_staging_app_storage` unconditionally if Dokploy overrides `-p`.
  - **Resolution:** Updated [`DENTRA_V2_STAGING_DEPLOYMENT_RUNBOOK.md`](file:///home/zendrick/projects/Clinic/docs/deployment/DENTRA_V2_STAGING_DEPLOYMENT_RUNBOOK.md#L48-L103) with dynamic `docker inspect` / `docker volume ls` discovery, `df -h` disk check, atomic `.tmp` backup staging, SHA-256 verification, `tar -czpf` permission preservation, `--set-gtid-purged=OFF` evaluation, and 5-table pre/post-restore row-count verification in an isolated scratch DB/dir. Live Gate 2 drill remains unexecuted.
  - **Owner Approval Required:** Yes (Gate 2).

- **Rollback Sufficiency Assessment (`5` Failure Modes):**
  1. *Application-only failure:* Image rollback + `optimize:clear` + worker restart is sufficient.
  2. *Trigger migration (`000002`) failure:* `migrate:rollback --step=1` (drops only trigger) + image rollback is sufficient; `User::booted()` remains active.
  3. *Data backfill (`000001`) failure:* `migrate:rollback` is **insufficient/blocked** (`FINDING-MIG-02`) — requires isolated Gate 2 DB restore procedure.
  4. *Database corruption:* Requires approved Gate 2 DB + `app_storage` restore procedure.
  5. *Partial deployment failure:* Freeze writes, verify `migrate:status`, and either complete forward or restore Gate 2 snapshot under owner approval.

---

## 5. MySQL Configuration Findings

- **`FINDING-SQL-01` (Severity: Medium — Status: `REQUIRES LIVE OWNER VERIFICATION`) — Config File Validated, Live Staging Runtime Unverified**
  - **Evidence:** [`docker-compose.dokploy.yml`](file:///home/zendrick/projects/Clinic/docker-compose.dokploy.yml#L271-L287) specifies `image: mysql:8.4`, `--log-bin-trust-function-creators=1` (`line 280`), and `MYSQL_USER: ${DB_USERNAME:-dentra_staging_user}` (`line 286`, no `SUPER`). Live staging MySQL runtime variables and grants have not been queried.
  - **Resolution:** Runbook Section 3 now specifies exact read-only `SHOW VARIABLES`, `SHOW GRANTS`, and `SHOW TRIGGERS` checks distinguishing Compose config, running container, and live MySQL runtime. Live execution by owner still required (Gate 1).
  - **Owner Approval Required:** Yes (Gate 1).

---

## 6. Security and Integration Test Gaps

- **`FINDING-INT-01` (Severity: Medium — Status: `RESOLVED IN DOCUMENTATION / REQUIRES LIVE OWNER VERIFICATION`) — Negative & Privilege-Boundary Assertions Added**
  - **Evidence:** [`HealthCheckController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Api/V1/HealthCheckController.php#L22-L39) checks both DB (`migrations`/`tenants`) and Redis (`ping()`). Runbook Section 7 now includes all 9 positive + negative synthetic checks (tampered OIDC state, invalid nonce/JWKS, forged Ed25519 webhook, M2M invalid credentials, `central_sso` `POST /app/profile/password` rejection, `/dev/session-login` `404`, `/api/v1/health` DB+Redis). Live execution post-deploy still required (Gates 4–5).
  - **Owner Approval Required:** Yes (Gates 4–5).

---

## 7. Playwright Coverage Gaps

- **`FINDING-PW-01` (Severity: Medium — Status: `RESOLVED IN DOCUMENTATION / REQUIRES LIVE OWNER VERIFICATION`) — Isolated `APP_ENV=testing` QA Configuration Documented**
  - **Evidence:** [`01-auth-onboarding-unpaid-subscription.spec.ts`](file:///home/zendrick/projects/Clinic/tests/e2e/modules/01-auth-onboarding-unpaid-subscription.spec.ts#L167-L185) uses `/dev/session-login` (hard-blocked `404` in `APP_ENV=staging`), and local WSL lacks `libnspr4.so`/`libnss3.so`.
  - **Resolution:** Runbook Section 8 now specifies an isolated `APP_ENV=testing` QA target with synthetic users/subscriptions, dedicated test DB reset/cleanup, Chromium-capable runner, and 6-viewport coverage without ever re-enabling `/dev/session-login` in staging. Execution on a Chromium-capable QA host still required (Gate 6).
  - **Owner Approval Required:** Yes (Gate 6).

---

## 8. Remaining Blockers & Exact Owner Actions Required

1. **Gate 1 (`FINDING-SQL-01`):** Verify live staging MySQL `log_bin_trust_function_creators = ON` and `dentra_staging_user` has `TRIGGER` without `SUPER`.
2. **Gate 2 (`FINDING-BKP-01`):** Correct the `app_storage` volume discovery command in the runbook, execute the staging DB + storage backup, and complete an isolated scratch restore drill with row-count verification.
3. **Gate 6 (`FINDING-PW-01`):** Execute post-closure Playwright (`01-auth...` & `02-context...`) on a host with Chromium OS libraries against an `APP_ENV=testing` QA target.
4. **Gate 3 (`BLK-STG-01`):** Issue explicit owner authorization only after Gates 1–2 pass.

---

## 9. Final Deployment Recommendation

**HOLD DEPLOYMENT (`NOT READY — BLOCKERS REMAIN`).** Keep `origin/staging` frozen at `91e4961e410dc4adb951094e8484337cd9cb7f68` until `FINDING-BKP-01` is corrected in the runbook, Gate 1 (live staging MySQL check) and Gate 2 (verified backup + scratch restore drill) are completed, and explicit owner authorization is granted.
