# DENTRA V2 — Phase 8.1 Gate 4: Final Release Readiness Audit & Controlled Git Checkpoint Preparation

**Project:** DENTRA V2 — Dental Clinic Management System  
**Phase:** 8.1 — Gate 4 (Read-Only Readiness Audit & Checkpoint Preparation)  
**Current Branch:** `development/module-3`  
**Target Branch:** `staging`  
**Environment:** STAGING ONLY (`dentra_staging`, `https://clinicstaging.xoftwarex.com`)  
**Frozen Staging Baseline:** `91e4961e410dc4adb951094e8484337cd9cb7f68`  
**Status:** **READY FOR GATE 5–7 STAGING PROMOTION** *(pending explicit operator authorization; no Git write or deployment executed in Gate 4)*

---

## 1. Executive Summary

This audit evaluates all uncommitted and untracked DENTRA V2 changes accumulated on `development/module-3` since the frozen staging baseline `91e4961e410dc4adb951094e8484337cd9cb7f68`.

- **Git & Baseline Integrity:** `development/module-3`, local `staging`, and `origin/staging` all point to `91e4961e410dc4adb951094e8484337cd9cb7f68` (`merge-base` identical). Zero unpushed commits exist; all Module 3 / Phase 5–7.2.3 work sits cleanly in the working tree.
- **Targeted & Frontend Regression (Gate 4C, Freshly Re-Run):**
  - Targeted PHPUnit suite (`Phase71UnifiedPaymentAndReceiptTest`, `Phase72WorkflowAndStandaloneActivityTest`, `P5WorkflowCorrectionTest`, `SharedDccWorkflowVerificationTest`, `PatientWorkspaceBillingSyncTest`): **29 passed (215 assertions)** in `60.95s`.
  - Full TypeScript check (`./node_modules/.bin/tsc --noEmit`): **0 errors**.
  - Full Vitest suite (`./node_modules/.bin/vitest run --no-cache`): **43/43 files passed, 300/300 tests passed** in `49.51s`.
  - Production Vite build (`./node_modules/.bin/vite build`): **PASS** (`✓ built in 15.96s`).
  - Full PHPUnit regression suite (observed in Phase 7.2.3 prior to Gate 4): **949/949 tests passed (7,175 assertions)** with zero edits to application code since that run.
- **Security & Migration Safety:** Zero secrets, private keys, tokens, or `.env*` credentials in the diff or staged release candidate list. Zero database migrations (`database/` is clean).
- **Pre-Deployment Backups (Gate 3B):** Encrypted MySQL dump (`152K`, SHA-256 `c2ce9b92abad14ec2148fb5b43aeae2c56ab2eca452323f2edc90ed13e604d8f`) and encrypted `app_storage` archive (`2.2M`, SHA-256 `c2cd9557a43b6353afa4812bb585459843129d14cc71104359c86db84971b91e`) verified on server and locally, with `age` private key stored only locally at `~/.config/age/keys.txt`.
- **Gate 4 Action Taken:** Read-only audit and release/exclusion manifest preparation only. Working tree preserved untouched.

---

## 2. Git Inventory

Observed via `git status --short --branch` and `git diff --stat`:

- **Branch:** `development/module-3`
- **Tracked Modified Files:** **85** (`85 files changed, 4399 insertions(+), 1248 deletions(-)`)
  - `app/`: **51** files
  - `resources/js/`: **27** files (`23` source/types + `4` Vitest files)
  - `tests/`: **5** PHPUnit files
  - `routes/`: **1** file (`routes/web.php`)
  - `docs/`: **1** file (`docs/testing/evidence/module-01/04-account-menu-1440x900-desktop.png`)
- **Untracked Files / Directories:**
  - `app/`: **1** file (`app/Domains/Billing/Services/PaymentReceiptPayloadBuilder.php`)
  - `resources/js/__tests__/`: **3** Vitest files
  - `tests/Feature/`: **6** PHPUnit files
  - `docs/deployment/`: **2** files
  - `docs/development/`: **49** files (48 prior + this Gate 4 report)
  - `docs/testing/`: **1** audit file + `evidence/module-01/*` (41 PNGs) + `evidence/module-02/*` (41 PNGs)
  - `.agents/skills/`: **9** skill directories
  - `AGENTS.md`: **1** local agent instruction file

