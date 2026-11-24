# DENTRA V2 — Module 2.2 Complete Git & Working-Tree Change Inventory

**Document ID:** `docs/testing/DENTRA_MODULE2_2_GIT_CHANGE_INVENTORY.md`
**Phase:** Module 2.2 — Staging Blocker Resolution & Deployment Readiness Verification
**Current Branch:** `staging`
**Local `HEAD`:** `91cca38a025393e5dc344a17e1f22a11aa0b969c` (`fix(deploy): bake app and Vite assets into PHP image and sync shared public volume for Nginx`)
**Diff Hygiene (`git diff --check`):** Exit `0` (zero whitespace errors, zero conflict markers)
**Date:** 2026-11-25

> [!IMPORTANT]
> **Strict Change Control Verified:** Zero files staged (`git add`), zero commits created, zero stashes/resets executed, zero evidence files removed.

---

## 1. Aggregate Working-Tree Summary (Prior to Module 2.2 Reports)

- **Tracked Modified Files:** `12` (`+1010 / -391` insertions/deletions across text files + `1` updated PNG)
- **Untracked Pre-Existing Files:** `104` total (`3` test files, `4` Module 2/2.1 test reports, `56` untracked PNGs in `docs/testing/evidence/module-01/`, `41` untracked PNGs in `docs/testing/evidence/module-02/`)
- **Untracked Module 2.2 Deliverables Created in This Task:** `8` documentation files under `docs/testing/DENTRA_MODULE2_2_*.md`
- **Unexplained / Unrelated Application Changes:** **None (`0` flagged `BLOCKED`)**. Every hunk traces cleanly to approved Module 1, Module 2, Module 2.1, evidence, or testing/documentation artifacts.

---

## 2. Exact Section Breakdown for Shared Multi-Module Modified Files

1. [`app/Http/Controllers/Web/FrontendFoundationController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/FrontendFoundationController.php) (`+78` total lines across 5 hunks):
   - **Line `60`** (`'ERR_SUBSCRIPTION_PAYMENT_REQUIRED'` added to `ALLOWED_LOGIN_ERROR_CODES`): **Module 1 (`REV-MOD01-02`)** *(Packaging Group 1)*
   - **Lines `2824–2847`** (`verifyDentist()` catches `\DomainException` -> `403 DENTIST_CANNOT_SELF_VERIFY`, `422` JSON for `DENTIST_LICENSE_NUMBER_REQUIRED` / `DENTIST_CREDENTIAL_EXPIRED`): **Module 2.1 (`REM-MOD02-02`)** *(Packaging Group 3)*
   - **Lines `3258–3262`** (`establishDevSession()` `operations_mode` dev-only toggle): **Module 2** *(Packaging Group 2; dev/testing + `APP_DEBUG=true` hard-guarded `404` otherwise)*
   - **Lines `3413–3480`** (`establishDevSession()` `staff_category`, `operational_preset`, `capability_overrides` reset, accidental `dev.staff` `DentistProfile` cleanup, cache invalidation): **Module 2.1 (`REM-MOD02-05`)** *(Packaging Group 3; dev/testing only)*
   - **Lines `3578–3592`** (`establishDevSession()` `dentist_verification_status` override & default `dev.doctor` standing restoration): **Module 2 / Module 2.1** *(Packaging Group 2/3; dev/testing only)*
2. [`resources/js/Components/Admin/DentistCredentialsModal.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Components/Admin/DentistCredentialsModal.tsx) (`+227` / `-...`):
   - **Module 2 Original UI Addition:** `canVerify` prop, `handleSaveAndVerify()`, **Save Info Only** / **Save & Verify Doctor** dual-action footer.
   - **Module 2.1 (`REM-MOD02-01`, `REM-MOD02-03`):** `canVerify = false` default, `dentist.license_number ?? ''` & specialization null guards, `onRefresh?.()`, `credentialsSavedClean` (`Retry Verification`), `modal-partial-save-notice`, falsy `{ success: false }` error handling, `showCloseButton={!isSubmitting}`.
