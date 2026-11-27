# DENTRA V2 — Staging Final Acceptance & Release Preparation

**Date:** 2026-11-25  
**Branch:** `development/module-3`  
**Frozen Baseline:** `91e4961e410dc4adb951094e8484337cd9cb7f68`  
**Staging Target:** `https://clinicstaging.xoftwarex.com` (Dokploy `dentra_staging`, deploys from branch `staging`, host `187.124.139.188`)  
**Final Status:** **READY FOR STAGING COMMIT/PUSH; STAGING DEPLOYMENT HELD ON OPERATOR SSH/DOKPLOY ACCESS**

---

## 1. Three-Gate Release Assessment

| Gate | Status | Evidence |
| :--- | :--- | :--- |
| **Gate 1 — Engineering** | **PASS** | PHPUnit `936/936` (`7,071` assertions), Targeted `31/31` (`290` assertions), TypeScript `0` errors, Vitest `42/42` (`297/297`), Vite build `11.56s`; `0` changes in `database/`, `.env*`, `config/`, `routes/`; `NO_SECRETS_IN_STATUS`. |
| **Gate 2 — Browser Acceptance** | **PASS** | Local Browser Use (`1.0.8` + Chromium) verified all 6 scenarios (**Scenarios A–F**, including full Scenario E `create -> reschedule -> calendar verify -> reason-enforced cancel -> DB check`) with 16 screenshots and `0` horizontal overflow. |
| **Gate 3 — Staging Infrastructure** | **HELD (SSH/Dokploy Access)** | Non-interactive SSH (`ssh -o BatchMode=yes hostinger-dokploy`) returns `root@187.124.139.188: Permission denied (publickey,password)`. |

---

## 2. Phase 3 — Commit Manifest & Proposed Commit Message
- **Include (`97` entries):**
  - `app/Domains/*` (Appointment, Billing, Clinical, Patient, Queue)
  - `app/Http/Controllers/Web/*`, `app/Http/Middleware/HandleInertiaRequests.php`, `app/Http/Requests/*`, `app/Models/*`
  - `resources/js/*` (Clinical Workspace, DCC, Reception, Calendar, Patients, FollowUp, UI components, Vitest specs)
  - `tests/Feature/*` (`PatientWorkspaceBillingSyncTest.php`, `P5WorkflowCorrectionTest.php`, `SharedDccWorkflowVerificationTest.php`, `P0RoleAndTeamAuthorizationTest.php`, and updated suites)
  - `AGENTS.md`, `.agents/skills/*`, `docs/development/*`, `docs/deployment/DENTRA_V2_STAGING_DEPLOYMENT_RUNBOOK.md`, `docs/testing/DENTRA_V2_FINAL_STAGING_READINESS_AUDIT.md`
- **Exclude:** All PNGs under `docs/testing/evidence/` (`module-01/`, `module-02/`).
- **Proposed Commit Message:**
  `stabilize(p0-p6): complete DCC/Reception shared workflow, workspace billing sync, and responsive mobile fixes`

---

## 3. Phase 4 — Staging Release Preparation Checklist
1. **Migration Assessment:** `0` new migrations (`database/` unchanged from `91e4961`); backward-compatible with `dentra_staging_mysql`.
2. **Pre-Deploy Backup:** Run atomic MySQL dump (`--single-transaction --routines --triggers --events --set-gtid-purged=OFF`) and `app_storage` tar backup with `.sha256` verification per [DENTRA_V2_STAGING_DEPLOYMENT_RUNBOOK.md](file:///home/zendrick/projects/Clinic/docs/deployment/DENTRA_V2_STAGING_DEPLOYMENT_RUNBOOK.md#L58-L110).
3. **Promotion & Deploy Sequence:**
   - Stage & commit reviewed files on `development/module-3` -> `git push origin development/module-3`.
   - Fast-forward/merge to `staging` and `git push origin staging`.
   - On `187.124.139.188` / Dokploy: `npm ci && npm run build`, `php artisan optimize:clear`, `docker compose -f docker-compose.dokploy.yml up -d --force-recreate app web worker scheduler`.
4. **Health & Smoke Checks:** Verify `/up` / `/health` (`200`), `/login` (`200`), `/build/manifest.json`, synthetic login, Reception/DCC shared queue, Patient Workspace, Digital Index Card, and container logs.
5. **Rollback Plan:** Checkout `91e4961e410dc4adb951094e8484337cd9cb7f68`, rebuild assets, `optimize:clear`, and recreate containers ([DENTRA_V2_STAGING_ROLLBACK_PLAN.md](file:///home/zendrick/projects/Clinic/docs/development/DENTRA_V2_STAGING_ROLLBACK_PLAN.md)).
