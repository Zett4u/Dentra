# DENTRA V2 — Module 3 (Patients Domain) Implementation & Acceptance Plan

**Document ID:** `docs/testing/DENTRA_MODULE2_6_MODULE3_PATIENTS_DOMAIN_PLAN.md`
**Phase:** Module 2.6 — Section 13 (Future Module 3 Planning Blueprint)
**Status:** **`STRICTLY LOCKED — DO NOT START UNTIL MODULE 2.7 STAGING ACCEPTANCE SIGN-OFF`**
**Master Acceptance Gate:** `TC-MOD03-01` .. `TC-MOD03-05` in [`DENTRA_MASTER_ACCEPTANCE_CHECKLIST.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MASTER_ACCEPTANCE_CHECKLIST.md)

---

## 1. Existing Legacy Workflow vs. Current V2 Implementation

- **Legacy Workflows (`PAR-01`..`PAR-07`):**
  1. Encrypted Patient Registration with atomic `YYYY-NNNNN` chart number, email uniqueness, and soft-duplicate warning with explicit override reason.
  2. Live Patient Directory with `All` / `Assigned` / `Unassigned` tabs, doctor filter, and masked contact preview.
  3. Branch-scoped Dentist Assignment, Transfer (with `in_service` active-visit lock `409`), and Release (with blank-reason `422` + active future-appointment guard `409`).
  4. Patient Profile tabs (`Overview`, `Appointments`, `Package`, `Treatment Ledger`, `Billing`, `Documents`, `Timeline & Activity`), medical alerts/notes editing, and dynamic `Avail Package` visibility.
- **Verified Existing V2 Architecture (`Inspected Read-Only in Module 2.6`):**
  - **Backend Actions/Services (`app/Domains/Patient/`):** `RegisterPatientAction`, `UpdatePatientAction`, `ChartNumberService`, `PatientCryptoService` (AES-256-GCM / HMAC lookups), `PatientDirectoryService`, `PatientDoctorAssignmentService`, `PatientDuplicateDetector`, `PatientPortalService`, `PatientProfileService`, `PhoneNormalizationService`, `TenantInvariantService`.
  - **Controllers & Routes (`routes/web.php:165-179, 248, 284-286`):** `PatientDirectoryController` (`index`, `show`, `update`, `assignDoctor`, `transferDoctor`, `releaseDoctor`, `updateMedicalAlerts`, `saveNotes`, `activityFeed`), `PatientRegistrationController@store`, `PatientDocumentController` (`store`, `show`, `destroy`), `PatientPackageController`.
  - **Frontend Components (`resources/js/Pages/Patients/`):** `RegistryShell.tsx` (`3472` lines, directory + synthetic demo fallback), `Workspace.tsx` (`765` lines), `EditPatientDrawer.tsx`, `MobilePatientCard.tsx`, `PersistentPatientHeader.tsx`, and `Tabs/` (`OverviewTab.tsx`, `AppointmentsTab.tsx`, `PackageTab.tsx`, `LedgerTab.tsx`, `BillingTab.tsx`, `DocumentsTab.tsx`, `TimelineTab.tsx`).

---

## 2. Inspected Gaps & Target Verification Scope for Module 3

Static code inspection in Module 2.6 identified specific items to verify/align during Module 3 *(zero invented clinical fields; preserve registration policy)*:
1. **7-Tab Profile Parity Check (`Workspace.tsx:28-35` vs `Tabs/`):** `DocumentsTab.tsx` exists on disk under `Patients/Components/Tabs/`, while `WorkspaceTabId` defines `6` tabs (`overview`, `appointments`, `package`, `ledger`, `billing`, `timeline`) alongside `ClinicalNotesAndDocsHistory`. Verify whether the canonical `/app/patients/{id}` Workspace exposes all 7 required `TC-MOD03-05` tabs directly (or how `Documents` is surfaced) without breaking responsive mobile selection (`PatientSectionSelector`).
2. **Cancelled Read-Only Alignment (`Workspace.tsx:51`):** `Workspace.tsx` currently checks `['expired', 'suspended'].includes(...)` rather than `effectiveAccess?.is_read_only || !effectiveAccess?.is_operational` (so `cancelled` or server-computed read-only state should align with backend `EntitlementResolver` without allowing silent write forms).
3. **Directory Synthetic Shell Boundary (`RegistryShell.tsx`):** Confirm `/app/patients` always renders live encrypted MySQL records and never falls back to `SYNTHETIC_PATIENTS` during real clinic use.

---

## 3. Security, Isolation, Privacy & Responsive Design Boundaries

- **Tenant & Branch Isolation:** Every read/write controller checks `$patient->tenant_id === $tenantContext->getTenantId()`, `PatientProfileService::getProfile` fails closed with `AuthorizationException`, and cross-tenant URLs (`/app/patients/{id}`) return `403`/`404`.
- **Permissions (`CapabilityResolverService`):** Enforce `patients.list` (and read-only continuity `patients.view` when expired/suspended unless overridden), `patients.view`, `patients.create`, `patients.update`, doctor self-assign only (cannot assign unassigned patient to another doctor `403`), and staff/admin full assignment/transfer/release controls.
- **Encryption, Attachments & Privacy:** Encrypt email, phone, emergency phone, allergies, and medical alerts at rest via `PatientCryptoService`; enforce private disk signed/controller streaming (`PatientDocumentController@show`) with `0` PII/PHI in URLs, logs, or unauthenticated responses; uphold `5`-attachment per-visit cap and completed-visit upload block (`403`).
- **Search, Filtering & Responsive UI:** Preserve paginated search (chart number / HMAC exact lookup / masked contact display), `All`/`Assigned`/`Unassigned`/`My Patients` filters, `MobilePatientCard`, `PatientSectionSelector`, `EditPatientDrawer` (`Escape` stacking), and zero horizontal overflow across all `6` viewports (`360x800`..`1440x900`).

---

## 4. Module 3 Automated & Browser Acceptance Criteria (`TC-MOD03-01..05`)

- **Backend Feature Suites:** `PatientRegistrationTest`, `PatientEditingAndDuplicateTest`, `PatientDirectoryTest`, `PatientWorkspaceAndDocumentTest`, `PatientCapabilityTest`, `PatientCryptoTest`, `PatientTenantIsolationTest`, `PatientAuthorizationTest`, `PatientDoctorAssignmentAndActivityTest`, `PatientRegistrationAndIsolationAcceptanceTest`, `PatientPortalTest`, `PatientSecurityPolicyTest`.
- **Frontend Unit Suites:** `PatientSectionSelector.test.tsx`, `PatientOverviewFinancialParity.test.tsx`, `PatientHeaderResponsiveName.test.tsx`, `PatientTimelineHistory.test.tsx`, `PatientWorkspaceTabsNavigation.test.tsx`, `PatientLogsSection.test.tsx`.
- **E2E Browser + MySQL Gate:** Execute dedicated Playwright Module 3 suite (`TC-MOD03-01..05`) across all `6` viewports (`360x800`..`1440x900`) + direct MySQL row verification (`patients`, `patient_branch_assignments`, `patient_doctor_assignments`, `patient_release_logs`, `visit_attachments`, `security_audit_events`) + cross-tenant/negative probes (`403`/`404`/`409`/`422`) before requesting Module 3 sign-off.
