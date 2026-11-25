# DENTRA V2 — Module 2.7 Controlled Staging Deployment Runbook

**Document ID:** `docs/testing/DENTRA_MODULE2_6_MODULE2_7_DEPLOYMENT_RUNBOOK.md`
**Phase:** Module 2.6 — Phase 8 (Pre-Built Execution Standard for Future Module 2.7)
**Target Environment:** `https://clinicstaging.xoftwarex.com` (`dentra_staging` Dokploy Stack on `187.124.139.188`)
**Execution Status:** **`STRICTLY DO NOT EXECUTE IN MODULE 2.6`** — Requires explicit Owner approval of Module 2.6 gates (`Option A/B` auth policy, Commit `4a`/`4b`/`4c`, Push, Staging Deploy).

---

## 16-Step Controlled Deployment & Staging Verification Sequence (Updated in Module 2.6.1)

### Step 1 — Owner Authorization Checklist
- [ ] Local Option A Hybrid Authentication remediation (`DEC-AUTH-01`) verified in [`DENTRA_MODULE2_6_1_AUTHENTICATION_REMEDIATION.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE2_6_1_AUTHENTICATION_REMEDIATION.md).
- [ ] Written Owner authorization granted for local Commits `4a`/`4b`/`4c`, external archival of `98` PNGs, `git push origin staging`, Dokploy redeploy, and staging DB/Xoftware X verification (`BLK-STG-01`).

### Step 2 — Verified Release Package (`Commits 4a, 4b, 4c`)
- [ ] Execute Commits `4a` (`9` app/infra files), `4b` (`14` test files), and `4c` (`54` untracked `.md` + `DENTRA_MODULE_EXECUTION_REPORT.md`) strictly matching [`DENTRA_MODULE2_6_1_RELEASE_PACKAGING_MANIFEST.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE2_6_1_RELEASE_PACKAGING_MANIFEST.md); verify `0` PNGs committed and `php artisan test` passes `113/113` (`0` failures) before pushing.

