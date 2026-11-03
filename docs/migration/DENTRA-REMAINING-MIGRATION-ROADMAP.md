# DENTRA V2 REMAINING MIGRATION ROADMAP
## Dependency-Ordered Engineering Roadmap: Manual-Grounded Parity to Staging

**Document ID:** `docs/migration/DENTRA-REMAINING-MIGRATION-ROADMAP.md`  
**Primary User-Workflow Reference:** *Dominguez Dental Aesthetics DESKTOP Manual* (119 PDF Pages)  
**Target Repository:** `/home/zendrick/projects/Clinic`  
**Active Feature Branch:** `feature/s1-09-1-clinical-workspace-encounters`  
**Parent Baseline Commit:** `25f51aa`  
**Audit Date:** 2026-11-02  
**Status:** Living Engineering Blueprint (Audited, Re-Sequenced & Multi-Tenant Scoped)  

---

## 1. Master Sequence & Architectural Dependencies

Clinical encounters cannot be treated as isolated silos. In Legacy V1, visit completion (`E5`) is atomically coupled to the treatment ledger (`F2`), point-of-sale payment recording (`G2`), follow-up scheduling decisions, and official receipt issuance.

Per **Gate C**, clinical completion must precede financial settlement safely: **a completed clinical visit does NOT automatically equal a paid receipt**. Patients with an outstanding balance leave with a balance due. Therefore, the minimal immutable treatment ledger and payment primitives (S1-09.3) must be established before full visit finalization (S1-09.4).

```mermaid
flowchart TD
    subgraph FOUNDATION_REFINED ["Foundation Refinements (S1-07.4 & S1-08.3/08.4)"]
        M_EML["S1-07.4: Patient Email Confirmation Loop & Reschedule (pp. 35, 39-49)"]
        M_PUB["S1-08.3: Print Ticket & Public Waiting Screen (pp. 53-56)"]
        M_ROLE["S1-08.4: Doctor Booking Lock & Walk-In Primary Toggle (pp. 28, 52)"]
    end

    subgraph PHASE3 ["Phase 3: Clinical Encounters & Workspace (Module E & F)"]
        S09_1["S1-09.1: 5-Tab Workspace Shell & SOAP Concurrency (DELIVERED)"]
        S09_2["S1-09.2: Legacy SOAP Quick Tags (+ Complaint, etc.) & Attachments (pp. 80-88)"]
        S09_3["S1-09.3: Minimal Treatment Ledger & Digital Index Card (pp. 70-77)"]
        S09_4["S1-09.4: Visit Completion & Explicit Follow-Up Decision (pp. 89-95)"]
        
        S09_1 --> S09_2
        S09_2 --> S09_3
        S09_3 --> S09_4
    end

    subgraph PHASE4_5 ["Phase 4 & 5: Odontogram, Billing & Packages (Modules F & G)"]
        S10_1["S1-10.1: FDI 32-Tooth Interactive Odontogram Chart"]
        S11_1["S1-11.1: Formal Invoicing, BIR Official Receipts & POS Settlement"]
        S11_2["S1-11.2: Packages, Contract Amortization & Edit-Lock (pp. 105-119)"]
        
        S09_4 --> S10_1
        S09_4 --> S11_1
        S11_1 --> S11_2
    end

    subgraph PHASE6_8 ["Phase 6 to 8: Activity Feed, Admin & Communications"]
        S12_1["S1-12.1: Clinic Fee Catalog & Schedule Customization"]
        S12_2["S1-12.2: Master Clinic Activity & Transfer Feed (pp. 98-99)"]
        S13_1["S1-13.1: Meta Facebook Messenger Platform Gateway (Replaces SMS)"]
        S14_1["S1-14.1: Vector PDF & Thermal Print Engine"]
    end

    FOUNDATION_REFINED --> PHASE3
    PHASE4_5 --> PHASE6_8

    style FOUNDATION_REFINED fill:#fef3c7,stroke:#d97706,stroke-width:2px
    style PHASE3 fill:#dbeafe,stroke:#2563eb,stroke-width:2px
    style PHASE4_5 fill:#ede9fe,stroke:#7c3aed,stroke-width:2px
    style PHASE6_8 fill:#f1f5f9,stroke:#64748b,stroke-width:2px
```

