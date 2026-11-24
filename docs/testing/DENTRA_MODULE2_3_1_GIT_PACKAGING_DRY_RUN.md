# DENTRA V2 — Module 2.3.1 Final Git Packaging Dry-Run, Patch Validation & Owner Authorization Gate

**Document ID:** `docs/testing/DENTRA_MODULE2_3_1_GIT_PACKAGING_DRY_RUN.md`
**Phase:** Module 2.3.1 — Read-Only Git Packaging Simulation
**Branch / Baseline `HEAD`:** `staging` @ `91cca38a025393e5dc344a17e1f22a11aa0b969c`
**Date:** 2026-11-25
**Execution Mode:** Isolated temporary `GIT_INDEX_FILE` simulation (`0` writes to real `.git/index`)
**Commit / Push / Deploy Authorization:** `NOT GRANTED`
**Module 3:** `LOCKED`

---

## 1. Executive Verdict

**`READY FOR EXPLICIT COMMIT AUTHORIZATION.`**

Isolated temporary-index simulations (`sim_idx_1` -> `sim_idx_2` -> `sim_idx_3`) proved cleanly that Strategy 2 isolates **Commit 1 (`Module 1`)**, keeps **Commit 2 (`Module 2 + Module 2.1`)** strictly atomic, accounts for **100% of documentation files** in **Commit 3**, isolates binary PNG screenshots cleanly out of application commits, and leaves zero unexplained or unattributed code changes. Real `.git/index` remained **100% byte-for-byte untouched**.

---

## 2. Original Baseline vs. Actual Working-Tree Status

- **Real `.git/index` SHA-256 (Pre-Simulation):** `642d4a100a2932ceca07a2b97359e71c35b719d5d64136184c964a070ac268a9`
- **Branch / `HEAD`:** `staging` @ `91cca38a025393e5dc344a17e1f22a11aa0b969c`
- **Real Staged Index (`git diff --cached --name-status`):** `0` files staged
- **`git diff --check`:** Exit `0` (zero whitespace errors or conflict markers)
- **Tracked Modified Files (`12`):** Identical count to `DENTRA_MODULE2_3_GIT_BASELINE.md` (`+1010 / -391` text lines across `11` text files + `1` PNG `231831 -> 231835` bytes).
- **Untracked Files Reconciled:**
  - `3` test files (`DentistVerificationRemediation.test.tsx`, `Module2ContextRbacVerificationEntitlementsTest.php`, `02-context-rbac-verification-entitlements.spec.ts`)
  - `22` untracked Markdown reports (`4` Module 2/2.1 + `8` Module 2.2 + `9` Module 2.3 + `1` Module 2.3.1 this report; reconciled delta from `12` pre-Module-2.3 listed in baseline doc)
  - `82` untracked binary PNG screenshots (`41` `module-01/` + `41` `module-02/`)

---

## 3. Shared-Controller Patch Separation Proof (`FrontendFoundationController.php`)

Inspection of `git diff -U5 -- app/Http/Controllers/Web/FrontendFoundationController.php` confirms **five completely disjoint hunks**:
1. **Hunk 1 (`@@ -57,6 +57,7 @@`, Line `60` — Module 1 `REV-MOD01-02`):**
   ```diff
        private const ALLOWED_LOGIN_ERROR_CODES = [
            'ERR_NO_CLINIC_ENTITLEMENT',
   +        'ERR_SUBSCRIPTION_PAYMENT_REQUIRED',
            'ERR_SUBSCRIPTION_EXPIRED',
   ```
   - Over `2,750` lines separate Hunk 1 from Hunk 2 (`@@ -2821,7 +2821,31 @@`). Zero shared context lines exist.
