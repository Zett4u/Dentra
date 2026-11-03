# DENTRA V2 FULL FEATURE PARITY MATRIX
## Grounded Operational & Technical Reconciliation: Legacy Working Manual vs. DENTRA V2

**Document ID:** `docs/migration/DENTRA-V2-FULL-FEATURE-PARITY-MATRIX.md`  
**Primary User-Workflow Reference:** *Dominguez Dental Aesthetics DESKTOP Manual* (119 PDF Pages)  
**Target Repository:** `/home/zendrick/projects/Clinic` (DENTRA V2)  
**Reference Repository:** `/home/zendrick/projects/ProjectClinic - Copy` (Strictly READ-ONLY)  
**Control Plane:** `/home/zendrick/projects/Xoftware_X`  
**Current Active Branch:** `feature/s1-09-1-clinical-workspace-encounters`  
**Parent Foundation Commit:** `25f51aa`  
**Audit Date:** 2026-11-02  
**Status:** Living Program Matrix (Audited, Recomputed & Fully Grounded)  

---

## 1. Executive Summary & Audited Parity Breakdown

Following a source-grounded audit against the 119-page working manual and the live DENTRA V2 repository, blanket completion claims have been eliminated in favor of strict, verifiable statuses:
- **Verified Complete:** Fully implemented in V2 with active UI components, domain actions, multi-tenant isolation, and automated passing test suites.
- **Partial:** Core functionality verified in code, but specific manual-demonstrated edge workflows (e.g. patient-side email confirmation link, doctor-specific booking locks, print ticket action) remain to be finalized.
- **In Progress:** Actively under implementation in current sprint milestone.
- **Missing / Planned:** Scheduled in remaining roadmap phases.

### Parity Breakdown by Functional Module (36 Capabilities)

| Module | Module Name | Total Capabilities | Verified Complete | Partial | In Progress | Missing (Roadmap) | Verified Complete % | Multi-Tenant Scoping Rule |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **A** | Patient Management & Identity | 5 | 4 | 0 | 0 | 1 | 80.0% | Strict `tenant_id` query scoping & blind-index encryption |
| **B** | Appointment Scheduling & Follow-Up | 6 | 5 | 1 | 0 | 0 | 83.3% | Tenant & branch scheduling boundary; signed tenant tokens |
| **C** | Reception & Live Queue Operations | 4 | 4 | 0 | 0 | 0 | 100.0% | Branch-filtered tickets; zero-PHI public display |
| **D** | Doctor Command Center (DCC) | 4 | 4 | 0 | 0 | 0 | 100.0% | Chair sessions bound to branch & doctor membership |
| **E** | Clinical Encounters & Doctor Workspace | 5 | 5 | 0 | 0 | 0 | 100.0% | AES-256-GCM encrypted notes; tenant encounter scope |
| **F** | Odontogram & Dental Charting | 3 | 3 | 0 | 0 | 0 | 100.0% | Odontogram conditions & index card ledger per tenant |
| **G** | Financial Transactions, Billing & Packages | 4 | 3 | 0 | 0 | 1 | 75.0% | Sequential tenant invoice numbers; immutable contracts |
| **H** | Clinic Administration & Schedules | 2 | 1 | 0 | 0 | 1 | 50.0% | Doctor profiles & fee catalog strictly per tenant |
| **I** | Notifications, Printing & Communications | 3 | 1 | 0 | 0 | 2 | 33.3% | Tenant-branded mailer & Meta Page bindings |
| **Total** | **All Modules** | **36** | **30** | **1** | **0** | **5** | **83.3%** | **Cross-Tenant Access Strictly Denied (Fail-Closed)** |

> [!IMPORTANT]
> **Audit Finding on Completion Arithmetic:** The detailed capability rows yield strictly: **30 capabilities verified complete (83.3%)**, **1 capability partial (2.8%)**, **0 in active progress (0.0%)**, and **5 scheduled in roadmap (13.9%)**. Every capability requires both operational workflow parity and strict multi-tenant / multi-branch isolation before receiving a Complete verdict.

---

## 2. Module A: Patient Management & Identity