---

## 2. Immediate Milestone S1-07.4: Patient Email Confirmation Loop

### Scope & User Journey (Manual pp. 35, 39–49)
1. **Email Dispatch:** When fixed or open-time appointment is booked, queue transactional confirmation email with clinic branding, attending doctor, date/time, and cryptographically signed token.
2. **Public Landing Page:** Patient clicks signed URL -> loads `/confirm-appointment?token=...` -> displays appointment summary and "Confirm Appointment" button.
3. **Replay & Expiry Protection:** Token expires after 48 hours or upon appointment start. Re-clicking an already confirmed token safely shows confirmation status without corrupting database state.
4. **Confirmations Roster Update:** Status transitions to `confirmed`, updating receptionist calendar and DCC roster via SSE.
5. **Multi-Tenant Scoping:** Token signing uses tenant-specific cryptographic salt; confirmation action verifies tenant context before executing status change.

---

## 3. Immediate Milestone S1-08.3: Print Ticket & Public Waiting Screen

### Scope & User Journey (Manual pp. 53–56)
1. **Immediate Success Modal on Walk-In:** Submitting "+ Add Walk-In" immediately renders modal displaying Queue Code (e.g. `WI-20261102-001`), "Print Ticket" button, and "Open Public Screen" shortcut.
2. **Thermal Ticket Print Slip:** Formatted thermal receipt layout (`@media print`, 80mm width) containing clinic name, logo, ticket code, arrival time, and estimated wait status.
3. **Public TV Waiting Display:** High-contrast full-screen view (`/app/queue/public-display`) showing columns for attending dentists, active tickets being served ("Now Serving"), and pending ticket numbers.
4. **Privacy Invariant:** In accordance with Philippine DPA and HIPAA modernization, the public display transmits **zero PHI** (no patient names or partial initials; only ticket numbers and chair identifiers).

---

## 4. Immediate Milestone S1-08.4: Role-Based Booking & Walk-In Primary Toggle

### Scope & User Journey (Manual pp. 28, 52, 62–65)
1. **Doctor Booking Selector Lock (p. 28):** When a dentist creates an appointment from their own calendar/DCC view, the attending doctor selector is locked to the logged-in doctor. Only receptionists and administrators can select any verified dentist on duty. Backend enforces fail-closed authorization.
2. **Walk-In Primary Doctor Toggle (p. 52):** Walk-in modal features "Assign to Primary Doctor" toggle defaulting to ON. If turned OFF, ticket becomes eligible for any available dentist in the branch.
3. **Doctor Scheduled Patient Check-In (pp. 62–65):** Doctor can directly check in a confirmed scheduled patient from the DCC Appointments list without requiring reception staff intervention.

---

## 5. Phase 3: Clinical Encounters & Doctor Workspace (Module E)

### Milestone S1-09.1: 5-Tab Workspace Shell & SOAP Concurrency (DELIVERED)
- **Delivered in Commit:** Active branch `feature/s1-09-1-clinical-workspace-encounters`.
- **Database Schema:** `clinical_notes` (SOAP quadrants, versioning, locking) and `clinical_note_amendments` (immutable signed audit log).
- **Backend Architecture:** `InitializeClinicalEncounterAction`, `ClinicalWorkspaceController` (`show`, `saveNotes`, `addAmendment`).
- **Frontend Pages:** `Workspace.tsx` (5 canonical tabs: `Clinical Workspace`, `Overview`, `Timeline & Activity`, `Packages`, `Invoices`), `WorkspaceHeader.tsx`, `SoapNotesEditor.tsx`.

