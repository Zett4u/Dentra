# DENTRA V2 — Ponytail Final Code Review (Phase D)

**Date:** 2026-11-25  
**Branch:** `development/module-3` (against frozen baseline `91e4961e410dc4adb951094e8484337cd9cb7f68`)  
**Methodology:** Source-first Ponytail review (`AGENTS.md`) across all 12 audit areas.

---

## 1. Confirmed High-Severity Findings (Fixed in Phase D)

| ID | File & Line | Severity | Root Cause & Risk | Minimal Fix Applied | Regression Test |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **PT-01** | `app/Domains/Queue/Actions/ClaimNextQueuePatientAction.php:190-260` | **High** | Tier 1–3 candidate queries did not exclude patients who already had a `status = 'current'` ticket in another doctor's chair, allowing two doctors to seat the same patient simultaneously. | Added `whereNotExists` exclusion (`qt_curr.status = 'current'` for same `tenant_id`/`branch_id`/`patient_id`) across all 3 tiers. | `PatientWorkspaceBillingSyncTest::test_pt01_claim_next_skips_patient_already_seated_in_another_doctors_chair` |
| **PT-02** | `app/Domains/Billing/Actions/RecordPaymentTransactionAction.php:156-208` | **High** | Allocated invoice payments onto `VisitTreatmentLedger` and overwrote `PatientVisit.total_paid`/`balance_due` whenever `visit_id` was set, corrupting clinical ledgers on package-only or mixed invoices. | Guarded ledger allocation on `InvoiceItem` `source_type = 'service'` existence and recomputed `PatientVisit` clinical totals from `VisitTreatmentLedger`. | `PatientWorkspaceBillingSyncTest::test_pt02_pos_payment_on_package_invoice_with_visit_id_does_not_corrupt_clinical_ledger` |
| **PT-03** | `app/Http/Controllers/Web/ClinicalLedgerController.php:372-733` | **High** | `$paymentDelta` only accumulated positive deltas, leaving `Invoice.amount_paid` inflated and `balance_due` understated when reducing `paid_amount`, deleting a paid row, or reallocating payments. | Made `$paymentDelta` signed across updates, inserts, and deletes, clamped `amount_paid` with `max(0.0, ...)`, and emitted `PaymentTransaction` only for positive net invoice increase. | `PatientWorkspaceBillingSyncTest::test_pt03_ledger_amendment_reducing_or_deleting_paid_row_reduces_invoice_amount_paid` |
| **PT-04** | `resources/js/Pages/Patients/Workspace.tsx:809-865` | **High** | `onComplete` opened `CompleteVisitModal` before `handleRefreshPatient()` completed and passed lifetime `patient.index_card_totals` instead of active-visit totals. | Awaited `handleRefreshPatient()` before opening `CompleteVisitModal` and computed `activeVisitTotals` from `active_visit_id`-filtered rows. | `tsc --noEmit`, `Vitest (297/297)`, `vite build` |

---

## 2. Medium & Low Findings (Documented for Follow-Up Phase)

| ID | File & Line | Severity | Summary | Deferred Rationale |
| :--- | :--- | :--- | :--- | :--- |
| **PT-05** | `app/Http/Controllers/Web/AppointmentCalendarController.php:970-977` | **Medium** | `startVisit` queries `ticket->visit_id` without `->where('status', 'open')`; stale `'current'` tickets could return a closed visit. | Non-blocking; add `->where('status', 'open')` in next maintenance pass. |
| **PT-06** | `app/Domains/Clinical/Actions/CompleteClinicalEncounterAction.php:466` | **Medium** | `$showReceipt` checks `$totalPaid > 0.001` only, suppressing receipt when ₱0 clinical charges accompany `$pkgPaymentAmount > 0`. | Non-blocking; update condition to include `$pkgPaymentAmount > 0.001`. |
| **PT-07** | Multi-file (`CallQueuePatientAction.php` / `ClaimNextQueuePatientAction.php` + 13 controllers) | **Low** | Duplicated `operations_mode` resolution and prior `'current'` ticket conclusion blocks. | Deferred to post-staging Architecture Analysis phase per user roadmap. |
