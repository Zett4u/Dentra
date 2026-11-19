# 08 — Stage 7 Functional & Security Verification Matrix

**Project:** DENTRA V2 Clinical Platform (`/home/zendrick/projects/Clinic`, WS1)  
**Author:** `s7-qa-browser` (Stage 7 Wave 3 QA & Verification Engineer)  
**Date:** `2026-11-18`  
**Verification Standard:** Every functional domain verified across PHPUnit (`786/786`), Vitest (`78/78`), and live Playwright Chromium E2E (`24/24` across `4` specs & `5` viewports).

---

## 1. End-to-End Functional Module Verification Matrix

| Functional Domain | Representative Routes / UI Surfaces | Backend / Security Tests (PHPUnit) | Frontend Unit Tests (Vitest) | Browser E2E (Playwright) | Status |
| :--- | :--- | :--- | :--- | :--- | :---: |
| **1. Public Gateway & Auth (`/`, `/login`, `/logout`, `/reset-password`)** | `GET /`, `GET/POST /login`, `POST /logout`, `GET/POST /reset-password/{token}`, `GET /health`, `GET /favicon.ico` | `Stage7SecurityAndPublicRegressionTest`, `XoftwareSSOFlowTest`, `ClinicWorkforceManagementTest`, `RI01SecurityRemediationTest` | `Stage7PublicAndUiRegression.test.tsx` (`LoginNotice`, `ResetPassword`) | `stage7_public_website_acceptance.spec.ts` (`17/17`), `root-redirect-and-auth.spec.ts` (`5/5`) | **PASS** |
| **2. Patient Appointment Confirmation Portal** | `GET/POST /confirm-appointment` | `AppointmentConfirmationLoopTest` (`12/12`), `Stage7SecurityAndPublicRegressionTest` (`BE-DB-P1-09`, `SEC-S7-P2-02`) | `Stage7PublicAndUiRegression.test.tsx` (`PatientConfirmation`) | `stage7_public_website_acceptance.spec.ts` (`5` viewports), `integrated_patient_journey.spec.ts` | **PASS** |
| **3. Public Waiting Room Queue Display (Zero-PHI)** | `GET /display/{tenant}/{branch}`, `/state`, `/app/queue/public-display` | `PublicWaitingScreenAndRoleParityTest`, `Stage7SecurityAndPublicRegressionTest` (`SEC-S7-P2-04`) | `PublicDisplay.test.tsx` (`2/2`) | — *(verified via HTTP JSON + Vitest)* | **PASS** |
| **4. Patient Directory, Registration & Doctor Assignment** | `/app/patients`, `/app/patients-shell`, `/app/patients/activity-feed`, assign/transfer/release | `PatientRegistrationTest`, `PatientDoctorAssignmentAndActivityTest`, `Stage7SecurityAndPublicRegressionTest` (`SEC-S7-P1-02`) | `FrontendFoundation.test.tsx` (`13/13`) | `legacy_button_interaction_parity.spec.ts` | **PASS** |
| **5. Appointment Calendar, Slots & Lifecycle** | `/app/calendar`, `/events`, `/slots`, `/start-visit`, `/confirm`, `/cancel`, `/reschedule`, `/no-show` | `AppointmentLifecycleTest`, `Slice2CalendarParityTest`, `Stage6HardeningRegressionTest`, `Stage7SecurityAndPublicRegressionTest` (`SEC-S7-P0-04`) | `AppointmentCalendar.test.tsx` (`16/16`) | `legacy_button_interaction_parity.spec.ts` | **PASS** |
| **6. Walk-In Intake, Reception Dashboard & Queue Orchestration** | `/app/staff/dashboard`, `/app/walk-ins`, `/app/queue/tickets*`, `/call-next`, `/dentists/status` | `PublicWaitingScreenAndRoleParityTest`, `WalkInIntakeTest`, `Stage7SecurityAndPublicRegressionTest` (`SEC-S7-P0-03`, `SEC-S7-P0-04`) | `Stage6HardeningRegression.test.tsx` | `legacy_button_interaction_parity.spec.ts`, `root-redirect-and-auth.spec.ts` | **PASS** |
| **7. Doctor Command Center (DCC) & Clinical Encounter Workspace** | `/app/dcc`, `/app/clinical/encounters/{visit}`, `/notes`, `/amendments`, `/ledger`, `/attachments`, `/odontogram`, `/complete`, `/receipt/send` | `ClinicalWorkspaceTest`, `Slice4ClinicalWorkspaceParityTest`, `OdontogramTest`, `Stage6HardeningRegressionTest` | `ClinicalWorkspaceParity.test.tsx` (`6/6`), `OdontogramParity.test.tsx` (`5/5`), `LegacyParityRemediationStage3.test.tsx` (`6/6`), `ProcedureCatalogAndDccModalParity.test.tsx` (`2/2`), `Stage7PublicAndUiRegression.test.tsx` (`VisitReceiptModal`) | `legacy_button_interaction_parity.spec.ts`, `root-redirect-and-auth.spec.ts` | **PASS** |
| **8. Formal Billing, POS Multi-Tender Payments, Voids & Packages** | `/app/billing`, `/invoices/{id}`, `/payments`, `/void`, `/generate-from-visit/{visit}`, `/app/billing/packages`, `/patients/{p}/packages` | `FormalInvoicingAndPaymentTest`, `ClinicPackageAndEnrollmentTest`, `Slice5PackagesAndBillingParityTest`, `Stage7SecurityAndPublicRegressionTest` (`BE-DB-P0-03`) | `InvoiceShow.test.tsx` (`3/3`), `ClinicPackagesAndInstallmentsParity.test.tsx` (`5/5`), `Stage6HardeningRegression.test.tsx` | `legacy_button_interaction_parity.spec.ts` | **PASS** |
| **9. Follow-Up Center & Transactional Email Delivery** | `/app/follow-ups`, `/bulk-resend`, `/email-deliveries/{id}/retry`, SMTP dynamic sender | `Slice6FollowUpCenterParityTest`, `SmtpIntegrationAndDynamicSenderTest` (masked PII aligned), `Stage6HardeningRegressionTest` | `Stage6HardeningRegression.test.tsx` | `integrated_patient_journey.spec.ts` (`1/1`), `legacy_button_interaction_parity.spec.ts` | **PASS** |
| **10. Clinic Admin Hub, Workforce Governance & Data Exports** | `/app/admin/*`, `/app/foundation/*`, `/app/audit-logs`, `/api/exports/{id}/download` | `ClinicAdminModularDashboardTest`, `ClinicOnboardingAndBrandingTest`, `ClinicWorkforceManagementTest`, `FlexibleOperationsModeAndAllInOneDoctorTest`, `DataExportTest`, `Stage7SecurityAndPublicRegressionTest` (`SEC-S7-P1-05`) | `AdminDashboard.test.tsx` (`6/6`), `Stage7PublicAndUiRegression.test.tsx` (`AppShellLayout`) | `integrated_patient_journey.spec.ts`, `legacy_button_interaction_parity.spec.ts` | **PASS** |
| **11. Platform Super-Admin Control Center** | `/app/platform/*` (`overview`, `monitoring`, `accounts`, `clinics`, `support`, `settings`, `incidents`) | `PlatformSuperAdminControlCenterTest` (masked audit aligned), `Stage7SecurityAndPublicRegressionTest` (`BE-DB-P0-01`, `SEC-S7-P1-03`) | `Stage7PublicAndUiRegression.test.tsx` (`Overview`, `Monitoring`) | — *(verified via HTTP feature + Vitest)* | **PASS** |
| **12. Webhooks, Reminder Actions & Real-Time SSE** | `/api/v1/webhooks/provider/{ch}/{drv}`, `/api/v1/webhooks/xoftware`, `/api/v1/actions/{token}`, `/api/v1/sse`, `/app/calendar/stream` | `Stage7SecurityAndPublicRegressionTest` (`SEC-S7-P0-01`, `SEC-S7-P0-02`), `WebhookSecurityTest`, `SatelliteEd25519WebhookTest`, `RealtimeSubscriptionSyncTest` (`12/12`), `SubscriptionLifecycleReconciliationTest` | `Stage6HardeningRegression.test.tsx` | `integrated_patient_journey.spec.ts` | **PASS** |
| **13. Multi-Tenant, Branch & Plan Entitlement Isolation** | `clinic-starter`, `active`, `grace`, `expired`, `suspended`, cross-tenant/cross-branch guards | `TenantIsolationTest`, `SubscriptionEffectiveAccessTest`, `ThreeClinicAuthoritativeIntegrationTest`, `Stage6HardeningRegressionTest`, `Stage7SecurityAndPublicRegressionTest` | `Stage7PublicAndUiRegression.test.tsx` | `integrated_patient_journey.spec.ts` (Expired Clinic B Read-Only) | **PASS** |