### Feature A1: Patient Registration & Intake
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 2–18]` (Demographic registration: First Name, Last Name, Birthdate, Gender, Phone, Email, Residential Address, Chart Generation) / `[LEGACY-SOURCE-VERIFIED]` (Source: `patient_registration.php`, `medical_records`: medical history disclosures, allergies, emergency contacts).
- **DENTRA V2 Source:** `app/Http/Controllers/Web/PatientRegistrationController.php`, `resources/js/Pages/Patients/RegistryShell.tsx`
- **User Roles:** `staff`, `admin`.
- **Multi-Tenant Invariant:** Unique chart sequence scoped per tenant via `tenant_chart_sequences`. AES-256-GCM envelope encryption for all contact fields.
- **Status:** **Verified Complete**
- **Test Coverage:** `tests/Feature/Patient/PatientRegistrationTest.php`, `tests/Unit/Services/PatientCryptoServiceTest.php`

### Feature A2: Patient Demographic & Medical Profile Editing
- **Evidence:** `[LEGACY-SOURCE-VERIFIED]` (Source: `staff_edit_patient.php`, `update_patient.php`, `patient_records_list.php`). *Note: Manual pp. 10–18 demonstrate demographic registration and creation, not post-creation profile editing.*
- **DENTRA V2 Source:** `app/Http/Controllers/Web/PatientDirectoryController.php` (`update`), `resources/js/Pages/Patients/Index.tsx`
- **User Roles:** `staff`, `admin`, `doctor`.
- **Multi-Tenant Invariant:** Tenant-scoped update query (`TenantContext::requireTenantId()`).
- **Status:** **Verified Complete**
- **Test Coverage:** `tests/Feature/Patient/PatientDirectoryTest.php`, Vitest: `FrontendFoundation.test.tsx`

### Feature A3: Patient Directory & Fast Type-Ahead Search
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 17–18]` (Directory search, patient table, last visit date). *Note: pp. 6–9 demonstrate name field entry during intake.*
- **DENTRA V2 Source:** `app/Http/Controllers/Web/PatientDirectoryController.php` (`index`), `resources/js/Pages/Patients/Index.tsx`
- **User Roles:** `staff`, `doctor`, `admin`.
- **Multi-Tenant Invariant:** Blind-index HMAC computed with tenant-specific salt to prevent cross-tenant enumeration.
- **Status:** **Verified Complete**
- **Test Coverage:** `tests/Feature/Patient/PatientSearchTest.php`

### Feature A4: Primary Dentist Assignment & Patient Transfers
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 19–22, 52, 59]` (Assign Doctor modal with clinical reason; Walk-in "Assign to Primary Doctor" toggle).
- **DENTRA V2 Source:** `app/Domains/Queue/Actions/AssignAlternateDentistAction.php`, `resources/js/Components/Patients/DoctorAssignmentSelect.tsx`, `resources/js/Pages/Staff/Dashboard.tsx`, `resources/js/Pages/DCC/CommandCenter.tsx`
- **User Roles:** `staff`, `admin`, `doctor`.
- **Domain Invariant:** Distinct dentist roles:
  1. *Permanent Primary Dentist:* `patients.primary_doctor_id` (continuity of care).
  2. *Scheduled Dentist:* `appointments.dentist_user_id` (date/time slot booking).
  3. *Treating Dentist:* `patient_visits.treating_doctor_id` / `queue_tickets.dentist_user_id` (active chair operator).
- **Status:** **Verified Complete**
  - *Complete:* Doctor assignment logic in queue and patient profile; explicit "Assign to Primary Doctor" toggle on Walk-in intake modal defaulting to ON on both Staff Dashboard and Doctor Command Center.
- **Test Coverage:** `tests/Feature/Patient/PatientAssignmentTest.php`, `tests/Feature/Queue/DccLiveQueueOperationsTest.php`

### Feature A5: Master Clinic Activity & Transfer Feed ("All Activity Logs")
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 98–99]` (Timeline feed of patient transfers, reassignments, and clinical status changes).
- **DENTRA V2 Source:** Scheduled for Milestone S1-12.2.
- **User Roles:** `staff`, `doctor`, `admin`.
- **Status:** **Missing / Planned (Roadmap)**

---

## 3. Module B: Appointment Scheduling & Follow-Up

