# DENTRA V2 — Phase 7.2 Workflow Discovery & UX Audit

> **Core Principle:** *One patient. One consistent clinical history. One financial truth. Two purpose-built workspaces.*
> - **DCC Workspace** is optimized for the dentist's daily chairside clinical operations.
> - **Patient Records** is optimized for the patient's longitudinal clinical, appointment, package, and financial record.
> - **Phase Gate:** This audit maps the current journeys, defects, permissions, and proposed Phase 7.2 workflows **for review before any Phase 7.2 UI/workflow refactoring**.

---

## 1. Current User Journeys (As-Built)

### 1.1 Current DCC User Journey (`/app/dcc` -> `/app/clinical/encounters/{visit}`)

```mermaid
flowchart TD
    A["DCC Dashboard (/app/dcc)"] -->|"Queue / Next Patient / Check In"| B["Open Active Encounter (/app/clinical/encounters/{visit})"]
    A -->|"Click View Record"| C["Redirects to Patient Records (/app/patients/{id})"]
    D["Direct link /app/clinical/patients/{patient}/workspace"] -->|"Has active visit"| B
    D -->|"No active visit, has past visit"| E["Opens Latest COMPLETED Visit (LOCKED!)"]
    D -->|"Zero prior visits"| F["Auto-creates open consultation visit"]
    B --> G["Tabs: Overview | Workspace | Clinical Notes & Files | Billing | Packages"]
    G --> H["TreatmentLedger (coupled to visitId) + NotesAndDocsPanel (SOAP + 5-file limit)"]
    H -->|"Toolbar: Save"| I["Saves ledger + SOAP notes"]
    H -->|"Toolbar: Finalize / Complete"| J["CompleteVisitModal (Summary + Follow-Up + Service Pay + Package Pay)"]
    J --> K["Locks ClinicalNote + Marks Visit Completed + Creates Invoice + VisitReceiptModal"]
```

### 1.2 Current Patient Records User Journey (`/app/patients` -> `/app/patients/{id}`)

```mermaid
flowchart TD
    P1["Patient Registry (/app/patients)"] --> P2["Patient Workspace (/app/patients/{id})"]
    P2 --> P3["Tabs: Overview | Appointments | Workspace | Packages | Invoices | Clinical Notes & Files"]
    P3 -->|"Workspace Tab (LedgerTab.tsx)"| P4{"patient.active_visit_id exists?"}
    P4 -->|"Yes"| P5["TreatmentLedger unlocked for active_visit_id"]
    P4 -->|"No"| P6["TreatmentLedger LOCKED (isLocked = !patient.active_visit_id) — Cannot add standalone dated procedure!"]
    P3 -->|"NotesAndDocsPanel in LedgerTab"| P7["Uses visitId = patient.latest_visit_id"]
    P7 -->|"latest_visit_id is completed"| P8["Notes/Photos route to /encounters/{visit}/notes or /attachments (conflicts with locked encounter)"]
    P3 -->|"Packages Tab"| P9["Enroll / Pay Package Installment -> VisitReceiptModal (Phase 7.1)"]
    P3 -->|"Invoices Tab"| P10["Single Invoice Payment / Combined Checkout -> VisitReceiptModal (Phase 7.1)"]
    P3 -->|"Clinical Notes & Files Tab"| P11["Unified chronological SOAP + Attachments + Audit Logs"]
```

---

## 2. Identified Defects, Friction & Inconsistencies