---

## 3. Baseline and Branch Verification

| Check | Observed Value | Status |
| :--- | :--- | :--- |
| Current Branch | `development/module-3` | PASS |
| `HEAD` SHA | `91e4961e410dc4adb951094e8484337cd9cb7f68` | PASS |
| `origin/staging` SHA | `91e4961e410dc4adb951094e8484337cd9cb7f68` | PASS |
| `git merge-base HEAD origin/staging` | `91e4961e410dc4adb951094e8484337cd9cb7f68` | PASS |
| Fast-Forward / Clean Ancestor | `HEAD` matches `origin/staging`; no diverged history | PASS |

---

## 4. Phase 7.2.3 Feature Traceability Matrix

| Capability / Stabilization Area | Key Backend Files | Key Frontend Files | Automated Verification |
| :--- | :--- | :--- | :--- |
| **Standalone Clinical Activities (Notes/Files/Ledger + `activity_date`)** | `ClinicalWorkspaceController.php`, `ClinicalLedgerController.php`, `ClinicalAttachmentController.php`, `CompleteClinicalEncounterAction.php` | `Workspace.tsx`, `CommandCenter.tsx`, `NotesAndDocsPanel.tsx`, `TreatmentLedger.tsx`, `ClinicalActionToolbar.tsx` | `Phase72WorkflowAndStandaloneActivityTest.php`, `Phase72ClinicalStatusDecoupling.test.ts` |
| **Clinical vs Payment Decoupling & Historical Encounter Protection** | `CompleteClinicalEncounterAction.php`, `ClinicalWorkspaceController.php` | `PatientEncounterHeader.tsx`, `CompleteVisitModal.tsx`, `Workspace.tsx` | `Phase72WorkflowAndStandaloneActivityTest.php`, `Phase72ClinicalStatusDecoupling.test.ts` |
| **Unified Payment, Package Checkout & Receipt Payload Builder** | `BillingInvoiceController.php`, `PatientPackageController.php`, `CreateInvoiceFromVisitAction.php`, `EnrollPatientPackageAction.php`, `RecordPackagePaymentAction.php`, `RecordPaymentTransactionAction.php`, `PatientFinancialSummaryService.php`, `PaymentReceiptPayloadBuilder.php` | `VisitReceiptModal.tsx`, `PatientPackageTab.tsx`, `BillingTab.tsx`, `LedgerTab.tsx` | `Phase71UnifiedPaymentAndReceiptTest.php`, `FormalInvoicingAndPaymentTest.php`, `Slice5PackagesAndBillingParityTest.php`, `PatientWorkspaceBillingSyncTest.php` |
| **DCC & Queue Workflow Parity + Closed-Sunday Rule** | `DoctorCommandCenterController.php`, `QueueTicketController.php`, `DentistStatusController.php`, `AppointmentCalendarController.php`, Queue & Appointment `Actions/*`, `StoreAppointmentRequest.php`, `RescheduleAppointmentRequest.php` | `CommandCenter.tsx`, `Calendar.tsx`, `ClinicCalendar.tsx`, `CreateAppointmentModal.tsx`, `Staff/Dashboard.tsx`, `FollowUp/Index.tsx` | `SharedDccWorkflowVerificationTest.php`, `P5WorkflowCorrectionTest.php`, `P5WorkflowCorrection.test.tsx` |
| **Patient Workspace & Odontogram Parity** | `PatientDirectoryController.php`, `PatientDocumentController.php`, `ClinicalOdontogramController.php`, `GetPatientOdontogramAction.php`, `SaveToothConditionAction.php`, `UpdatePatientAction.php` | `Patients/Workspace.tsx`, `RegistryShell.tsx`, `EditPatientDrawer.tsx`, `AppointmentsTab.tsx`, `OdontogramChart.tsx` | `ClinicalWorkspaceTest.php`, `OdontogramTest.php`, `PatientEditingAndDuplicateTest.php`, `PatientWorkspaceEntitlementAndTabs.test.tsx` |

---

## 5. Automated Test Results

### Freshly Executed in Gate 4C (Current Working Tree)

