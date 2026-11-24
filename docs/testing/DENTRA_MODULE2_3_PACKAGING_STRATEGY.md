# DENTRA V2 — Module 2.3 Dependency & Packaging Strategy

**Document ID:** `docs/testing/DENTRA_MODULE2_3_PACKAGING_STRATEGY.md`
**Phase:** Module 2.3 — Phase C
**Date:** 2026-11-25

---

## 1. Cross-Group Dependency Analysis

1. **Group A (`Module 1`) Internal Coupling:**
   - `XoftwareOAuthController.php` flashes `'error' => 'ERR_SUBSCRIPTION_PAYMENT_REQUIRED'` and expects [`FrontendFoundationController.php:60`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/FrontendFoundationController.php#L60) to allowlist that code so `/login` displays the commercial denial reason.
   - `01-auth-onboarding-unpaid-subscription.spec.ts` relies only on existing `/dev/session-login` parameters (`plan_code`, `subscription_status`) already committed before `91cca38`.
   - Therefore **Group A is functionally self-contained**, **except** it shares `FrontendFoundationController.php` (`line 60` vs Module 2/2.1 `lines 2824+`, `3258+`).
2. **Group B (`Module 2`) + Group C (`Module 2.1`) Tight Coupling:**
   - All 3 original Module 2 UI files (`DentistCredentialsModal.tsx`, `Workforce.tsx`, `WorkforceStaffCard.tsx`) had medium/low defects (`REM-MOD02-01..05`) that were remediated inline across the same 3 files plus `Doctors.tsx`, `FrontendFoundationController.php:2824-3592`, and tests (`DentistVerificationRemediation.test.tsx`, `PW-MOD02-06`).
   - **Never commit Group B without Group C:** Doing so would temporarily re-introduce empty-license HTTP 500s (`REM-MOD02-02`), partial-failure stale state (`REM-MOD02-01`), `Doctors.tsx` missing `canVerify` prop (`REM-MOD02-03`), `360px` tab wrapping (`REM-MOD02-04`), and `establishDevSession` preset flakiness (`REM-MOD02-05`).
3. **Configuration, Route & Schema Dependencies:**
   - **Zero new routes, middleware aliases, composer/npm dependencies, `.env` keys, or DB migrations** exist across Groups A, B, and C.
   - `routes/web.php`, `ClinicAdminWorkspaceService.php`, and `DentistProfile.php` were already committed in `91cca38`.

---

## 2. Three Evaluated Packaging Strategies

### Strategy 1 — Single Atomic Package (Modules 1 + 2 + 2.1 + Tests + Docs [+ Evidence])
- **Concept:** One commit for all approved local code & tests (optionally keeping Docs/Evidence in a second commit).
- **Advantages:** Zero `git add -p` hunk surgery on `FrontendFoundationController.php`; guaranteed compilable/tested state matching exact independent verification.
- **Risks:** Mixes Module 1 auth/OIDC changes with Module 2/2.1 Workforce verification UI in one revert unit (`git revert` reverts both).
- **Dependency Order:** Single commit -> Vite build/CI.
- **Rollback Considerations:** Reverting undoes both Module 1 and Module 2 together.
- **Required Reviewer Approval:** Project Owner.

### Strategy 2 — Dependency-Aware Sequential Packages *(RECOMMENDED FOR CODE HYGIENE)*
- **Concept:** Split cleanly by reviewable domain & safety boundary:
  - **Commit 1 (`Module 1`):** `XoftwareOAuthController.php` + `FrontendFoundationController.php` *(line `60` only via `git add -p`)* + Module 1 tests (`AutomaticClinicOnboardingTest.php`, `Module1AuthOnboardingSubscriptionTest.php`, `01-auth-onboarding-unpaid-subscription.spec.ts`).
  - **Commit 2 (`Module 2 + 2.1 Combined`):** Merged Group B + Group C (`DentistCredentialsModal.tsx`, `Doctors.tsx`, `Workforce.tsx`, `WorkforceStaffCard.tsx`, remaining hunks of `FrontendFoundationController.php`, `DentistVerificationRemediation.test.tsx`, `Module2ContextRbacVerificationEntitlementsTest.php`, `02-context-rbac-verification-entitlements.spec.ts`). *(Group B and Group C MUST stay together in Commit 2 so no broken un-remediated commit ever exists in Git history.)*
  - **Commit 3 (`Group E Documentation`):** Acceptance reports, checklists, readiness/UAT docs (`docs/testing/*.md`).
  - **Commit 4 (Optional per Owner Git Asset Policy — `Group D/E Binary PNGs`):** `82`+`1` PNG screenshots in `docs/testing/evidence/module-01/` and `module-02/` (or store externally/LFS if repo bloat is undesired).
- **Advantages:** Clean git history separating Module 1 OIDC fixes from Module 2/2.1 Workforce UI; safe independent revertability (can revert Module 2/2.1 without rolling back approved Module 1 OIDC fixes); keeps Group B & C atomically intact.
- **Risks:** Requires careful interactive hunk staging (`git add -p app/Http/Controllers/Web/FrontendFoundationController.php`) to isolate `line 60` cleanly and re-running tests on Commit 1 before committing Commit 2 (or fast-verifying working tree parity after Commit 2).
- **Dependency Order:** Commit 1 (`Module 1`) -> Commit 2 (`Module 2 + 2.1`) -> Commit 3 (`Docs`) -> Commit 4 (`Evidence`, if committed to Git).
- **Rollback Considerations:** Commit 2 can be `git revert`ed independently while preserving Commit 1 (`Module 1`).
- **Required Reviewer Approval:** Project Owner approval of commit grouping + interactive staging confirmation.

### Strategy 3 — Separate Documentation & Binary Evidence Package
- **Concept:** Commit code commits first (via Strategy 1 or 2), deferring or excluding `82+` binary PNGs from `staging` history if repository binary size is a concern, while committing Markdown audit trails separately.
- **Advantages:** Keeps code commits small and CI diffs readable (`434`-line markdown churn & `98` PNG binaries don't clutter code review).
- **Risks:** Audit screenshots live outside commit SHA unless tracked in a companion commit or archived artifact storage.
- **Dependency Order:** Code commit(s) -> Documentation commit -> Binary evidence commit (or artifact archive).
- **Rollback Considerations:** Docs/evidence commits never require container rebuilds.
- **Required Reviewer Approval:** Project Owner decision on committing `docs/testing/evidence/**/*.png` (~9+ MB combined across `module-01` & `module-02`) vs external archive.

---

## 3. Recommended Strategy

**Recommendation: Strategy 2 (Dependency-Aware Sequential Commits: Commit 1 [Module 1] -> Commit 2 [Module 2 + 2.1 combined] -> Commit 3 [Markdown Documentation] -> Commit 4 [Optional Evidence PNGs per Owner Policy]).**

**Rationale:** Every file already passed review, Group B (`Module 2`) and Group C (`Module 2.1`) MUST ship together cleanly, while isolating Commit 1 (`Module 1` OIDC/entitlement security fixes) allows clean auditability and independent rollback without touching auth code if a future UI revert is needed. Separating Markdown docs & optional PNGs keeps code PR diffs focused.