3. [`resources/js/Pages/Admin/Workforce.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Pages/Admin/Workforce.tsx) (`+87`):
   - **Module 2 Original UI Addition:** Restored `Doctors` tab + `Verify Credentials` action inside Staff Directory row menu.
   - **Module 2.1 (`REM-MOD02-02`, `REM-MOD02-04`):** `handleVerifyDentist` empty-license guard & `{ success: false }` handling, `isSubmitting` disabling on row actions, `flex-nowrap` touch-scroll `role="tablist"` 5-tab bar, separated `Revoked` filter & pill from `Pending Review`, wired `onRefresh={reloadData}`.
4. [`resources/js/Components/Workforce/WorkforceStaffCard.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Components/Workforce/WorkforceStaffCard.tsx) (`+18`):
   - **Module 2 Original UI Addition:** Mobile card `Verify Credentials` action item (`canVerifyDoctors`, `isDoctorVerified`, `onVerifyDoctor`).
   - **Module 2.1 (`REM-MOD02-02`):** `isSubmitting` prop disabling action while submitting.

---

## 3. Complete File Inventory & Proposed Git Packaging Groups

| File / Path | Git Status | Module Ownership | Purpose | Risk | Proposed Packaging Group |
|---|---|---|---|---|---|
| [`app/Http/Controllers/Auth/XoftwareOAuthController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Auth/XoftwareOAuthController.php) | `M` | **1. Module 1 Inherited** | `REV-MOD01-01/02`: Unpaired OIDC fallback capped at `TRIAL`/`SUSPENDED`; preserves commercial denial codes (`ERR_SUBSCRIPTION_PAYMENT_REQUIRED`, `ERR_NO_CLINIC_ENTITLEMENT`) | Low (Module 1 Approved) | **Group A — Module 1 Auth/Entitlement Commit** |
| [`tests/Feature/Auth/AutomaticClinicOnboardingTest.php`](file:///home/zendrick/projects/Clinic/tests/Feature/Auth/AutomaticClinicOnboardingTest.php) | `M` | **4. Tests (Module 1)** | Expect `ERR_NO_CLINIC_ENTITLEMENT` on denial (`REV-MOD01-02`) | Low | **Group A — Module 1** |
| [`tests/Feature/Module1AuthOnboardingSubscriptionTest.php`](file:///home/zendrick/projects/Clinic/tests/Feature/Module1AuthOnboardingSubscriptionTest.php) | `M` | **4. Tests (Module 1)** | `REV-MOD01-01/02` PHPUnit verification (`+153`) | Low | **Group A — Module 1** |
| [`tests/e2e/modules/01-auth-onboarding-unpaid-subscription.spec.ts`](file:///home/zendrick/projects/Clinic/tests/e2e/modules/01-auth-onboarding-unpaid-subscription.spec.ts) | `M` | **4. Tests (Module 1)** | 6-viewport Playwright coverage across all subscription states & account menu (`REV-MOD01-03`) | Low | **Group A — Module 1** |
| [`docs/testing/evidence/module-01/*`](file:///home/zendrick/projects/Clinic/docs/testing/evidence/module-01) | `M` (`1`) / `??` (`56`) | **6. Evidence (Module 1)** | 57 PNG screenshots from 6-viewport Module 1 Playwright runs | None | **Group D — QA Evidence (or archive policy)** |
| [`app/Http/Controllers/Web/FrontendFoundationController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/FrontendFoundationController.php) | `M` | **1 / 2 / 3 (Split Hunks)** | Line `60` Module 1; lines `2824–2847` (`REM-MOD02-02` `verifyDentist` 403/422); lines `3258–3592` dev-session test harness (`404` outside dev/testing) | Low (`404` in staging) | **Group A (`line 60`) / Group B (`2824+`, `3258+`)** *(Stage via `git add -p` if splitting)* |
| [`resources/js/Components/Admin/DentistCredentialsModal.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Components/Admin/DentistCredentialsModal.tsx) | `M` | **2 + 3 (`REM-MOD02-01/03`)** | Save & Verify modal flow + partial-failure recovery + `canVerify=false` default | Low-Med (Vitest/PW covered) | **Group B — Module 2 & 2.1 Verification UI Commit** |
| [`resources/js/Pages/Admin/Doctors.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Pages/Admin/Doctors.tsx) | `M` | **3 (`REM-MOD02-03`)** | Pass `canVerify={canVerifyDoctors}` & `onRefresh={reloadDoctors}` to modal (`+2`) | Low | **Group B — Module 2 & 2.1** |
| [`resources/js/Pages/Admin/Workforce.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Pages/Admin/Workforce.tsx) | `M` | **2 + 3 (`REM-MOD02-02/04`)** | 5-tab non-wrapping bar, `Revoked` separation, empty-license guard & quick verify action | Low-Med (Vitest/PW covered) | **Group B — Module 2 & 2.1** |
| [`resources/js/Components/Workforce/WorkforceStaffCard.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Components/Workforce/WorkforceStaffCard.tsx) | `M` | **2 + 3 (`REM-MOD02-02`)** | Mobile card `Verify Credentials` + `isSubmitting` guard | Low | **Group B — Module 2 & 2.1** |
| [`resources/js/__tests__/DentistVerificationRemediation.test.tsx`](file:///home/zendrick/projects/Clinic/resources/js/__tests__/DentistVerificationRemediation.test.tsx) | `??` | **4. Tests (Module 2.1)** | 12 Vitest + RTL tests covering `REM-MOD02-01..04, 06` | None | **Group B — Module 2 & 2.1** |
| [`tests/Feature/Module2ContextRbacVerificationEntitlementsTest.php`](file:///home/zendrick/projects/Clinic/tests/Feature/Module2ContextRbacVerificationEntitlementsTest.php) | `??` | **4. Tests (Module 2 + 2.1)** | 7 PHPUnit integration tests covering `TC-MOD02-01..04`, `REM-MOD02-02`, `REM-MOD02-05` | None | **Group B — Module 2 & 2.1** |
| [`tests/e2e/modules/02-context-rbac-verification-entitlements.spec.ts`](file:///home/zendrick/projects/Clinic/tests/e2e/modules/02-context-rbac-verification-entitlements.spec.ts) | `??` | **4. Tests (Module 2 + 2.1)** | 6 Playwright E2E specs (`PW-MOD02-01..06`) across 6 viewports | None | **Group B — Module 2 & 2.1** |
| [`docs/testing/evidence/module-02/*`](file:///home/zendrick/projects/Clinic/docs/testing/evidence/module-02) | `??` (`41`) | **6. Evidence (Module 2 + 2.1)** | 41 PNG screenshots from 6-viewport Module 2/2.1 Playwright runs | None | **Group D — QA Evidence** |
| `docs/testing/DENTRA_MASTER_ACCEPTANCE_CHECKLIST.md`, `DENTRA_MODULE_EXECUTION_REPORT.md` | `M` (`2`) | **5. Documentation** | Updated Module 1 & Module 2 acceptance status, results, and disclosures | None | **Group C — Acceptance & Staging Docs** |
| `docs/testing/DENTRA_MODULE2_1_REMEDIATION_REPORT.md`, `DENTRA_MODULE2_FINAL_REVIEW_AND_STAGING_READINESS.md`, `DENTRA_MODULE2_FINAL_INDEPENDENT_ACCEPTANCE_REPORT.md`, `DENTRA_MODULE2_STAGING_READINESS_AND_UAT_PLAN.md` | `??` (`4`) | **5. Documentation** | Module 2.1 remediation, independent audit, approval record & initial staging readiness | None | **Group C — Acceptance & Staging Docs** |
| `docs/testing/DENTRA_MODULE2_2_*.md` *(this batch, 8 files)* | `??` (`8`) | **5. Documentation (Module 2.2)** | Staging blocker resolution, DB backup/restore, QA audit, Dokploy, Xoftware X, monitoring, UAT, final readiness | None | **Group C — Acceptance & Staging Docs** |
| **Unrelated / Unexplained Changes** | — | **7. None** | Zero unrelated or unexplained application edits found (`0` blocked files) | — | — |
