# 01 — CURRENT ARCHITECTURE AUDIT & CANONICAL COMPONENT INVENTORY
**Project:** DENTRA V2 Dental Clinical Platform  
**Scope:** Master Clinical Workspace, Digital Index Card (DIC), Odontogram Synchronization, and Clinic Settings Unification  
**Date:** November 21, 2026  
**Auditor:** Senior Laravel Architect & Lead Full-Stack Engineer  

---

## 1. Executive Summary

This architecture audit verifies the current state of DENTRA V2 across Patient Records, Doctor Command Center (DCC), Digital Index Card (DIC), 5-Surface Odontogram, and Clinic Settings.

The system currently stores all clinical procedures and financial balances in a single canonical database table: `visit_treatment_ledgers` (represented by the `VisitTreatmentLedger` Eloquent model). However, the front-end presentation diverges significantly between Patient Records and DCC:

1. **Patient Records (`resources/js/Pages/Patients/Workspace.tsx` & `RegistryShell.tsx`):**
   - Renders `TreatmentLedger` with `context="patient_record"`.
   - Features rich search, multi-status filters, collapsible visit grouping (`Group by Visit`), and chronological sorting.
   - **Flaws:** Lacks Quick Add procedure chips, lacks Procedure Catalog modal, lacks inline row editing, and renders non-standard/redundant table columns (`Remarks`, `Encounter` in chronological mode).
2. **Doctor Command Center / Chairside Encounter (`resources/js/Pages/Clinical/Workspace.tsx`):**
   - Renders `TreatmentLedger` with `context="dcc"`.
   - Features Quick Add bar, Procedure Catalog modal, and inline row editing.
   - **Flaws:** Lacks search bar, lacks status filters, lacks `Group by Visit` / `Chronological` presentation controls, and uses non-standard column headers (`Tdy`, `Total` instead of `Net`).
3. **Odontogram ↔ DIC Coupling (`GetPatientOdontogramAction.php`):**
   - Contains an architectural flaw: legacy keyword inference (`$legacyKeywordRules`) mutates the odontogram tooth condition (`sound`, `caries`, `missing`, `restored`, etc.) based on arbitrary text inside treatment ledger finding strings.
   - This violates Non-Negotiable Rule 6 (*"DIC-only treatment entries must not automatically modify the odontogram"*).
4. **Clinic Settings Integration (`tenants.default_clinical_chart`):**
   - Stored in `tenants.default_clinical_chart` with values `'digital_index_card'`, `'odontogram'`, `'split'` (default `'split'`).
   - Admin UI exists in `resources/js/Pages/Admin/Preferences.tsx`.
   - DCC initializes chart view mode from `$encounter['default_clinical_chart']`, but Patient Records does not receive or respect this configuration.

---

## 2. Canonical Database & Backend Inventory

| Component / Layer | Location | Status | Current Responsibility |
| :--- | :--- | :--- | :--- |
| **Canonical Table** | `visit_treatment_ledgers` | Canonical Source of Truth | Stores all lifetime procedure rows, fees, discounts, paid allocations, tooth numbers, statuses, and soft-deletion flags. |
| **Eloquent Model** | `app/Models/VisitTreatmentLedger.php` | Canonical Model | Tenant-scoped Eloquent model with casts for monetary decimals, dates, and relationships (`patient`, `visit`, `doctor`, `signer`, `editLogs`). |
| **Audit Log Table** | `ledger_edit_logs` | Canonical Audit Trail | Tracks field mutations (`field_changed`, `old_value`, `new_value`, `edit_reason`, `edited_by_user_id`). |
| **Odontogram Model** | `app/Models/PatientToothRecord.php` | Canonical Odontogram State | Tracks 52 teeth (32 permanent + 20 primary) across 5 surfaces (`M, O, D, B, L`), conditions, severity, and `linked_ledger_id`. |
| **Ledger Controller** | `app/Http/Controllers/Web/ClinicalLedgerController.php` | Canonical API Controller | Handles atomic transactional reads (`index`) and diffed updates/inserts/soft-deletions (`save`) with verified dentist permission and staff payment allocation protection. |
| **Odontogram Compiler** | `app/Domains/Clinical/Actions/GetPatientOdontogramAction.php` | Needs Decoupling | Compiles full 52-tooth state. Currently has erroneous keyword inference from treatment ledger rows that must be decoupled. |
| **Odontogram Mutation** | `app/Domains/Clinical/Actions/SaveToothConditionAction.php` | Needs Event Sync | Records tooth findings atomically. Needs idempotent synchronization to shared DIC history when charting without duplicate entries. |
| **Repository** | `app/Domains/Workspace/Repositories/DigitalIndexCardRepository.php` | To Create | New canonical repository to consolidate and centralize ledger operations across Patient Records and DCC. |