| ID | Area | Observed Defect / Friction (Code Evidence) | Operational Impact |
|---|---|---|---|
| **UX-01** | **Patient Records Standalone Activity Lock** | `LedgerTab.tsx:94-97` sets `visitId={patient.active_visit_id ?? 0}` and `isLocked={!patient.active_visit_id}`. | Clinicians cannot record a standalone dated treatment/finding in Patient Records without creating an appointment or checking the patient into the queue. |
| **UX-02** | **DCC Returning Patient Opens Locked Visit** | `ClinicalWorkspaceController::resolvePatientWorkspace` (`:101-108`) redirects to `$latestVisit` even when `$latestVisit->status === 'completed'`. | Opening a returning patient from DCC without an active queue ticket lands on a locked historical encounter instead of allowing a standalone activity. |
| **UX-03** | **Notes & Attachments Routing Mismatch** | `LedgerTab.tsx:119` passes `visitId={patient.latest_visit_id ?? null}` to `NotesAndDocsPanel`. `NotesAndDocsPanel.tsx:150,296` sends notes/clinical photos to `/app/clinical/encounters/{visit}/...` whenever `visitId` is truthy. | Saving a standalone note or clinical photo in Patient Records targets the last completed encounter (which may be locked) instead of a patient-level dated activity; if `latest_visit_id` is null, clinical photos fail (`visitId` missing). |
| **UX-04** | **Clinical Status Conflated with Payment Status** | `TreatmentLedger.tsx:47-97` (`computeRowStatus`) computes `COMPLETED` only when `isCompletedCandidate && isFullyPaid`, and shows `PENDING` for clinically completed but unpaid rows. | Dentists and staff cannot distinguish **clinically completed + unpaid** from **clinically pending + unpaid**, violating "Do not confuse clinical completion with financial settlement." |
| **UX-05** | **No DCC Patient Search for Standalone Activity** | `/app/dcc` (`DoctorCommandCenter`) only surfaces queue/appointment rows and `Pending Walk-ins`; `View Record` jumps to `/app/patients/{id}`. | A dentist cannot quickly search/select an authorized patient in DCC to log a standalone note, file, finding, or dated procedure without creating a queue ticket. |
| **UX-06** | **Forced Encounter Closure / Monolithic Finalize Modal** | `CompleteVisitModal.tsx` combines clinical summary, follow-up scheduling, service payment, and package installment in one modal that locks the encounter. | Clinicians wanting to save partial treatment progress, add a note/file, or collect a partial payment mid-visit are funneled toward `Finalize` or `Save` without clear separation of **Save Progress** vs **Complete Encounter**. |
| **UX-07** | **Assigned Doctor vs Treating Clinician Coupling** | `LedgerTab.tsx:105-109` and `Patients/Workspace.tsx:867-870` fall back to `patient.assigned_doctor` as `currentDoctor` instead of the authenticated acting clinician. | Assisting/covering doctors risk being misattributed or confused with the patient's primary `assigned_doctor`. |

---

## 3. Proposed Improved Workflows (Phase 7.2)

### 3.1 Proposed DCC — Chairside Clinical Workspace

```mermaid
flowchart TD
    D1["DCC Dashboard (/app/dcc)"] -->|"From Shared Queue / Appointment"| D2["Open Active Encounter"]
    D1 -->|"Search / Select Patient (Standalone Activity)"| D3["Open Standalone Clinical Activity (No Queue Ticket Created)"]
    D2 --> D4["Chairside Summary: Allergies, Alerts, Pending Findings, Balances"]
    D3 --> D4
    D4 --> D5["Independent Action Lanes (No Forced Coupling)"]
    D5 -->|"1. Clinical Findings & Ledger"| L1["Set Activity Date · Mark Pending / In Progress / Partial / Completed · Save Progress (Keep Open)"]
    D5 -->|"2. Notes Only / Files Only"| L2["Independent Dated Note & Independent File Upload (Optional Visit Link)"]
    D5 -->|"3. Payment Collection (If Authorized)"| L3["Service Payment / Package Payment / Combined Checkout -> Official Receipt"]
    L1 -->|"When Chair Work Done"| D6["Complete Encounter (Only closes active visit; leaves unfinished rows pending)"]
```

**Key DCC Improvements:**
1. **Standalone Patient Search Launcher** on `/app/dcc`: authorized clinicians can open any branch-permitted patient for a standalone dated activity without creating a queue ticket.
2. **Independent Activity Lanes:**
   - **Notes-only** (any date, no ledger required)
   - **Files-only** (any date, no notes or ledger required)
   - **Ledger-only** (with independent **Clinical Status**: `Pending`, `In Progress`, `Partially Completed`, `Completed`, `Cancelled` separate from **Payment Status**: `Unpaid`, `Partially Paid`, `Paid`)
   - **Combined** (any combination of the above)
3. **Save Progress vs Complete Encounter:** Saving clinical work never forces encounter completion, and completing one treatment never forces closing unfinished treatment plan items.

### 3.2 Proposed Patient Records — Longitudinal Patient Workspace

```mermaid
flowchart TD
    R1["Patient Records (/app/patients/{id})"] --> R2["Overview: Identity, Alerts, Balances (Service + Package), Next Follow-Up"]
    R2 -->|"Appointments"| R3["Schedule / Reschedule / Cancel / Check-In"]
    R2 -->|"Workspace (Longitudinal Ledger)"| R4["View All Findings & Pending Treatments + 'Add Standalone Activity' (No Appointment Required)"]
    R2 -->|"Clinical Notes & Files"| R5["Unified Chronological Timeline + Direct 'Add Note' / 'Upload File' (Patient-Scoped)"]
    R2 -->|"Packages"| R6["Enroll · Installment History · Pay Package -> VisitReceiptModal"]
    R2 -->|"Invoices"| R7["Service Invoices · Single Pay · Combined Checkout -> VisitReceiptModal · Reprint"]
```