### Feature B1: Fixed-Time Appointment Booking
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 23–35]` (Calendar grid, patient lookup, Purpose of Visit, Notes, 1-hour slot selection, daily booked count warning).
- **DENTRA V2 Source:** `app/Domains/Appointment/Actions/CreateAppointmentAction.php`, `resources/js/Pages/Appointments/CreateAppointmentModal.tsx`, `resources/js/Pages/Appointments/Calendar.tsx`
- **User Roles:** `staff`, `doctor` (role-restricted), `admin`.
- **Multi-Tenant Invariant:** Branch and tenant scoped conflict detection.
- **Status:** **Verified Complete**
  - *Complete:* FullCalendar v7 integration, slot calculation, conflict detection, notes, purpose of visit; role-dependent restriction locking doctor selector strictly to logged-in dentist on both frontend and backend for doctor sessions, while preserving receptionist/admin selection of any verified on-duty dentist.
- **Test Coverage:** `tests/Feature/Appointment/AppointmentSchedulingTest.php`, Vitest: `AppointmentCalendar.test.tsx`

### Feature B2: Open-Time (Anytime/Flexible) Appointment Scheduling
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 27–30]` (Flexible date-only booking without fixed hour).
- **DENTRA V2 Source:** `app/Domains/Appointment/Actions/CreateOpenTimeAppointmentAction.php`, `resources/js/Pages/Appointments/CreateAppointmentModal.tsx`
- **Storage Ground Truth:** `scheduling_type = 'open_time'`, `appointment_day = YYYY-MM-DD`, `scheduled_start_at = NULL`, `scheduled_end_at = NULL`.
- **User Roles:** `staff`, `admin`.
- **Status:** **Verified Complete**
- **Test Coverage:** `tests/Feature/Appointment/AppointmentSchedulingTest.php`

### Feature B3: Appointment Confirmation Workflow & Patient Email Loop
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 35, 39–49]` (Queued confirmation email, branded email with signed token, public landing page, patient confirmation action, Confirmations roster update).
- **DENTRA V2 Source:** `app/Http/Controllers/Web/PatientAppointmentConfirmationController.php`, `app/Domains/Appointment/Services/AppointmentTokenService.php`, `app/Jobs/SendAppointmentConfirmationEmailJob.php`, `resources/js/Pages/Appointments/PatientConfirmation.tsx`
- **User Roles:** `staff`, `patient` (via secure token link).
- **Status:** **Verified Complete**
  - *Complete:* Patient-facing public confirmation page with zero PHI plaintext leaks, cryptographic sha256 token hashing, 72-hour TTL expiration, replay-safe idempotent submissions, transactional email queuing, calendar outbox publication, and staff resend endpoint with 60-second cooldown rate limit.
- **Test Coverage:** `tests/Feature/Appointment/AppointmentConfirmationLoopTest.php` (10 tests, 67 assertions)

### Feature B4: Appointment Cancellation & Reason Capture
- **Evidence:** `[LEGACY-SOURCE-VERIFIED]` (Source: `cancel_appointment.php`). *Note: Manual pp. 41–43 demonstrate appointment rescheduling.*
- **DENTRA V2 Source:** `app/Http/Controllers/Web/AppointmentLifecycleController.php` (`cancel`), `resources/js/Pages/Appointments/AppointmentDetailDrawer.tsx`
- **User Roles:** `staff`, `doctor`, `admin`.
- **Status:** **Verified Complete**
- **Test Coverage:** `tests/Feature/Appointment/AppointmentLifecycleTest.php`

### Feature B5: Elapsed Appointment No-Show Processing
- **Evidence:** `[LEGACY-SOURCE-VERIFIED]` (Source: `mark_no_show.php`, cron jobs).
- **DENTRA V2 Source:** `app/Http/Controllers/Web/AppointmentLifecycleController.php` (`markNoShow`)
- **User Roles:** `staff`, `admin`, automated scheduler.
- **Status:** **Partial** (Manual staff action complete; automated cron job pending).
- **Test Coverage:** `tests/Feature/Appointment/AppointmentLifecycleTest.php`

### Feature B6: Appointment Rescheduling & History
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 36–40]` (Reschedule button in detail drawer, slot picker, email dispatch, Send Reminder button).
- **DENTRA V2 Source:** `app/Domains/Appointment/Actions/RescheduleAppointmentAction.php`, `app/Http/Controllers/Web/AppointmentLifecycleController.php` (`resendConfirmation`), `app/Domains/Appointment/Services/AppointmentTokenService.php`
- **User Roles:** `staff`, `doctor`, `admin`.
- **Status:** **Verified Complete**
  - *Complete:* Rescheduling slot validation, optimistic lock revisions, calendar drag-and-drop, automatic token revocation of stale links, re-issuance of new confirmation tokens, and staff resend confirmation with 60-second cooldown rate limit.
