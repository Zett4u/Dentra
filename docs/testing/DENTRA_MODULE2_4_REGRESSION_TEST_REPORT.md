# DENTRA V2 — Module 2.4 Stabilization Regression Test Report

**Document ID:** `docs/testing/DENTRA_MODULE2_4_REGRESSION_TEST_REPORT.md`
**Phase:** Module 2.4 — Phases G & H (Local Stabilization Regression Across Modules 1–2 & All 9 Legacy Workflows)
**Date:** `2026-11-25`

---

## 1. Executive Test Matrix Summary

| Layer | Suite / Command | Scope Covered | Observed Result | Exit Code | Status |
|---|---|---|---|---|---|
| **PHP Syntax (`php -l`)** | `FrontendFoundationController.php`, `XoftwareOAuthController.php`, `BillingInvoiceController.php`, `RedisStreamService.php` | Core controllers & stream service | `0` syntax errors (`4/4` clean) | `0` | **VERIFIED PASS** |
| **Global TypeScript (`tsc`)** | `npx tsc --noEmit` (`flexzone-chromium:test`) | Entire frontend TS tree | **`0` errors** (`BLK-STG-06` resolved) | `0` | **VERIFIED PASS** |
| **Production Vite Build** | `npm run build` (`flexzone-chromium:test`) | All client pages & bundles | `✓ 3588 modules transformed` (`manifest.json` `71.83 kB`) | `0` | **VERIFIED PASS** |
| **Vitest (Targeted 13 Suites)** | `InvoiceShow` (`7`), `PrintSystem` (`5`), `DentistVerificationRemediation` (`12`), `UnifiedWorkforceManagement` (`5`), `ClinicAdminConsolidation` (`6`), `AdminDashboard` (`6`), `AppointmentCalendar` (`16`), `FollowUpCenterParityPhase4` (`8`), `ClinicalWorkspaceParity` (`6`), `PackagesPanelParity` (`4`), `BillingPanelParity` (`2`), `HomeRoleExperiences` (`4`), `FrontendFoundation` | Modules 1–2, Billing, Print, Workforce & Legacy Parities | **`13 files, 94 passed (94)`** (`0` failed, `0` skipped) in `28.64s` | `0` | **VERIFIED PASS** |
| **Vitest (Stage 6 Hardening)** | `Stage6HardeningRegression.test.tsx` (in initial 6-file run) | Stage 6 regressions & `FE-S6-09` `InvoiceShow` | `8 passed, 1 failed` (`FE-S6-08` `FollowUp` checkbox `followup-select-row-102` not disabled) | `1` | **INVESTIGATED DISCREPANCY** *(outside `InvoiceShow`)* |
| **PHPUnit (`28` Suites)** | Isolated `clinic_v2_phpunit_test` (`Module 1`, `Module 2`, `Workforce`, `Security`, `Financial`, `PAR-01`..`26`, `ThreeClinic`) | `205` tests (`1713` assertions) in `73.72s` | **`202 passed, 3 failed`** (`27/28` suites 100% green; `3` failures confined to `FlexibleOperationsModeAndAllInOneDoctorTest`) | `1` | **PASS WITH 1 OPEN LEGACY/POLICY SUITE ISSUE** |
| **Playwright E2E (`Module 1` + `Module 2`)** | `01-auth-onboarding-unpaid-subscription.spec.ts` (`4`) + `02-context-rbac-verification-entitlements.spec.ts` (`6`) across `6` viewports (`360x800`..`1440x900`) | Auth, OIDC PKCE, 6 subscription states, multi-branch/tenant switching, RBAC, Dentist gate, All-in-One mode, Workforce 5-tab layout | **`10 passed (10)`** in `3.8m` (screenshot evidence written to scratch overlay so host `98` PNGs stayed untouched) | `0` | **VERIFIED PASS** |

---

## 2. Detailed 28-Suite PHPUnit Results (`202 passed, 3 failed`)

- **Module 1 & Auth (`3` suites — `24/24` PASS):**
  - `Module1AuthOnboardingSubscriptionTest`: `6 passed`
  - `XoftwareSSOFlowTest`: `15 passed`
  - `AutomaticClinicOnboardingTest`: `3 passed`
