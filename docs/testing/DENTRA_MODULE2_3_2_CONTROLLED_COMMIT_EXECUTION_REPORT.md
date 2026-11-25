# DENTRA V2 — Module 2.3.2 Controlled Strategy 2 Git Commit Execution Report

**Document ID:** `docs/testing/DENTRA_MODULE2_3_2_CONTROLLED_COMMIT_EXECUTION_REPORT.md`
**Phase:** Module 2.3.2 — Controlled Local Git Packaging & Post-Commit Verification
**Branch:** `staging`
**Date:** 2026-11-25
**Push / Deployment Authorization:** `NOT AUTHORIZED`
**Module 3:** `LOCKED / NOT AUTHORIZED / NOT STARTED`

---

## 1. Starting Git Baseline

- **Branch:** `staging`
- **Starting `HEAD`:** `91cca38a025393e5dc344a17e1f22a11aa0b969c`
- **Pre-Commit Index Backup:** Saved outside repository at `/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/scratch/pre_commit_real_git_index_backup` (`SHA-256: 642d4a100a2932ceca07a2b97359e71c35b719d5d64136184c964a070ac268a9`)
- **Pre-Commit `git diff --check`:** Exit `0`; `0` staged files; `12` modified tracked files; `3` untracked test files; `22` untracked `.md` reports; `82` untracked PNGs (`1` modified PNG `04-account-menu-1440x900-desktop.png`).

---

## 2. Executed Local Commits (Strategy 2 Order)

### Commit 1 — Module 1 Auth, OIDC & Unpaid Subscription Safeties
- **Commit Hash (`HEAD~2`):** `ea78045e96db43b93ad80f351fd41872b51166d4` (`ea78045`)
- **Commit Message:** `fix(auth): enforce unpaired OIDC trial cap and preserve commercial denial codes`
- **Actual Tree SHA:** `8671aa95c362ed001395d627edfb9e79fbb5b3ce` *(Matches simulated `TREE1` identically)*
- **Exact Files (`5 files changed, 405 insertions(+), 133 deletions(-)`):**
  1. `app/Http/Controllers/Auth/XoftwareOAuthController.php`
  2. `app/Http/Controllers/Web/FrontendFoundationController.php` *(Hunk 1 / line `60` ONLY: `+'ERR_SUBSCRIPTION_PAYMENT_REQUIRED'`)*
  3. `tests/Feature/Auth/AutomaticClinicOnboardingTest.php`
  4. `tests/Feature/Module1AuthOnboardingSubscriptionTest.php`
  5. `tests/e2e/modules/01-auth-onboarding-unpaid-subscription.spec.ts`

### Commit 2 — Module 2 + Module 2.1 Combined Atomic
- **Commit Hash (`HEAD~1`):** `88cc623458f9b5993e047e9a5b45836ee10bab20` (`88cc623`)
- **Commit Message:** `feat(workforce): harden dentist verification UI, permission gating, and dev fixture isolation`
- **Actual Tree SHA:** `f30ffed10d8f9dc9f59959ff93e676f79c9a08b6` *(Matches simulated `TREE2` identically)*
- **Exact Files (`8 files changed, 2410 insertions(+), 49 deletions(-)`):**
  1. `app/Http/Controllers/Web/FrontendFoundationController.php` *(Remaining Module 2/2.1 hunks `2821+`, `3255+`, `3410+`, `3575+`; Module 1 hunk absent `NO_MOD1_HUNK_IN_COMMIT2=OK`)*
  2. `resources/js/Components/Admin/DentistCredentialsModal.tsx`
  3. `resources/js/Components/Workforce/WorkforceStaffCard.tsx`
  4. `resources/js/Pages/Admin/Doctors.tsx`
  5. `resources/js/Pages/Admin/Workforce.tsx`
  6. `resources/js/__tests__/DentistVerificationRemediation.test.tsx`
  7. `tests/Feature/Module2ContextRbacVerificationEntitlementsTest.php`
  8. `tests/e2e/modules/02-context-rbac-verification-entitlements.spec.ts`

### Commit 3 — Documentation & Acceptance Reports
- **Commit Hash (`HEAD`):** `65bea932a0a6c4f4e816f8250595c2eb3b22de4e` (`65bea93`)
- **Commit Message:** `docs(testing): record Module 1-2 acceptance, Module 2.1-2.3 readiness and UAT runbooks`
- **Actual Tree SHA:** `090e90cea34a88b1bc04c672a280ba34ce889910`
- **Exact Files (`24 files changed, 1956 insertions(+), 265 deletions(-)`):**
  - Modified (`2`): `docs/testing/DENTRA_MASTER_ACCEPTANCE_CHECKLIST.md`, `docs/testing/DENTRA_MODULE_EXECUTION_REPORT.md`
  - Added (`22`): `DENTRA_MODULE2_1_REMEDIATION_REPORT.md`, `DENTRA_MODULE2_FINAL_REVIEW_AND_STAGING_READINESS.md`, `DENTRA_MODULE2_FINAL_INDEPENDENT_ACCEPTANCE_REPORT.md`, `DENTRA_MODULE2_STAGING_READINESS_AND_UAT_PLAN.md`, `DENTRA_MODULE2_2_*.md` (`8`), `DENTRA_MODULE2_3_*.md` (`9`), `DENTRA_MODULE2_3_1_GIT_PACKAGING_DRY_RUN.md`

---

## 3. Pre-Commit Automated Test Results & Exit Codes