**Key Patient Records Improvements:**
1. **Unlocked Standalone Activity in `LedgerTab`:** Authorized clinicians can add a dated standalone clinical activity (`POST /app/patients/{patient}/clinical-activities`) without an appointment or active queue ticket.
2. **Clean Patient-Scoped Notes & Files:** Notes-only and files-only actions in Patient Records use patient-scoped endpoints with explicit `activity_date` (defaulting to today, editable) rather than mutating a locked historical visit.
3. **Clear Two-Badge Statuses:** Every ledger row displays **Clinical Status** (`Pending` / `In Progress` / `Partially Completed` / `Completed` / `Cancelled`) and **Payment Status** (`Unpaid` / `Partially Paid` / `Paid`) independently.
4. **Separate vs Shared Attribution:** `patient.assigned_doctor` remains the patient's primary doctor; each standalone activity, visit, ledger row, and note records the actual `attending_doctor_id` / `actor_user_id` separately.

---

## 4. Role Permissions & Data Relationships

### 4.1 Role & Capability Matrix
| Capability | Dentist (Verified / Solo Admin) | Receptionist / Front Desk Staff | Clinic Admin / Org Owner |
|---|---|---|---|
| View Patient Profile & Appointments | Yes | Yes | Yes |
| View Treatment Ledger & Balances | Yes | Limited (`clinical_records.read_limited` / billing) | Yes (Solo mode: full; Team mode: per capability) |
| Add/Edit Clinical Findings, Notes, Files | Yes (`clinical_records.write`) | **No** (403 enforced) | Only if `clinical_records.write` / Solo practice |
| Complete Clinical Encounter | Yes (Attending/Authorized Dentist) | **No** | Only if verified dentist / Solo admin |
| Collect Service / Package / Combined Payment | If `billing.process_payment` | Yes (`billing.process_payment`) | Yes (`billing.process_payment`) |
| Void Invoice / Refund | Admin / Org Owner (`billing.void_invoice`) | **No** | Yes |

### 4.2 Shared Data Relationships (Single Source of Truth)
- `patients` -> `patient_visits` (optional `appointment_id`, optional `queue_ticket_id`, `visit_type` including `standalone` / `consultation` / `walk_in`, `treating_doctor_id`)
- `visit_treatment_ledgers` -> belongs to `patient_id` (and `visit_id`), stores `ledger_date`, `clinical_status`, `fee`, `discount_amount`, `paid_amount`, `doctor_id` (attending clinician)
- `clinical_notes` & `clinical_attachments` / `patient_documents` -> linked to `patient_id` and optionally `visit_id`, with `activity_date` and `author_id`
- `invoices` + `invoice_items` + `payment_transactions` + `package_payments` + `patient_packages` -> shared across DCC and Patient Records via `BillingInvoiceController`, `PatientPackageController`, and `PaymentReceiptPayloadBuilder`

---

## 5. Implementation Plan (Pending Review)

1. **Backend Standalone Activity & Status Separation:**
   - Add patient-scoped standalone clinical activity endpoint (`POST /app/patients/{patient}/clinical-activities`) supporting notes-only, files-only, ledger-only, or combined with explicit `activity_date`, without creating queue tickets or appointments.
   - Add `clinical_status` (`pending`, `in_progress`, `partial`, `completed`, `cancelled`) cleanly decoupled from `payment_status` (`unpaid`, `partial`, `paid`).
   - Update `ClinicalWorkspaceController::resolvePatientWorkspace` so returning patients without an active visit can open a standalone activity instead of landing on a locked completed visit.
2. **DCC & Patient Records UX Alignment:**
   - Add DCC patient search launcher for standalone activities.
   - Unlock `LedgerTab` in Patient Records for authorized clinicians to add dated standalone activities, notes, and files.
   - Render independent Clinical Status + Payment Status badges in `TreatmentLedger.tsx`.
3. **Phase 7.2 Acceptance Suite (Section G):**
   - Automated PHPUnit + Vitest + live `browser-use` verification across all 18 Section G scenarios in both DCC and Patient Records.