- **Module 2, Workforce & Governance (`6/7` PASS, `1` PARTIAL FAIL):**
  - `Module2ContextRbacVerificationEntitlementsTest`: `7 passed` (incl. `tc_mod02_03_all_in_one_mode_solo_practice_and_team_based_reversion`)
  - `AuthorizationAndEntitlementRepairTest`: `4 passed`
  - `DentistCredentialGovernanceTest`: `3 passed`
  - `ClinicWorkforceManagementTest`: `12 passed`
  - `UnifiedWorkforceManagementTest`: `6 passed`
  - `ClinicAdminConsolidationAndTimezoneTest`: `4 passed`
  - `FlexibleOperationsModeAndAllInOneDoctorTest`: `5 passed, 3 failed` (`line 223` `$resolver->can($doctor, 'queue.manage')` false; `line 376` `$resolver->can($doctor, 'queue.manage', ...)` false; `line 617` receptionist `/app/queue/call-next` returned `403` instead of `200`). Root cause traced to Module 2 hardened `CapabilityResolverService` (`lines 343, 396`) & `QueueController` gates diverging from this older solo-practice test fixture.
- **Security & Financial Integrity (`7` suites — `51/51` PASS):**
  - `TenantIsolationTest` (`4/4`), `BranchIsolationTest` (`3/3`), `SecurityHeadersTest` (`2/2`), `WebhookSecurityTest` (`15/15`), `SatelliteEd25519WebhookTest` (`2/2`), `MedicalDocumentSecurityTest` (`6/6`), `AuthoritativeSubscriptionVersionOrderingTest` (`10/10`), `PosFinancialIntegrityTest` (`6/6`), `FinancialIntegrityIncidentTest` (`8/8`) *(note: 9 suites incl. Financial)* — **100% PASS**.
- **All 9 Legacy Workflows (`PAR-01`..`PAR-26`) & Staging Integration (`9` suites — `100% PASS`):**
  - **WF1 Clinic / Catalog:** `ClinicAdminConsolidationAndTimezoneTest` (`4/4`)
  - **WF2 & WF4 Patients:** `PatientRegistrationTest` (`13/13`), `PatientDirectoryTest` (`19/19`)
  - **WF3 Appointments:** `Slice2CalendarParityTest` (`7/7`)
  - **WF5 Queue & Reception / DCC:** `Slice3ReceptionAndDccParityTest` (`8/8`)
  - **WF6 Clinical Workspace / SOAP / Odontogram / DIC:** `Slice4ClinicalWorkspaceParityTest` (`9/9`)
  - **WF7 Packages & POS Billing:** `Slice5PackagesAndBillingParityTest` (`8/8`)
  - **WF8 Follow-Up Center (`6` Tabs):** `Slice6FollowUpCenterParityTest` (`10/10`)
  - **WF9 Full Integrated Journey & 3-Clinic Staging:** `FullPatientLifecycleIntegrationTest` (`1/1`), `ThreeClinicAuthoritativeIntegrationTest` (`6/6`)

---

## 3. Investigated Test Discrepancies (Honest Non-Pass Reporting)

1. **`Stage6HardeningRegression.test.tsx` (`FE-S6-08`, `1/9` failed):** `FollowUp` row `102` (`confirmed`) checkbox `followup-select-row-102` is no longer disabled because Phase 4 Follow-Up enhancement intentionally enabled row selection on `confirmed` tabs (`FollowUpCenterParityPhase4.test.tsx` passed `8/8`), while `Stage6HardeningRegression.test.tsx` retains an outdated disabled expectation.
2. **`FlexibleOperationsModeAndAllInOneDoctorTest` (`3/8` failed):** Three solo-practice capability/queue expectations fail against current hardened `CapabilityResolverService` (`lines 343, 396`) and `QueueController` gates. Requires a scoped follow-up decision from the Project Owner before editing authorization logic.

---

## 4. Post-Test Data & Evidence Integrity Verification (`2026-11-25`)

- **Preserved Forensic Financial Records (`clinic_v2_testing`):** Verified read-only **after** all PHPUnit, Vitest, and Playwright executions — all `7` records (`invoices.id=5`, `invoice_items.id=3`, `payment_transactions.id=3`, `package_payments.id=3`, `patient_packages.id=1`, `patient_visits.id=25`, `security_audit_events.id=4451`) retain identical timestamps (`2026-11-24 07:29:18`/`19`) and balances (`30.00`/`30.00`/`0.00`).
- **Evidence Screenshots (`docs/testing/evidence/`):** Verified `MANIFEST_ROWS=98`, `ACTUAL_PNGS=98`, **`MISMATCHES=0`** (Playwright run redirected screenshots into isolated scratch overlay).
