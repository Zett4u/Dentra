# DENTRA V2 — Module 2.4.1 Full Regression Test Report

**Document ID:** `docs/testing/DENTRA_MODULE2_4_1_FULL_REGRESSION_REPORT.md`
**Phase:** Module 2.4.1 — Priority 7 (Post-Remediation Full Regression)
**Date:** `2026-11-25`
**Status:** **CORE STABILIZATION SUITES PASSED | 10 PRE-EXISTING OUTDATED LEGACY TEST ASSERTIONS DOCUMENTED**

---

## 1. Regression Summary Table

| Layer / Command | Scope | Observed Counts & Timing | Exit Code | Verdict |
|---|---|---|---|---|
| **PHP Syntax (`php -l`)** | `RedisStreamService.php`, `config/cors.php` | `0` syntax errors | `0` | **PASS** |
| **Nginx Syntax (`nginx -t`)** | `docker/nginx/default.conf` via `nginx:alpine` | `syntax is ok / test is successful` | `0` | **PASS** |
| **Entrypoint Isolated Tests** | `DB_WAIT_MAX_TRIES=1` unreachable DB + `RUN_MIGRATIONS=false` worker | Fail-fast exit `1` before migrate; worker skipped migrate (`0`) | `1` / `0` | **PASS** |
| **Global TypeScript (`tsc`)** | `npx tsc --noEmit` (`flexzone-chromium:test`) | **`0` errors** across entire frontend codebase | `0` | **PASS** |
| **Production Vite Build** | `npm run build` (`flexzone-chromium:test`) | `✓ 3588 modules transformed` (`manifest.json` `71.83 kB`) | `0` | **PASS** |
| **Targeted 14 Vitest Suites** | `Stage6HardeningRegression` (`9`), `FollowUpCenterParityPhase4` (`8`), `InvoiceShow` (`7`), `PrintSystem` (`5`), `DentistVerificationRemediation` (`12`), `UnifiedWorkforceManagement` (`5`), `ClinicAdminConsolidation` (`6`), `AdminDashboard` (`6`), `AppointmentCalendar` (`16`), `ClinicalWorkspaceParity` (`6`), `PackagesPanelParity` (`4`), `BillingPanelParity` (`2`), `HomeRoleExperiences` (`4`), `FrontendFoundation` | **`14 files, 103 passed (103)`** (`0` failed, `0` skipped) in `45.71s` | `0` | **PASS** |
| **Targeted Priority PHPUnit Run** | `FlexibleOperationsModeAndAllInOneDoctorTest` (`8`), `RedisStreamFallbackLoggingTest` (`1`), `SseReconciliationAuthorityTest` (`2`), `ChannelFallbackTest` (`2`), `CrashRecoveryTest` (`1`), `OutboxConcurrencyTest` (`2`), `SecurityHeadersTest` (`3`) | **`19 passed (119 assertions)`** in `38.94s` | `0` | **PASS** |
| **Full Repository `php artisan test`** | Entire `tests/` tree on isolated `clinic_v2_phpunit_test` (`113` suites) | **`104/113` suites passed (`885 passed, 10 failed, 6602 assertions`)** in `208.78s` — **0 failures** in Module 1, Module 2, Solo Practice, Workforce, Financial (`14/14`), Runtime (`RedisStreamFallbackLoggingTest`), SecurityHeaders (`3/3`), Webhook (`17/17`), and all 9 Legacy Parity Slice suites (`Slice2..6`, `FullPatientLifecycle`, `ThreeClinic`) | `1` *(due to 10 pre-existing legacy assertions)* | **CONDITIONAL PASS (Pre-existing legacy assertions inventoried)** |
| **Playwright E2E (`Module 1 + Module 2`)** | `01-auth-onboarding-unpaid-subscription.spec.ts` (`4`) + `02-context-rbac-verification-entitlements.spec.ts` (`6`) across `6` viewports (`360x800`..`1440x900`) | **`10 passed (10)`** in `4.7m` (with isolated overlay mount preserving host `98` PNGs) | `0` | **PASS** |

---

## 2. Inventory of 10 Pre-Existing Legacy PHPUnit Failures (`885 passed, 10 failed` Full Run)

None of the `10` failures below were introduced by Module 2.4 or 2.4.1 changes; each reflects older tests whose assertions were superseded by earlier approved domain changes (or hardcoded past dates):

1. `AppointmentLifecycleTest:653` — Uses hardcoded `'appointment_day' => '2026-11-20'`, now rejected (`422`) as past date relative to `2026-11-25`.
2. `AppointmentSchedulingTest:799` — Expects `'off_duty'` whereas branch operating-hours enhancement now returns `'branch_closed'`.
3. `RealtimeCalendarTest:524` — Expects `'OUTSIDE_WORKING_HOURS'` whereas controller now returns `'OUTSIDE_BRANCH_OPERATING_HOURS'`.
4. `DirectLoginAndLogoutTest:73` — Expects `POST /login` for doctor to redirect to Xoftware SSO, whereas invited local-credential login behavior changed earlier in Workforce Stage.
5. `DirectLoginAndLogoutTest:82` — Expects local password login to remain guest for `doctor`/`staff` with local passwords.
6. `CapabilityResolverTest:94` — Expects expired tenant admin `billing.view` to be `true` without explicit `clinic_billing`/`billing` entitlement in fixture.
7. `VisitCompletionTest:277` — Expects `'NO CHARGE'` payment status instead of hardened `'UNPAID'` status (`INV-20261124-0001` fix).
8. `Stage9NotificationsAndSubscriptionTest:735` — Expects `'Trial Plan'` instead of Module 1 hardened `'Trial Plan (Unpaid)'`.
9. `ClinicRoleAndCapabilityTest` (`line 1288`) — Expects exception message `'DENTIST_CANNOT_SELF_VERIFY'` where controller throws `'UNAUTHORIZED_CREDENTIALER'`.
10. `P0ExpiredReadOnlyAndNavigationStabilityTest:205` — Expired route returned `302` redirect rather than `200` on tested route.

---

## 3. Post-Regression Integrity Verification (`2026-11-25T01:26+08:00`)

- **Preserved Forensic Financial Records (`clinic_v2_testing`):** Verified **after** all PHPUnit, Vitest, and Playwright executions — all `7` protected records (`invoices.id=5`, `invoice_items.id=3`, `payment_transactions.id=3`, `package_payments.id=3`, `patient_packages.id=1`, `patient_visits.id=25`, `security_audit_events.id=4451`) remain **100% unchanged** (`2026-11-24 07:29:18`/`19`).
- **Evidence Screenshots (`docs/testing/evidence/`):** `MANIFEST_ROWS=98`, `ACTUAL_PNGS=98`, **`MISMATCHES=0`**.
- **Runtime Log Stability (`storage/logs/laravel.log`):** Held at **`225K` (`757` lines)** after full Playwright + PHPUnit activity (vs `153M` / `1,215,523` lines prior).