- **Test Coverage:** `tests/Feature/Appointment/AppointmentLifecycleTest.php`, `tests/Feature/Appointment/AppointmentConfirmationLoopTest.php`

---

## 4. Module C: Reception & Live Queue Operations

### Feature C1: Reception Staff Dashboard
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 50–51]` (Daily roster, 7-state filter pills rail, pending walk-ins list, arrival check-in).
- **DENTRA V2 Source:** `app/Http/Controllers/Web/StaffDashboardController.php`, `resources/js/Pages/Staff/Dashboard.tsx`
- **User Roles:** `staff`, `admin`.
- **Status:** **Verified Complete**
- **Test Coverage:** `tests/Feature/Queue/DccLiveQueueOperationsTest.php`, Playwright: `tests/e2e/reception_and_dcc_queue.spec.ts`

### Feature C2: Scheduled Appointment Arrival Check-In (Staff & Doctor)
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 50–51, 62–65]` (Staff check-in on dashboard; **Doctor check-in directly from DCC**).
- **DENTRA V2 Source:** `app/Domains/Queue/Actions/CheckInQueueTicketAction.php`, `app/Http/Controllers/Web/QueueTicketController.php`, `resources/js/Pages/Staff/Dashboard.tsx`, `resources/js/Pages/DCC/CommandCenter.tsx`
- **User Roles:** `staff`, `doctor`.
- **Status:** **Verified Complete**
  - *Complete:* Staff check-in from dashboard generates ticket (`Q-XXX`), status `waiting`; doctor-initiated scheduled patient check-in directly inside DCC roster confirmed and verified.
- **Test Coverage:** `tests/Feature/Queue/DccLiveQueueOperationsTest.php`

### Feature C3: Walk-In Registration & Immediate Ticket Generation
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 50–56, 57–61]` (Add Walk-In, patient search, primary doctor toggle, success modal with Queue Code, Print Ticket, Public Screen link).
- **DENTRA V2 Source:** `app/Domains/Appointment/Actions/RegisterWalkInArrivalAction.php`, `resources/js/Pages/Staff/Dashboard.tsx`, `resources/js/Pages/DCC/CommandCenter.tsx`
- **User Roles:** `staff`, `doctor` (doctor adds walk-in from DCC, pp. 57–61), `admin`.
- **Status:** **Verified Complete**
  - *Complete:* Rapid walk-in registration, atomic queue ticket generation, one-action success modal with explicit "Print Ticket" button and "Public Screen" view link.
- **Test Coverage:** `tests/Feature/Queue/DccLiveQueueOperationsTest.php`, `tests/Feature/Queue/WalkInTicketPrintingAndPublicDisplayTest.php`

### Feature C4: Public TV Waiting Room Queue Display & Ticket Printing
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 53–56]` / `[INTENTIONAL SECURITY MODERNIZATION]` (Waiting room TV with doctor columns and Now Serving; modernized to display sanitized ticket codes only, eliminating public PHI exposure).
- **DENTRA V2 Source:** `app/Http/Controllers/Web/PublicQueueDisplayController.php`, `resources/js/Pages/Queue/PublicDisplay.tsx`, `resources/js/Components/Queue/ThermalTicketSlip.tsx`
- **User Roles:** Authenticated clinic TV monitor / waiting room display (zero PHI), `staff`, `doctor`.
- **Status:** **Verified Complete**
  - *Complete:* Zero-PHI public waiting screen (`/app/queue/public-display`) isolated per tenant and branch, live polling/SSE queue status updates, and browser-driven thermal ticket slip printing.
- **Test Coverage:** `tests/Feature/Queue/WalkInTicketPrintingAndPublicDisplayTest.php`, Playwright: `tests/e2e/walkin_ticket_and_public_display.spec.ts`

---

## 5. Module D: Doctor Command Center (DCC)

