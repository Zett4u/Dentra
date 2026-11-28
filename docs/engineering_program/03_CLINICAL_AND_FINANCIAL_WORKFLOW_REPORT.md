# DENTRA V2 — CLINICAL & FINANCIAL WORKFLOW REPORT

**Document ID:** `docs/engineering_program/03_CLINICAL_AND_FINANCIAL_WORKFLOW_REPORT.md`  
**Program:** Post-M1 Reliability, Performance, Workflow Completion & Production-Readiness Program  
**Date:** November 29, 2026  
**Auditor:** Principal Software Architect & Financial Systems Specialist  
**Status:** `VERIFIED & RECONCILED`  

---

## 1. Clinical Encounter Lifecycle & DIC Consolidation

```
+----------------------------------------------------------------------------------------------------+
|                                COMPLETE CLINICAL WORKFLOW LIFECYCLE                                |
|                                                                                                    |
|  [Queue Ticket 'current'] ──> [InitializeClinicalEncounterAction] ──> PatientVisit ('open')        |
|                                         │                                                          |
|       ┌─────────────────────────────────┼─────────────────────────────────┐                        |
|       ▼                                 ▼                                 ▼                        |
|  [SOAP Notes Auto-Save]       [Treatment Ledger Entry]           [Attachments & X-Rays]            |
|  3,000ms debounced API        Tooth-specific pricing             Encrypted storage; signed URLs    |
|  clinical_note.saved          visit_treatment_ledgers            Patient demographic alerts        |
|       │                                 │                                 │                        |
|       └─────────────────────────────────┼─────────────────────────────────┘                        |
|                                         ▼                                                          |
|                         [CompleteClinicalEncounterAction]                                          |
|                         - Validates Doctor Active PRC License Number                               |
|                         - PatientVisit transitions: 'open' ──> 'completed'                         |
|                         - Creates Sequential BIR Invoice (INV-YYYYMMDD-XXXX)                       |
|                         - Records Chairside Payment (PAY-YYYYMMDD-XXXX)                            |
|                         - Emits security audit events ('billing.payment.recorded')                 |
|                         - Opens VisitReceiptModal.tsx (Print, Email, Close -> DCC auto-call)       |
+----------------------------------------------------------------------------------------------------+
```

### 1.1 Invariant: Separation of Queue from Clinical State
In `CallQueuePatientAction.php`, concluding older `current` tickets frees the operatory chair for the newly called patient. However, the associated `PatientVisit` remains untouched in `patient_visits` until explicitly completed by the doctor, preventing premature closure of clinical records.

### 1.2 Digital Index Card (DIC) Consolidation
In V2, standalone route `/app/clinical/dcc/{id}` was consolidated into the **Digital Index Card** (`/app/clinical/encounters/{id}`). The interactive 32-tooth odontogram canvas (`OdontogramChart.tsx`) is rendered inside `Workspace.tsx`, and `ClinicalOdontogramController.php` serves findings over JSON API.

---

## 2. Financial Integrity & Invoicing Parity

1. **BIR Sequential Invoicing:** Invoices follow the strict sequential format `INV-YYYYMMDD-XXXX` allocated via database row locks (`SELECT ... FOR UPDATE`).
2. **Chairside & Cashier Payment Parity:** Both chairside checkout and front-desk cashier payments emit `billing.payment.recorded` with identical 9-key context schemas (`branch_id`, `patient_id`, `payment_id`, `payment_number`, `amount`, `payment_method`, `previous_payment_status`, `new_payment_status`, `balance_due`).
3. **Multi-Tender Settlement:** Supports Cash, GCash, Credit/Debit Card, and Bank Transfer with transaction-level rollback on exception.
4. **Receipt Modal Actions:** `VisitReceiptModal.tsx` provides thermal print preview (`Print Receipt`), asynchronous dispatch (`Email Receipt`), and `Close` (which auto-routes to `/app/dcc?auto_call=1` to optimize operatory turnover).