1. **Targeted PHPUnit Suite** (`docker exec dentra-web php artisan test tests/Feature/Billing/Phase71UnifiedPaymentAndReceiptTest.php tests/Feature/Clinical/Phase72WorkflowAndStandaloneActivityTest.php tests/Feature/P5WorkflowCorrectionTest.php tests/Feature/Queue/SharedDccWorkflowVerificationTest.php tests/Feature/Clinical/PatientWorkspaceBillingSyncTest.php`):
   - **Result:** **PASS — `Tests: 29 passed (215 assertions)`**
   - **Duration:** `60.95s`
2. **TypeScript Type Check** (`./node_modules/.bin/tsc --noEmit`):
   - **Result:** **PASS — `0` errors** (exit code `0`)
3. **Full Vitest Suite** (`./node_modules/.bin/vitest run --no-cache`):
   - **Result:** **PASS — `43/43` test files passed, `300/300` tests passed**
   - **Duration:** `49.51s`
4. **Vite Production Build** (`./node_modules/.bin/vite build`):
   - **Result:** **PASS — `✓ built in 15.96s`** (exit code `0`)

### Previously Recorded Baseline Suite (Phase 7.2.3, Same Code State)

5. **Full PHPUnit Regression Suite** (recorded in Phase 7.2.3 before Gate 4, with no code edits since):
   - **Result:** **PASS — `949/949` PHPUnit tests passed (`7,175` assertions)**

---

## 6. Browser Acceptance Evidence Assessment

We maintain strict separation between **real-browser verified** workflows (`browser-use` on `http://127.0.0.1:8000`) and **automated-test-only** coverage:

| Workflow / Scenario | Verification Channel | Evidence / Notes |
| :--- | :--- | :--- |
| DCC standalone patient search (`P722 Synthetic`), standalone encounter `#33` creation & reload persistence | **Real Browser** | `p722-browser-acceptance/01-dcc-standalone-saved-and-reloaded.png` |
| Independent `COMPLETED` + `PARTIALLY PAID` status badges | **Real Browser** | `p722-browser-acceptance/01-dcc-standalone-saved-and-reloaded.png`, `04-patient-records-timeline.png` |
| Historical encounter read-only banner + `+ New Standalone Activity` | **Real Browser** | `p722-browser-acceptance/03-dcc-historical-readonly-banner.png` |
| DCC partial service + partial package receipt (`INV-20261126-0002`, `₱510.00`) | **Real Browser** | `p722-browser-acceptance/02-dcc-combined-receipt-modal.png` |
| Patient Records package-only receipt (`INV-20261126-0001`, `₱10.00`) | **Real Browser** | `p722-browser-acceptance/05-patient-records-package-only-receipt.png` |
| Patient Records Combined Checkout (`PAY-20261126-0003`, `₱710.00`, `PAID IN FULL`) | **Real Browser** | `p722-browser-acceptance/06-patient-records-combined-checkout-receipt.png` |
| Mobile (`390×844`) & Desktop (`1440×900`) DCC / Patient Workspace layout | **Real Browser** | `p721-browser-acceptance/01-dcc-workspace-desktop.png`, `02-dcc-workspace-mobile.png` |
| All 7 standalone activity combinations (e.g. files-only PNG upload with `activity_date`) | **PHPUnit Automated Only** | Covered by `Phase72WorkflowAndStandaloneActivityTest.php` (not all 7 executed individually in live browser) |
| All 9 payment combinations + multi-service/multi-package checkout + receipt reprint idempotency | **PHPUnit Automated Only** | Covered by `Phase71UnifiedPaymentAndReceiptTest.php` |

---

## 7. Security and Sensitive-File Scan

- **Git Diff & Untracked Code/Docs Secret Scan:** `NO_SECRETS_IN_DIFF` — zero private keys, API tokens, passwords, or hardcoded credentials found across `app/`, `resources/`, `routes/`, `tests/`, and `docs/`.
- **Environment Files:** `.env` and `.env.sso-staging` exist on disk, are gitignored/untracked, and are **not** present in `git status`. Only `.env.example` and `.env.staging.example` are tracked.
- **Backup & Encryption Artifacts:** `age` private key (`~/.config/age/keys.txt`, `chmod 600`) and local backup copies (`~/dentra-staging-backups/`) are stored strictly outside the repository.

---

## 8. Exact Release Manifest (Included in Staging Checkpoint)

