# 02 — SHARED CLINICAL WORKSPACE ARCHITECTURE DESIGN
**Project:** DENTRA V2 Dental Clinical Platform  
**Scope:** Architecture Design for Shared Clinical Workspace, Single DIC Source, and Dual Entry Points  
**Date:** November 21, 2026  

---

## 1. Unified Workspace Principle

```
+---------------------------------------------------------------------------------+
|                                 CLINICIAN USER                                  |
+---------------------------------------------------------------------------------+
                |                                                 |
                v                                                 v
   [ ENTRY POINT 1: DCC ]                            [ ENTRY POINT 2: PATIENT RECORDS ]
   - Waiting Queue Cards                             - Patient Directory Table
   - Chairside Queue Selection                       - Persistent Patient Header
   - In-Progress Consultation                        - Patient Profile Workspace
                \                                                 /
                 \                                               /
                  v                                             v
+---------------------------------------------------------------------------------+
|                          SHARED CLINICAL WORKSPACE                              |
|                                                                                 |
|  * Patient Context (Chart #, Identity, Medical Alerts, Active Package)         |
|  * Active / Resolved Clinical Encounter Visit ID                               |
|  * Default Clinical Chart View (digital_index_card | odontogram | split)        |
|  * Standardized Digital Index Card (DIC) with Unified TreatmentLedger          |
|  * 5-Surface Interactive Odontogram (52 teeth: 32 Adult + 20 Pediatric)        |
|  * Shared SOAP Clinical Notes & Document Attachments                           |
|  * Unified Bottom Action Toolbar (Context-aware action availability)            |
+---------------------------------------------------------------------------------+
                                        |
                                        v
+---------------------------------------------------------------------------------+
|                       CANONICAL BACKEND & REPOSITORY                            |
|                                                                                 |
|  * DigitalIndexCardRepository                                                   |
|  * ClinicalLedgerController (atomic transaction, diffing, permission locks)     |
|  * SaveToothConditionAction (idempotent odontogram-to-DIC history sync)         |
|  * Table: visit_treatment_ledgers (ONE canonical source of truth)               |
|  * Table: patient_tooth_records (5-surface condition persistence)              |
|  * Table: ledger_edit_logs (Immutable audit trail with reason tracking)        |
+---------------------------------------------------------------------------------+
```

---

## 2. Shared Clinical Context & Navigation Strategy

### A. Context Invariant
Opening a patient through Patient Records or DCC must access the same underlying patient record and active clinical session. If an encounter is currently `in_progress` for that patient:
- Both entry points navigate to or reference that active encounter.
- Zero duplicate encounters, zero duplicate ledgers, zero session race conditions.

### B. Shared Controller Resolution: `/app/clinical/patients/{patient}/workspace`
To ensure clean, idempotent routing from Patient Records:
1. When a user in Patient Records clicks **"Open Clinical Workspace"**, the request hits a canonical resolution route:
   `GET /app/clinical/patients/{patient}/workspace`
2. The controller checks:
   - Does this patient have an `in_progress` encounter in this branch/tenant? If yes, redirect directly to `/app/clinical/encounters/{openVisit->id}`.
   - Does this patient have a previous completed encounter? If yes, redirect to `/app/clinical/encounters/{latestVisit->id}` for historical review / continuation.
   - If the patient has zero encounters yet, initialize a clean clinical encounter and redirect to `/app/clinical/encounters/{newVisit->id}`.
3. This ensures that Patient Records and DCC are strictly **two doors into the exact same clinical room**.

---

## 3. Standardized Component Architecture: `TreatmentLedger.tsx`

Rather than maintaining separate markup and separate logic branches for `context="patient_record"` and `context="dcc"`, `TreatmentLedger.tsx` is refactored into a single, cohesive engine:

1. **Toolbar & Metrics (Shared across all modes):**
   - **Search Input:** Debounced text filtering matching procedure finding, tooth number, date, and doctor name.
   - **Status Filter Pills:** `ALL`, `COMPLETED`, `PARTIAL`, `PENDING`, `SCHEDULED`.
   - **Presentation Toggle:** `Group by Visit` vs `Chronological`.
   - **Quick Add Bar:** Chips for frequent procedures (`Quick Add`) + `Procedure Catalog` modal button.
   - **Lifetime Metrics Bar:** Gross Fees, Total Discounts, Net Billed, Total Paid, Running Balance.
2. **Table Body Presentation (Strict 11-Column Layout):**
   - Both `Group by Visit` and `Chronological` modes render the identical 11 columns in the exact specified order:
     `DATE | TOOTH | PROCEDURE / CLINICAL FINDING | DENTIST | STATUS | FEE | DISC | NET | PAID | BAL | ACTIONS`
   - Zero `ENCOUNTER` column in rows (Encounter # is elevated to the group header).
   - Zero `REMARKS` column in rows.
3. **Editing & Audit Modal Integration:**
   - Inline row editing for Date, Tooth, Finding, Fee, and Discount.
   - Payment allocation workflow modal for Paid edits.
   - Cancel row action with confirmation dialog.
   - Row-level and patient-level Audit Diff modals.
