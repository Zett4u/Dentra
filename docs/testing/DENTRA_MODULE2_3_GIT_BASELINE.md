# DENTRA V2 — Module 2.3 Independent Git Baseline

**Document ID:** `docs/testing/DENTRA_MODULE2_3_GIT_BASELINE.md`
**Phase:** Module 2.3 — Phase A
**Captured At:** `2026-11-25`
**Branch (`git branch --show-current`):** `staging`
**`HEAD` (`git rev-parse HEAD`):** `91cca38a025393e5dc344a17e1f22a11aa0b969c`
**Diff Hygiene (`git diff --check`):** Exit `0` (zero whitespace errors, zero conflict markers)
**Staged Changes (`git diff --cached --name-status`):** `0` files staged

---

## 1. Exact Git Baseline Metrics vs. Module 2.2 Inventory

| Metric | Module 2.2 Snapshot (`00:03`) | Independent Module 2.3 Baseline (`00:17`) | Delta Explanation |
|---|---:|---:|---|
| Tracked Modified Files (`M`) | `12` | **`12`** | Unchanged (`+1010 / -391` text insertions/deletions + `1` PNG `231831 -> 231835` bytes) |
| Staged Changes (`git diff --cached`) | `0` | **`0`** | Zero `git add` run |
| Removed / Deleted Tracked Files (`D`) | `0` | **`0`** | Zero deletions |
| Renamed Tracked Files (`R`) | `0` | **`0`** | Zero renames |
| Untracked Non-PNG Tests | `3` | **`3`** | `DentistVerificationRemediation.test.tsx`, `Module2...Test.php`, `02-...spec.ts` |
| Untracked Non-PNG Docs | `4` *(prior to Module 2.2)* | **`12`** *(before writing Module 2.3)* | `+8` Module 2.2 report files (`DENTRA_MODULE2_2_*.md`); `+9` Module 2.3 reports (`DENTRA_MODULE2_3_*.md`) added in this phase |
| Untracked PNG Evidence | `82` | **`82`** | `41` untracked PNGs in `docs/testing/evidence/module-01/` (plus `1` modified tracked + `15` clean tracked = `57` files on disk) & `41` untracked PNGs in `docs/testing/evidence/module-02/` |
| Unexplained / Unrelated App Files | `0` | **`0`** | Every modification belongs to Modules 1, 2, 2.1, or testing/documentation |

---

## 2. Complete Tracked Modified Files (`12`)

1. `M` `app/Http/Controllers/Auth/XoftwareOAuthController.php` (`+70` lines / modified)
2. `M` `app/Http/Controllers/Web/FrontendFoundationController.php` (`+78` lines / modified)
3. `M` `resources/js/Components/Admin/DentistCredentialsModal.tsx` (`+227` / modified)
4. `M` `resources/js/Components/Workforce/WorkforceStaffCard.tsx` (`+18`)
5. `M` `resources/js/Pages/Admin/Doctors.tsx` (`+2`)
6. `M` `resources/js/Pages/Admin/Workforce.tsx` (`+87`)
7. `M` `tests/Feature/Auth/AutomaticClinicOnboardingTest.php` (`+2/-2`)
8. `M` `tests/Feature/Module1AuthOnboardingSubscriptionTest.php` (`+153`)
9. `M` `tests/e2e/modules/01-auth-onboarding-unpaid-subscription.spec.ts` (`+312` / modified)
10. `M` `docs/testing/DENTRA_MASTER_ACCEPTANCE_CHECKLIST.md` (`+18` / modified)
11. `M` `docs/testing/DENTRA_MODULE_EXECUTION_REPORT.md` (`+434` / modified)
12. `M` `docs/testing/evidence/module-01/04-account-menu-1440x900-desktop.png` *(Binary PNG `231831 -> 231835` bytes)*

---

## 3. Complete Untracked Non-Evidence Files (`15` Prior to Module 2.3)

- **Tests (`3`):**
  - `resources/js/__tests__/DentistVerificationRemediation.test.tsx`
  - `tests/Feature/Module2ContextRbacVerificationEntitlementsTest.php`
  - `tests/e2e/modules/02-context-rbac-verification-entitlements.spec.ts`
- **Documentation (`12` prior + `9` Module 2.3 created here):**
  - Module 2 / 2.1 Docs (`4`): `DENTRA_MODULE2_1_REMEDIATION_REPORT.md`, `DENTRA_MODULE2_FINAL_REVIEW_AND_STAGING_READINESS.md`, `DENTRA_MODULE2_FINAL_INDEPENDENT_ACCEPTANCE_REPORT.md`, `DENTRA_MODULE2_STAGING_READINESS_AND_UAT_PLAN.md`
  - Module 2.2 Docs (`8`): `DENTRA_MODULE2_2_GIT_CHANGE_INVENTORY.md`, `DENTRA_MODULE2_2_DATABASE_BACKUP_RESTORE_REPORT.md`, `DENTRA_MODULE2_2_QA_FIXTURE_AUDIT.md`, `DENTRA_MODULE2_2_DOKPLOY_SECURITY_AUDIT.md`, `DENTRA_MODULE2_2_XOWARE_INTEGRATION_READINESS.md`, `DENTRA_MODULE2_2_MONITORING_READINESS.md`, `DENTRA_MODULE2_2_OWNER_UAT_EXECUTION_SHEET.md`, `DENTRA_MODULE2_2_FINAL_STAGING_READINESS_REPORT.md`
  - Module 2.3 Docs (`9`): `DENTRA_MODULE2_3_{GIT_BASELINE,MODULE_CHANGE_ATTRIBUTION,PACKAGING_STRATEGY,SECURITY_AND_CODE_REVIEW,ACCEPTANCE_EVIDENCE_MATRIX,STAGING_BLOCKER_RECONCILIATION,PROPOSED_COMMIT_PLAN,STAGING_AUTHORIZATION_PACKAGE,FINAL_REVIEW}.md`
- **Binary Evidence (`82` untracked PNGs):**
  - `docs/testing/evidence/module-01/` (`41` untracked PNGs covering 6-viewport subscription states & account menu)
  - `docs/testing/evidence/module-02/` (`41` untracked PNGs covering branch switch, RBAC roles, unverified vs verified gate, solo practice, entitlements, and 5-tab Workforce UI across 6 viewports)