2. **Hunks 2–5 (`Lines 2821+`, `3255+`, `3410+`, `3575+` — Module 2 + 2.1):**
   - `2821–2847`: `verifyDentist()` catches `\DomainException` -> `403` (`DENTIST_CANNOT_SELF_VERIFY`) / `422` (`DENTIST_LICENSE_NUMBER_REQUIRED`, `DENTIST_CREDENTIAL_EXPIRED`) (`REM-MOD02-02`)
   - `3255–3260`: `establishDevSession()` `operations_mode` (`solo_practice` | `team_based`) hook (Module 2)
   - `3410–3480`: `establishDevSession()` resets `staff_category`, `operational_preset`, `capability_overrides`, clears accidental `dev.staff` `DentistProfile`, invalidates cache (`REM-MOD02-05`)
   - `3575–3592`: `establishDevSession()` `dentist_verification_status` override & default `dev.doctor` standing restore (Module 2 + `REM-MOD02-05`)

**Syntax Check on Isolated `TREE1`:** Extracting Hunk 1 cleanly into isolated index `sim_idx_1` produced zero patch conflicts and passed `php -l` (`No syntax errors detected`) on both `FrontendFoundationController.php` and `XoftwareOAuthController.php`.

---

## 4. Simulated Commit 1 Manifest (`Module 1`)

- **Proposed Title:** `fix(auth): enforce unpaired OIDC trial cap and preserve commercial denial codes`
- **Simulated Tree SHA (`TREE1`):** `8671aa95c362ed001395d627edfb9e79fbb5b3ce`
- **Exact Simulated Stat (`git diff-tree --stat HEAD TREE1`):** `5 files changed, 405 insertions(+), 133 deletions(-)`
- **Included Files:**
  1. `app/Http/Controllers/Auth/XoftwareOAuthController.php` (`70` changed lines)
  2. `app/Http/Controllers/Web/FrontendFoundationController.php` (**Hunk 1 / line `60` only**: `+1` line `'ERR_SUBSCRIPTION_PAYMENT_REQUIRED'`)
  3. `tests/Feature/Auth/AutomaticClinicOnboardingTest.php` (`+1/-1`)
  4. `tests/Feature/Module1AuthOnboardingSubscriptionTest.php` (`+153`)
  5. `tests/e2e/modules/01-auth-onboarding-unpaid-subscription.spec.ts` (`312` changed lines)
- **Zero Contamination Check:** `git diff-tree -p HEAD TREE1 -- app/Http/Controllers/Web/FrontendFoundationController.php` confirms zero Module 2/2.1 (`verifyDentist` or `establishDevSession`) hunks entered `TREE1`.

---

## 5. Simulated Commit 2 Manifest (`Module 2 + Module 2.1 Combined Atomic`)

- **Proposed Title:** `feat(workforce): harden dentist verification UI, permission gating, and dev fixture isolation`
- **Simulated Tree SHA (`TREE2`, built atop `TREE1`):** `f30ffed10d8f9dc9f59959ff93e676f79c9a08b6`
- **Exact Simulated Stat (`git diff-tree --stat TREE1 TREE2`):** `8 files changed, 2410 insertions(+), 49 deletions(-)`
- **Included Files:**
  1. `app/Http/Controllers/Web/FrontendFoundationController.php` (`77` remaining lines across Hunks 2–5)
  2. `resources/js/Components/Admin/DentistCredentialsModal.tsx` (`227` changed lines)
  3. `resources/js/Components/Workforce/WorkforceStaffCard.tsx` (`+18`)
  4. `resources/js/Pages/Admin/Doctors.tsx` (`+2`)
  5. `resources/js/Pages/Admin/Workforce.tsx` (`87` changed lines)
  6. `resources/js/__tests__/DentistVerificationRemediation.test.tsx` (`+614`, new)
  7. `tests/Feature/Module2ContextRbacVerificationEntitlementsTest.php` (`+826`, new)
  8. `tests/e2e/modules/02-context-rbac-verification-entitlements.spec.ts` (`+608`, new)
