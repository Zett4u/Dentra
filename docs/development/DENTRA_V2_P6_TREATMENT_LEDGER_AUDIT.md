# DENTRA V2 — P6 Treatment Ledger & Digital Index Card Audit

**Date:** 2026-11-25  
**Branch:** `development/module-3`

---

## 1. Audited Files
- Backend:
  - `app/Http/Controllers/Web/ClinicalLedgerController.php`
  - `app/Domains/Billing/Services/PatientFinancialSummaryService.php`
  - `app/Models/VisitTreatmentLedger.php`
  - `app/Models/LedgerEditLog.php`
- Frontend:
  - `resources/js/Components/Clinical/TreatmentLedger.tsx`
  - `resources/js/Pages/Patients/Components/Tabs/LedgerTab.tsx`
  - `resources/js/Pages/Clinical/Workspace.tsx`
  - `resources/js/Pages/Patients/Workspace.tsx`
  - `resources/js/types/inertia.ts`

---

## 2. Digital Index Card Parity Checklist

| Legacy Column / Feature | V2 Implementation | Audit Finding & Status |
| :--- | :--- | :--- |
| `TDY` Checkbox | `tdy` boolean column in `visit_treatment_ledgers` + checkbox in `TreatmentLedger.tsx` | **PASS** — Persists cleanly in `ClinicalLedgerController::save()`. |
| `Date`, `Treatment Procedure`, `Tooth` | `ledger_date`, `finding`, `tooth_number` | **PASS** — Validated and stored; `tooth_number` integrates with Odontogram. |
| `Fee`, `Disc`, `Total`, `Paid`, `Bal` | `fee`, `discount_amount`, computed `net_fee`, `paid_amount`, computed `balance` | **FIXED** — Per-row `discount_amount <= fee` clamping and per-row `max(0, fee - discount)` aggregation now match `PatientFinancialSummaryService` (`P6-WS-08`). |
| `Status` (`Pending`, `Partial`, `Completed`, `Locked`) | `status` column + `computeRowStatus()` | **FIXED** — `TreatmentLedger.tsx` preserves `locked` and clean `completed` rows during `persistLedger()`; `LedgerTab.tsx` preserves `ic.status` (`P6-WS-05`). |
| `Act` (Lock on completed, Cancel/Delete on pending) | Lock icon on completed/locked rows; Cancel modal (`rowPendingCancellation`) on pending rows | **FIXED** — `confirmCancelRow()` now captures `cancellationReason` and calls `persistLedger(reason)` (`P6-WS-06`). Completed rows still require an explicit amendment reason server-side (`COMPLETED_ROW_LOCKED`). |
| `History` (Treatment Audit History) | `LedgerEditLog` modal (`Date & Time`, `Action`, `Change Summary`, `Recorded By`) | **FIXED** — `LedgerTab.tsx` now passes `initialEditLogs` to `TreatmentLedger`, and `TreatmentLedger.tsx` syncs `initialEditLogs` updates (`P6-WS-05`). |
| Row-Level `Pay` Action | `handleRowPaymentSubmit` -> `POST /app/clinical/encounters/{visit}/ledger` | **FIXED** — Guarded against missing `visitId` (`P6-WS-05`); backend now records `PaymentTransaction` with `payment_method` and syncs `Invoice` + `PatientVisit` (`P6-WS-02`). |
| Staff Payment-Only Protection | `ClinicalLedgerController::save()` `$isPaymentOnlyAction` guard | **PASS** — Staff with `billing.process_payment` (and without `clinical_records.write`) cannot alter `finding`, `tooth_number`, `fee`, `discount_amount`, or row count (`403 UNAUTHORIZED_CLINICAL_MODIFICATION`). |
