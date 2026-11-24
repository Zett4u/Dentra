# DENTRA V2 — Module 2 Human Approval Record, Staging Readiness Assessment & UAT Plan

**Document ID:** `docs/testing/DENTRA_MODULE2_STAGING_READINESS_AND_UAT_PLAN.md`
**Workstream:** WS1 — DENTRA V2
**Parent Task:** [`WS1-010-Authorization.md`](file:///mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB/01-WS1-DENTRA/Tasks/WS1-010-Authorization.md)
**Branch / Baseline HEAD:** `staging` @ `91cca38a025393e5dc344a17e1f22a11aa0b969c`
**Date:** 2026-11-24

```
MODULE 1: HUMAN APPROVED
MODULE 2: HUMAN APPROVED — LOCAL ACCEPTANCE
STAGING READINESS: PREPARATION ONLY
STAGING DEPLOYMENT: NOT AUTHORIZED
OWNER UAT: PENDING
MODULE 3: LOCKED / NOT AUTHORIZED
```

---

## 1. Module 2 Human Approval Record

The Project Owner explicitly approved **Module 2 local acceptance** on **`2026-11-24`** based on [`DENTRA_MODULE2_FINAL_INDEPENDENT_ACCEPTANCE_REPORT.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE2_FINAL_INDEPENDENT_ACCEPTANCE_REPORT.md).

### Scope Covered by Human Approval
- Module 2 implementation acceptance (`TC-MOD02-01`..`TC-MOD02-04`)
- Module 2.1 controlled remediation acceptance (`REM-MOD02-01`..`REM-MOD02-06`)
- Independent local verification results (`7/7` Module 2 PHPUnit [85 assertions], `11/11` Combined Auth PHPUnit [210 assertions], `12/12` Workforce PHPUnit [121 assertions], `14/14` Financial PHPUnit [104 assertions], `23/23` Vitest, `npm run build` `14.81s`, 2x consecutive `6/6` Playwright across 6 viewports with `41` screenshots)
- Forensic verification of the 7 protected financial records (`invoices.id=5`, `invoice_items.id=3`, `payment_transactions.id=3`, `package_payments.id=3`, `patient_packages.id=1`, `patient_visits.id=25`, `security_audit_events.id=4451`)

### Scope Explicitly NOT Authorized
- Staging deployment (`clinicstaging.xoftwarex.com`) or production deployment
- Commits, pushes, merges, rebases, or remote migrations
- Application code/schema modifications or Xoftware X edits
- Starting Module 3 or any later module

### Preserved Technical Disclosure
- **Global TypeScript Check (`npx tsc --noEmit`):** Remains **`FAIL` (`exit code 2`)** due solely to 2 unresolved pre-existing errors in untouched [`resources/js/Pages/Billing/InvoiceShow.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Pages/Billing/InvoiceShow.tsx#L123-L124) (`TS2339`: `Property 'total_amount' / 'amount_paid' does not exist on type 'InvoiceData'`, committed at `32cb574`). Zero TypeScript errors exist in Module 2 / Module 2.1 files.

### Updated Approval Records
1. [`docs/testing/DENTRA_MASTER_ACCEPTANCE_CHECKLIST.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MASTER_ACCEPTANCE_CHECKLIST.md#L23-L26) (`TC-MOD02-01`..`04` set to `PASS` / `HUMAN APPROVED — LOCAL ACCEPTANCE`)
2. [`docs/testing/DENTRA_MODULE_EXECUTION_REPORT.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE_EXECUTION_REPORT.md) (Gate header, Part IV table, Section 4 status updated to `HUMAN APPROVED — LOCAL ACCEPTANCE`; historical benchmarks preserved intact)
3. [`docs/testing/DENTRA_MODULE2_1_REMEDIATION_REPORT.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE2_1_REMEDIATION_REPORT.md) (`MODULE 2: HUMAN APPROVED — LOCAL ACCEPTANCE`)
4. [`docs/testing/DENTRA_MODULE2_FINAL_REVIEW_AND_STAGING_READINESS.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE2_FINAL_REVIEW_AND_STAGING_READINESS.md) (Header updated to `HUMAN APPROVED — LOCAL ACCEPTANCE`; historical pre-remediation snapshot preserved intact)
5. [`docs/testing/DENTRA_MODULE2_FINAL_INDEPENDENT_ACCEPTANCE_REPORT.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE2_FINAL_INDEPENDENT_ACCEPTANCE_REPORT.md) (Gate header updated to `HUMAN APPROVED — LOCAL ACCEPTANCE`)
6. [`WS1-010-Authorization.md`](file:///mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB/01-WS1-DENTRA/Tasks/WS1-010-Authorization.md) (Evidence log & reviewer sign-off updated; task YAML `status: review` retained per DoD until Staging UAT completes)

---

## 2. Git State & Complete Uncommitted Working-Tree Inventory

- **Current Branch:** `staging`
- **Local `HEAD`:** `91cca38a025393e5dc344a17e1f22a11aa0b969c` (`fix(deploy): bake app and Vite assets into PHP image and sync shared public volume for Nginx`)
- **Diff Hygiene (`git diff --check`):** Exit `0` (clean)
- **Tracked Modified Files (12):**
  1. `app/Http/Controllers/Auth/XoftwareOAuthController.php` *(Module 1 inherited)*
  2. `app/Http/Controllers/Web/FrontendFoundationController.php` *(Line 60 Module 1; lines 2824–2847 Module 2.1 `REM-MOD02-02`; lines 3258–3262, 3413–3480, 3578–3592 local test harness/Module 2.1)*
  3. `resources/js/Components/Admin/DentistCredentialsModal.tsx` *(Module 2 + 2.1 UI)*
  4. `resources/js/Components/Workforce/WorkforceStaffCard.tsx` *(Module 2 + 2.1 UI)*
  5. `resources/js/Pages/Admin/Doctors.tsx` *(Module 2.1 `REM-MOD02-03`)*
  6. `resources/js/Pages/Admin/Workforce.tsx` *(Module 2 + 2.1 UI)*
  7. `tests/Feature/Auth/AutomaticClinicOnboardingTest.php` *(Module 1)*
  8. `tests/Feature/Module1AuthOnboardingSubscriptionTest.php` *(Module 1)*
  9. `tests/e2e/modules/01-auth-onboarding-unpaid-subscription.spec.ts` *(Module 1)*
  10. `docs/testing/DENTRA_MASTER_ACCEPTANCE_CHECKLIST.md` *(Docs)*
  11. `docs/testing/DENTRA_MODULE_EXECUTION_REPORT.md` *(Docs)*
  12. `docs/testing/evidence/module-01/04-account-menu-1440x900-desktop.png` *(Module 1 screenshot)*
- **Untracked Files:**
  - `tests/Feature/Module2ContextRbacVerificationEntitlementsTest.php` *(Module 2/2.1 PHPUnit)*
  - `tests/e2e/modules/02-context-rbac-verification-entitlements.spec.ts` *(Module 2/2.1 Playwright)*
  - `resources/js/__tests__/DentistVerificationRemediation.test.tsx` *(Module 2.1 Vitest)*
  - `docs/testing/DENTRA_MODULE2_1_REMEDIATION_REPORT.md`, `DENTRA_MODULE2_FINAL_REVIEW_AND_STAGING_READINESS.md`, `DENTRA_MODULE2_FINAL_INDEPENDENT_ACCEPTANCE_REPORT.md`, `DENTRA_MODULE2_STAGING_READINESS_AND_UAT_PLAN.md` *(Docs)*
  - `docs/testing/evidence/module-01/` *(56 untracked PNGs + 1 modified = 57 total)*
  - `docs/testing/evidence/module-02/` *(41 untracked PNGs)*

---

## 3. Staging Readiness Checklist (Verification-Only Assessment)

*(Note: Zero staging network connections, SSH commands, or mutations were run; live staging host values remain `NOT VERIFIED` until authorized.)*

| Area | Verification Scope & Evidence Checked | Status | Details, Gaps & Required Pre-Deploy Action |
|---|---|---|---|
| **1. Branch, HEAD & Git Hygiene** | `git rev-parse HEAD`, `git status`, `git diff --check` | **`PASS` (with Packaging Blocker)** | `staging` @ `91cca38`, zero conflict markers; however, **all Module 1, Module 2, and Module 2.1 fixes are uncommitted** in the local working tree. Must be intentionally reviewed and committed before push/build. |
| **2. Build, Container Image & Asset Sync** | [`Dockerfile`](file:///home/zendrick/projects/Clinic/docker/php/Dockerfile), [`entrypoint.sh`](file:///home/zendrick/projects/Clinic/docker/php/entrypoint.sh), [`.dockerignore`](file:///home/zendrick/projects/Clinic/.dockerignore), [`docker-compose.dokploy.yml`](file:///home/zendrick/projects/Clinic/docker-compose.dokploy.yml) | **`PASS` (Local Config Verified)** | `Dockerfile` runs `composer install --no-dev` and `npm run build` cleanly into `/var/www/public-image-dist`; `entrypoint.sh` syncs `/var/www/public-image-dist` into `app_public` / `app_public_build` volumes; `.dockerignore` excludes `.git` & `.env*`. **Global TypeScript (`npx tsc --noEmit`) fails globally (`exit 2`)** on untouched `InvoiceShow.tsx:123-124`. |
| **3. Required Env Vars & Staging Config** | [`.env.staging.example`](file:///home/zendrick/projects/Clinic/.env.staging.example), [`config/services.php`](file:///home/zendrick/projects/Clinic/config/services.php), [`config/crypto.php`](file:///home/zendrick/projects/Clinic/config/crypto.php) | **`NOT VERIFIED` (Live Dokploy)** | Required keys identified (`APP_KEY`, `APP_ENV=staging`, `APP_DEBUG=false`, `DB_*`, `REDIS_*`, `TRUSTED_PROXIES`, `EMAIL_*`/`CLINICAL_*`/`PATIENT_*` AES/HMAC keys, `XOFTWARE_*`, `MAIL_*`). Live Dokploy container env values on `187.124.139.188` not inspected (un-authorized). |
| **4. Database Backup & Restore Readiness** | Local & staging doc inspection | **`BLOCKED`** | Last documented staging SQL backup in repo manifest is stale (`/root/backups/dentra_staging/dentra_staging_pre_seed_clean_20261106_124349.sql`, Nov 6). `entrypoint.sh` has **no automated pre-migration `mysqldump` hook**, and no verified restore test log exists for current staging state. |
| **5. Migration Status & Rollback Plan** | `php artisan migrate:status` (82 local migrations Ran), `git status` | **`PASS` (Zero New Migrations)** / **`BLOCKED` on Rollback Test** | **0 new migrations** exist in working tree above `91cca38`. However, `docker-compose.dokploy.yml:96` sets `RUN_MIGRATIONS="true"` unconditionally on boot. Live staging `migrate:status` and tested DB rollback snapshot are not verified. |
| **6. Auth & Xoftware X Integration** | `config/services.php`, `.env.staging.example`, [`XoftwareOAuthController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Auth/XoftwareOAuthController.php), [`DENTRA_STAGING_WEBHOOK_RECOVERY_REPORT.md`](file:///home/zendrick/projects/Clinic/DENTRA_STAGING_WEBHOOK_RECOVERY_REPORT.md) | **`PASS` (Local Tests)** / **`NOT VERIFIED` Live** | Local OIDC PKCE/Ed25519 + unpaired fallback hardening verified in PHPUnit (`Module1AuthOnboardingSubscriptionTest`). Live pairing trust / JWKS reachability / webhook secret match between `staging.xoftwarex.com` and `clinicstaging.xoftwarex.com` post-Module-1/2 edits must be smoke-checked after authorized deploy. |
| **7. Subscription & Entitlement Sync** | `EnforceOperationalAccess`, `ClinicalPlanGate`, `TenantSubscription` logic | **`PASS` (Local Acceptance)** | Local checks prove Starter billing block (`403 PLAN_UPGRADE_REQUIRED`), Expired read-only (`403 SUBSCRIPTION_EXPIRED_READ_ONLY` / `READ_ONLY_MODE` with reads & exports allowed), and Active Pro unlock. |
| **8. Tenant Isolation & RBAC** | `TenantContext`, `BranchContext`, `ClinicAdminWorkspaceService`, `Module2ContextRbacVerificationEntitlementsTest` | **`PASS` (Local Acceptance)** | Branch/tenant switchers, `403`/`404` cross-tenant isolation, `can_verify_doctors` server/UI alignment all verified locally. |
| **9. Dentist Verification & Clinical Controls** | `DentistCredentialsModal`, `Workforce`, `Doctors`, `verifyDentist`, `CompleteClinicalEncounterAction` | **`PASS` (Local Acceptance)** | All `REM-MOD02-01..06` remediations verified across PHPUnit (`7/7`), Vitest (`23/23`), Playwright (`6/6` x2). |
| **10. Financial Record Protections** | `FinancialIntegrityIncidentTest`, `PosFinancialIntegrityTest`, 7-record DB check | **`PASS` (Local DB Verified)** | `14/14` financial PHPUnit tests pass (`104` assertions); all 7 protected local records intact. Live staging financial baseline snapshot remains `NOT VERIFIED` until pre-deploy dump/check. |
| **11. Logging, Monitoring & Error Reporting** | [`config/logging.php`](file:///home/zendrick/projects/Clinic/config/logging.php), [`docker-compose.dokploy.yml`](file:///home/zendrick/projects/Clinic/docker-compose.dokploy.yml), [`routes/web.php:48`](file:///home/zendrick/projects/Clinic/routes/web.php#L48), [`bootstrap/app.php:20`](file:///home/zendrick/projects/Clinic/bootstrap/app.php#L20) | **`PARTIAL / GAP`** | `/up`, `/health`, and Docker JSON log rotation (`50m x 5`) configured. **Gap:** `.env.staging.example` sets `LOG_CHANNEL=stack` (`single` unrotated file inside `app_storage` volume instead of `daily`), and no centralized alerting/APM sink (e.g., Sentry) is configured in repo. |
| **12. HTTPS & Deployment Security** | [`bootstrap/app.php:25-31`](file:///home/zendrick/projects/Clinic/bootstrap/app.php#L25-L31), [`SecurityHeaders.php`](file:///home/zendrick/projects/Clinic/app/Http/Middleware/SecurityHeaders.php), [`nginx/default.conf`](file:///home/zendrick/projects/Clinic/docker/nginx/default.conf), [`FrontendFoundationController.php:3675`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/FrontendFoundationController.php#L3675) | **`PASS` (Code/Config)** / **`NOT VERIFIED` Live** | Traefik Let's Encrypt TLS + `TRUSTED_PROXIES` + `SESSION_SECURE_COOKIE=true` + CSP/HSTS/`X-Frame-Options: DENY` + `/dev/session-login` hard `404` when `APP_ENV=staging` & `APP_DEBUG=false`. Note nginx `default.conf:10` sets `SAMEORIGIN` (overridden to `DENY` on PHP routes by `SecurityHeaders`), while static files retain nginx headers. Live TLS certificate validity/headers on `clinicstaging.xoftwarex.com` `NOT VERIFIED`. |
| **13. Staging Test Accounts & Synthetic Data** | [`DENTRA_STAGING_THREE_CLINIC_DATA_MANIFEST.md`](file:///home/zendrick/projects/Clinic/DENTRA_STAGING_THREE_CLINIC_DATA_MANIFEST.md), [`SeedThreeClinicStagingCommand.php`](file:///home/zendrick/projects/Clinic/app/Console/Commands/SeedThreeClinicStagingCommand.php) | **`BLOCKED / STALE FIXTURE RISK`** | Manifest seeded Nov 6 lists Clinic A (`QA-CLINIC-A`) and Clinic C (`QA-CLINIC-C`) active validity **`through Nov 21, 2026`**. Since today is **`2026-11-24`**, Clinic A and Clinic C may already have transitioned to expired/grace in staging DB unless renewed via Central/seeder before UAT! |
| **14. Owner UAT Scenarios & Evidence** | Section 6 below | **`PENDING`** | Comprehensive 12-area UAT checklist prepared below; awaiting authorized deploy & staging execution. |

---

## 4. Outstanding Blockers & Risks Before Staging Deployment

1. **Uncommitted Multi-Module Working Tree (`BLOCKER` for Deploy):** Uncommitted Module 1 fixes (`XoftwareOAuthController.php`, tests/evidence) and Module 2 / 2.1 fixes sit together on `staging` (`91cca38`). Require human diff review and explicit clean commit plan before push/deploy.
2. **Missing Current Staging DB Backup & Restore Drill (`BLOCKER` for Deploy):** Latest documented SQL snapshot is from Nov 6 (`18` days old), and `entrypoint.sh` runs `php artisan migrate --force` on boot without auto-dumping first. Must take and verify a fresh `mysqldump` of `dentra_staging` + record checksum & restore test before deploy.
3. **Stale Staging QA Subscription Dates (`BLOCKER` for Owner UAT):** Three-clinic staging manifest had Clinic A & Clinic C valid through `2026-11-21` (expired relative to `2026-11-24`). Live `tenant_subscriptions` states in `dentra_staging` / `xoftware_staging` must be inspected/renewed synthetically before Clinic A (Active Pro) & Clinic C (Active Starter) UAT.
4. **Pre-Existing Global TypeScript Failure (`RISK — Documented`):** `InvoiceShow.tsx:123-124` causes `npx tsc --noEmit` to exit `2`. Does not break Vite production build (`14.81s`), should be tracked cleanly (e.g., before Module 8 / CI TS gate enforcement).
5. **Runtime Staging Config & Pairing Unverified (`BLOCKER` for Live Verification):** Dokploy env secrets (`APP_DEBUG=false`, `APP_KEY`, AES/HMAC keys, `XOFTWARE_CLIENT_SECRET`, `XOFTWARE_WEBHOOK_SECRET`, mail credentials), active Traefik TLS certs, and live `laravel.log` volume health (`LOG_STACK=single`) require authorized read-only check on deployment.

---

## 5. Backup & Rollback Readiness Plan (Preparation Only — Do Not Execute Without Authorization)

1. **Pre-Deploy Snapshot (Required Before Any Image Update):**
   - Run pre-deploy `mysqldump --single-transaction --routines --triggers` inside `dentra_staging_mysql` targeting `dentra_staging` to host backup directory (`/root/backups/dentra_staging/dentra_staging_pre_mod2_<YYYYMMDD_HHMMSS>.sql.gz`) and verify non-empty SQL trailer + SHA-256 checksum.
   - Snapshot current `app_storage` volume (clinical attachments/exports) if state-changing UAT follows.
   - Record current deployed container image tag / Git SHA running on Dokploy before pulling/rebuilding.
2. **Code & Container Rollback:**
   - Because local Module 1/2/2.1 additions contain **zero database migrations** above `91cca38`, application rollback cleanly reverts the Dokploy service to prior verified commit/image (`git checkout` / Dokploy rollback to `91cca38` image + `docker compose up -d --force-recreate`).
   - Always check `php artisan migrate:status` prior to rollback; if any future commit adds migrations, set `RUN_MIGRATIONS=false` during rollback and execute `php artisan migrate:rollback --step=<N>` or restore the pre-deploy SQL snapshot.
3. **Database Restoration Verification:**
   - Validate restore procedure against an isolated scratch schema/container (`gunzip -c <backup>.sql.gz | mysql ...`) before treating the snapshot as restorable.

---

## 6. Owner UAT Plan & Checklist (`clinicstaging.xoftwarex.com`, Synthetic Data Only)

**Safety Rules:** Use **synthetic QA accounts only** (`QA-CLINIC-A`, `QA-CLINIC-B`, `QA-CLINIC-C` or fresh synthetic UAT clinics). **Never touch real clinic/patient data or alter protected baseline financial records.** Capture redacted screenshots + reload persistence + server/DB audit checks for every item.

| # | UAT Scenario | Synthetic Persona / Clinic | Steps Summary | Expected Observable + DB/API Outcome | UAT Status |
|---|---|---|---|---|---|
| **1** | **Owner / Admin Access** | `org_owner` / `admin` (`QA-CLINIC-A` Active Pro) | Log in via Xoftware X SSO; inspect Workforce (`/app/admin/workforce`), Doctors (`/app/admin/doctors`), Branches, Settings, Reports, Exports | Full admin console access; branch switcher persists across reload (`context.branch_switched` audit row); `/dev/session-login` returns `404` | `PENDING` |
| **2** | **Staff Access & Permissions** | `staff` (`QA-CLINIC-A`) | Log in as Receptionist; verify sidebar, visit `/app/staff/dashboard`, `/app/patients`, `/app/billing`; probe `/app/dcc` & `/app/admin/workforce` | Reception, Patients, Calendar, Billing visible; `/app/dcc` (`UNAUTHORIZED_DCC_ACCESS`) & `/app/admin/workforce` (`UNAUTHORIZED_ADMIN`) return `403` | `PENDING` |
| **3** | **Verified vs Unverified & Revoked Dentist** | Synthetic unverified `doctor` + `org_owner` (`QA-CLINIC-A` `team_based`) | Unverified doctor attempts `/app/dcc` & clinical save (`403`); self-verify blocked (`403`); Owner tries blank-license verify (opens modal / `422` API guard), saves license via `Save & Verify Doctor` (including simulated or controlled failure retry if tested safely), verifies doctor -> clinical workflow works; Owner revokes -> clinical/visit-completion blocked (`403`) | Status transitions `unverified` -> `verified` -> `revoked` in `dentist_profiles`; `security_audit_events` logged; empty-license never 500s | `PENDING` |
| **4** | **Solo-Practice Workflow** | Owner clinician in synthetic `solo_practice` clinic | Switch/configure synthetic clinic to `solo_practice`; perform Admin action + open DCC + save SOAP note + add ledger procedure + complete visit; revert to `team_based` | Owner completes full clinical + admin loop with `patient_visits.treating_doctor_id` & `security_audit_events` attributed to Owner; after revert, unverified admin blocked on `/app/dcc` (`403`) | `PENDING` |
| **5** | **Active Pro Subscription** | `org_owner` / `staff` (`QA-CLINIC-A`) | Inspect topbar badge (`Pro Plan · Active`), open `/app/billing` & `/app/billing/packages`, perform authorized create/edit | Full operational features + billing unlocked (`200 OK`) | `PENDING` |
| **6** | **Active Starter Subscription** | `org_owner` (`QA-CLINIC-C`) | Inspect badge (`Starter Plan · Active`); verify Billing/Packages/EMR hidden in nav; navigate directly to `/app/billing` & `/app/billing/packages` | Server returns `403 PLAN_UPGRADE_REQUIRED` (`RestrictedAccess` page); patients/appointments still usable | `PENDING` |
| **7** | **Expired Subscription & Read-Only Mode** | `org_owner` / `staff` / `doctor` (`QA-CLINIC-B`) | Inspect Read-Only banner; view historical patients/encounters/invoices; trigger safe export; attempt creating patient/appointment & editing clinical note | Reads & exports (`GET`) succeed (`200`); writes blocked with `403 SUBSCRIPTION_EXPIRED_READ_ONLY` / `READ_ONLY_MODE` and zero DB mutation | `PENDING` |
| **8** | **Tenant & Branch Isolation** | Multi-tenant / branch-restricted synthetic user | Switch authorized branches; probe another branch or Clinic B patient/encounter ID from Clinic A session via URL/API | Cross-tenant IDs fail closed (`404`); unauthorized branch switch returns `403 UNAUTHORIZED_BRANCH_SWITCH` | `PENDING` |
| **9** | **Patient Registration & Appointments** | `staff` / `doctor` (`QA-CLINIC-A`) | Register synthetic test patient; assign/verify chart number; book appointment & reload page | Synthetic patient persisted encrypted; appointment saved & visible after reload | `PENDING` |
| **10** | **Reception, DCC, Clinical Encounter & Visit Completion** | `staff` + verified `doctor` (`QA-CLINIC-A`) | Check in synthetic patient -> Reception queue -> Doctor calls `Next Patient` in DCC -> author SOAP note + odontogram + ledger -> `Complete Visit` (verify payment boxes unchecked by default) | Atomic `QueueTicket` -> `PatientVisit` -> `DentistChairSession` transition & completion persisted; zero unrequested payment created | `PENDING` |
| **11** | **Billing & Package Restrictions** | `staff` vs `admin` (`QA-CLINIC-A` vs `QA-CLINIC-C`) | Verify Starter Billing block (`QA-CLINIC-C`); on `QA-CLINIC-A` verify synthetic invoice payment rules (`422` overpayment guard) & staff void restriction (`403`) | Billing authorization & payment invariants hold without disturbing any baseline protected records | `PENDING` |
| **12** | **Mobile & Desktop Usability** | `org_owner` (`QA-CLINIC-A`) on Mobile (`360–390px`) & Desktop (`1440px`) | Inspect Workforce 5-tab bar (`Directory`, `Doctors`, `Invitations`, `Branch Matrix`, `Roles`), `Pending Review` vs `Revoked` counts, mobile `WorkforceStaffCard` menu (`Verify Credentials`), and `DentistCredentialsModal` | Zero tab label wrapping, zero horizontal overflow, touch targets usable, all states persist across reload | `PENDING` |

---

## 7. Explicit Change-Control Confirmation

- **Zero staging or production deployments executed.**
- **Zero migrations run against staging or production.**
- **Zero `git commit`, `git push`, `git merge`, or `git rebase` operations executed.**
- **Zero application source code, database schema, RBAC/auth/commercial logic, Xoftware X files, or protected financial records modified.**
- **Module 3 remains strictly locked and unstarted.**
