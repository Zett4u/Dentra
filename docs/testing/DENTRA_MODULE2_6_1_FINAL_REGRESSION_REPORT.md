# DENTRA V2 — Module 2.6.1 Final Local Regression Report

**Document ID:** `docs/testing/DENTRA_MODULE2_6_1_FINAL_REGRESSION_REPORT.md`
**Phase:** Module 2.6.1 — Phase 4 (Complete Uncontended Post-Remediation Regression)
**Branch / Local `HEAD`:** `staging` @ `65bea932a0a6c4f4e816f8250595c2eb3b22de4e`
**Date:** `2026-11-25`

---

## 1. Complete Execution Summary (`Zero Failures Across All Suites`)

Every check below was executed sequentially and uncontended after completing all Option A authentication and test edits:

| Suite / Check | Runner / Environment | Exact Command | Total | Passed | Failed | Skipped / Incomplete | Duration & Exit Code |
|---|---|---|---:|---:|---:|---:|---|
| **PHP Lint (`php -l`)** | `dentra-web` | `php -l` across all `17` modified/new PHP files (`5` app/config + `12` PHPUnit) | `17` files | `17` | `0` | `0` / `0` | Exit `0` |
| **TypeScript (`tsc`)** | `flexzone-chromium:test` | `npx tsc --noEmit` | Full repo | Clean | `0` | `0` / `0` | Exit `0` |
| **Vite Production Build** | `flexzone-chromium:test` | `npm run build` | `3588` modules | Built (`71.83 kB` manifest) | `0` | `0` / `0` | `11.78s`, Exit `0` |
| **Stabilization Vitest** | `flexzone-chromium:test` | `npx vitest run` (`14` Module 1, 2, 2.1, Billing, Packages, Clinical, Calendar, Admin, Home, FollowUp, Print suites) | `103` tests (`14` files) | `103` | `0` | `0` / `0` | `21.09s`, Exit `0` |
| **Patient Vitest** | `flexzone-chromium:test` | `npx vitest run` (`6` `Patient*.test.tsx` suites) | `29` tests (`6` files) | `29` | `0` | `0` / `0` | `4.30s`, Exit `0` |
| **Playwright E2E (`01` + `02`)** | `flexzone-chromium:test` (`http://127.0.0.1:8000`, scratch evidence mount) | `npx playwright test tests/e2e/modules/01-...spec.ts tests/e2e/modules/02-...spec.ts` (`6` viewports) | `10` specs | `10` | `0` | `0` / `0` | `3.7m`, Exit `0` |
| **Full Backend PHPUnit** | `dentra-web` (`clinic_v2_phpunit_test`) | `php artisan test` *(entire backend test suite)* | **`113` suites / `900` tests (`6756` assertions)** | **`113` suites / `900` tests** | **`0`** | `0` / `0` | **`168.35s`, Exit `0`** |

---

## 2. Domain-by-Domain Verification Highlights

- **Authentication & Hybrid Boundary (`100%` Green):** `DirectLoginAndLogoutTest` (`10/10`, `95` assertions), `XoftwareSSOFlowTest` (`15/15`), `AutomaticClinicOnboardingTest` (`3/3`), `Module1AuthOnboardingSubscriptionTest` (`6/6`), `AuthenticationTest` (`10/10`), `UnifiedSuperAdminSsoTest`, and `ClinicWorkforceManagementTest` (`12/12`, Scenarios A–VI).
- **Authorization, RBAC, Tenant & Branch Isolation (`100%` Green):** `Module2ContextRbacVerificationEntitlementsTest`, `AuthorizationAndEntitlementRepairTest`, `AuthorizationPolicyTest`, `TenantIsolationTest`, `BranchIsolationTest`, `ClinicRoleAndCapabilityTest`, `DentistCredentialGovernanceTest`, `FlexibleOperationsModeAndAllInOneDoctorTest` (`8/8`).
- **Subscriptions & Entitlements (`100%` Green):** `CapabilityResolverTest`, `SubscriptionEffectiveAccessTest`, `SubscriptionLifecycleReconciliationTest`, `RealtimeSubscriptionSyncTest`, `AuthoritativeSubscriptionVersionOrderingTest`, `ThreeClinicAuthoritativeIntegrationTest`, `P0ExpiredReadOnlyAndNavigationStabilityTest`.
- **All 9 Clinical & Operational Workflows (`100%` Green):** Patients (`12` suites + `FullPatientLifecycleIntegrationTest`), Appointments (`9` suites incl. time-agnostic `AppointmentLifecycleTest`), Reception/Queue (`5` suites), Clinical Encounters & Odontogram (`9` suites incl. `VisitCompletionTest`), Packages & Billing (`3` suites + `FinancialIntegrityIncidentTest` + `PosFinancialIntegrityTest`), Follow-Up (`Slice6FollowUpCenterParityTest`), Mobile (`2` suites), Runtime (`10` suites incl. `RedisStreamFallbackLoggingTest`), Security (`12` suites incl. `SecurityHeadersTest`), and Admin (`6` suites).
- **Six-Viewport Responsive UI Verification (`10/10` Pass):** Verified across `360x800`, `390x844`, `430x932`, `768x1024`, `1024x768`, and `1440x900` with `0` console/page errors and `0px` horizontal overflow.
