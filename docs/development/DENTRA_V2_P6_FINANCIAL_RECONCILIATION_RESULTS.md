# DENTRA V2 — P6 Financial Reconciliation Results

**Date:** 2026-11-25  
**Branch:** `development/module-3`  
**Audit Scope:** `CreateInvoiceFromVisitAction.php`, `RecordPackagePaymentAction.php`, `RecordPaymentTransactionAction.php`, `ClinicalLedgerController.php`, `BillingInvoiceController.php`, `CompleteClinicalEncounterAction.php`, `PatientFinancialSummaryService.php`, `Invoice.php`, `InvoiceItem.php`, `PaymentTransaction.php`, `PatientVisit.php`, `VisitTreatmentLedger.php`.

---

## 1. Financial Invariants Verified

1. **Per-Row Discount Clamping (`discount_amount <= fee`, `net >= 0`):**
   - Verified and aligned across `ClinicalLedgerController::index()` & `save()` & `transformRow()`, `CreateInvoiceFromVisitAction::execute()`, `CompleteClinicalEncounterAction::execute()`, and `PatientFinancialSummaryService::forPatients()`.
   - Excess discounts on one row can no longer bleed onto other rows or package installments.
2. **Overpayment & Decimal Safety:**
   - All monetary calculations use `round(..., 2)` / `number_format(..., 2, '.', '')` and `max(0.0, ...)`.
   - `ClinicalLedgerController::save()`, `RecordPaymentTransactionAction::execute()`, and `RecordPackagePaymentAction::execute()` reject payments exceeding remaining net balance (`422`).
3. **`source_type` (`service` vs `package`) Isolation:**
   - `CreateInvoiceFromVisitAction` checks `whereHas('items', fn ($q) => $q->where('source_type', 'service'))` so mid-visit package installment invoices (`source_type = 'package'`) never suppress clinical service invoice creation at encounter completion.
   - `BillingInvoiceController::index()` filters `clinical` invoices by `whereHas('items', fn ($iq) => $iq->where('source_type', 'service'))` so package-only invoices with a `visit_id` are not misclassified.
   - `BillingInvoiceController::voidInvoice()` subtracts `$packagePayment->amount_paid` from `PatientVisit.total_billed` only when the voided invoice also contained `source_type = 'service'` items.
4. **Concurrency & Idempotency:**
   - `DB::transaction` + `lockForUpdate()` verified on `CreateInvoiceFromVisitAction`, `CompleteClinicalEncounterAction` (including `$ledgerRows`), `ClinicalLedgerController::save()`, `RecordPackagePaymentAction`, `RecordPaymentTransactionAction`, and `BillingInvoiceController::voidInvoice()`.
   - `RecordPaymentTransactionAction` and `RecordPackagePaymentAction` enforce `[idempotency:...]` checks in `PaymentTransaction.notes`, `reference_number` uniqueness, and 15-second rapid-submission guards.

---

## 2. Synthetic Financial Reconciliation Table

Verified across `PatientWorkspaceBillingSyncTest`, `FormalInvoicingAndPaymentTest`, `Slice5PackagesAndBillingParityTest`, and `FinancialIntegrityIncidentTest`:

| Scenario | Ledger Net Total | Clinical Service Invoice Total | PatientVisit `total_billed` | Payment Transactions | Invoice `amount_paid` | PatientVisit `total_paid` | Intentional Exception / Note |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Encounter Completion (Unpaid)** | `₱2,000.00` | `₱2,000.00` | `₱2,000.00` | `₱0.00` | `₱0.00` | `₱0.00` | Clinical invoice created with `payment_status = 'unpaid'`. |
| **Row Payment + Discount Amendment (`gcash`)** | `₱1,500.00` (`₱2,000 - ₱500`) | `₱1,500.00` | `₱1,500.00` | `₱1,000.00` (`gcash`) | `₱1,000.00` | `₱1,000.00` | `balance_due = ₱500.00`, `payment_status = 'partial'`. |
| **Mid-Visit Package Installment + Clinical Completion** | `₱1,500.00` | `₱1,500.00` | `₱1,500.00` | `₱1,500.00` (clinical) + `₱5,000.00` (package) | `₱1,500.00` (clinical) / `₱5,000.00` (package) | `₱1,500.00` | Separate package-only invoice (`source_type = 'package'`) coexists cleanly with clinical invoice (`source_type = 'service'`). |
| **Standalone Package Invoice Void (`visit_id` set)** | `₱1,500.00` | `₱1,500.00` | `₱1,500.00` | `₱3,000.00` refund tx on package invoice | `₱0.00` (`void`) | `₱1,500.00` | Standalone package void restores `PatientPackage` balance without reducing `PatientVisit.total_billed`. |

---

## 3. Documented Residual Edge Cases (Low / Deferred)
- Row-level payments recorded on an **open** visit prior to invoice generation update `VisitTreatmentLedger.paid_amount` and `PatientVisit.total_paid`, and emit a `PaymentTransaction` when `CreateInvoiceFromVisitAction` generates the clinical invoice at completion.
- `CreateInvoiceFromVisitAction` returns early if a partially paid clinical invoice already exists for the visit; subsequent row additions/payments sync directly via `ClinicalLedgerController::save()`.
- `RecordPaymentTransactionAction` applies invoice-level payments across `VisitTreatmentLedger` rows by `visit_id`; on combined clinical+package checkout invoices, `source_type = 'package'` portions are not excluded from row allocation.
