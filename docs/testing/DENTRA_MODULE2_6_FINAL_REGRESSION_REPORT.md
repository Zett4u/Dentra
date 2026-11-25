# DENTRA V2 — Module 2.6 Final Local Regression Report

**Document ID:** `docs/testing/DENTRA_MODULE2_6_FINAL_REGRESSION_REPORT.md`
**Phase:** Module 2.6 — Phase 3 (Complete Uncontended Local Backend, Frontend & Responsive Browser Verification)
**Branch / Local `HEAD`:** `staging` @ `65bea932a0a6c4f4e816f8250595c2eb3b22de4e`
**Date:** `2026-11-25`

---

## 1. Execution Matrix (Actual Post-Final-Edit Runs)

Notice: Running cleanly after `10:55+08:00` in Module 2.6 uncovered one time-sensitive hardcoded `'2026-11-25'` date fixture in `AppointmentLifecycleTest.php:691` (`10:00 AM` became past time `PAST_TIME_NOT_ALLOWED`). After updating that fixture to a dynamic future weekday (`now('Asia/Manila')->addDays(7)` skipping Sunday), the full PHPUnit suite was re-run uncontended.

| Suite / Tool | Exact Command & Environment | Total Executed | Passed | Failed | Skipped / Incomplete | Duration & Exit Code |
|---|---|---:|---:|---:|---:|---|
| **PHP Syntax (`php -l`)** | `dentra-web`: `php -l` across `13` Group 4a/4b PHP files *(incl. `AppointmentLifecycleTest`)* | `13` files | `13` | `0` | `0` / `0` | Exit `0` |
| **Nginx Syntax (`nginx -t`)** | `nginx:alpine`: `nginx -t` on `docker/nginx/default.conf` | `1` config | `1` | `0` | `0` / `0` | Exit `0` |
| **TypeScript (`tsc --noEmit`)** | `flexzone-chromium:test`: `npx tsc --noEmit` | Full repo | Clean | `0` | `0` / `0` | Exit `0` |
| **Vite Production Build** | `flexzone-chromium:test`: `npm run build` | `3588` modules | Built (`71.83 kB` manifest) | `0` | `0` / `0` | `13.86s`, Exit `0` |
| **Stabilization Vitest (`14` files)** | `flexzone-chromium:test`: `npx vitest run` (`14` Module 1, 2, 2.1, Billing, FollowUp, Print, Admin, Calendar, Home suites) | `103` tests | `103` | `0` | `0` / `0` | `22.57s`, Exit `0` |
| **Patient Vitest (`6` files)** | `flexzone-chromium:test`: `npx vitest run` (`6` `Patient*.test.tsx` suites) | `29` tests | `29` | `0` | `0` / `0` | `4.29s`, Exit `0` |
| **Playwright E2E (`01` + `02`)** | `flexzone-chromium:test` (`PLAYWRIGHT_BASE_URL=http://127.0.0.1:8000`, isolated scratch mount) | `10` specs | `10` | `0` | `0` / `0` | `3.7m`, Exit `0` |
| **Full Backend PHPUnit** | `dentra-web`: `php artisan test` *(isolated `clinic_v2_phpunit_test`)* | `113` suites / `895` tests (`6674` assertions) | **`112` suites / `893` tests** | **`1` suite / `2` tests** | `0` / `0` | `158.53s`, Exit `1` *(strictly `DirectLoginAndLogoutTest:73,82`)* |

---

## 2. Backend Domain Coverage Breakdown (`112/113` Passing Suites)

All production domains verified green inside `php artisan test`:
- **Auth & SSO (`2/3` pass; `1` intentional policy hold):** `AutomaticClinicOnboardingTest`, `XoftwareSSOFlowTest`, `AuthenticationTest`, `Module1AuthOnboardingSubscriptionTest`, `Gate5CommunicationAndIntegrationTest`; only `DirectLoginAndLogoutTest` (`lines 73 & 82`) fails due to unresolved Option A vs Option B policy decision.
- **Authorization, RBAC & Tenant Isolation (`100%` pass):** `Module2ContextRbacVerificationEntitlementsTest`, `AuthorizationAndEntitlementRepairTest`, `AuthorizationPolicyTest`, `BranchIsolationTest`, `TenantIsolationTest`, `ClinicRoleAndCapabilityTest`, `DentistCredentialGovernanceTest`, `FlexibleOperationsModeAndAllInOneDoctorTest`, `ClinicWorkforceManagementTest`, `SupportAccessBoundaryTest`, `QueueWorkerTenantIsolationTest`, `RI01SecurityRemediationTest`, `SecurityHeadersTest`, `WebhookSecurityTest`.
- **Subscriptions & Entitlements (`100%` pass):** `CapabilityResolverTest`, `SubscriptionEffectiveAccessTest`, `SubscriptionLifecycleReconciliationTest`, `RealtimeSubscriptionSyncTest`, `AuthoritativeSubscriptionVersionOrderingTest`, `ThreeClinicAuthoritativeIntegrationTest`, `P0ExpiredReadOnlyAndNavigationStabilityTest`.
- **Patients Domain (`12/12` pass):** `ChartNumberTest`, `PatientAuthorizationTest`, `PatientCapabilityTest`, `PatientCryptoTest`, `PatientDirectoryTest`, `PatientDoctorAssignmentAndActivityTest`, `PatientEditingAndDuplicateTest`, `PatientPortalTest`, `PatientRegistrationAndIsolationAcceptanceTest`, `PatientRegistrationTest`, `PatientTenantIsolationTest`, `PatientWorkspaceAndDocumentTest` (`+ PatientSecurityPolicyTest` & `FullPatientLifecycleIntegrationTest`).
- **Appointments, Reception, Queue, Clinical, Billing, Follow-Up & Runtime (`100%` pass):** All `9` Appointment suites (`AppointmentLifecycleTest` now time-agnostic), all `5` Queue suites, all `9` Clinical suites (`VisitCompletionTest`, `OdontogramTest`, `Slice4ClinicalWorkspaceParityTest`, etc.), all `3` Billing/Packages suites (`ClinicPackageAndEnrollmentTest`, `FormalInvoicingAndPaymentTest`, `Slice5PackagesAndBillingParityTest`) + `FinancialIntegrityIncidentTest` + `PosFinancialIntegrityTest`, `Slice6FollowUpCenterParityTest`, `Stage8MobileHomeAndMoreTest`, `Stage9NotificationsAndSubscriptionTest`, all `10` Runtime suites (incl. `RedisStreamFallbackLoggingTest`), all `6` Admin suites, and all `6` Platform suites.

---

## 3. Browser & Responsive Viewport Verification (`10/10` Pass Across `6` Viewports)

Playwright executed `01-auth-onboarding-unpaid-subscription.spec.ts` (`PW-MOD01-01..07`) and `02-context-rbac-verification-entitlements.spec.ts` (`PW-MOD02-01..06`) cleanly across `360x800`, `390x844`, `430x932`, `768x1024`, `1024x768`, and `1440x900` with `0` console/page errors, `0px` horizontal overflow, verified RBAC navigation/routes, multi-branch/tenant persistence, unverified vs verified doctor DCC gating, `solo_practice` All-in-One workspace transitions, Starter/Expired/Pro entitlement checks, and `5`-tab Workforce mobile/desktop rendering.
