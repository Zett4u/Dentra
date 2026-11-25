# DENTRA V2 — Module 2.5 Final Clean Uncontended Regression Results

**Document ID:** `docs/testing/DENTRA_MODULE2_5_FINAL_REGRESSION_RESULTS.md`
**Phase:** Module 2.5 — Workstream D (Uncontended Verification After All Reconciliations)
**Date:** `2026-11-25`
**Execution Discipline:** Every suite below ran **sequentially and uncontended** after the final test/doc edits (`vite build` finished before Playwright; Playwright finished before full `php artisan test`).

---

## 1. Execution Matrix (Latest Post-Edit Runs)

| Check / Suite | Container / Runner | Command Scope | Outcome | Exact Counts & Timing | Exit Code |
|---|---|---|---|---|---|
| **TypeScript Type Check** | `flexzone-chromium:test` | `npx tsc --noEmit` *(project-wide)* | **PASS** | `0` TS errors (`InvoiceShow.tsx` clean) | `0` |
| **Vite Production Build** | `flexzone-chromium:test` | `npm run build` | **PASS** | `3588` modules transformed; `public/build/manifest.json` `71.83 kB` in **`19.08s`** | `0` |
| **Targeted Frontend Tests** | `flexzone-chromium:test` | `npx vitest run` (`14` targeted suites covering Module 1, 2, 2.1, Print, Admin, Billing, Packages, Calendar, FollowUp, Home) | **PASS** | **`14/14` files, `103/103` tests** passed in **`31.20s`** | `0` |
| **Playwright Core E2E** | `flexzone-chromium:test` (`PLAYWRIGHT_BASE_URL=http://127.0.0.1:8000`) | `01-auth-onboarding-unpaid-subscription.spec.ts` + `02-context-rbac-verification-entitlements.spec.ts` (`6` viewports, scratch-mounted evidence) | **PASS** | **`10/10` tests** passed in **`4.7m`** (`PW-MOD01-01..07` & `PW-MOD02-01..06`) | `0` |
| **Full Backend PHPUnit** | `dentra-web` (`clinic_v2_phpunit_test`) | `php artisan test` *(full suite)* | **112/113 SUITES PASS** | **`893 passed, 2 failed` (`6674 assertions`)** in **`239.88s`**. Only failures: `DirectLoginAndLogoutTest:73,82` (`POLICY CONFLICT`). | `1` *(expected due to `DirectLoginAndLogoutTest` hold)* |

---

## 2. Targeted Vitest `14/14` Suite Breakdown

All `14` suites executed in `31.20s` with `0` failures and `0` skipped tests:
- `Stage6HardeningRegression.test.tsx`, `InvoiceShow.test.tsx` (`7`), `PrintSystem.test.tsx` (`5`), `DentistVerificationRemediation.test.tsx` (`12`), `UnifiedWorkforceManagement.test.tsx` (`5`), `ClinicAdminConsolidation.test.tsx` (`6`), `BillingPanelParity.test.tsx` (`2`), `PackagesPanelParity.test.tsx` (`4`), `ClinicalWorkspaceParity.test.tsx` (`6`), `AppointmentCalendar.test.tsx`, `AdminDashboard.test.tsx` (`6`), `HomeRoleExperiences.test.tsx` (`4`), `FollowUpCenterParityPhase4.test.tsx`, `FrontendFoundation.test.tsx`.

---

## 3. Full PHPUnit `112/113` Suite Outcome

- **Newly Green in Module 2.5 (`8` previously failing legacy suites):** `AppointmentLifecycleTest` (`24/24` + full), `AppointmentSchedulingTest`, `RealtimeCalendarTest`, `CapabilityResolverTest`, `VisitCompletionTest`, `Stage9NotificationsAndSubscriptionTest`, `ClinicRoleAndCapabilityTest`, `P0ExpiredReadOnlyAndNavigationStabilityTest`.
- **Remaining `2` Failures (`1` Suite):** `Tests\Feature\Auth\DirectLoginAndLogoutTest::test_workforce_email_entry_delegates_to_central_and_never_authenticates_locally` (`line 73`) and `test_local_password_is_never_sufficient_for_any_role` (`line 82`). Both intentionally preserved untouched per Workstream B `POLICY CONFLICT` rule.