### Feature D1: DCC Master Operational Interface
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 57–67]` (Now Serving card, session timer, appointment list, pending queue).
- **DENTRA V2 Source:** `app/Http/Controllers/Web/DoctorCommandCenterController.php`, `resources/js/Pages/DCC/CommandCenter.tsx`
- **User Roles:** `doctor`, `admin`.
- **Status:** **Verified Complete**
- **Test Coverage:** `tests/Feature/Queue/DccLiveQueueOperationsTest.php`, Playwright: `tests/e2e/reception_and_dcc_queue.spec.ts`

### Feature D2: Doctor Availability Status Management
- **Evidence:** `[LEGACY-SOURCE-VERIFIED]` (Source: `doctor_command_center_ajax.php`, `users.availability`). *Note: Manual pp. 58–60 demonstrate doctor walk-in intake flow.*
- **DENTRA V2 Source:** `app/Http/Controllers/Web/DentistStatusController.php`, `app/Models/DentistProfile.php`
- **User Roles:** `doctor`.
- **Status:** **Verified Complete**
- **Test Coverage:** `tests/Feature/Queue/DccLiveQueueOperationsTest.php`

### Feature D3: 3-Tier "Call Next" Priority Algorithm
- **Evidence:** `[LEGACY-SOURCE-VERIFIED]` (Source: `QueueService.php` / `ClaimNextQueuePatientAction.php`). *Note: Manual pp. 60–62 demonstrate Call Next UI button and arrival check-in.*
- **Implemented Logic:**
  - *Tier 1:* Own appointment currently due (within 15m window or open-time).
  - *Tier 2:* Shared eligible pool (alternate doctors' appointments + walk-ins due within window).
  - *Tier 3:* Shared fallback pool (any checked-in waiting patient in branch today).
- **DENTRA V2 Source:** `app/Domains/Queue/Actions/ClaimNextQueuePatientAction.php`
- **User Roles:** `doctor`.
- **Status:** **Verified Complete**
- **Test Coverage:** `tests/Feature/Queue/DccLiveQueueOperationsTest.php` (22 assertions across all 3 tiers)

### Feature D4: Alternate Doctor Takeover (Substitution)
- **Evidence:** `[OWNER-CONFIRMED]` (Clinic operational directive) / `[LEGACY-SOURCE-VERIFIED]` (Source: `ClaimNextQueuePatientAction.php` Tier 2).
- **DENTRA V2 Source:** `app/Domains/Queue/Actions/AssignAlternateDentistAction.php`, `ClaimNextQueuePatientAction.php`
- **User Roles:** `doctor`.
- **Status:** **Verified Complete**
- **Test Coverage:** `tests/Feature/Queue/DccLiveQueueOperationsTest.php`

---

## 6. Module E: Clinical Encounters & Doctor Workspace

### Feature E1: Five-Tab Master Clinical Workspace Layout
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 68–69]` (5 canonical tabs: `Clinical Workspace`, `Overview`, `Timeline & Activity`, `Packages`, `Invoices`).
- **DENTRA V2 Source:** `resources/js/Pages/Clinical/Workspace.tsx`, `resources/js/Components/Clinical/WorkspaceHeader.tsx`
- **User Roles:** `doctor`, `admin`.
- **Status:** **Verified Complete**
  - *Delivered:* 5-tab layout, responsive header with allergies/vitals, visit attachments lightbox, treatment ledger index card integration, and DCC transition link.
- **Test Coverage:** `tests/Feature/Clinical/ClinicalWorkspaceTest.php` (7 passed), `tests/e2e/clinical_encounter_parity.spec.ts`