### A. Backend Application (`52` files: `51` modified + `1` new)
- **Appointment Actions (`4`):** `app/Domains/Appointment/Actions/{CreateAppointmentAction,CreateOpenTimeAppointmentAction,RegisterWalkInArrivalAction,RescheduleAppointmentAction}.php` — closed-day validation, walk-in/open-time parity, reschedule consistency.
- **Billing Actions & Services (`7`):** `app/Domains/Billing/Actions/{CreateInvoiceFromVisitAction,EnrollPatientPackageAction,RecordPackagePaymentAction,RecordPaymentTransactionAction}.php`, `app/Domains/Billing/Services/{PatientFinancialSummaryService,TenantSequenceService,PaymentReceiptPayloadBuilder}.php` *(new)* — unified service+package checkout, receipt payloads, financial summary parity.
- **Clinical Actions & Support (`4`):** `app/Domains/Clinical/Actions/{CompleteClinicalEncounterAction,GetPatientOdontogramAction,SaveToothConditionAction}.php`, `app/Domains/Clinical/Support/LedgerEditLogPresenter.php` — decoupled clinical completion, standalone activities, odontogram/edit-log parity.
- **Patient Actions & Services (`4`):** `app/Domains/Patient/Actions/UpdatePatientAction.php`, `app/Domains/Patient/Services/{ChartNumberService,PatientDoctorAssignmentService,PatientProfileService}.php` — patient profile/doctor assignment & chart numbering fixes.
- **Queue Actions & Services (`9`):** `app/Domains/Queue/Actions/{AssignAlternateDentistAction,CallQueuePatientAction,CancelQueueTicketAction,CheckInQueueTicketAction,ClaimNextQueuePatientAction,MarkQueueNoShowAction,RevertQueueTicketAction}.php`, `app/Domains/Queue/Services/{DoctorStatusService,QueueNumberService}.php` — DCC queue lifecycle and dentist status parity.
- **HTTP Controllers, Middleware, Requests & Models (`24`):**
  - `app/Http/Controllers/Web/{AppointmentCalendarController,AuditTrailController,BillingInvoiceController,ClinicalAttachmentController,ClinicalLedgerController,ClinicalOdontogramController,ClinicalWorkspaceController,DentistStatusController,DoctorCommandCenterController,FollowUpCenterController,FrontendFoundationController,PatientAppointmentConfirmationController,PatientDirectoryController,PatientDocumentController,PatientPackageController,QueueTicketController,StaffDashboardController}.php` (`17`)
  - `app/Http/Middleware/HandleInertiaRequests.php` (`1`)
  - `app/Http/Requests/{RescheduleAppointmentRequest,StoreAppointmentRequest,StorePatientRequest,UpdatePatientRequest}.php` (`4`)
  - `app/Models/{Appointment,DentistProfile}.php` (`2`)

### B. Routes (`1` file)
- `routes/web.php` — standalone clinical activity, unified checkout, and DCC/Patient Workspace endpoints.

### C. Frontend Source & Types (`23` modified files)
- `resources/js/Components/Clinical/{ClinicalActionToolbar,CompleteVisitModal,NotesAndDocsPanel,PatientEncounterHeader,PatientPackageTab,TreatmentLedger,VisitReceiptModal}.tsx` (`7`)
- `resources/js/Components/Clinical/Odontogram/OdontogramChart.tsx` (`1`)
- `resources/js/Components/ui/TableToolbar.tsx` (`1`)
- `resources/js/Pages/Appointments/{Calendar,CreateAppointmentModal}.tsx`, `resources/js/Pages/Appointments/Components/ClinicCalendar.tsx` (`3`)
- `resources/js/Pages/Clinical/Workspace.tsx` (`1`)
- `resources/js/Pages/DCC/CommandCenter.tsx` (`1`)
- `resources/js/Pages/FollowUp/Index.tsx` (`1`)
- `resources/js/Pages/Patients/{RegistryShell,Workspace}.tsx`, `resources/js/Pages/Patients/Components/EditPatientDrawer.tsx`, `resources/js/Pages/Patients/Components/Tabs/{AppointmentsTab,BillingTab,LedgerTab}.tsx` (`6`)
- `resources/js/Pages/Staff/Dashboard.tsx` (`1`)
- `resources/js/types/inertia.ts` (`1`)

