# DENTRA V2 — CLINICAL ENCOUNTER WORKSPACE AUDIT & ARCHITECTURE SPECIFICATION
**Target Route:** `/app/clinical/encounters/{visit}`  
**Date:** 2026-11-20  
**Workstream:** WS1 (DENTRA V2 Clinical Operations)  
**Status:** Audit Complete — Implementation Ready  

---

## 1. Executive Summary

This audit assesses the clinical encounter workspace (`/app/clinical/encounters/{encounterId}`) to eliminate visual clutter, redundant dashboard-style metric strips, disordered clinical sections, and an improperly positioned action toolbar. 

The audit establishes the exact source file inventory, data contracts, and implementation plan to deliver ONE continuous, professional clinical workspace adhering strictly to the required clinical hierarchy:
1. **DIGITAL INDEX CARD** (Dental Chart & Treatment Ledger)
2. **CLINICAL NOTES** (SOAP Documentation)
3. **FILES & ATTACHMENTS** (Diagnostic Imaging & Clinical Documents)
anchored by a redesigned **Patient Identity Header**, compact **Treatment Package Summary**, and genuine **Persistent Floating Clinical Action Toolbar**.

---

## 2. Relevant Source File Inventory

| Layer | File Path | Role & Responsibilities |
|---|---|---|
| **Routing** | `routes/web.php` (lines 206–232) | Authoritative route definitions for `/app/clinical/encounters/*` (show, notes, amendments, attachments, ledger, complete, receipt, odontogram). |
| **Backend Controller** | `app/Http/Controllers/Web/ClinicalWorkspaceController.php` | Serves encounter workspace Inertia view; handles SOAP notes saving, optimistic locking, amendment recording, visit discharge, and receipt transmission. |
| **Backend Action** | `app/Domains/Clinical/Actions/InitializeClinicalEncounterAction.php` | Assembles complete encounter payload: tenant isolation, verified doctor credentials, patient demographic/medical alerts, active package, ledger rows, running balance, odontogram conditions, past visits, and attachments. |
| **Attachment Service** | `app/Http/Controllers/Web/ClinicalAttachmentController.php` | Handles multipart file upload (x-rays, photos, docs), secure signed view URLs, and attachment deletion. |
| **Ledger Service** | `app/Http/Controllers/Web/ClinicalLedgerController.php` | Manages treatment ledger persistence, row calculations, tooth associations, and audit edit logs. |
| **Odontogram Service** | `app/Http/Controllers/Web/ClinicalOdontogramController.php` | Manages 32 adult and 20 primary tooth surface conditions (O, M, D, B/F, L) and condition clearing. |
| **Master Page** | `resources/js/Pages/Clinical/Workspace.tsx` | Main encounter page orchestrating clinical tabs, dirty-state tracking, save actions, confirm modals, and floating action dock. |
| **Header Component** | `resources/js/Components/Clinical/WorkspaceHeader.tsx` | Current patient header (to be reconstructed as `PatientEncounterHeader.tsx`). |
| **SOAP Notes Component** | `resources/js/Components/Clinical/SoapNotesEditor.tsx` | SOAP documentation editor with quick tags, clinical templates, auto-save, and doctor digital signing. |
| **Attachments Component** | `resources/js/Components/Clinical/VisitAttachments.tsx` | Attachment upload form, thumbnail gallery, and fullscreen 90° rotation lightbox modal. |
| **Index Card & Ledger** | `resources/js/Components/Clinical/TreatmentLedger.tsx` | Digital Index Card treatment ledger, historical visits, quick procedures, procedure catalog modal, edit logs. |
| **Odontogram Chart** | `resources/js/Components/Clinical/Odontogram/OdontogramChart.tsx` | FDI 2-digit 32/52 tooth interactive odontogram with surface-level clinical charting. |
| **Package Integration** | `resources/js/Components/Clinical/PatientPackageTab.tsx` | Active treatment package contract, installment schedule, and payment recording modal. |
| **Completion Dialogs** | `resources/js/Components/Clinical/CompleteVisitModal.tsx`<br>`resources/js/Components/Clinical/VisitReceiptModal.tsx` | Patient checkout, discharge summary, follow-up scheduling, and official BIR-ready visit receipt. |