### Feature E2: SOAP Clinical Notes Editor & Quick Tags
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 78, 86–88]` (Manual p. 87 explicitly shows single Clinical SOAP & Consultation Notes textarea with 4 legacy quick-tag buttons: `+ Complaint`, `+ Findings`, `+ Assessment`, `+ Plan`).
- **DENTRA V2 Source:** `resources/js/Components/Clinical/SoapNotesEditor.tsx`, `app/Http/Controllers/Web/ClinicalWorkspaceController.php` (`saveNotes`)
- **User Roles:** `doctor`.
- **Status:** **Verified Complete**
  - *Delivered:* SOAP quadrants, exact Legacy Quick Tags buttons (`+ Complaint`, `+ Findings`, `+ Assessment`, `+ Plan`), auto-save / manual save, optimistic locking versioning, server-side AES-256-GCM encryption at rest.
- **Test Coverage:** `tests/Feature/Clinical/ClinicalEncounterParityTest.php` (9 passed), `tests/e2e/clinical_encounter_parity.spec.ts`

### Feature E3: Immutable Note Amendments
- **Evidence:** `[LEGACY-SOURCE-VERIFIED]` (Source: `includes/workspace/soap_notes.php`) / `[INTENTIONAL SECURITY MODERNIZATION]` (Append-only audit trail with encrypted change diffs).
- **DENTRA V2 Source:** `app/Models/ClinicalNoteAmendment.php`, `ClinicalWorkspaceController.php` (`addAmendment`)
- **User Roles:** `doctor`, `admin`.
- **Status:** **Verified Complete**
  - *Delivered:* Post-finalization note locking, signed amendment audit log with doctor attribution and reason.
- **Test Coverage:** `tests/Feature/Clinical/ClinicalWorkspaceTest.php`, `tests/Feature/Clinical/ClinicalEncounterParityTest.php`

### Feature E4: Clinical Attachments with Type, Caption & Preview
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 80–85]` (X-ray/photo upload, attachment type, caption, lightbox preview).
- **DENTRA V2 Source:** `app/Models/VisitAttachment.php`, `app/Http/Controllers/Web/ClinicalAttachmentController.php`, `resources/js/Components/Clinical/VisitAttachments.tsx`
- **User Roles:** `doctor`, `staff`.
- **Status:** **Verified Complete**
  - *Delivered:* Attachment upload with 10MB limit and 5-attachment cap, private storage streaming with tenant ownership verification, full lightbox viewer (`cwLightboxModal`) with rotation, prev/next, and file download.
- **Test Coverage:** `tests/Feature/Clinical/ClinicalEncounterParityTest.php`, `tests/e2e/clinical_encounter_parity.spec.ts`

