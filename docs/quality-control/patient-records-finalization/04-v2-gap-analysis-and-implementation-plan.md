# DENTRA V2 Patient Records Workspace Gap Analysis & Target Implementation Plan

**Document:** `docs/quality-control/patient-records-finalization/04-v2-gap-analysis-and-implementation-plan.md`  
**Milestone:** DENTRA V2 — Patient Records Workspace Finalization  
**Author:** Agent 4 (`pr-v2-arch`) — DENTRA V2 Implementation Architect  
**Scope:** Architectural gap analysis of existing Patient Records implementation (`RegistryShell.tsx`, `PatientDirectoryController.php`, `PatientProfileService.php`), target workspace architecture, shared Doctor Command Center (DCC) ledger refactoring contract, file-by-file implementation plan across backend/shared/frontend packages, and comprehensive verification & QA matrix.  
**Status:** Approved Technical Architecture & Implementation Blueprint (Pre-Implementation Phase — Zero Source Code Edits Applied)

---

## 1. Executive Summary & Architectural Mandate

DENTRA V2's Patient Records module currently suffers from a fundamental architectural limitation: **the entire patient record is trapped inside an ephemeral, 3,462-line client-side modal (`RegistryShell.tsx`)**. Navigating to `/app/patients/{patient}` via Inertia redirects the user back to the directory table with a search query string, deep links from Calendar/Follow-Up/DCC rely on an fragile `useEffect` query-param parser (`?patient_id=X&tab=Y`), browser back/forward buttons break patient workflow continuity, page refreshes lose the active tab, and clinical treatment ledger data is rendered as a static, disconnected HTML table rather than reusing the battle-tested, bidirectional Doctor Command Center (DCC) `TreatmentLedger` component.

### The Core Architectural Mandate

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                          THE CANONICAL MANDATE                              │
│                                                                             │
│  1. DEDICATED ROUTE & FULL-PAGE WORKSPACE                                   │
│     Move from modal-trapped popup to a first-class Inertia workspace:       │
│     /app/patients/{patient} with persistent tab state (?tab=overview|...)   │
│     and backward compatibility for existing query-param links.              │
│                                                                             │
│  2. ZERO RE-CALCULATION IN REACT                                            │
│     All financial metrics (gross, discounts, net, payments, balances,       │
│     deduplicated outstanding) MUST derive from a single canonical backend    │
│     service (PatientFinancialSummaryService). TypeScript NEVER calculates    │
│     patient balances independently.                                         │
│                                                                             │
│  3. ZERO LEDGER DUPLICATION                                                 │
│     Refactor DCC's TreatmentLedger.tsx with an explicit                     │
│     context: 'dcc' | 'patient_record' contract. Both DCC and Patient        │
│     Records operate on the exact same visit_treatment_ledgers tables        │
│     and ClinicalLedgerController endpoints with ZERO sync lag.              │
│                                                                             │
│  4. ZERO DATA FRAGMENTATION                                                 │
│     0 new database tables. 1 minimal additive alteration migration on       │
│     visit_attachments (nullable visit_id + wider attachment_type) enables   │
│     unified patient-level and visit-level private documents.                │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Complete Inventory: Current V2 State vs Missing, Modal-Trapped & Inconsistent Features

A line-by-line inspection of `resources/js/Pages/Patients/RegistryShell.tsx` (3,462 lines), `app/Http/Controllers/Web/PatientDirectoryController.php` (630 lines), `app/Domains/Patient/Services/PatientProfileService.php` (478 lines), `resources/js/Pages/Clinical/Workspace.tsx` (1,346 lines), and `resources/js/Components/Clinical/TreatmentLedger.tsx` (1,854 lines) establishes the following detailed inventory of current gaps and architectural defects:

### 2.1 Component & Architecture Inventory Matrix

