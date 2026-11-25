# DENTRA V2 — Final Pre-Deployment Staging Readiness Audit

**Audit Date:** 2026-11-25 14:40+08:00  
**Mode:** Strictly Read-Only Pre-Deployment Audit (`0` source/test/DB/env edits, `0` commits, `0` pushes, `0` deployments)  
**Target Release:** Branch `staging` at `91e4961e410dc4adb951094e8484337cd9cb7f68`

---

## 1. Executive Verdict

**Final Verdict:** **`READY WITH DOCUMENTED LIMITATIONS`**

The code, security controls, migrations, and local automated test suite (`911/911` PHPUnit, `291/291` Vitest, `0` TypeScript errors, `3588`-module Vite build, MySQL `8.4.11` trigger verified locally) are release-ready on `origin/staging`. However, live staging deployment **must remain gated** until:
1. Staging MySQL `8.4` is configured with `log_bin_trust_function_creators=1` (without granting `SUPER` to `dentra_staging_user`),
2. Staging backup/restore drill, Xoftware X live integration/subscription checks, and runtime checks (`BLK-STG-02..05`) are executed on staging, and
3. Post-closure Playwright browser acceptance is re-run on a host with Chromium OS shared libraries (`libnspr4.so` / `libnss3.so`).

---

## 2. Verified Release Identity (`PASS`)

| Item | Observed Value | Status |
| :--- | :--- | :--- |
| Branch | `staging` | **PASS** |
| Local `HEAD` | `91e4961e410dc4adb951094e8484337cd9cb7f68` | **PASS** |
| Remote `origin/staging` | `91e4961e410dc4adb951094e8484337cd9cb7f68` (`DIV=0 0`) | **PASS** |
| Release Commits | `64a1551768d95e6ea423be6943c16d5cf87fe6ad` (Group 4a, 18 files)<br>`723c526fc910481417b6c8bc5d5ac5adf19d83fc` (Group 4b, 16 files)<br>`91e4961e410dc4adb951094e8484337cd9cb7f68` (Group 4c, 76 files) | **PASS** |
| Working Tree (Non-Evidence) | `NON_EVIDENCE_DIRTY=0` (only the 98 excluded evidence PNGs remain untracked/modified) | **PASS** |

---

## 3. Security Review (`PASS`)

- **Audit Attribution (`FINDING-ATTR-01`):** `subject_user_id` persisted and queried cleanly (`SecurityAuditService` backward-compatible across all `138` call sites; admin unlink never misclassifies admin). **PASS**
- **Unlink Helper (`FINDING-DEL-01`):** `ExternalIdentityService::unlinkAccount()` uses `lockForUpdate()`, durable `markAsCentralManaged()`, `$identity->deleteQuietly()`, and `strict: true` transactional audit logging. **PASS**
- **Central Origin Protection (`FINDING-DEL-02`):** Model-level (`User::booted()`) + database-level (`trg_users_immutable_central_auth_origin`) enforcement blocks Eloquent, query-builder, and raw SQL downgrades from `central_sso`. **PASS**
- **Profile Password Guard (`FINDING-MOD2-PROF-01`):** `UserProfileController::updatePassword()` rejects `hasCentralManagedIdentity()`. **PASS**

---

## 4. Migration Review (`PASS` with Staging Prerequisite)

| Migration | Review Findings | Status |
| :--- | :--- | :--- |
| `2026_11_25_000001_harden_central_identity_origin_and_audit_attribution.php` | Ordered before trigger migration; checks `Schema::hasTable` / `Schema::hasColumn`; fail-closed backfill (`central_sso` default for ambiguous accounts); `down()` blocks unsafe rollback in non-testing environments if orphaned `central_sso` users exist. | **PASS** |
| `2026_11_25_000002_enforce_immutable_central_auth_origin_trigger.php` | Ordered after `000001`; driver-gated (`DB::getDriverName() === 'mysql'`); idempotent `DROP TRIGGER IF EXISTS` before `CREATE TRIGGER trg_users_immutable_central_auth_origin`; `down()` drops only this trigger; SQLite safely skips DDL. Requires `log_bin_trust_function_creators=1` + `TRIGGER` privilege (no `SUPER` needed). | **PASS** (Local) / **NOT VERIFIED** (Staging) |

---

## 5. Infrastructure Checklist

| Requirement | Evidence / Observation | Status |
| :--- | :--- | :--- |
| MySQL `8.4.x` | `docker-compose.dokploy.yml:272` (`image: mysql:8.4`) defined; live staging host not accessed | **NOT VERIFIED** |
| `log_bin_trust_function_creators=1` | Verified locally on `dentra-s0-mysql`; **not yet configured** in `docker-compose.dokploy.yml` MySQL service | **NOT VERIFIED** |
| `TRIGGER` privilege for migration user / No `SUPER` for app user | Verified locally (`dentra_tester` has `TRIGGER`, no `SUPER`); staging MySQL grants not inspected | **NOT VERIFIED** |
| Redis | `docker-compose.dokploy.yml:313` (`redis:7-alpine`, `appendonly yes`, `noeviction`, healthcheck) | **NOT VERIFIED** |
| Queue Workers | `docker-compose.dokploy.yml:135` (`dentra_staging_worker`, `queue:work redis`) | **NOT VERIFIED** |
| Scheduler | `docker-compose.dokploy.yml:203` (`dentra_staging_scheduler`) | **NOT VERIFIED** |
| TLS | `docker-compose.dokploy.yml:40-42` (`websecure`, `letsencrypt`, `clinicstaging.xoftwarex.com`) | **NOT VERIFIED** |
| OIDC, JWKS, M2M & Signed Webhooks | Code/unit tests pass (`911/911`); live staging Xoftware X roundtrips not executed | **NOT VERIFIED** |
| Logging & Monitoring | Entrypoint/Redis fallback hardened locally; live staging runtime not inspected | **NOT VERIFIED** |