### Feature E5: Visit Completion Coupled with Follow-Up & Accounting
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 89–95]` (Complete Visit modal, session summary, explicit follow-up scheduling decision, and official receipt only when payment made).
- **DENTRA V2 Source:** `app/Domains/Clinical/Actions/CompleteClinicalEncounterAction.php`, `resources/js/Components/Clinical/CompleteVisitModal.tsx`, `resources/js/Components/Clinical/VisitReceiptModal.tsx`
- **User Roles:** `doctor`.
- **Domain Invariant (Gate C):** A completed visit does NOT automatically equal a paid receipt. Patients with an outstanding balance do NOT receive a paid receipt. Ledger accounting precedes receipt generation. Official sequential receipt `REC-YYYYMMDD-XXXX` generated only when payment collected.
- **Status:** **Verified Complete**
  - *Delivered:* Complete Visit modal reviewing encounter procedures, fees, and payments; explicit 3-way follow-up decision (`scheduled`, `recall`, `none`) with direct linked appointment creation; dentist chair session release to `available`; queue ticket marked `done`; calendar & queue real-time change events; official printable receipt modal with payment status badges.
- **Test Coverage:** `tests/Feature/Clinical/VisitCompletionTest.php` (6 tests), `tests/e2e/clinical_encounter_parity.spec.ts`, `resources/js/__tests__/ClinicalWorkspaceParity.test.tsx`

---

## 7. Module F: Odontogram & Dental Charting

### Feature F1: FDI 32-Tooth Interactive Odontogram
- **Evidence:** `[LEGACY-SOURCE-VERIFIED]` (Source: `includes/workspace/odontogram.php`, `workspace-odontogram.js`).
- **DENTRA V2 Source:** `app/Models/PatientToothRecord.php`, `app/Domains/Clinical/Actions/GetPatientOdontogramAction.php`, `app/Domains/Clinical/Actions/SaveToothConditionAction.php`, `app/Http/Controllers/Web/ClinicalOdontogramController.php`, `resources/js/Components/Clinical/Odontogram/OdontogramChart.tsx`
- **User Roles:** `doctor`.
- **Status:** **Verified Complete**
  - *Delivered:* Full adult FDI 32-tooth interactive chart across Maxillary (Q1/Q2) and Mandibular (Q4/Q3) arches; status color coding (Sound, Caries, Restored, Crown, RCT, Missing strikethrough, Extraction Indicated, Implant); multi-tooth selection with live badge; "Add Row for Selected" bridge button to Treatment Ledger prefilling tooth numbers; surface selection modal (M, O/I, D, B, L, Whole Tooth); legacy keyword inference from treatment ledger rows with explicit records precedence; strict tenant boundary enforcement.
- **Test Coverage:** `tests/Feature/Clinical/OdontogramTest.php` (6 tests), `resources/js/__tests__/OdontogramParity.test.tsx` (5 tests), `tests/e2e/clinical_encounter_parity.spec.ts`

### Feature F2: Master Treatment Ledger (Digital Index Card)
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 70–77]` (High-density table grid: Add Row, Tooth #, Procedure, Doctor, Base Fee, Package Discount, Paid, Balance, live totals).
- **DENTRA V2 Source:** `app/Models/VisitTreatmentLedger.php`, `app/Models/LedgerEditLog.php`, `app/Http/Controllers/Web/ClinicalLedgerController.php`, `resources/js/Components/Clinical/TreatmentLedger.tsx`
- **User Roles:** `doctor`, `staff`.
- **Status:** **Verified Complete**
  - *Delivered:* High-density tabular index card, 6 quick-add procedure templates, automatic Net Fee & Balance calculations, real-time running patient balance calculation, and immutable edit logging with reason modal for completed visits.
- **Test Coverage:** `tests/Feature/Clinical/ClinicalEncounterParityTest.php`, `tests/e2e/clinical_encounter_parity.spec.ts`

### Feature F3: Procedure Template Catalog Integration
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 72–74]` (Manual row entry, description, tooth selection) / `[LEGACY-SOURCE-VERIFIED]` (Template search catalog with standard fees).
- **DENTRA V2 Source:** `app/Domains/Clinical/Actions/GetProcedureTemplatesAction.php`, `app/Http/Controllers/Web/ProcedureTemplateController.php`, `resources/js/Components/Clinical/TreatmentLedger.tsx`
- **User Roles:** `doctor`, `admin`.
- **Status:** **Verified Complete**
  - *Delivered:* Tenant-scoped procedure catalog with standard fees, keyword autocomplete (`:keyword` trigger) inside treatment ledger row cells, and searchable catalog browser modal with instant line-item insertion.
- **Test Coverage:** `tests/Feature/Clinical/ProcedureTemplateCatalogTest.php`, Vitest: `ProcedureCatalogAndDccModalParity.test.tsx`

---

## 8. Module G: Financial Transactions, Billing & Packages

### Feature G1: Invoice Generation & Line-Item Charging
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 89–95, 100–104]` (Automatic treatment ledger compilation to invoice).
- **DENTRA V2 Source:** `app/Domains/Billing/Actions/CreateInvoiceFromVisitAction.php`, `app/Domains/Billing/Services/TenantSequenceService.php`, `app/Http/Controllers/Web/BillingInvoiceController.php`, `app/Models/Invoice.php`, `app/Models/InvoiceItem.php`
- **User Roles:** `staff`, `doctor`, `admin`.
- **Status:** **Verified Complete**
  - *Delivered:* Itemized invoice compilation from visit treatment ledger rows, sequential tenant invoice numbering (`INV-YYYYMMDD-XXXX`), status transitions (`draft`, `issued`, `partially_paid`, `paid`, `void`), balance calculation, and multi-tenant fail-closed boundary.
- **Test Coverage:** `tests/Feature/Billing/FormalInvoicingAndPaymentTest.php`