---

## 3. Existing Legacy Functionality & Architecture Mapping

1. **Digital Index Card**:
   - Preserves legacy two-part ledger: current encounter in-progress rows (`visit_totals`) and historical records (`patient_history`).
   - Running balance tracking: cumulative lifetime fees, discounts, and payments persisted across encounters.
   - Procedure templates: quick-add buttons (`+ Oral Prophylaxis`, `+ Composite Restoration`, `+ Tooth Extraction`) and full searchable modal catalog (`ProcedureCatalogModal`).
   - Audit trail: `LedgerEditLog` tracks every modification (reason, previous value, new value, editor).
   - Clinic owner customization: respects `default_clinical_chart` (`split`, `odontogram`, `digital_index_card`).
2. **Interactive 5-Surface Odontogram**:
   - FDI 2-digit numbering (11–48 permanent, 51–85 deciduous).
   - Surface-level condition recording: Mesial (M), Distal (D), Occlusal/Incisal (O/I), Buccal/Facial (B/F), Lingual (L).
   - Bridge from Odontogram to Ledger: "Add Row for Selected Teeth" transfers selected teeth directly into active ledger rows.
3. **SOAP Clinical Notes**:
   - Standard 4-section clinical notes: Subjective, Objective, Assessment, Plan.
   - Quick tags (`+ Complaint`, `+ Findings`, `+ Assessment`, `+ Plan`).
   - Clinical templates dropdown for standard procedures.
   - Optimistic version locking and electronic signing with verified PRC license metadata.
4. **Photos & Clinical Documents**:
   - Multi-category uploads: Diagnostic X-Rays, Intraoral Photos, Lab Slips, Consent Documents.
   - Lightbox modal (`#cwLightboxModal`) with 90° clockwise rotation (`#cwLightboxRotateBtn`), download, and deletion.
5. **Treatment Packages & Installments**:
   - Direct integration with `PatientPackage` and `PatientPackagePayment`.
   - Outstanding balance: `remaining_balance = total_payable - amount_paid`.
   - Chairside "Add Payment" action triggers package installment payment modal with immediate balance updating.

---

## 4. Patient & Encounter Data Relationships

```
Tenant
 └── Patient (name, chart_number, dob, gender, phone, allergies, alerts)
      ├── PatientVisit (encounter: visit_type, status, started_at, completed_at)
      │    ├── ClinicalNote (SOAP notes, version, is_locked, signed_by)
      │    │    └── ClinicalNoteAmendment (text, reason, signed_at, doctor)
      │    ├── VisitTreatmentLedger (current visit procedures, fees, discounts, paid)
      │    ├── VisitAttachment (files, photos, x-rays, captions, view_url)
      │    └── QueueTicket (queue_code, ticket_number, status, checkin_time)
      ├── PatientToothRecord (odontogram conditions, surfaces, treatment_status)
      ├── VisitTreatmentLedger (historical rows across all past visits)
      └── PatientPackage (contract_amount, discount, total_payable, remaining_balance)
           └── PatientPackagePayment (installments, method, invoice linkage)
```

---

## 5. Identified UI & Structural Defects

1. **Patient Header Clutter**:
   - `WorkspaceHeader.tsx` crowded patient name, chart number, queue code, visit status, age, sex, phone, treating doctor, covering doctor, allergy badges, visit number, package details, payment button, and complete visit button into a single overflowing horizontal row.
   - Package balance and payment action competed directly with patient identity.
2. **Disordered Clinical Sections**:
   - Encounter workspace rendered in the wrong sequence:
     1. Financial summary strip (`dccSummaryStrip`).
     2. Four giant metric cards (`Session Status`, `Attending Dentist`, `Intake Context`, `Clinical Note`).
     3. SOAP Notes editor (`SoapNotesEditor`).
     4. File attachments gallery (`VisitAttachments`).
     5. Chart view mode selector.
     6. Graphical Odontogram (`OdontogramChart`).
     7. Digital Index Card (`TreatmentLedger`).
   - Required sequence: **1. DIGITAL INDEX CARD &rarr; 2. CLINICAL NOTES &rarr; 3. FILES & ATTACHMENTS**.
