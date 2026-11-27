# DENTRA V2 — Phase 8.0 Staging Promotion Preparation & Release Audit

**Active Branch:** `development/module-3`  
**Frozen Baseline (`HEAD` & `origin/staging`):** `91e4961e410dc4adb951094e8484337cd9cb7f68`  
**Target Environment:** STAGING ONLY (`https://clinicstaging.xoftwarex.com`)  
**Production:** STRICTLY OUT OF SCOPE

---

## Gate Summary

| Gate | Scope | Classification | Notes |
|---|---|---|---|
| **Gate 1** | Git Inventory & Secrets/PHI Scan | **PASS** | `85` tracked modified, `65` untracked entries, `0` DB migrations, `0` secrets matched |
| **Gate 2** | Structured Source & Security Review | **PASS** | All 10 risk domains reviewed; zero critical/high blockers |
| **Gate 3** | Release Content Manifest | **PASS** | Explicit inclusion/exclusion lists; screenshots & local tooling excluded |
| **Gate 4** | Staging Infrastructure & Access | **BLOCKED** (Operator SSH/Dokploy) | `origin/staging` verified; SSH to `187.124.139.188` denied (`Permission denied (publickey,password)`) |
| **Gate 5** | Controlled Staging Release Plan | **PASS** | 13-step sequence ready for authorized execution |

---

## Gate 1 — Git Inventory & Secrets Scan (**PASS**)

- **Branch & Ancestry:** `development/module-3`, `HEAD = 91e4961e410dc4adb951094e8484337cd9cb7f68`, `merge-base = 91e4961e410dc4adb951094e8484337cd9cb7f68`.
- **Change Counts by Top-Level Directory:**
  - Tracked modified (`85` files, `+4,399 / -1,248` lines):
    - `app/`: `51`
    - `resources/`: `27`
    - `tests/`: `5`
    - `docs/`: `1` (`docs/testing/evidence/module-01/04-account-menu-1440x900-desktop.png`)
    - `routes/`: `1` (`routes/web.php`)
  - Untracked (`65` entries):
    - `app/`: `1` (`app/Domains/Billing/Services/PaymentReceiptPayloadBuilder.php`)
    - `resources/`: `3` (`PatientWorkspaceEntitlementAndTabs.test.tsx`, `P5WorkflowCorrection.test.tsx`, `Phase72ClinicalStatusDecoupling.test.ts`)
    - `tests/`: `6` (`Phase71UnifiedPaymentAndReceiptTest.php`, `PatientWorkspaceBillingSyncTest.php`, `Phase72WorkflowAndStandaloneActivityTest.php`, `P5WorkflowCorrectionTest.php`, `SharedDccWorkflowVerificationTest.php`, `P0RoleAndTeamAuthorizationTest.php`)
    - `docs/`: `45` (development/deployment reports + `docs/testing/evidence/` PNGs)
    - `.agents/` (`9` skill directories) & `AGENTS.md` (`1`)
- **Database & Environment:** `git status --short database/` is **clean** (`0` schema migrations); `git status --short .env*` is **clean**.
- **Secrets Scan:** Tracked diff scan for private keys, `sk_live`, AWS keys, `DB_PASSWORD`, and `APP_KEY` returned `0` matches.

---

## Gate 2 — Structured Source Review (**PASS**)

| Risk Area | Key Files Reviewed | Findings & Evidence | Blocks Staging? |
|---|---|---|---|
| **1. Auth & Authorization** | `BillingInvoiceController`, `PatientPackageController`, `PatientDirectoryController`, `PatientDocumentController`, `ClinicalLedgerController` | All endpoints enforce `TenantContext`, `BranchContext`, `CapabilityResolver` (`clinical_records.write`, `billing.process_payment`, `billing.void_invoice`), and `EntitlementResolver` read-only guards (`abort(403)`). | No |
| **2. Tenant & Branch Isolation** | `BillingInvoiceController::patientCheckout`, `assertInvoiceBranchAccess`, `PatientDirectoryController::createStandaloneActivity` | All queries filter by `$tenantId` and enforce branch ownership or `isOrgAdminBypass()`. | No |
| **3. Appointments & Shared Queue** | `RescheduleAppointmentAction`, `DoctorCommandCenterController`, `CommandCenter.tsx` | Shared DCC/Reception queue and branch-closure rules (`409 BRANCH_CLOSED_ON_DAY`) preserved intact. | No |
| **4. Standalone Clinical Activities** | `PatientDirectoryController::createStandaloneActivity`, `ClinicalWorkspaceController::resolvePatientWorkspace` | Reuses `patient_visits` (`appointment_id = null`, `queue_ticket_id = null`), preserves `activeDoctorAssignment`, and never reopens completed encounters. | No |
| **5. Patient Workspace & Timeline** | `Patients/Workspace.tsx`, `LedgerTab.tsx`, `TimelineTab.tsx`, `NotesAndDocsPanel.tsx` | Standalone `Documents` tab removed cleanly (`?tab=documents` redirects to `timeline`); `NotesAndDocsPanel` supports editable `activity_date` (`Asia/Manila` fallback if branch timezone omitted — Low/Non-blocking). | No |
| **6–7. Billing, Checkout & Receipts** | `PaymentReceiptPayloadBuilder`, `CompleteClinicalEncounterAction`, `BillingInvoiceController::patientCheckout`, `BillingTab.tsx`, `VisitReceiptModal.tsx` | `PT-06` fixed; atomic `DB::transaction` + `lockForUpdate()`, per-allocation idempotency keys, unique `reference_number` suffixing on multi-invoice checkout, distinct `service_allocations` / `package_allocations`. | No |
| **8–10. Completion, Routes & Frontend** | `routes/web.php`, `TreatmentLedger.tsx`, `Clinical/Workspace.tsx` | `20` patient routes + `16` clinical routes with zero duplicates; `computeRowStatus()` decoupled from payment math; `0` TS errors, `300/300` Vitest, `3,588` Vite modules built. | No |