### D. Automated Tests (`18` files: `11` PHPUnit + `7` Vitest)
- **PHPUnit (`5` modified + `6` new):** `tests/Feature/Billing/{FormalInvoicingAndPaymentTest,Slice5PackagesAndBillingParityTest,Phase71UnifiedPaymentAndReceiptTest}.php`, `tests/Feature/Clinical/{ClinicalWorkspaceTest,OdontogramTest,PatientWorkspaceBillingSyncTest,Phase72WorkflowAndStandaloneActivityTest}.php`, `tests/Feature/Patient/PatientEditingAndDuplicateTest.php`, `tests/Feature/P5WorkflowCorrectionTest.php`, `tests/Feature/Queue/SharedDccWorkflowVerificationTest.php`, `tests/Feature/Security/P0RoleAndTeamAuthorizationTest.php`.
- **Vitest (`4` modified + `3` new):** `resources/js/__tests__/{FrontendFoundation.test.tsx,MobileClinicalWorkspaceRefinement.test.tsx,TreatmentLedgerSharedRefactoring.test.tsx,UnifiedClinicalWorkspaceArchitecture.test.tsx,P5WorkflowCorrection.test.tsx,PatientWorkspaceEntitlementAndTabs.test.tsx,Phase72ClinicalStatusDecoupling.test.ts}`.

### E. Release & Stabilization Documentation (`docs/deployment/` & `docs/development/`)
- `docs/deployment/` (`DENTRA_V2_FINAL_OWNER_REVIEW.md`, `DENTRA_V2_STAGING_DEPLOYMENT_RUNBOOK.md`)
- `docs/development/*.md` (Phase 5–8.1 development logs, audits, rollback plan, and this Gate 4 report)
- `docs/testing/DENTRA_V2_FINAL_STAGING_READINESS_AUDIT.md`

---

## 9. Exclusion Manifest (NOT Staged in Checkpoint Commit)

| Path / Pattern | Reason for Exclusion |
| :--- | :--- |
| `.agents/skills/**` (`9` skill directories) | Local AI agent skill packs; not application runtime code or staging deployment artifacts. |
| `AGENTS.md` | Local AI agent behavior rules; keep untracked unless separately requested for team repo governance. |
| `docs/testing/evidence/module-01/**` (incl. modified `04-account-menu-1440x900-desktop.png`) & `docs/testing/evidence/module-02/**` | Bulk binary PNG screenshot evidence (~83 files) from earlier Module 1–2 visual QA; unnecessary repo bloat for Module 3 / Phase 7.2.3 release commit. |
| `.env`, `.env.sso-staging` | Local environment secrets (gitignored/untracked; never commit). |
| `~/.gemini/antigravity/brain/.../p7*-browser-acceptance/*.png`, `~/dentra-staging-backups/`, `~/.config/age/keys.txt` | Out-of-repo browser artifacts, encrypted staging backups, and `age` private key. |

---

## 10. Database and Migration Compatibility

- `git status --short database/` is **completely clean** (0 modified or untracked migrations/seeders).
- All Phase 5–7.2.3 changes operate on the existing staging database schema (`dentra_staging_mysql`) without requiring schema changes or destructive data migrations.
- `php artisan migrate --force` during Dokploy deployment is expected to report `Nothing to migrate` (still safe to run as standard idempotent deployment step).

---

## 11. Remaining Defects and Limitations

1. **Selected vs Exhaustive Live Browser Coverage:** Core standalone encounter, historical read-only lock, partial/full service+package checkout, receipt modal, and mobile/desktop layouts were verified in a real browser; the remaining combinatorial matrix (all 7 activity permutations and all 9 payment combinations) is verified by automated PHPUnit tests rather than individual manual browser runs.
2. **Staging Environment Smoke Verification Pending:** Staging (`https://clinicstaging.xoftwarex.com`) has not yet been deployed or smoke-tested with this codebase (scheduled for Gate 7 after operator authorization).

---

## 12. Exact Checkpoint Commit Plan (Prepared — Do NOT Execute Without Authorization)

```bash
# 1. Stage application code, routes, frontend, and automated tests
git add \
  app/ \
  routes/web.php \
  resources/js/ \
  tests/

# 2. Stage release/stabilization documentation (excluding binary screenshot evidence)
git add \
  docs/deployment/ \
  docs/development/ \
  docs/testing/DENTRA_V2_FINAL_STAGING_READINESS_AUDIT.md

# 3. Verify staged scope before committing (must NOT include .env, .agents, AGENTS.md, or evidence PNGs)
git diff --cached --stat
git status --short

# 4. Create checkpoint commit on development/module-3
git commit -m "release(dentra-v2): checkpoint phase 5-7.2.3 clinical, billing, and dcc stabilization"
```