### Step 3 — Backup & Restore Proof (`BLK-STG-02`)
- [ ] Execute pre-deploy `dentra_staging` `mysqldump --single-transaction --routines --triggers --events --hex-blob` + `dentra_staging_app_storage` archive per [`DENTRA_MODULE2_6_BACKUP_RESTORE_RUNBOOK.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE2_6_BACKUP_RESTORE_RUNBOOK.md).
- [ ] Verify `.sha256` checksums, copy off-VPS, and execute scratch-schema restore test (`dentra_staging_scratch_restore` -> drop after parity check).

### Step 4 — Staging Environment Configuration (`BLK-STG-04` & `BLK-STG-05`)
- [ ] Confirm pushed `origin/staging` SHA matches approved commit after `4a`/`4b`/`4c`.
- [ ] Confirm Dokploy `.env` contains `APP_ENV=staging`, `APP_DEBUG=false`, `APP_URL=https://clinicstaging.xoftwarex.com`, `CORS_ALLOWED_ORIGINS=https://clinicstaging.xoftwarex.com`, `LOG_STACK=daily`, `LOG_DAILY_DAYS=14`, `SESSION_SECURE_COOKIE=true`, `SESSION_SAME_SITE=lax`, valid `TRUSTED_PROXIES`, and all encryption/OIDC/webhook secrets (without printing values).

### Step 5 — Controlled Deployment Sequence
- [ ] Pull/build updated image on Dokploy (`docker-compose.dokploy.yml`: `web`, `app`, `worker`, `scheduler`).
- [ ] Confirm `dentra_staging_app` entrypoint syncs `/var/www/public-image-dist/.` cleanly into `app_public` and passes DB connectivity check before running migrations.

### Step 6 — Migration Approval
- [ ] Inspect `php artisan migrate:status` and run additive `php artisan migrate --force` (guarded by `entrypoint.sh:115` with `RUN_MIGRATIONS=true`). Confirm `0` destructive/down migrations or data wipes.

### Step 7 — Runtime Health Checks (`BLK-STG-04` & `BLK-STG-05`)
- [ ] Confirm HTTP `200` on `https://clinicstaging.xoftwarex.com/api/v1/health` (`database: ok`, `migrations: ok`, `cache_queue: ok`).
- [ ] Confirm HTTPS TLS validity, security headers (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Strict-Transport-Security`), and `POST /dev/session-login` returns HTTP `404`.
- [ ] Inside `dentra_staging_app` / `worker` / `scheduler`: confirm `php -m | grep redis` returns `redis`, queue worker processes jobs, and `schedule:run` ticks cleanly.

### Step 8 — OIDC & Invited Workforce Hybrid Authentication Checks (Option A)
- [ ] Verify email-only `/login` entry redirects to Central Xoftware X OIDC (`PKCE S256`) and valid Central OIDC login establishes clinic session.
- [ ] Verify Central-linked (`external_identities`), `org_owner`, and `platform_operator` accounts are **rejected** if attempting local-password login on `/login`.
- [ ] Verify an invited non-OIDC workforce account (`doctor` or `staff`) activates via `/invitations/workforce/setup`, signs in cleanly via local password on `/login` with `auth.local_login.succeeded` audit trail, enforces `throttle:20,1`, and invalidates session cleanly on `POST /logout` (`auth.logout.succeeded`).

### Step 9 — Xoftware X Live Integration Verification
- [ ] Execute all items in Section 4 of [`DENTRA_MODULE2_6_INFRASTRUCTURE_READINESS.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE2_6_INFRASTRUCTURE_READINESS.md) (`JWKS`, `M2M /api/v1/integration/challenge`, signed webhook, invalid signature rejection, replay protection).

### Step 10 — Subscription Verification (`BLK-STG-03`)
- [ ] Verify `QA-CLINIC-A` (Pro Active), `QA-CLINIC-B` (Expired Read-Only), and `QA-CLINIC-C` (Starter Active) — plus `Enterprise` and `Cancelled` if provisioned — sync cleanly with `staging.xoftwarex.com`.

### Step 11 — Role & Tenant-Isolation Verification
- [ ] Probe cross-tenant URLs (`/app/patients/{other}`, `/app/clinical/encounters/{other}` -> `403`/`404`); confirm unverified doctor blocked from DCC (`403`) in `team_based` mode vs `solo_practice` owner access.

### Step 12 — Nine-Workflow UAT
- [ ] Execute [`DENTRA_MODULE2_6_OWNER_UAT_CHECKLIST.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE2_6_OWNER_UAT_CHECKLIST.md) (`UAT-WF-01..09`) cleanly with synthetic data.

### Step 13 — Six-Viewport Responsive UI Acceptance
- [ ] Spot-check key screens (`Login`, `Workforce`, `Patients`, `Calendar`, `Reception/Display`, `DCC`, `Encounter`, `InvoiceShow`, `FollowUp`) across `360x800`, `390x844`, `430x932`, `768x1024`, `1024x768`, `1440x900` (`0px` horizontal overflow).

### Step 14 — Financial & Clinical Integrity Verification
- [ ] Verify opt-in unpaid visit completion (`show_receipt=false`, `UNPAID`), partial payment (`PARTIALLY PAID`), Admin-only void restoration, and Zero-PHI `/display` screen.

### Step 15 — Rollback Procedure
- [ ] Trigger immediate rollback per [`DENTRA_MODULE2_6_BACKUP_RESTORE_RUNBOOK.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE2_6_BACKUP_RESTORE_RUNBOOK.md) Section 4 if any startup crash, migration failure, `500`/OAuth outage, cross-tenant leak, or financial/clinical calculation anomaly occurs.

### Step 16 — Owner Sign-Off (`Unlocks Module 3`)
- [ ] Record staging UAT pass summary in [`WS1-010-Authorization.md`](file:///mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB/01-WS1-DENTRA/Tasks/WS1-010-Authorization.md) & `DENTRA_MODULE_EXECUTION_REPORT.md`, run `refresh_dashboards.py`, obtain Project Owner staging acceptance signature, and unlock **Module 3 — Patients Domain**.