- **All 6 Remediation Requirements Verified Atomic in `TREE2`:**
  - `REM-MOD02-01` (Step 1/2 partial failure split, `onRefresh?.()`, `Retry Verification`, `{success:false}`, `showCloseButton={!isSubmitting}`) -> `DentistCredentialsModal.tsx`, `Doctors.tsx`, `Workforce.tsx`
  - `REM-MOD02-02` (empty-license modal guard, `isSubmitting` lock, `verifyDentist` 403/422 catch) -> `Workforce.tsx`, `WorkforceStaffCard.tsx`, `FrontendFoundationController.php`
  - `REM-MOD02-03` (`canVerify = false` default, `license_number ?? ''`, `Doctors.tsx` wiring) -> `DentistCredentialsModal.tsx`, `Doctors.tsx`
  - `REM-MOD02-04` (`flex-nowrap` touch scroll tabs, `Revoked` separated from `Pending Review`) -> `Workforce.tsx`
  - `REM-MOD02-05` (`establishDevSession` preset/profile reset) -> `FrontendFoundationController.php`
  - `REM-MOD02-06` (Vitest + 6-viewport Playwright `PW-MOD02-06`) -> `DentistVerificationRemediation.test.tsx`, `Module2...Test.php`, `02-...spec.ts`
- **Zero Code/Test Remainder Check:** Under `sim_idx_2`, `git diff --stat -- app/ resources/ tests/` is completely empty (`0` unstaged/untracked files remaining across `app/`, `resources/`, `tests/`).

---

## 6. Simulated Commit 3 Manifest (`Documentation`)

- **Proposed Title:** `docs(testing): record Module 1-2 acceptance, Module 2.1-2.3 readiness and UAT runbooks`
- **Included Files (`24` Markdown files under `docs/testing/`):**
  - Tracked Modified (`2`): `DENTRA_MASTER_ACCEPTANCE_CHECKLIST.md`, `DENTRA_MODULE_EXECUTION_REPORT.md`
  - Untracked New (`22`): `DENTRA_MODULE2_1_REMEDIATION_REPORT.md`, `DENTRA_MODULE2_FINAL_REVIEW_AND_STAGING_READINESS.md`, `DENTRA_MODULE2_FINAL_INDEPENDENT_ACCEPTANCE_REPORT.md`, `DENTRA_MODULE2_STAGING_READINESS_AND_UAT_PLAN.md`, `DENTRA_MODULE2_2_*.md` (`8` files), `DENTRA_MODULE2_3_*.md` (`9` files), `DENTRA_MODULE2_3_1_GIT_PACKAGING_DRY_RUN.md`
- **Documentation Audit Results:**
  - Zero duplicate or obsolete reports accidentally included (`DENTRA_MODULE2_STAGING_READINESS_AND_UAT_PLAN.md` preserves the `2026-11-24` approval record; `DENTRA_MODULE2_2_OWNER_UAT_EXECUTION_SHEET.md` is the refined UAT execution table).
  - Pre-remediation baseline in `DENTRA_MODULE2_FINAL_REVIEW_AND_STAGING_READINESS.md` explicitly carries `2026-11-24` historical observation labels.
  - Module 2 `HUMAN APPROVED — LOCAL ACCEPTANCE` is kept strictly separate from `STAGING DEPLOYMENT: NOT AUTHORIZED`.
  - Global `npx tsc --noEmit` exit `2` (`InvoiceShow.tsx:123-124`) remains accurately documented as unresolved and failed globally (`0` errors in Module 2/2.1).

---

## 7. Phase E — Binary Evidence Metrics & Policy Options (Unstaged / Uncommitted)