---

## 13. Exact Staging Promotion Plan (Prepared — Do NOT Execute Without Authorization)

```bash
# 1. Push development/module-3 checkpoint to origin (non-force)
git push origin development/module-3

# 2. Fast-forward local staging branch from development/module-3 and push (non-force)
git checkout staging
git merge --ff-only development/module-3
git push origin staging

# 3. Return to development/module-3
git checkout development/module-3
```

---

## 14. Dokploy Deployment Plan (Prepared — Do NOT Execute Without Authorization)

- **Target Application:** `dentra_staging` (Dokploy project `dentra-staging-cr3whh`, server `187.124.139.188`)
- **Configured Branch:** `staging`
- **Target URL:** `https://clinicstaging.xoftwarex.com`
- **Deployment Steps (Gate 6):**
  1. Trigger deployment of `dentra_staging` from Dokploy UI (or authorized Dokploy webhook/CLI) after `origin/staging` is updated.
  2. Monitor build & container health (`dentra_staging_app`, `dentra_staging_web`, `dentra_staging_worker`, `dentra_staging_scheduler`, `dentra_staging_mysql`, `dentra_staging_redis`).
  3. Run post-deploy checks (Gate 7): `php artisan migrate:status`, route/config cache health, and live HTTPS smoke checks on `https://clinicstaging.xoftwarex.com` (DCC, Patient Records, standalone encounter, receipt rendering).

---

## 15. Rollback Plan

1. **Application Code Rollback:**
   - Revert `staging` branch cleanly back to frozen baseline `91e4961e410dc4adb951094e8484337cd9cb7f68` (or `git revert` the checkpoint commit) and redeploy `dentra_staging` in Dokploy.
2. **Database & Storage Rollback (Gate 3B Encrypted Backups):**
   - **MySQL Backup:** `/root/backups/dentra_staging_pre_p72_20261125_231650Z.sql.gz.age` (`152K`, SHA-256 `c2ce9b92abad14ec2148fb5b43aeae2c56ab2eca452323f2edc90ed13e604d8f`)
   - **Storage Volume Backup (`dentra-staging-cr3whh_app_storage`):** `/root/backups/dentra_staging_app_storage_pre_p72_20261125_231610Z.tar.gz.age` (`2.2M`, SHA-256 `c2cd9557a43b6353afa4812bb585459843129d14cc71104359c86db84971b91e`)
   - **Decryption Key:** Stored exclusively on operator workstation at `~/.config/age/keys.txt` (`chmod 600`; public key `age1rgdsvgkfq5sa6wvrmsxgqht2z4c42tmv2z22xdmqnr0khnuxefqshv50dv`). Decrypt locally or stream over SSH only during an authorized restore.

---

## 16. Final Gate Assessment

| Gate | Scope | Status | Notes |
| :--- | :--- | :--- | :--- |
| **Gate 4A** | Git & Baseline Inventory | **PASS** | `development/module-3`, `staging`, `origin/staging` aligned at `91e4961e410dc4adb951094e8484337cd9cb7f68`. |
| **Gate 4B** | Code & Scope Integrity | **PASS** | All 85 modified + relevant untracked files accounted for. |
| **Gate 4C** | Automated Verification | **PASS** | Targeted PHPUnit `29/29` (`215` assertions); `tsc` `0` errors; Vitest `43/43` (`300/300`); Vite build `PASS` (`15.96s`); full PHPUnit `949/949` from Phase 7.2.3. |
| **Gate 4D** | Security & Secret Scan | **PASS** | `NO_SECRETS_IN_DIFF`; `.env*` untracked/gitignored. |
| **Gate 4E** | Release & Exclusion Manifests | **PASS** | Explicit `git add` & exclusion lists prepared. |
| **Gate 4F** | Migration Compatibility | **PASS** | `database/` clean; zero pending schema migrations. |
| **Gate 4G** | Checkpoint, Promotion & Rollback Plan | **PASS** | Commands prepared; working tree untouched pending operator authorization for Gate 5+. |
