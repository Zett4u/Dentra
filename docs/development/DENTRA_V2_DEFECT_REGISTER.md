# DENTRA V2 — Stabilization Defect Register

**Branch:** `development/module-3`  
**Current HEAD:** `d6ab7af634cc2cf496837d5390caa0f2108a808a`  
**Base Frozen Commit:** `91e4961e410dc4adb951094e8484337cd9cb7f68`  
**Last Updated:** 2026-11-27  
**Outstanding Defects:** **0 OPEN (All Defects Closed & Verified)**  

---

## 1. Master Defect Summary Table

| Defect ID | Workstream / Module | Severity | Root Cause | Files Fixed | Verification Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`DEF-P0-01`** | **P0 — AuthZ** | Critical | `ClinicalWorkspaceController::resolvePatientWorkspace()` lacked `clinical_records.read`/write checks, creating visits on `GET`. | `ClinicalWorkspaceController.php` | **VERIFIED** |
| **`DEF-P0-02`** | **P0 — AuthZ / PHI** | Critical | `PatientProfileService::getProfile()` returned unredacted PHI to non-clinical staff. | `PatientProfileService.php`, `LedgerEditLogPresenter.php` | **VERIFIED** |
| **`DEF-P0-03`** | **P0 — AuthZ** | High | `DentistStatusController` and queue actions lacked active practitioner membership guards. | `DentistStatusController.php`, `DoctorStatusService.php`, `QueueTicketController.php` | **VERIFIED** |
| **`DEF-P0-04`** | **P0 — AuthZ** | High | Defaulted `operations_mode` to `'solo_practice'` across 14 backend files without tenant context. | 14 controllers/actions/services | **VERIFIED** |
| **`DEF-P0-05`** | **P0 — AuthZ** | High | `FollowUpCenterController` capability checks misaligned on bulk endpoints. | `FollowUpCenterController.php` | **VERIFIED** |
| **`DEF-P0-06`** | **P0 — AuthZ / Privacy** | Medium | `AuditTrailController::index()` exposed clinic-wide audit events to doctor/staff. | `AuditTrailController.php` | **VERIFIED** |
| **`DEF-P0-07`** | **P0 — AuthZ** | Medium | Odontogram and attachment controllers checked `isVerifiedDentist()` without `clinical_records.write`. | `ClinicalOdontogramController.php`, `ClinicalAttachmentController.php` | **VERIFIED** |
| **`DEF-P1-01`** | **P1 — Patients UI** | Medium | `Workspace.tsx` exposed only 5 tabs and ignored `effectiveAccess.is_read_only`. | `Workspace.tsx` | **VERIFIED** |
| **`DEF-P1-02`** | **P1 — Patients Duplicate** | High | Empty `duplicate_candidate_hash` on override; prohibited `status` field in edit drawer. | `StorePatientRequest.php`, `EditPatientDrawer.tsx`, `RegistryShell.tsx` | **VERIFIED** |
| **`DEF-P1-03`** | **P1 — Patients Shell** | Medium | Non-synthetic fallback to `SYNTHETIC_PATIENTS`; soft-delete and document deletion guards missing. | `RegistryShell.tsx`, `PatientDirectoryController.php`, `PatientDocumentController.php` | **VERIFIED** |
| **`DEF-P2-01`** | **P2 — Odontogram** | High | Long surface names exceeded `VARCHAR(20)` column causing MySQL 500 error; missing locks. | `SaveToothConditionAction.php`, `GetPatientOdontogramAction.php` | **VERIFIED** |
| **`DEF-P2-02`** | **P2 — Clinical Note** | Medium | Amendment initialization crashed (`404`) on notes without prior row; ledger status downgrade had no reason guard. | `ClinicalWorkspaceController.php`, `ClinicalLedgerController.php` | **VERIFIED** |
| **`DEF-P3-01`** | **P3 — Billing** | High | Package payments lacked `idempotency_key`; voiding package invoices altered clinical ledger. | `RecordPackagePaymentAction.php`, `BillingInvoiceController.php` | **VERIFIED** |
| **`DEF-P6-01`** | **P6 — Sync** | Critical | Mid-visit package invoice blocked clinical invoice creation; stale net fee rendering. | `CreateInvoiceFromVisitAction.php`, `TreatmentLedger.tsx`, `CompleteVisitModal.tsx` | **VERIFIED** |
| **`DEF-DCC-01`** | **DCC/DIC — Profile** | Critical | Patient #7 returned HTTP 500 when opening record with visit attachments (undefined `$patientId`). | `PatientProfileService.php` | **VERIFIED (Playwright + DB)** |
| **`DEF-DCC-02`** | **DCC/DIC — Navigation** | High | `View all invoices` linked to missing route `/app/billing/invoices` resulting in HTTP 404. | `BillingTab.tsx`, `routes/web.php` | **VERIFIED (Playwright HTTP 302)** |
| **`DEF-DCC-03`** | **DCC/DIC — Financial** | Critical | Completed packages caused false `CREDIT` balance misclassification for Patients #3 and #10. | `PatientFinancialSummaryService.php` | **VERIFIED (Backend Calc)** |
| **`DEF-DCC-04`** | **DCC/DIC — Ledger** | High | Duplicate status badge displayed and manual editable select confused clinicians. | `TreatmentLedger.tsx` | **VERIFIED (Vitest + UI)** |
| **`DEF-DCC-05`** | **DCC/DIC — Ledger** | High | Procedure column had stacked secondary remarks input; cluttered desktop and mobile layout. | `TreatmentLedger.tsx` | **VERIFIED (Vitest + UI)** |
| **`DEF-DCC-06`** | **DCC/DIC — Checkout** | Critical | Partial payment on multi-procedure encounter lacked target selection, applying FIFO blindly. | `CompleteClinicalEncounterAction.php`, `ClinicalWorkspaceController.php`, `CompleteVisitModal.tsx` | **VERIFIED (Committed DB + Playwright)** |
| **`DEF-DCC-07`** | **DCC/DIC — Calendar** | Medium | MiniCalendar small date selection did not drill down or highlight dates in full calendar grid. | `ClinicCalendar.tsx`, `Calendar.tsx` | **VERIFIED (Playwright)** |
| **`DEF-DCC-08`** | **DCC/DIC — Invoicing** | High | `CreateInvoiceFromVisitAction.php:263` threw `ErrorException: Undefined variable $pkgAmount`. | `CreateInvoiceFromVisitAction.php:67` | **VERIFIED (PHPUnit 8/8 passed)** |