---

## Gate 3 — Release Content Manifest (**PASS**)

### Include in Release Commit
- **Application Source:**
  - Modified `app/` (`51` files) + new `app/Domains/Billing/Services/PaymentReceiptPayloadBuilder.php`
  - Modified `routes/web.php`
  - Modified `resources/js/` (`27` files, excluding test-only files if separated)
- **Tests:**
  - Modified `tests/` (`5` files) + new `6` PHPUnit feature tests (`Phase71UnifiedPaymentAndReceiptTest.php`, `Phase72WorkflowAndStandaloneActivityTest.php`, `PatientWorkspaceBillingSyncTest.php`, `P5WorkflowCorrectionTest.php`, `SharedDccWorkflowVerificationTest.php`, `P0RoleAndTeamAuthorizationTest.php`)
  - New `3` Vitest suites (`Phase72ClinicalStatusDecoupling.test.ts`, `PatientWorkspaceEntitlementAndTabs.test.tsx`, `P5WorkflowCorrection.test.tsx`)
- **Documentation (Optional / Recommended):**
  - `docs/deployment/*` and `docs/development/DENTRA_V2_PHASE7_*` + `DENTRA_V2_PHASE8_0_STAGING_PROMOTION_AUDIT.md`

### Exclude from Release Commit
- **Generated Evidence / Screenshots:** `docs/testing/evidence/module-01/*`, `docs/testing/evidence/module-02/*`, and local brain screenshots (`p71-*`, `p72-*`, `p721-*`, `p722-*`)
- **Local Tooling / Agent Rules:** `.agents/`, `AGENTS.md` (unless separately desired for repo-wide agent config)
- **Environment / DB:** `.env`, local database dumps, test DBs (none tracked)

---

## Gate 4 — Staging Infrastructure Verification (**BLOCKED** for Automated SSH/Dokploy)

- **Remote & Deployment Branch:** `origin` is `https://github.com/Zett4u/Dentra.git`. Dokploy deploys `dentra_staging` (`https://clinicstaging.xoftwarex.com`) from **`staging`**, **not** `development/module-3`.
- **Live Access Check:** `ssh -o BatchMode=yes -o ConnectTimeout=5 root@187.124.139.188` returned `Permission denied (publickey,password)`. Automated SSH/Dokploy deployment from this WSL environment is **BLOCKED** and requires an authorized operator.
- **Required Env Variables (Names Only, per `.env.example`):** `APP_KEY`, `APP_URL`, `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD`, `REDIS_HOST`, `REDIS_PASSWORD`, `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `EMAIL_ENC_KEY_V1`, `EMAIL_LOOKUP_KEY_V1`, `PHONE_ENC_KEY_V1`, `PHONE_LOOKUP_KEY_V1`, `CLINICAL_ENC_KEY_V1`, `PATIENT_EMAIL_ENC_KEY_V1`, `PATIENT_EMAIL_LOOKUP_KEY_V1`, `PATIENT_PHONE_ENC_KEY_V1`, `PATIENT_PHONE_LOOKUP_KEY_V1`, `PATIENT_EMERGENCY_PHONE_ENC_KEY_V1`, `XOFTWARE_INTEGRATION_ENABLED`, `XOFTWARE_ISSUER`, `XOFTWARE_CLIENT_ID`, `XOFTWARE_CLIENT_SECRET`, `XOFTWARE_JWKS_URL`.
- **Backup, Migration & Rollback Strategy:**
  - `0` new migrations in this release.
  - Pre-deploy atomic MySQL dump (`dentra_staging_mysql` with `--single-transaction --routines --triggers --events --set-gtid-purged=OFF`) + `dentra_staging_app_storage` archive + `.sha256` verification per `DENTRA_V2_STAGING_ROLLBACK_PLAN.md`.
  - Rollback: checkout `91e4961e410dc4adb951094e8484337cd9cb7f68` on `staging`, rebuild assets, `php artisan optimize:clear`, recreate `app web worker scheduler` containers without touching `mysql`/`redis` volumes.

---

## Gate 5 — Proposed Staging Release Sequence (**PASS**)

1. Review and stage only the **Gate 3 Included** files (excluding `docs/testing/evidence/*`, `.agents/`, `AGENTS.md`).
2. Create an approved checkpoint commit on `development/module-3`.
3. Push `development/module-3` to `origin` (no force push).
4. Promote reviewed commit to `staging` branch (`git checkout staging && git merge --ff-only development/module-3` or PR merge) and push `origin/staging`.
5. Operator executes pre-deploy MySQL + `app_storage` backup & checksum verification on `187.124.139.188`.
6. Trigger Dokploy deployment on `dentra_staging` (confirm `0` pending migrations).
7. Verify staging health endpoints (`/up`, `/api/v1/health`, `/login` HTTP `200`, `/dev/session-login` HTTP `404`).
8. Verify authentication, tenant/branch isolation, and role permissions on staging.
9. Verify Reception/DCC shared queue check-in and completion.
10. Verify DCC & Patient Records standalone clinical activity creation with synthetic patient.
11. Verify package-only, service-only, and combined checkout + receipt generation using synthetic data.
12. Verify desktop (1440×900) and mobile (390×844) browser rendering.
13. **Rollback Criteria:** Any HTTP 500 on auth/billing/clinical routes, cross-tenant/branch leak, receipt/balance mismatch, or queue failure triggers immediate rollback to `91e4961e410dc4adb951094e8484337cd9cb7f68`.