### Milestone S1-09.2: Legacy SOAP Quick Tags & Attachments Preview (Manual pp. 80–88)
1. **Exact Legacy Quick Tags (Manual p. 87):** Implement the four exact Legacy V1 quick-tag action buttons:
   - `+ Complaint` (inserts `Complaint: ` section heading)
   - `+ Findings` (inserts `Findings: ` section heading)
   - `+ Assessment` (inserts `Assessment: ` section heading)
   - `+ Plan` (inserts `Plan: ` section heading)
   *Note: Diagnostic hashtags (#RoutineCheckup, etc.) are NOT substitutes for these four legacy quick tags.*
2. **Clinical File Attachments (pp. 80–85):** Upload X-rays, photos, and lab PDF files with Attachment Type, Caption, private presigned storage, and lightbox modal preview.
3. **Multi-Tenant Storage:** File attachments stored under `storage/tenants/{tenant_id}/encounters/{encounter_id}/` with encrypted metadata.

### Milestone S1-09.3: Minimal Treatment Ledger & Digital Index Card (Manual pp. 70–77)
1. **High-Density Ledger Table:** Add Row -> Tooth Number selector -> Procedure description -> Attending Doctor -> Base Fee -> Package Discount -> Paid Amount -> Balance -> Save.
2. **Doctor In-Workspace Payment Recording:** Doctor can record partial or full payment directly during the consultation, immediately recalculating the running patient balance.
3. **Immutable Row History:** Saved ledger rows generate immutable audit entries; adjustments require formal ledger amendments.

### Milestone S1-09.4: Visit Completion & Explicit Follow-Up Decision (Manual pp. 89–95)
1. **Complete Visit Modal:** Summarizes procedure rows, total fees, and payments.
2. **Explicit Follow-Up Decision:** Doctor explicitly chooses between "Schedule Follow-Up Date" (creating a linked appointment) or "No Follow-Up Needed".
3. **Clinical Closure vs. Financial Settlement:** Visit transitions to `completed` in `patient_visits` and releases the chair session. If payment was made in full, an official receipt is issued; if an outstanding balance remains, the balance is added to the patient's billing account without generating a false "Paid in Full" receipt.

---

## 6. Phase 4 & 5: Odontogram, Billing & Packages (Modules F & G)

### Milestone S1-10.1: FDI 32-Tooth Interactive Odontogram [COMPLETED]
- Interactive SVG tooth chart (teeth 11–48) supporting surface selection (Mesial, Distal, Occlusal, Incisal, Buccal, Lingual).
- Conditions: Sound, Caries, Restored, Missing, Crown, Extraction Indicated.
- Condition history versioned per patient encounter.

### Milestone S1-10.3: Procedure Template Catalog Integration [COMPLETED]
- Keyword autocomplete (`:keyword` trigger) inside treatment ledger row cells.
- Searchable procedure catalog & macros browser modal.
- Standard fee and tooth number hint defaults with tenant isolation.

### Milestone S1-11.1: Invoicing & Point-of-Sale Settlement [COMPLETED]
- Formal invoice generation compiling treatment ledger rows with sequential invoice numbering per tenant (`INV-YYYYMMDD-XXXX`).
- Multi-tender payment recording: Cash, Credit Card, Debit Card, GCash, Bank Transfer (`PAY-YYYYMMDD-XXXX`).
- Official visit payment receipt modal with print & email receipt capabilities.

### Milestone S1-11.2: Packages, Contract Amortization & Edit-Lock (Manual pp. 105–119) [COMPLETED]
- Patient enrollment in aesthetic/orthodontic packages with amortization installments and single-active-package invariant.
- **Contractual Edit-Lock (Page 119): Once a package has active patient enrollments, its terms, included procedures, and pricing are strictly locked from editing.**
- Dedicated Clinic Packages management page (`/app/billing/packages`) and Patient Package tab in Clinical Workspace.

---

## 7. Phase 6 to 8: Activity Feed, Admin & Communications

### Milestone S1-12.2: Master Clinic Activity & Transfer Feed (Manual pp. 98–99)
- Centralized timeline feed recording patient transfers, primary dentist reassignments, intake events, and clinical status changes.

### Milestone S1-13.1: Meta Facebook Messenger Platform Gateway (Replaces SMS)
- **Permanent Owner Directive:** Planned SMS integration is replaced with Meta Facebook Messenger Platform API.
- Tenant Facebook Page connection, recipient user PSID linking, 24-hour messaging window compliance / Message Tags (`CONFIRMED_APPOINTMENT_UPDATE`), consent tracking, and webhook signature verification (`X-Hub-Signature-256`).

### Milestone S1-14.1: Vector PDF & Thermal Print Engine
- Printable CSS layouts for 80mm thermal queue slips, official payment receipts, and dental records.