---

## 6. Backup and Restoration Readiness (`NOT VERIFIED`)

- Local backup/restore runbook exists (`DENTRA_MODULE2_6_BACKUP_RESTORE_RUNBOOK.md`), and local `clinic_v2_testing` forensic data is intact.
- Live staging DB and `app_storage` backup + verified scratch restoration drill (`BLK-STG-02`) has **not** been executed on staging. **NOT VERIFIED**

---

## 7. Browser Acceptance Readiness (`BLOCKED`)

- **Local Test Server:** `http://127.0.0.1:8000` is reachable (`HTTP/1.1 302 Found`).
- **Chromium / OS Libraries:** `ldconfig -p | grep -cE 'libnspr4|libnss3'` returned **`0`** (`libnspr4.so` and `libnss3.so` missing on WSL host; Windows interop hangs in non-interactive shell).
- **Status:** Post-closure Playwright re-run is **BLOCKED** locally. Run `npx playwright test tests/e2e/modules/01-auth-onboarding-unpaid-subscription.spec.ts tests/e2e/modules/02-context-rbac-verification-entitlements.spec.ts` on a host with Chromium OS dependencies installed (or against staging post-deploy).

---

## 8. Regression Evidence Provenance (`PASS` — Persisted Artifacts Verified)

| Suite / Check | Artifact Timestamp | Result | Status |
| :--- | :--- | :--- | :--- |
| MySQL Trigger Tests (`CentralAuthOriginTriggerTest.php`) | `2026-11-25 14:18:54+08:00` (`steps/65280/output.txt`) | `3 passed (19 assertions)` | **PASS** |
| Full Vitest + `tsc --noEmit` + Vite Build | `2026-11-25 14:21:49+08:00` (`steps/65288/output.txt`) | `40` files, `291/291` Vitest, `0` TS errors, `3588` Vite modules (`17.29s`) | **PASS** |
| Full PHPUnit (`php artisan test`, trigger active) | `2026-11-25 14:25:03+08:00` (`steps/65287/output.txt`) | `911 passed (6870 assertions)` in `352.94s` | **PASS** |
| Playwright E2E (Pre-Closure Baseline) | `2026-11-25 12:53:01+08:00` (`steps/64971/output.txt`) | `10/10` passed (`4.3m`, 6 viewports) — **pre-closure only** | **NOT VERIFIED** (Post-Closure) |
| Forensic DB (7 records) & PNG Hashes (98 PNGs) | `2026-11-25 14:25:48+08:00` (live query) | `6` clinical/financial SHA-256 identical; `security_audit_events:4451` untouched; `98/98` PNGs `7a8485949e298ffb5b28e542a8ac80d0d408ed566174b42b83634d625fa82788` | **PASS** |

---

## 9. Remaining Blockers

1. **Staging MySQL Configuration (`NOT VERIFIED`):** Ensure `log_bin_trust_function_creators=1` and `TRIGGER` privilege (without `SUPER`) on staging MySQL before running migrations.
2. **Post-Closure Playwright Acceptance (`BLOCKED` locally):** Missing `libnspr4.so`/`libnss3.so` in WSL host.
3. **`BLK-STG-02` (`NOT VERIFIED`):** Staging DB & `app_storage` backup and scratch restore drill.
4. **`BLK-STG-03` (`NOT VERIFIED`):** Live Xoftware X subscription-state entitlement assertions.
5. **`BLK-STG-04` / `BLK-STG-05` (`NOT VERIFIED`):** Live Dokploy TLS, Redis, `/dev/session-login` 404 verification, OIDC/JWKS/M2M/webhooks, queue workers, scheduler, and monitoring.

---

## 10. Owner Decisions Required (`OWNER APPROVAL REQUIRED`)

1. **Approve Staging MySQL Config:** Authorize adding `log_bin_trust_function_creators=1` (without `SUPER` on `dentra_staging_user`) on staging MySQL before running `php artisan migrate`.
2. **Approve Staging Deployment (`BLK-STG-01`):** Authorize deploying `origin/staging` (`91e4961e410dc4adb951094e8484337cd9cb7f68`) to staging and executing `BLK-STG-02..05` + post-closure Playwright acceptance.

---

## 11. Explicit Deployment Recommendation

**DO NOT DEPLOY YET** until the owner approves the staging MySQL `log_bin_trust_function_creators=1` configuration and authorizes staging deployment (`BLK-STG-01`) with `BLK-STG-02..05` verification gates.