### Feature G2: Point-of-Sale Payment Recording (Doctor & Staff)
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 74–77, 100–104]` (Doctor records payment in workspace; staff records at reception; real balance tracking).
- **DENTRA V2 Source:** `app/Domains/Billing/Actions/RecordPaymentTransactionAction.php`, `app/Models/PaymentTransaction.php`, `resources/js/Components/Clinical/VisitReceiptModal.tsx`
- **User Roles:** `doctor` (in workspace), `staff` (at front desk).
- **Status:** **Verified Complete**
  - *Delivered:* POS payment recording with sequential payment receipt numbering (`PAY-YYYYMMDD-XXXX`), multi-tender support (`cash`, `credit_card`, `debit_card`, `gcash`, `bank_transfer`, `check`), atomic invoice balance updating, and patient visit receipt generation with print/email actions.
- **Test Coverage:** `tests/Feature/Billing/FormalInvoicingAndPaymentTest.php`, Vitest: `ClinicalWorkspaceParity.test.tsx`

### Feature G3: Treatment Packages, Enrollment & Edit-Lock
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 105–119]` (Enrollment pp. 105–108; Reusable package management pp. 109–118; **Page 119 edit-lock on enrolled packages**).
- **DENTRA V2 Source:** `app/Domains/Billing/Actions/CreateClinicPackageAction.php`, `app/Domains/Billing/Actions/UpdateClinicPackageAction.php`, `app/Domains/Billing/Actions/ArchiveClinicPackageAction.php`, `app/Domains/Billing/Actions/EnrollPatientPackageAction.php`, `app/Domains/Billing/Actions/RecordPackagePaymentAction.php`, `app/Http/Controllers/Web/ClinicPackageController.php`, `app/Http/Controllers/Web/PatientPackageController.php`, `resources/js/Pages/Billing/Packages.tsx`, `resources/js/Components/Clinical/PatientPackageTab.tsx`
- **User Roles:** `staff`, `doctor`, `admin`.
- **Status:** **Verified Complete**
  - *Delivered:* Reusable clinic package catalog, patient package enrollment with single-active-package invariant, installment amortization schedule, formal invoice/payment linkage, and Manual Page 119 contractual edit-lock enforcing immutability of contract amount, discount, and payment type once applied to patient enrollments.
- **Test Coverage:** `tests/Feature/Billing/ClinicPackageAndEnrollmentTest.php` (11), Vitest: `ClinicPackagesAndInstallmentsParity.test.tsx` (4)

### Feature G4: Invoice Voiding & Financial Auditing
- **Evidence:** `[LEGACY-SOURCE-VERIFIED]` (Source: `api/packages/void_payment.php`).
- **DENTRA V2 Source:** Scheduled for Milestone S1-11.4.
- **User Roles:** `admin`.
- **Status:** **Missing / Planned (Roadmap)**

---

## 9. Module H: Clinic Administration & Schedules

### Feature H1: Dentist Profile, Specialty & Chair Allocation
- **Evidence:** `[LEGACY-SOURCE-VERIFIED]` (Source: `admin_manage_doctors.php`).
- **DENTRA V2 Source:** `app/Models/DentistProfile.php`, `database/migrations/2026_01_01_000034_create_dentist_profiles_table.php`
- **User Roles:** `admin`.
- **Status:** **Verified Complete**
- **Test Coverage:** `tests/Feature/Admin/DoctorManagementTest.php`

### Feature H2: Clinic Services & Fee Catalog
- **Evidence:** `[LEGACY-SOURCE-VERIFIED]` (Source: `admin_manage_services.php`).
- **DENTRA V2 Source:** Scheduled for Milestone S1-12.1.
- **User Roles:** `admin`.
- **Status:** **Missing / Planned (Roadmap)**

---

## 10. Module I: Notifications, Printing & Communications

### Feature I1: Transactional Email Gateway & Patient Confirmation Links
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 35, 39–49]` (Branded emails with signed confirmation links, reschedule notices, reminders).
- **DENTRA V2 Source:** `app/Jobs/SendAppointmentConfirmationEmailJob.php`, `app/Mail/AppointmentConfirmationMail.php`, `resources/views/emails/appointment_confirmation.blade.php`, `app/Domains/Appointment/Services/AppointmentTokenService.php`
- **User Roles:** Automated queue worker, `staff`.
- **Status:** **Verified Complete**
- **Test Coverage:** `tests/Feature/Appointment/AppointmentConfirmationLoopTest.php`

### Feature I2: Meta Facebook Messenger Platform Gateway
- **Evidence:** `[PERMANENT OWNER DIRECTIVE]` (Replaces Legacy SMS with Meta Facebook Messenger Platform API; tenant Page connection, messaging window, webhook security).
- **DENTRA V2 Source:** Scheduled for Milestone S1-13.1.
- **User Roles:** Automated queue worker.
- **Status:** **Missing / Planned (Roadmap)**

### Feature I3: Medical Record, Official Receipt & Thermal Ticket Print Engine
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 53, 93–95, 103–104]` (Thermal ticket print, official receipt, clinical record print).
- **DENTRA V2 Source:** Scheduled for Milestone S1-14.1.
- **User Roles:** `staff`, `doctor`, `admin`.
- **Status:** **Missing / Planned (Roadmap)**
