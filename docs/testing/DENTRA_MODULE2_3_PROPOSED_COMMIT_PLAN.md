# DENTRA V2 — Module 2.3 Proposed Commit Plan *(Proposals Only — Do Not Execute Without Authorization)*

**Document ID:** `docs/testing/DENTRA_MODULE2_3_PROPOSED_COMMIT_PLAN.md`
**Phase:** Module 2.3 — Phase G
**Baseline:** `staging` @ `91cca38a025393e5dc344a17e1f22a11aa0b969c`
**Recommended Strategy:** Strategy 2 — Dependency-Aware Sequential Commits

> [!IMPORTANT]
> **Notice:** Zero `git add`, `git commit`, or `git push` commands were executed. Every entry below is a **proposal awaiting explicit Project Owner authorization**.

---

## Proposed Commit 1 — Module 1 Auth, OIDC & Unpaid Subscription Safeties

- **Proposed Commit Title:** `fix(auth): enforce unpaired OIDC trial cap and preserve commercial denial codes (REV-MOD01-01..03)`
- **Module Ownership:** GROUP A — Module 1 (plus Line `60` of `FrontendFoundationController.php`)
- **Included Files:**
  - `app/Http/Controllers/Auth/XoftwareOAuthController.php`
  - `app/Http/Controllers/Web/FrontendFoundationController.php` — **Line `60` ONLY (`'ERR_SUBSCRIPTION_PAYMENT_REQUIRED'` inside `ALLOWED_LOGIN_ERROR_CODES`, staged via `git add -p`)**
  - `tests/Feature/Auth/AutomaticClinicOnboardingTest.php`
  - `tests/Feature/Module1AuthOnboardingSubscriptionTest.php`
  - `tests/e2e/modules/01-auth-onboarding-unpaid-subscription.spec.ts`
- **Excluded Files:** All Module 2 / 2.1 UI & backend hunks (`FrontendFoundationController.php:2824+`), Module 2 tests, documentation, binary screenshots.
- **Dependencies:** `HEAD` (`91cca38`) — zero external prerequisites.
- **Validation Command (Before Moving to Commit 2):**
  ```bash
  docker exec dentra-web php artisan test tests/Feature/Module1AuthOnboardingSubscriptionTest.php tests/Feature/Auth/AutomaticClinicOnboardingTest.php tests/Feature/Auth/XoftwareSSOFlowTest.php
  ```
- **Rollback Considerations:** Single clean `git revert <commit1_sha>` restores prior OIDC fallback & login allowlist without affecting Module 2 UI.

---

## Proposed Commit 2 — Module 2 & 2.1 Context, Dentist Verification UI & Remediations (`REM-MOD02-01..06`)

- **Proposed Commit Title:** `feat(workforce): harden dentist verification UI, permission gating, and dev fixture isolation (Module 2 + 2.1)`
- **Module Ownership:** GROUP B (`Module 2`) + GROUP C (`Module 2.1` `REM-MOD02-01..06`) combined cleanly
- **Included Files:**
  - `app/Http/Controllers/Web/FrontendFoundationController.php` *(remaining hunks: `verifyDentist` lines `2824–2847`, `establishDevSession` lines `3258–3262`, `3413–3480`, `3578–3592`)*
  - `resources/js/Components/Admin/DentistCredentialsModal.tsx`
  - `resources/js/Components/Workforce/WorkforceStaffCard.tsx`
  - `resources/js/Pages/Admin/Doctors.tsx`
  - `resources/js/Pages/Admin/Workforce.tsx`
  - `resources/js/__tests__/DentistVerificationRemediation.test.tsx`
  - `tests/Feature/Module2ContextRbacVerificationEntitlementsTest.php`
  - `tests/e2e/modules/02-context-rbac-verification-entitlements.spec.ts`
- **Excluded Files:** `XoftwareOAuthController.php`, Module 1 tests (already in Commit 1), docs, binary PNG screenshots.
- **Dependencies:** Commit 1 (`FrontendFoundationController.php` cleanly merged above Commit 1).
- **Validation Commands:**
  ```bash
  docker exec dentra-web php artisan test tests/Feature/Module2ContextRbacVerificationEntitlementsTest.php tests/Feature/AuthorizationAndEntitlementRepairTest.php tests/Feature/Workforce/ClinicWorkforceManagementTest.php tests/Feature/FinancialIntegrityIncidentTest.php tests/Feature/PosFinancialIntegrityTest.php
  docker run --rm -v /home/zendrick/projects/Clinic:/app -w /app flexzone-chromium:test sh -c "npx vitest run resources/js/__tests__/DentistVerificationRemediation.test.tsx resources/js/__tests__/UnifiedWorkforceManagement.test.tsx resources/js/__tests__/ClinicAdminConsolidation.test.tsx && npm run build"
  ```
- **Rollback Considerations:** `git revert <commit2_sha>` cleanly reverts Module 2/2.1 Workforce UI + `verifyDentist` 422 handler while leaving Module 1 OIDC security (`Commit 1`) intact. Zero DB schema rollbacks needed (`0` migrations added).

---

## Proposed Commit 3 — Module 1–2.3 Acceptance Documentation, Checklists & Readiness Audits

- **Proposed Commit Title:** `docs(testing): record Module 1-2 acceptance, Module 2.1-2.3 readiness & UAT runbooks`
- **Module Ownership:** GROUP E — Markdown Documentation
- **Included Files:**
  - `docs/testing/DENTRA_MASTER_ACCEPTANCE_CHECKLIST.md`
  - `docs/testing/DENTRA_MODULE_EXECUTION_REPORT.md`
  - `docs/testing/DENTRA_MODULE2_1_REMEDIATION_REPORT.md`
  - `docs/testing/DENTRA_MODULE2_FINAL_REVIEW_AND_STAGING_READINESS.md`
  - `docs/testing/DENTRA_MODULE2_FINAL_INDEPENDENT_ACCEPTANCE_REPORT.md`
  - `docs/testing/DENTRA_MODULE2_STAGING_READINESS_AND_UAT_PLAN.md`
  - `docs/testing/DENTRA_MODULE2_2_*.md` *(8 files)*
  - `docs/testing/DENTRA_MODULE2_3_*.md` *(9 files)*
- **Excluded Files:** All PHP/TSX/test code (`Commits 1–2`), binary PNG screenshots (`Commit 4`).
- **Dependencies:** Follows Commit 2 (only documentation).
- **Validation Command:** `git diff --check` (`exit 0`).
- **Rollback Considerations:** Zero runtime impact.

---

## Proposed Commit 4 *(Optional — Requires Owner Policy Decision)* — Playwright Visual Evidence PNGs

- **Proposed Commit Title:** `chore(evidence): add 6-viewport Playwright acceptance screenshots for Modules 1 and 2`
- **Module Ownership:** GROUP E — Binary Evidence
- **Included Files:**
  - `docs/testing/evidence/module-01/*.png` (`1` modified + `41` untracked new files)
  - `docs/testing/evidence/module-02/*.png` (`41` untracked new files)
- **Excluded Files:** Everything else (`Commits 1–3`).
- **Dependencies:** Follows Commit 3 (optional; alternatively archive PNGs in external artifact store / `.gitignore` future evidence if keeping Git repo slim).
- **Validation Command:** Verify file integrity & `git status --short` clean (`0` leftover untracked files).
- **Rollback Considerations:** Cleanly drop/revert binary commit without affecting application build.