---

## 3. Frontend Component Inventory

| Component | Location | Current State | Required Target State |
| :--- | :--- | :--- | :--- |
| **Treatment Ledger** | `resources/js/Components/Clinical/TreatmentLedger.tsx` | Split into two disjoint branches (`patient_record` vs `dcc`) | **Unified Standardized Component:** Standardized 11 columns, Quick Add + Procedure Catalog, Search + Status filters, Group by Visit + Chronological modes, editable fields, and payment allocation workflow. |
| **Clinical Workspace** | `resources/js/Pages/Clinical/Workspace.tsx` | DCC chairside workspace | **Shared Clinical Workspace:** Uses unified `TreatmentLedger`, respects `default_clinical_chart` (`digital_index_card`, `odontogram`, `split`), synchronizes odontogram findings into DIC history. |
| **Patient Profile Workspace** | `resources/js/Pages/Patients/Workspace.tsx` | Tabbed patient record | Uses unified `TreatmentLedger` for DIC tab, respects `default_clinical_chart`, provides direct entry point to Clinical Workspace. |
| **Patient Registry Shell** | `resources/js/Pages/Patients/RegistryShell.tsx` | Patient directory | Provides direct "Open Clinical Workspace" action opening the active/latest patient clinical context. |
| **Sticky Action Bar** | `resources/js/Components/Clinical/ClinicalActionToolbar.tsx` | DCC bottom toolbar | Context-aware: hides Add Row in `odontogram`-only mode; preserves clinical assignment, payment, notes/docs, save, and completion workflows. |

---

## 4. Contract Comparison: Column Structure

### Current Non-Standard Columns
- **Patient Records (Group by Visit):** `Date | Tooth | Procedure / Clinical Finding | Remarks (REDUNDANT) | Dentist | Status | Fee | Disc | Net | Paid | Bal | Actions`
- **Patient Records (Chronological):** `Date | Encounter (REDUNDANT) | Tooth | Procedure / Clinical Finding | Remarks (REDUNDANT) | Dentist | Status | Fee | Disc | Net | Paid | Bal | Actions`
- **DCC Desktop:** `Tdy | Date | Treatment Procedure | Tooth | Dr | Fee | Disc | Total | Paid | Bal | Status | Act`

### Required Standardized Contract (Section 5)
```
DATE | TOOTH | PROCEDURE / CLINICAL FINDING | DENTIST | STATUS | FEE | DISC | NET | PAID | BAL | ACTIONS
```
- **Zero ENCOUNTER column:** Encounter number belongs in the expandable Group by Visit header.
- **Zero REMARKS column:** Procedure remarks and clinical notes belong in row details / SOAP notes.
- **Net:** Always calculated as `Math.max(0, fee - discount)`. Read-only.
- **Balance:** Always calculated as `Math.max(0, net - paid)`. Read-only.
- **Status:** Supported values: `COMPLETED`, `PARTIAL`, `PENDING`, `SCHEDULED` (Zero `LOCKED` in ordinary status filter).