| Feature / Area | Current V2 Implementation | Architectural Defect / Gap | Target V2 Architecture |
|---|---|---|---|
| **Patient Record Navigation & Routing** | Modal inside `RegistryShell.tsx` controlled by `isProfileModalOpen`. Route `/app/patients/{patient}` in `PatientDirectoryController::show` (lines 159–161) redirects Inertia requests to `/app/patients?search={chart}`. | **Modal-Trapped & URL-Blind:** No dedicated workspace URL. Refreshing browser closes modal and loses context. Browser Back button exits directory completely instead of closing modal. Deep-linking relies on `useEffect` query param parsing (`?patient_id=X&tab=Y`). | Dedicated Inertia view `resources/js/Pages/Patients/Workspace.tsx` at `/app/patients/{patient}` with persistent query-param tab switching (`?tab=ledger`). Full browser back/forward and refresh support. Deep links smoothly transition without modal flash. |
| **Monolithic Code Smells** | `RegistryShell.tsx` contains 3,462 lines handling directory tables, CSV exports, synthetic preview mocks, registration modal, profile modal, edit modal, doctor assignment modals, and activity modals. | **High Regression Risk & Unmaintainable:** Any change to patient editing or doctor transfer risks breaking directory search, pagination, or synthetic previews. | Decomposed into modular components: `Patients/Workspace.tsx`, `PersistentPatientHeader.tsx`, `EditPatientDrawer.tsx`, 7 isolated tab views (`OverviewTab`, `AppointmentsTab`, etc.), and dedicated modals. `RegistryShell.tsx` is trimmed to ~800 lines strictly managing the Directory. |
| **Persistent Patient Header** | Rendered as a fixed modal banner in `RegistryShell.tsx` (lines 1860–1930). | **Fragmented Actions & Incomplete Metadata:** Lacks quick action to admit walk-in to queue, lacks direct "Open DCC" button when an encounter is currently in chair, lacks DOB display alongside age, lacks copyable chart number and patient ID. | Rich, responsive `PersistentPatientHeader` with: Demographics (name, chart #, age, DOB, gender, phone, email, branch), encrypted clinical alerts (Allergies, Medical Alerts), assigned doctor card with avatar/specialization, and 5 contextual actions: (1) Edit Info, (2) Book Appointment, (3) Doctor Actions, (4) Open DCC (if active visit), (5) Admit Walk-In. |
| **Section 1: Overview** | Basic summary cards in `RegistryShell.tsx` modal (lines 1940–2080). Balance calculated via inline sum. | **Client Math Risk & Sparse Data:** Calculates display totals in frontend. Missing quick next-appointment card, missing active treatment package summary, missing last visit summary. | Canonical metrics directly from backend `PatientFinancialSummaryService`: Net Billed, Total Paid, Clinical Balance, Package Balance, Total Outstanding. Clean summary tiles for Assigned Doctor, Active Package, Upcoming Appointment, and Recent Visits. |
| **Section 2: Appointments** | Read-only table of 25 appointments in `RegistryShell.tsx` (lines 2085–2180). | **Read-Only Dead End:** Users cannot create, reschedule, cancel, or check-in appointments from the patient record. Clicking "Book Appointment" triggers a full-page redirect to `/app/calendar?patient_id={id}` instead of keeping user in patient context. | Interactive appointments management: (1) Create appointment modal with preselected patient and doctor, (2) Reschedule modal reusing Calendar domain actions, (3) Cancel modal with reason prompt, (4) One-click Check-In to queue, (5) Quick View drawer (`AppointmentQuickView`). |
| **Section 3: Treatment Packages** | Custom inline table in `RegistryShell.tsx` (lines 2190–2340). | **Duplicated Package Logic & Missing Fraud Guards:** Does not reuse `PatientPackageTab.tsx` from DCC. Installment payment modal lacks the 15-second double-submission debounce present in POS billing. Voiding installments is not surfaced in UI. | Directly reuse DCC's `PatientPackageTab.tsx` with full parity: Active package contract terms, utilization progress bar, installment history with linked invoice/receipt numbers, 15-second debounced installment payment modal, voiding with reason, and package enrollment modal with single-active-package replacement protection. |
| **Section 4: Treatment Ledger / Digital Index Card** | Static HTML table in `RegistryShell.tsx` (lines 2350–2520) rendering `selectedLiveProfile.index_card`. | **Critical Disconnect from DCC:** Completely ignores DCC's rich `TreatmentLedger.tsx` component. Cannot view tooth FDI numbers, cannot see automated status badges (PENDING, SCHEDULED, PARTIAL, COMPLETED, LOCKED), cannot view TDY flag, cannot see doctor signature, cannot inspect row-level edit logs, cannot record payments on open items. | **Direct reuse of DCC's `TreatmentLedger.tsx`** refactored with `context: 'patient_record'`. Full lifetime digital index card, identical row math, FDI tooth notation, status badges, debit/credit/balance columns, edit audit modal, and visit jump links. |
| **Section 5: Billing & Invoices** | Read-only list of invoices in `RegistryShell.tsx` (lines 2530–2660). | **Incomplete POS Capabilities:** Cannot record invoice payments directly from patient record. Cannot view itemized invoice breakdown without navigating away to `/app/billing/invoices/{id}`. Cannot print or email receipts directly. | Comprehensive billing tab: Itemized invoice drawer/modal with tooth numbers and procedure lines, POS payment recording modal (cash, card, GCash, bank transfer with reference number and idempotency), receipt viewer/printer/emailer, and void invoice action with audit trail. |
| **Section 6: Documents & Attachments** | Read-only gallery of `visit_attachments` in `RegistryShell.tsx` (lines 2670–2780). | **Visit-Bound & Image-Only:** Cannot upload patient-level documents (consent forms, IDs, external panoramic X-rays) for patients with 0 visits. Rejects PDFs. Lacks category filtering (`xray`, `consent`, `id_document`, `lab_result`, `document`). | Unified documents tab backed by altered `visit_attachments`: Supports both visit-bound photos and patient-level uploads (PDF, PNG, JPG, WEBP up to 10MB), category filters, upload modal with metadata, secure private disk streaming (`MedicalDocumentStorageService`), and authorized deletion with audit logging. |
| **Section 7: Timeline & Activity** | Separate modal triggered from Directory (`isActivityModalOpen`), not integrated into the patient profile tabs. | **Detached from Patient Record:** Viewing activity requires closing the profile modal and opening a separate activity modal. Missing package payments, document uploads, and security events. | Native 7th tab `TimelineTab`: Persisted chronological stream from `AuditTrailController::patientActivity` covering all lifecycle events (registration, demographic edits, doctor assignments, appointments, encounters, ledger edits, payments, package installments, document uploads, and clinical note amendments) with capability-based clinical PHI redaction. |
| **Patient Demographic Editing** | Another modal on top of profile modal (`isEditModalOpen`, lines 2800–3050). | **Modal Hell & Concurrency Bug:** Stacked modals create z-index, scroll-lock, and focus trapping issues. Furthermore, backend `UpdatePatientAction` has a concurrency bug where it acquires a lock on `$lockedPatient` but mutates and saves the stale `$patient` model! | Slide-over **`EditPatientDrawer`** (iOS/macOS inspector style) with unsaved-change dirty detection, field validation, E.164 phone normalization, role authorization, and backend concurrency bug resolved. |
| **Doctor Assignment / Transfer / Release** | Three separate modals stacked on top of profile modal (`isAssignDoctorModalOpen`, `isTransferDoctorModalOpen`, `isReleaseDoctorModalOpen`). | **Fragmented Modals & Duplicate Form Logic:** Redundant state variables and handlers scattered throughout `RegistryShell.tsx`. | Clean, unified doctor management actions inside `PersistentPatientHeader` with direct integration to `PatientDoctorAssignmentService` (preventing double assignment, verifying active chair sessions, and blocking release if future appointments exist). |

---

## 3. Workspace Redesign Architecture

### 3.1 Route Hierarchy & Deep-Linking Resolution

To eliminate the modal trap while maintaining 100% backward compatibility with all existing links in Calendar, Follow-Up Center, DCC, and Reception Queue:

```mermaid
flowchart TD
    A["User Request: /app/patients/42?tab=ledger"] --> B{"PatientDirectoryController::show"}
    B -->|"Inertia Request"| C["Inertia::render('Patients/Workspace', props)"]
    B -->|"Standard JSON API"| D["response()->json(['patient' => profile])"]
    
    E["Legacy Deep Link: /app/patients?patient_id=42&tab=ledger"] --> F{"PatientDirectoryController::index"}
    F -->|"patient_id present"| G["Redirect to /app/patients/42?tab=ledger"]
    F -->|"patient_id absent"| H["Inertia::render('Patients/RegistryShell', directoryProps)"]
    
    I["Directory Row Click: 'Open Record'"] --> J["router.visit('/app/patients/42')"]
    
    C --> K["Patients/Workspace.tsx"]
    K --> L["PersistentPatientHeader"]
    K --> M["7 Workspace Tabs (Persistent ?tab=...)"]
    K --> N["EditPatientDrawer (Slide-Over)"]
```

#### Canonical Route Map

1. **`GET /app/patients`** (`PatientDirectoryController::index`):
   - Displays the high-speed Patient Directory table, search bar (B-Tree + HMAC blind index), branch switcher, status filter, and pagination.
   - If query parameter `?patient_id={id}` is provided, it immediately performs a 302/303 redirect to `/app/patients/{id}` (preserving any `&tab={tab}` parameter).
2. **`GET /app/patients/{patient}`** (`PatientDirectoryController::show`):
   - Strictly enforces tenant isolation (`404` on foreign tenant), checks `patients.view` capability, decrypts contact PII, aggregates financial totals via `PatientFinancialSummaryService`, and logs ISO 27001 audit event `patient.viewed`.
   - When requested via Inertia (`X-Inertia: true`), renders `Patients/Workspace.tsx` directly.
   - When requested via AJAX/JSON (`Accept: application/json`), returns `{ success: true, patient: profile }`.
3. **`PATCH /app/patients/{patient}`** (`PatientDirectoryController::update`):
   - Accepts demographic updates, verifies `patients.edit`, checks optimistic concurrency (`updated_at`), normalizes phone to E.164, updates contact ciphertexts and blind indexes, and returns updated profile.
4. **`POST /app/patients/{patient}/documents`** (New canonical document endpoint):
   - Uploads patient-level or visit-linked document to private disk (`MedicalDocumentStorageService`), inserts into `visit_attachments`, and logs audit event.

---

### 3.2 Persistent Patient Identity Header Architecture

The `PersistentPatientHeader` remains anchored at the top of the workspace across all 7 tabs, providing instant clinical context and core action buttons:

```
┌────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ [← Back to Directory]                                                        [Branch: Greenhills Main] │
│                                                                                                        │
│  (JD)  DELA CRUZ, Juan Santos                      [ACTIVE]  [CHART: DENTRA-MNL-0042] [ID: #42]        │
│        Male • 34 yrs (DOB: 1992-05-14) • 📞 +63 917 123 4567 • ✉️ juan@example.com                    │
│                                                                                                        │
│  ⚠️ MEDICAL ALERTS: Penicillin Allergy, Hypertension Stage 1 (Updated by Dr. Santos)  [Edit Alerts]   │
│  👨‍⚕️ ASSIGNED DOCTOR: Dr. Maria Santos, DMD (Orthodontics • Lic #0045892)           [Doctor Actions ▾]│
│                                                                                                        │
│  ACTIONS:  [ ✏️ Edit Info ]  [ 📅 Book Appointment ]  [ 🚶 Admit Walk-In ]  [ ⚡ Open DCC (In Chair) ] │
└────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

#### Header Action Rules & Guards

1. **"Edit Info"**: Opens the slide-over `EditPatientDrawer`.
2. **"Book Appointment"**: Opens `CreateAppointmentModal` with `defaultPatientId={patient.id}`, pre-filtered to the patient's assigned branch and doctor.
3. **"Doctor Actions" Dropdown**:
   - *Assign Doctor* (if unassigned): Opens `DoctorAssignmentModal`.
   - *Transfer Doctor* (if assigned): Opens `DoctorTransferModal` (checks active chair session and queues; requires transfer reason).
   - *Release Doctor* (if assigned): Opens `DoctorReleaseModal` (checks future appointments and chair sessions; requires release reason).
4. **"Open DCC" (Contextual CTA)**:
   - Evaluates `encounters` from profile payload: If any visit has `status === 'in_progress'` or `current_chair_session === true`, this button turns vibrant emerald with an animated pulse indicator: **"⚡ In Chair — Open DCC"**, linking directly to `/app/clinical/encounters/{visitId}`.
5. **"Admit Walk-In"**:
   - Opens quick queue intake modal or links to `/app/staff/dashboard?patient_id={id}` with preselected patient.
6. **"Medical & Allergy Alerts Badge"**:
   - Displayed prominently in amber/rose banner. Gated by `clinical_records.read_limited` / `clinical_records.read`. Doctors with `clinical_records.write` can click to edit chairside via `MedicalAlertsModal`.

---

### 3.3 The 7 Navigable, Non-Placeholder Sections

Each section is cleanly isolated into its own component under `resources/js/Pages/Patients/Components/Tabs/`:

```
┌───────────┬──────────────┬─────────┬──────────────────┬────────────────────┬───────────┬──────────┐
│ Overview  │ Appointments │ Package │ Treatment Ledger │ Billing & Invoices │ Documents │ Timeline │
└───────────┴──────────────┴─────────┴──────────────────┴────────────────────┴───────────┴──────────┘
```

#### 1. Overview Tab (`OverviewTab.tsx`)
- **Canonical Financial Metric Cards**:
  - `Net Procedures Billed`: ₱XX,XXX.XX (Total treatment ledger net fees)
  - `Total Collected`: ₱XX,XXX.XX (Total payments across ledger and invoices)
  - `Clinical Balance Due`: ₱XX,XXX.XX (Unpaid non-void visit/invoice balance)
  - `Active Package Balance`: ₱XX,XXX.XX (Remaining package installment balance)
  - `Total Patient Outstanding`: ₱XX,XXX.XX (Canonical deduplicated balance from `PatientFinancialSummaryService`)
  - *Strict Rule:* Zero math in React. All 5 metrics are passed directly from backend DTO.
- **Active Treatment Package Card**: Progress bar of package payments, total payable, amount paid, remaining balance, and quick link to Package Tab.
- **Next Upcoming Appointment Card**: Date, time, dentist, branch, status badge, and one-click "Reschedule" or "Cancel".
- **Recent Visits Timeline Card**: Last 3 clinical encounters with date, doctor, chief complaint, billed amount, and link to clinical workspace.

#### 2. Appointments Tab (`AppointmentsTab.tsx`)
- **Filters**: Segmented control for `Upcoming` (default), `Past / Completed`, `Cancelled / No-Show`, and `All`.
- **Row Actions**:
  - *Reschedule*: Opens `RescheduleAppointmentModal` with doctor availability check and conflict detection.
  - *Confirm*: Triggers `POST /app/appointments/{id}/confirm` (updates status and logs audit event).
  - *Cancel*: Opens `CancelAppointmentModal` prompting for mandatory cancellation reason.
  - *Check-In*: For appointments scheduled today, triggers `POST /app/appointments/{id}/check-in` (generates queue ticket atomically).
  - *Quick View*: Opens `AppointmentQuickView` slide-over with full booking metadata.
- **Create Appointment**: Top-right CTA opens `CreateAppointmentModal` pre-populated with patient details.

#### 3. Package Tab (`PackageTab.tsx`)
- **Reuses DCC's `PatientPackageTab.tsx`**:
  - Displays active contract terms: Package name, contract amount, discount %, total payable, amount paid, remaining balance.
  - Visual utilization / amortization bar.
  - Historical installments table: Date, receipt/invoice #, payment method, amount, recorded by, previous balance, new balance, status badge.
  - Contextual Actions:
    - *Record Installment Payment*: Modal with 15-second double-submission debounce, tender selector, notes, and receipt auto-generation.
    - *Enroll in Package*: For patients without an active package, opens enrollment modal. For patients with an active package, requires explicit replacement confirmation with documented reason.
    - *Void Installment*: For authorized admin/billing roles, allows voiding an installment with mandatory reason, automatically rolling back package balance and voiding linked invoice.
    - *Historical Packages*: Collapsible accordion displaying previously completed or cancelled package contracts.

#### 4. Treatment Ledger / Digital Index Card Tab (`LedgerTab.tsx`)
- **Directly embeds refactored `TreatmentLedger.tsx` with `context="patient_record"`**:
  - Displays lifetime treatment history across all clinical encounters.
  - Columns: Date (`ledger_date`), Tooth # (`tooth_number` in FDI format), Procedure / Finding (`finding`), Remarks (`remarks`), Doctor Sign (`doctor_name`), Fee (`fee`), Discount (`discount_amount`), Net (`net_fee`), Paid (`paid_amount`), Balance (`balance`), Status (`status`), TDY (`tdy`).
  - Automated status pill computation via shared `computeRowStatus()`: `PENDING`, `SCHEDULED`, `PARTIAL`, `COMPLETED`, `LOCKED`.
  - Filter by visit or date range.
  - Row edit history: Clicking any edited row opens `LedgerEditLogModal` showing diff history from `ledger_edit_logs`.
  - Payment entry: If user holds `billing.process_payment`, allows recording payment directly on unpaid procedure rows without modifying clinical fields.

#### 5. Billing & Invoices Tab (`BillingTab.tsx`)
- **Invoice Summary & Itemized Invoices Table**:
  - Table columns: Invoice #, Date Issued, Visit Date, Doctor, Subtotal, Discount, Total Amount, Amount Paid, Balance Due, Payment Status (`unpaid`, `partial`, `paid`, `void`), Actions.
  - Row Actions:
    - *View Invoice Details*: Slide-over drawer displaying line items (`invoice_items` with tooth numbers and procedure snapshots), payments applied (`payment_transactions`), and tax/discount breakdown.
    - *Record POS Payment*: Opens payment modal for invoices with `balance_due > 0` (multi-tender, reference number, idempotency key).
    - *Print / Download Receipt*: Opens printable official receipt layout.
    - *Email Receipt*: Triggers `POST /app/billing/invoices/{id}/email-receipt` with delivery tracking.
    - *Void Invoice*: For admins with `billing.void_invoice`, prompts for void reason and reverts ledger/package balances under database locks.

#### 6. Documents & Attachments Tab (`DocumentsTab.tsx`)
- **Unified Document Center**:
  - Category Filter Pills: `All`, `X-Rays` (`xray`), `Clinical Photos` (`before`, `after`, `clinical_photo`), `Consent & Legal` (`consent`), `Identification` (`id_document`), `Lab & Referrals` (`lab_result`, `referral`), `General Documents` (`document`, `other`).
  - Grid & List View Toggle.
  - Document Card / Table: Thumbnail/icon, document title/caption, category pill, file size, mime type, upload date, uploader name, linked visit date (or "Patient File" if standalone).
  - Document Actions:
    - *View / Preview*: Secure in-browser preview for PDFs and images.
    - *Download*: Authenticated download with sanitized `Content-Disposition`.
    - *Delete*: For authorized clinicians/admins, deletes file from private storage, marks record in database, and logs ISO 27001 audit event.
  - Upload Document Modal: Drag-and-drop zone supporting PDF, JPEG, PNG, WEBP (up to 10MB), category selector, caption, description, and optional visit association.

#### 7. Timeline & Activity Tab (`TimelineTab.tsx`)
- **True Chronological Audit Stream**:
  - Consumes `AuditTrailController::patientActivity` (100% persisted database events, zero client fabrication).
  - Events aggregated from:
    1. Patient Registration & Status Changes (`security_audit_events`)
    2. Demographic Edits (`patient.updated` with field diffs)
    3. Doctor Assignments, Transfers & Releases (`patient_doctor_assignments`, `patient_release_logs`)
    4. Appointments: Created, Confirmed, Rescheduled, Cancelled, Checked-In (`appointment_status_histories`)
    5. Clinical Encounters: Started, Completed (`patient_visits`)
    6. Treatment Ledger: Procedures added, fees amended, payments allocated (`ledger_edit_logs`)
    7. Clinical Notes: SOAP notes finalized, signed addenda created (`clinical_note_amendments`)
    8. Invoices & Payments: Invoices issued, POS payments recorded, invoices voided (`invoices`, `payment_transactions`)
    9. Treatment Packages: Enrolled, installments recorded, installments voided (`package_payments`)
    10. Documents: Files uploaded, files deleted (`visit_attachments`)
  - Filter by event type: `All`, `Clinical`, `Appointments`, `Financial & Billing`, `Administrative`.
  - Clinical PHI Redaction: Non-clinical staff see operational headers while clinical findings and SOAP details are masked (`[Clinical details restricted]`).

---

### 3.4 Dedicated Slide-Over: Editable Patient Information Drawer (`EditPatientDrawer.tsx`)

Replacing the clunky nested modal with an ergonomic slide-over drawer:

```
┌─────────────────────────────────────────────────────────────┐
│  Edit Patient Information                               [X] │
├─────────────────────────────────────────────────────────────┤
│  DEMOGRAPHICS                                               │
│  First Name *          Middle Name          Last Name *     │
│  [ Juan             ]  [ Santos     ]       [ Dela Cruz   ] │
│                                                             │
│  Suffix                Date of Birth *      Gender *        │
│  [ Jr.      ]          [ 1992-05-14 ]       [ Male      ▾ ] │
│                        (Age: 34 yrs)                        │
│                                                             │
│  CONTACT DETAILS                                            │
│  Mobile Phone * (E.164 auto-format)                         │
│  [ +63 917 123 4567                                       ] │
│  Email Address                                              │
│  [ juan.delacruz@example.com                              ] │
│  Residential Address                                        │
│  [ 123 Dental St., Brgy. San Juan, Manila                 ] │
│                                                             │
│  EMERGENCY CONTACT                                          │
│  Contact Person Name         Emergency Phone                │
│  [ Maria Dela Cruz        ]  [ +63 918 987 6543           ] │
│                                                             │
│  ADMINISTRATIVE                                             │
│  Intake Source               Status                         │
│  [ Walk-In              ▾ ]  [ Active                   ▾ ] │
│                                                             │
├─────────────────────────────────────────────────────────────┤
│  [ Cancel ]                                 [ Save Changes ]│
└─────────────────────────────────────────────────────────────┘
```

#### Drawer Invariants & Concurrency Enforcement

1. **Unsaved Changes Guard**:
   - Compares current draft against initial patient state. If user clicks outside, hits `Escape`, or clicks `Cancel`, prompts with browser confirmation modal: *"You have unsaved changes. Discard changes?"*
2. **Optimistic Concurrency Protection**:
   - Form submission includes `expected_updated_at: patient.updated_at`.
   - Backend `UpdatePatientAction` compares timestamp under row lock (`lockForUpdate`). If another user modified the patient concurrently, rejects with `409 CONCURRENCY_CONFLICT` and prompts the user to refresh and review new data.
3. **Backend Bug Remediation in `UpdatePatientAction.php`**:
   - *Current bug in lines 65–181:* The action executes `$lockedPatient = Patient::where('id', ...)->lockForUpdate()->first()`, verifies `updated_at`, but then updates and saves `$patient` (the stale argument instance) rather than `$lockedPatient`!
   - *Remediation:* Mutate and save `$lockedPatient` directly, ensuring row-level lock consistency.
4. **Phone Normalization & HMAC Blind Index Sync**:
   - Phone is normalized to E.164 (`PhoneNormalizationService`).
   - If phone or email changed, re-computes AES-256-GCM ciphertexts and HMAC-SHA256 blind indexes (`phone_lookup_hmac`, `email_lookup_hmac`).
5. **Subscription Mode Check**:
   - If clinic subscription is expired or suspended (`isReadOnly = true`), editing is disabled server-side with `403 READ_ONLY_MODE`.

---

## 4. Shared DCC Component Refactoring Plan (`TreatmentLedger.tsx`)

To fulfill the mandate of **zero code duplication** and **single source of truth** between DCC chairside and the Patient Records Workspace, `resources/js/Components/Clinical/TreatmentLedger.tsx` will be refactored with an explicit `context` discriminant.

### 4.1 Refactored Component Interface Contract

```typescript
export interface TreatmentLedgerProps {
    /**
     * Operational context:
     * - 'dcc': Chairside encounter mode. Tied to a specific open/active visitId.
     *          Enables chairside procedure adding, live autosave, odontogram linking.
     * - 'patient_record': Longitudinal patient record mode. Displays lifetime index card.
     *                     Enables multi-visit filtering, historical auditing, and staff payment allocation.
     */
    context?: 'dcc' | 'patient_record';

    /**
     * Primary identifiers
     */
    patientId: number;
    visitId?: number | null; // Required when context === 'dcc'; optional when context === 'patient_record'
    patientName: string;
    patientReference?: string;

    /**
     * Authorization & locking state
     */
    isLocked: boolean;
    isReadOnly?: boolean;

    /**
     * Initial data payloads from server
     */
    initialRows: TreatmentLedgerRow[];
    initialVisitTotals?: LedgerTotals;
    initialPatientHistory?: TreatmentLedgerRow[];
    initialBalanceSummary?: PatientBalanceSummary;
    initialEditLogs?: LedgerEditLogItem[];
    currentDoctor?: { id: number; name: string };

    /**
     * Change callbacks (used primarily in DCC)
     */
    onBalanceUpdated?: (summary: PatientBalanceSummary) => void;
    onLedgerUpdated?: (rows: TreatmentLedgerRow[], totals: LedgerTotals) => void;
    onEditLogsUpdated?: (logs: LedgerEditLogItem[]) => void;
    onDirtyChange?: (dirty: boolean) => void;

    /**
     * Presentation layout
     */
    viewMode?: 'split' | 'odontogram' | 'index_card';
    activePackage?: {
        name?: string;
        package_name?: string;
        discount_percentage?: number | string;
        discount?: number | string;
        [key: string]: any;
    } | null;
}
```

### 4.2 Behavioral Differentiation Matrix

| Aspect | `context === 'dcc'` (Chairside Encounter) | `context === 'patient_record'` (Patient Records Workspace) |
|---|---|---|
| **Primary Scope** | Current active encounter (`visitId`). | Complete lifetime patient index card (`patientId`). |
| **Default View Mode** | Split mode (Ledger + Odontogram / SOAP) or tabbed. | Full-width Digital Index Card (`viewMode: 'index_card'`). |
| **Row Grouping / Display** | Current encounter rows prioritized; "Patient History" in separate drawer/tab. | Chronological index card grouped by visit date, with visit reference pills linking to DCC if needed. |
| **Save / Mutation Target** | `POST /app/clinical/encounters/${visitId}/ledger`. | If modifying an open visit row: `POST /app/clinical/encounters/${visitId}/ledger`. If allocating payment as cashier: hits canonical payment allocation endpoint. |
| **Procedure Addition** | Quick procedure chips, template autocomplete, FDI tooth selection. | Available when an open visit exists, or adds planned procedure to scheduled encounter. |
| **Status Pills** | Computed via `computeRowStatus()` (`PENDING`, `SCHEDULED`, `PARTIAL`, `COMPLETED`, `LOCKED`). | Identical calculation via `computeRowStatus()` — 100% visual and logical parity. |
| **Audit Logs** | Row-level edit modal displaying diffs from `ledger_edit_logs`. | Identical edit log modal with full change provenance. |
| **DCC Zero Regression Guarantee** | In `resources/js/Pages/Clinical/Workspace.tsx`, `<TreatmentLedger context="dcc" ... />` is passed explicitly (or defaults to `'dcc'`). **Zero lines of existing DCC chairside logic are altered or removed.** | Passes `context="patient_record"` inside `LedgerTab.tsx`. |

---

## 5. File-by-File Implementation Plan

The implementation is split cleanly into three non-overlapping work packages, followed by a dedicated verification phase.

### Package A: Backend & Canonical Data Layer

#### 1. `database/migrations/2026_01_01_000066_alter_visit_attachments_for_patient_documents.php`
- **Purpose:** Minimal additive alteration migration on `visit_attachments`.
- **Changes:**
  - Make `visit_id` nullable (`$table->unsignedBigInteger('visit_id')->nullable()->change()`).
  - Widen `attachment_type` from 5-value `ENUM` to `VARCHAR(40)` (default `'other'`).
  - Add index on `(tenant_id, patient_id, attachment_type, is_archived)` for high-speed document filtering.
- **Invariant:** 0 new tables. 100% backward compatible with existing DCC clinical photo queries (`where('visit_id', $visit->id)`).

#### 2. `app/Domains/Billing/Services/PatientFinancialSummaryService.php` (New Service)
- **Purpose:** Single source of truth for all patient financial computations.
- **Methods:**
  - `forPatient(int $tenantId, int $patientId): array`:
    - Computes row-level treatment ledger totals: Gross, Discount, Net, Paid, Balance.
    - Computes non-void invoice totals: Subtotal, Discount, Total, Paid, Balance Due.
    - Computes active package totals: Sum of `remaining_balance` across all `status = 'ACTIVE'` packages.
    - Computes deduplicated patient outstanding: $\text{Standalone Invoices} + \sum_{v \in \text{Visits}} \max\big(L(v), I(v)\big) + \text{Package Balance}$.
  - `forPatients(int $tenantId, array $patientIds): array`: Batch variant for Directory and Follow-Up Center.

#### 3. `app/Domains/Patient/Actions/UpdatePatientAction.php`
- **Purpose:** Fix concurrency locking defect and ensure robust demographic mutation.
- **Remediation:**
  - Ensure mutations apply directly to the locked model instance `$lockedPatient`, not the stale `$patient` parameter.
  - Enforce phone E.164 normalization via `PhoneNormalizationService`.
  - Sync HMAC blind indexes (`phone_lookup_hmac`, `email_lookup_hmac`).
  - Log PHI-scrubbed audit event `patient.updated` via `SecurityAuditService`.

#### 4. `app/Domains/Patient/Services/PatientProfileService.php`
- **Purpose:** Expand profile payload to satisfy all 7 workspace tabs without N+1 queries.
- **Enhancements:**
  - Delegate all balance math to `PatientFinancialSummaryService`.
  - Include full appointment metadata (`scheduled_start_at`, `scheduled_end_at`, `purpose`, `dentist_user_id`, `branch_id`, `revision`, `cancellation_reason`).
  - Eager-load invoice items (`invoice_items` with tooth snapshots) and invoice payments (`payment_transactions.recordedBy`).
  - Eager-load package payments (`payments.recordedBy`, `payments.invoice_id`, `payments.payment_transaction_id`).
  - Include active chair/encounter flag (`has_open_visit`, `active_visit_id`) for persistent header "Open DCC" button.
  - Return full treatment ledger rows with `status`, `remarks`, `tdy`, `doctor_id`, `signed_by_name`, `sort_order`, and edit logs.

#### 5. `app/Http/Controllers/Web/PatientDirectoryController.php`
- **Purpose:** Route `/app/patients/{patient}` to Inertia workspace and handle query redirects.
- **Enhancements:**
  - `show()`: Replace lines 159–161 redirect. Render `Inertia::render('Patients/Workspace', ['patient' => $profile, 'activeTab' => $request->query('tab', 'overview')])` for Inertia requests; return JSON for API requests.
  - `index()`: If `$request->has('patient_id')`, return redirect to `/app/patients/{patient_id}` preserving tab parameter.

#### 6. `app/Http/Controllers/Web/PatientDocumentController.php` (New Controller & Routes)
- **Purpose:** Handle patient-level and visit-level document lifecycle.
- **Endpoints:**
  - `POST /app/patients/{patient}/documents`: Upload document (PDF/Image up to 10MB) via `MedicalDocumentStorageService`.
  - `GET /app/patients/{patient}/documents/{document}`: Stream document securely with `X-Content-Type-Options: nosniff`.
  - `DELETE /app/patients/{patient}/documents/{document}`: Soft-delete/archive document with audit log.
- **Routes in `routes/web.php`:** Add under tenant-authenticated group.

#### 7. `app/Domains/Billing/Actions/RecordPackagePaymentAction.php`
- **Purpose:** Add fraud and duplicate-submission guards to package payments.
- **Enhancements:**
  - Add 15-second rapid double-click guard (`patient_package_id + recorded_by_user_id + amount_paid + created_at >= now()->subSeconds(15)`).
  - Forward optional `idempotency_key` to linked `PaymentTransaction`.

---

### Package B: Shared DCC & Ledger Refactoring

#### 1. `resources/js/Components/Clinical/TreatmentLedger.tsx`
- **Refactoring Scope:**
  - Add `context?: 'dcc' | 'patient_record'` and `patientId: number` to `TreatmentLedgerProps`.
  - Make `visitId` optional when `context === 'patient_record'`.
  - Implement full-width Digital Index Card view mode with visit groupings and search filter.
  - Ensure `computeRowStatus()` is exported and shared.
  - Verify zero regression when rendered in DCC chairside.

#### 2. `resources/js/Pages/Clinical/Workspace.tsx`
- **Verification:**
  - Confirm `<TreatmentLedger context="dcc" ... />` functions identically with zero behavioral drift, preserving all chairside autosave and keyboard navigation.

#### 3. `resources/js/Components/Clinical/PatientPackageTab.tsx`
- **Enhancement:**
  - Ensure component is cleanly decoupled from visit context so it can be consumed directly by both DCC (`Workspace.tsx`) and the Patient Records Workspace (`PackageTab.tsx`).

---

### Package C: Frontend Patient Records Workspace

#### 1. `resources/js/Pages/Patients/Workspace.tsx` (New Page Component)
- **Purpose:** Full-page Inertia workspace for `/app/patients/{patient}`.
- **Structure:**
  - Breadcrumb navigation: `Patients > Dela Cruz, Juan (DENTRA-MNL-0042)`.
  - Renders `PersistentPatientHeader`.
  - 7 Tab navigation bar with URL query-param sync (`?tab=overview|appointments|package|ledger|billing|documents|timeline`).
  - Active tab component container.
  - Slide-over `EditPatientDrawer`.
  - Common Modals: `CreateAppointmentModal`, `AppointmentQuickView`, `DoctorAssignmentModal`, `DoctorTransferModal`, `DoctorReleaseModal`, `MedicalAlertsModal`.

#### 2. `resources/js/Pages/Patients/Components/PersistentPatientHeader.tsx` (New Component)
- **Purpose:** Canonical patient header displaying demographics, encrypted alerts, assigned doctor, and top-level action buttons.

#### 3. `resources/js/Pages/Patients/Components/EditPatientDrawer.tsx` (New Component)
- **Purpose:** Slide-over drawer for patient demographic edits with dirty checking, validation, and optimistic concurrency handling.

#### 4. Tab Components under `resources/js/Pages/Patients/Components/Tabs/`:
- `OverviewTab.tsx`: Canonical metrics, doctor summary, package progress, upcoming appointment, recent visits.
- `AppointmentsTab.tsx`: Full appointment table with reschedule, confirm, cancel, and check-in actions.
- `PackageTab.tsx`: Wrapper around shared `PatientPackageTab`.
- `LedgerTab.tsx`: Wrapper around shared `TreatmentLedger` with `context="patient_record"`.
- `BillingTab.tsx`: Itemized invoice table, POS payment recording modal, receipt preview/print/email.
- `DocumentsTab.tsx`: Category filter pills, upload modal, PDF/image preview, authenticated download.
- `TimelineTab.tsx`: Chronological audit stream with category filters and clinical PHI masking.

#### 5. `resources/js/Pages/Patients/RegistryShell.tsx` (Monolith Refactoring)
- **Purpose:** Trim `RegistryShell.tsx` from 3,462 lines down to ~800 lines.
- **Changes:**
  - Remove embedded profile modal, edit modal, and nested doctor modals.
  - Clicking a patient row or "Open Record" triggers `router.visit('/app/patients/' + patient.id)`.
  - Retain high-speed Directory table, search, branch filtering, CSV export, and New Patient Registration modal.

---

## 6. Comprehensive Verification & QA Matrix

```mermaid
flowchart LR
    subgraph DCC["Doctor Command Center"]
        DCC_Action["Add Procedure / Sign"]
        DCC_Alert["Edit Chairside Alert"]
    end
    
    subgraph DB["Canonical Database (visit_treatment_ledgers, patients)"]
        Shared_DB[("Single Source of Truth")]
    end
    
    subgraph PR["Patient Records Workspace"]
        PR_View["Ledger Tab & Overview"]
        PR_Alert["Persistent Header Alert"]
        PR_Pay["Cashier POS Payment"]
    end
    
    DCC_Action --> Shared_DB
    Shared_DB --> PR_View
    PR_Pay --> Shared_DB
    Shared_DB --> DCC_Action
    DCC_Alert --> Shared_DB
    Shared_DB --> PR_Alert
```

### 6.1 Bidirectional DCC ↔ Patient Records Sync Tests

| Test Case | Step 1 (Action Surface) | Step 2 (Verification Surface) | Expected Canonical Behavior |
|---|---|---|---|
| **SYNC-01: Chairside Procedure Addition** | Clinician adds and signs a procedure in DCC (`/app/clinical/encounters/{id}`). | User opens `/app/patients/{patient}?tab=ledger`. | New procedure row appears immediately in Patient Records Ledger tab with identical tooth number, fee, discount, doctor sign, and status. Overview tab net billed and balance due reflect new row to the exact centavo. |
| **SYNC-02: Reception POS Payment** | Cashier records a partial payment on an invoice in Patient Records Billing tab (`/app/patients/{patient}?tab=billing`). | Clinician views Treatment Ledger in DCC (`/app/clinical/encounters/{id}`). | Treatment ledger in DCC immediately reflects updated `paid_amount` and reduced `balance_due`. Edit log shows payment allocation. |
| **SYNC-03: Medical Alert Update** | Clinician updates allergy alert chairside in DCC. | Reception opens `/app/patients/{patient}`. | Persistent Patient Header immediately displays updated allergy badge. Timestamp and updater name match. |
| **SYNC-04: Doctor Transfer & Queue Re-Sync** | Reception transfers assigned doctor in Patient Records Header. | Clinician checks DCC queue and calendar. | Active appointments and queue tickets atomically re-sync to the new doctor. Release log records provenance. |
| **SYNC-05: Package Installment & Balance Rollback** | Cashier records installment payment in Patient Records Package tab. Admin subsequently voids the payment. | User inspects Package tab and Billing tab. | Package payment atomically generates an invoice and payment transaction. On void, `package_payments` is marked voided, package balance is restored, linked invoice is voided, and ledger balances rollback cleanly. |

### 6.2 Security, Capability & Concurrency Tests

| Test Case | Scenario | Expected Outcome |
|---|---|---|
| **SEC-01: Cross-Tenant Isolation** | Actor from Tenant A attempts `GET /app/patients/{patient_B}`. | Strict `404 Not Found` (never leaks existence of foreign tenant records). |
| **SEC-02: Cross-Branch Boundary** | Staff member assigned to Branch 1 attempts clinical mutation on Branch 2 encounter. | `403 Cross-branch clinical encounter access is forbidden.` |
| **SEC-03: Read-Only Subscription Guard** | Tenant subscription is expired/suspended (`isReadOnly = true`). User attempts demographic edit, doctor assign, ledger save, or payment. | Fast fail-closed `403 READ_ONLY_MODE`. Read-only profile, directory, ledger, and billing viewing remain fully functional. |
| **SEC-04: Clinical SPI Gate** | Receptionist without `clinical_records.read` views Patient Records. | Contact PII is decrypted (if `patients.view`), but clinical alerts, SOAP notes, and clinical document previews return `null` / masked. |
| **SEC-05: Optimistic Concurrency on Edit** | Two users open `EditPatientDrawer` simultaneously. User 1 saves. User 2 attempts save. | User 2 receives `409 CONCURRENCY_CONFLICT` with message: *"Patient was modified by another user. Please reload."* Stale overwrite blocked. |
| **SEC-06: 15-Second Payment Debounce** | Cashier double-clicks "Submit Payment" on package installment. | Action detects identical submission within 15 seconds; second request is rejected or deduplicated via idempotency key. |

### 6.3 7-Viewport Responsive Visual QA Matrix

| Viewport | Device Target | Required UI Behavior & Layout Adaptations |
|---|---|---|
| **360px** | Galaxy S8 / Ultra-Compact Mobile | Header stacks vertically: Avatar, name, chart #, status badge. Badges wrap cleanly. 7 workspace tabs scroll horizontally with active indicator. Tables convert to responsive cards (`MobilePatientCard` / stacked key-value pairs). |
| **375px** | iPhone SE / 12 Mini / 13 Mini | Persistent header action buttons collapse into a clean icon toolbar + "More" dropdown. Slide-over drawer takes 100% screen width. |
| **390px** | iPhone 12 / 13 / 14 / 15 Pro | Header displays contact chips (phone, email) with tap-to-call / tap-to-email. Overview financial cards display in a 2x2 grid. |
| **412px** | Google Pixel / Galaxy S21+ | Comfortable touch targets (minimum 44x44px). Documents tab displays 2-column thumbnail grid. |
| **768px** | iPad Portrait / Android Tablets | Header displays full horizontal layout. Workspace tabs display with icons + labels. Overview financial cards display in a 3-column grid. Slide-over drawer takes 480px width with backdrop blur. |
| **1024px** | iPad Pro Landscape / Small Laptop | Treatment Ledger renders in full tabular view with horizontal scroll if columns exceed container. Split-screen inspector available. |
| **1280px+** | Desktop / High-DPI Displays | Spacious desktop layout. Persistent header displays complete demographic, alert, and doctor cards side-by-side. Ledger, billing, and document tables render without clipping. |

---

## 7. Architectural Decisions & Risk Governance Summary

1. **Dedicated Full-Page Route (`/app/patients/{patient}`):** Approved. Resolves browser history, reload stability, deep-linking, and user focus. Eliminates the modal-in-modal anti-pattern.
2. **Reuse Shared DCC `TreatmentLedger`:** Approved. Enforces single source of truth across chairside and administration, completely preventing ledger divergence.
3. **Canonical Financial Service (`PatientFinancialSummaryService`):** Approved. Unifies subtle arithmetic discrepancies between `PatientProfileService`, `ClinicalLedgerController`, and `FollowUpCenterController`. Zero frontend math.
4. **Single Migration on `visit_attachments`:** Approved. Provides complete patient document support (PDFs, standalone uploads) without creating a duplicate `patient_documents` table.
5. **Phase-Gated Implementation:** Code modifications will commence only upon coordinator authorization, executing in strict sequence: Backend Data Layer → Shared DCC Refactoring → Frontend Workspace Construction → End-to-End Verification.