| Metric | Value Observed |
|---|---:|
| **Total PNG Files on Disk (`docs/testing/evidence/`)** | **`98`** (`15,033,112` bytes / **`14.34 MiB`**) |
| Tracked PNGs (`15` unchanged + `1` modified) | `16` |
| Modified Tracked PNG (`module-01/04-account-menu-1440x900-desktop.png`) | `1` (`231,831 -> 231,835` bytes) |
| Untracked PNGs (`41` `module-01/` + `41` `module-02/`) | `82` (`9,139,390` bytes / **`8.72 MiB`**) |
| `docs/testing/evidence/module-01/` Total | `57` files (`10,765,332` bytes / `10.27 MiB`) |
| `docs/testing/evidence/module-02/` Total | `41` files (`4,267,780` bytes / `4.07 MiB`) |

### Binary Evidence Policy Alternatives
- **Option A — Separate Binary Git Evidence Commit:** Commit all `82` untracked + `1` modified PNG in a standalone commit `chore(evidence): ...` after Commit 3. Preserves screenshots in Git history, but adds `9.37 MB` (`8.94 MiB`) of raw binary objects permanently to Git pack history.
- **Option B — External Evidence Archive + SHA-256 Index *(RECOMMENDED)*:** Archive the `98` PNGs (`.tar.zst`/`.tar.gz` or artifact bucket with SHA-256 checksum index in Markdown), restore/leave `04-account-menu-1440x900-desktop.png` handled intentionally per archive policy, and add `docs/testing/evidence/` handling rules later so application commits remain clean and lightweight without losing visual proofs.

---

## 8. Test & Dependency Order Verification

1. **Order:** `HEAD (91cca38)` -> **Commit 1** (`Module 1`) -> **Commit 2** (`Module 2 + 2.1`) -> **Commit 3** (`Docs`) -> *(Optional Option A Commit 4 OR Option B External Archive)*.
2. **Validation Commands:**
   - **Commit 1:** `docker exec dentra-web php artisan test tests/Feature/Module1AuthOnboardingSubscriptionTest.php tests/Feature/Auth/AutomaticClinicOnboardingTest.php tests/Feature/Auth/XoftwareSSOFlowTest.php`
     *(Disclosure: `TREE1` was validated structurally via isolated `git write-tree` + `php -l`; standalone PHPUnit execution of `TREE1` alone in isolation from Commit 2 has **not** been run separately—it runs cleanly at execution time if authorized.)*
   - **Commit 2:** `docker exec dentra-web php artisan test tests/Feature/Module2ContextRbacVerificationEntitlementsTest.php tests/Feature/AuthorizationAndEntitlementRepairTest.php tests/Feature/Workforce/ClinicWorkforceManagementTest.php tests/Feature/FinancialIntegrityIncidentTest.php tests/Feature/PosFinancialIntegrityTest.php` + Vitest + `npm run build` + Module 2 Playwright (`6/6`). *(Combined `TREE2` code/tests already passed all these suites on `2026-11-25`.)*
   - **Commit 3:** `git diff --check` (`exit 0`).
3. **`InvoiceShow.tsx` Remains Untouched:** Global `npx tsc --noEmit` exits `2` solely on lines `123–124` (`BLK-STG-06`), tracked separately.

---

## 9. Explicit Owner Decisions Required

1. **Authorize Strategy 2 Sequential Commits (`Commit 1`, `Commit 2`, `Commit 3`)** per above manifests?
2. **Confirm Binary Evidence Policy (`Option B` external archive recommended vs `Option A` separate Commit 4)** for the `82` untracked + `1` modified PNG screenshots (`15.03 MB` total across `98` PNGs), including handling of modified tracked `docs/testing/evidence/module-01/04-account-menu-1440x900-desktop.png`?
3. **Confirm `InvoiceShow.tsx` (`BLK-STG-06`) Remediation Timing** (separate ticket pre-deploy vs deferred to Module 8)?
4. **Confirm Staging Deployment Remains Paused** until after authorized commits + resolving `BLK-STG-02..05` (fresh staging DB/`app_storage` backup + scratch restore, `QA-CLINIC-A/C` Central renewal, Dokploy/Xoftware X verification, `LOG_STACK=daily`)?