---

## 2. Role & Capability Boundary Spot-Check Summary

| Persona / Condition | Expected Enforcement | Verified Proof |
| :--- | :--- | :--- |
| **Unauthenticated Visitor** | `GET /` -> `302 /login`; `auth/tenant/branch/navigation = null`; invalid `/confirm-appointment` shows `'Dental Clinic'`; `/health` omits `environment` | `Stage7SecurityAndPublicRegressionTest` + `stage7_public_website_acceptance.spec.ts` |
| **Clinic Starter Plan (`clinic-starter`)** | Blocked (`403 PLAN_UPGRADE_REQUIRED`) on EMR/clinical writes, `queue` mutations, and `startVisit`; allowed on patient & appointment reads/writes | `Stage6HardeningRegressionTest` + `Stage7SecurityAndPublicRegressionTest` + `ThreeClinicAuthoritativeIntegrationTest` |
| **Team-Based Doctor (Verified)** | Can check in OWN scheduled appointment from DCC (`201`), open/complete visits, edit own notes; **blocked (`403`)** from creating walk-ins, checking in another doctor's appointment, cancelling queue tickets, or impersonating another `dentist_user_id` | `PublicWaitingScreenAndRoleParityTest` + `Stage7SecurityAndPublicRegressionTest` |
| **Non-Clinical Staff / Non-Practitioner Admin** | Blocked (`403`) from encounters & attachments (`DEC-01`, `DEC-07`); clinical findings/notes redacted in `activityFeed()` and `AuditTrailController::index()` (`SEC-S7-P1-02`) | `Stage7SecurityAndPublicRegressionTest` + `ClinicalWorkspaceTest` |
| **Clinic Owner / Admin** | Blocked (`403`) from self-escalating `role`, `operational_preset`, `capability_overrides`, or `branch_capabilities` (`SEC-S7-P1-05`); sole authority for `voidInvoice` (`DEC-08`) | `Stage7SecurityAndPublicRegressionTest` + `ClinicAdminModularDashboardTest` |
| **Revoked Platform Operator** | Immediately blocked (`403`) on `PATCH` as well as `POST`/`PUT`/`DELETE` via Central backchannel re-verification even within `60s` TTL (`SEC-S7-P1-03`) | `Stage7SecurityAndPublicRegressionTest` |
| **Expired Subscription Tenant** | Read-only continuity + data export preserved (`Zero Data Hostage`); mutations hidden in UI and rejected (`403`) server-side | `SubscriptionEffectiveAccessTest` + `DataExportTest` + `integrated_patient_journey.spec.ts` |

---

## 3. Protected Governance Invariants (`DEC-01..09` & `EX-01..13`)

Zero regressions across all 9 Owner Decisions (`DEC-01`..`DEC-09`) and all 13 Legacy Data Migration Exceptions (`EX-01`..`EX-13`):
- All legacy migration & reconciliation tests passed (`LegacyMigration*` + `Stage6HardeningRegressionTest::test_ex_06_*`).
- `DEC-01`..`DEC-09` enforcement verified across `ClinicalWorkspaceTest`, `BillingInvoiceController` void tests, `PatientDoctorAssignmentAndActivityTest`, `ClinicPackageAndEnrollmentTest`, and `PublicWaitingScreenAndRoleParityTest`.