3. **Redundant Dashboard Metric Banners**:
   - `dccSummaryStrip` (Total Fees, Package Discount, Total Paid, Today's Charges) and the four KPI cards belong in practice management overviews, not in an active clinical consultation interface.
4. **Improper Floating Toolbar Placement**:
   - The current toolbar (`#dccStickyToolbar`) is placed inside content flow with `mt-8`, failing to provide a persistent, viewport-anchored floating dock.
   - Multi-colored pill design (teal, gray, purple, amber, orange, green) creates visual noise and wraps unpredictably on smaller screens.
5. **Package Action Disconnection**:
   - Package summary was crammed into the header pill without clear visual distinction or full patient package context.

---

## 6. Target Architecture & Proposed Modifications

### A. Reconstructed Patient Encounter Header (`PatientEncounterHeader.tsx`)
- **Primary Patient Identity**: Prominent patient name heading with clear, compact status badge (`In Chair / Active`), age, sex, and visit identifier.
- **Secondary Clinical Metadata**: Attending dentist (with license/verification indicator) and intake context (queue code or appointment service).
- **Separated Package Summary Card**: Compact, clean treatment package card displaying:
  - Package Name
  - Status badge
  - Outstanding Balance (e.g., `Outstanding balance: ₱45,000.00`)
  - Primary `Add Payment` action opening the real installment workflow.

### B. Strict Clinical Workspace Content Order
```
┌────────────────────────────────────────────────────────┐
│ 1. DIGITAL INDEX CARD (Primary Section)               │
│    - Chart Mode Selector (Split / Odontogram / Index) │
│    - 52-Tooth Graphical Odontogram                    │
│    - Treatment Ledger & Historical Running Ledger     │
├────────────────────────────────────────────────────────┤
│ 2. CLINICAL NOTES (Second Section)                    │
│    - SOAP Editor (Subjective, Objective, Assessment,  │
│      Plan, Quick Tags, Templates, Sign/Lock)          │
├────────────────────────────────────────────────────────┤
│ 3. FILES & ATTACHMENTS (Third Section)                │
│    - Diagnostic X-rays, Photos, Documents             │
│    - Upload form, Thumbnail gallery, Lightbox Modal   │
└────────────────────────────────────────────────────────┘
```

### C. Persistent Floating Clinical Action Toolbar (`ClinicalActionToolbar.tsx`)
- Anchored viewport dock (`fixed bottom-4 left-1/2 -translate-x-1/2 z-40`) with `max-w-4xl w-[calc(100%-2rem)]`.
- Restrained, professional clinical palette:
  - Primary / Navy (`#122a50`) for key actions (`+ Add Row`, `Save`).
  - Clean neutral slate for standard navigation (`Docs`, `Notes`).
  - Indigo/Purple for package actions (`Add Payment` / `Add Package`).
  - Restrained amber/rose for reversible/cancellation actions (`Revert`, `No Show`).
  - Subtle emerald (`#059669`) for `Complete Visit`.
  - Neutral subtle for `Close`.
- Full workspace bottom padding (`pb-32`) to prevent the toolbar from covering dental chart or SOAP inputs.

---

## 7. Verification Strategy & Acceptance Metrics

1. **Visual QA Across Viewports**:
   - 1440px desktop, 1280px desktop, 1024px tablet, 768px tablet, 430px/390px mobile.
   - Verify zero horizontal page overflow and continuous clinical flow.
2. **Behavioral Integrity**:
   - All existing test IDs preserved: `#cwSaveLedgerBtn`, `#cwAttachmentCountBadge`, `#cwLightboxModal`, `btnCwAddRow`, `btnCwSaveNotes`, `btnCwDocs`, `btnCwNotesHistory`, `btnCwAddPayment`, `btnCwComplete`, `btnCwClose`.
   - Real package payment opens valid installment modal and updates balance.
   - SOAP auto-save and optimistic version locking function without regressions.
3. **Automated Testing**:
   - `pnpm typecheck` exits 0.
   - Vitest test suite passes 100%.
   - Production asset build `pnpm build` succeeds.