### Before Commit 1
- Staged PHP `php -l` (`FrontendFoundationController.php`, `XoftwareOAuthController.php`): **`No syntax errors detected`** (Exit `0`)
- Module 1 PHPUnit (`Module1AuthOnboardingSubscriptionTest`, `AutomaticClinicOnboardingTest`, `XoftwareSSOFlowTest`): **`24 passed (208 assertions)`** in `34.57s` (Exit `0`)

### Before Commit 2
- Module 2 PHPUnit (`Module2ContextRbacVerificationEntitlementsTest`): **`7 passed (85 assertions)`** in `34.34s` (Exit `0`)
- Combined Auth PHPUnit (`Module2...` + `AuthorizationAndEntitlementRepairTest`): **`11 passed (210 assertions)`** in `32.64s` (Exit `0`)
- Workforce PHPUnit (`ClinicWorkforceManagementTest`): **`12 passed (121 assertions)`** in `31.55s` (Exit `0`)
- Financial Integrity PHPUnit (`FinancialIntegrityIncidentTest` + `PosFinancialIntegrityTest`): **`14 passed (104 assertions)`** in `30.29s` (Exit `0`)
- Vitest (`DentistVerificationRemediation`, `UnifiedWorkforceManagement`, `ClinicAdminConsolidation`): **`3 files, 23 passed`** in `6.07s` (Exit `0`)
- Production Vite Build (`npm run build`): **`✓ 3588 modules transformed`** in `15.70s` (Exit `0`)
- Module 2 Playwright E2E (`02-context-rbac-verification-entitlements.spec.ts`): **`6 passed`** in `3.2m` (Exit `0`)
- Global TypeScript (`npx tsc --noEmit`): **`EXIT_TSC=2` (FAILED globally)** solely on pre-existing `InvoiceShow.tsx(123,38)` & `(124,37)`

### Before Commit 3
- Staged `git diff --cached --check`: Exit `0` (trailing double-space line endings trimmed cleanly across the 22 new Markdown docs before Commit 3)

---

## 4. Shared-Controller Patch Separation & Simulated Tree Comparison

- [`FrontendFoundationController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/FrontendFoundationController.php) split cleanly: Commit 1 (`ea78045`) contains strictly Hunk 1 (`line 60`: `'ERR_SUBSCRIPTION_PAYMENT_REQUIRED'`); Commit 2 (`88cc623`) contains strictly Hunks 2–5 (`verifyDentist` 403/422 & `establishDevSession` dev-only reset/hooks).
- **Comparison Against Simulated Trees (Module 2.3.1):**
  - Commit 1 Tree `8671aa95c362ed001395d627edfb9e79fbb5b3ce` == Simulated `TREE1` (`8671aa95c362ed001395d627edfb9e79fbb5b3ce`) (**EXACT MATCH**)
  - Commit 2 Tree `f30ffed10d8f9dc9f59959ff93e676f79c9a08b6` == Simulated `TREE2` (`f30ffed10d8f9dc9f59959ff93e676f79c9a08b6`) (**EXACT MATCH**)
  - Commit 3 Tree `090e90cea34a88b1bc04c672a280ba34ce889910` vs Simulated `TREE3` (`efe62777b5511a176491d55f13ddb949317a22d3`): **Exact same 24 files and exact content semantics**, differing solely because trailing spaces (`  `) on lines inside the 22 newly created `.md` files were trimmed so `git diff --cached --check` exited `0` (the simulation in Module 2.3.1 had not trimmed trailing spaces).

---

## 5. Screenshot Preservation & Technical Debt Status

- **Option B PNG Preservation:** Zero PNGs committed; all `98` PNGs (`15,033,113` bytes: `57` Module 1 + `41` Module 2, including modified `04-account-menu-1440x900-desktop.png`) remain untouched on disk and indexed by SHA-256 in [`DENTRA_MODULE2_3_2_EVIDENCE_SHA256_MANIFEST.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE2_3_2_EVIDENCE_SHA256_MANIFEST.md). External upload remains `NOT ARCHIVED EXTERNALLY YET` until an approved archive bucket/destination is supplied.
- **TypeScript Technical Debt:** [`DENTRA_TECH_DEBT_INVOICESHOW_TYPESCRIPT.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_TECH_DEBT_INVOICESHOW_TYPESCRIPT.md) logs `InvoiceShow.tsx:123-124` (`TS2339`, `npx tsc --noEmit` exit `2`) cleanly outside Module 2/2.1 packaging; `InvoiceShow.tsx` was never modified.

---

## 6. Post-Commit Git State & Remaining Uncommitted Changes

- **`HEAD`:** `65bea932a0a6c4f4e816f8250595c2eb3b22de4e` (`staging` is 3 commits ahead of `origin/staging` @ `91cca38`; **nothing pushed**).
- **`git diff --cached --name-status`:** `0` staged files.
- **Remaining Uncommitted Items (All Explained):**
  1. `M docs/testing/evidence/module-01/04-account-menu-1440x900-desktop.png` *(preserved modified PNG per Option B)*
  2. `?? docs/testing/evidence/module-01/*.png` (`41` untracked PNGs) & `?? docs/testing/evidence/module-02/*.png` (`41` untracked PNGs)
  3. **Post-Commit Documentation Follow-Ups (`3` untracked `.md` files created after Commit 3 per Section 8/10/11):**
     - `docs/testing/DENTRA_MODULE2_3_2_EVIDENCE_SHA256_MANIFEST.md`
     - `docs/testing/DENTRA_TECH_DEBT_INVOICESHOW_TYPESCRIPT.md`
     - `docs/testing/DENTRA_MODULE2_3_2_CONTROLLED_COMMIT_EXECUTION_REPORT.md` *(this report)*
- **Application Code / Tests Remaining Uncommitted:** **ZERO (`0`)**.
