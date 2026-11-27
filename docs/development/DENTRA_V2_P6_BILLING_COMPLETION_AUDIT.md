# DENTRA V2 — P6 Billing & Encounter Completion Audit

**Date:** 2026-11-25  
**Branch:** `development/module-3`

---

## 1. Audited Files
- `app/Domains/Clinical/Actions/CompleteClinicalEncounterAction.php`
- `app/Domains/Billing/Actions/CreateInvoiceFromVisitAction.php`
- `app/Domains/Billing/Actions/RecordPackagePaymentAction.php`
- `app/Domains/Billing/Actions/RecordPaymentTransactionAction.php`
- `app/Http/Controllers/Web/BillingInvoiceController.php`
- `app/Http/Controllers/Web/ClinicalLedgerController.php`
- `app/Models/Invoice.php`, `app/Models/InvoiceItem.php`, `app/Models/PaymentTransaction.php`
- `resources/js/Components/Clinical/CompleteVisitModal.tsx`
- `resources/js/Pages/Patients/Workspace.tsx`

---

## 2. Findings & Resolutions

1. **Mid-Visit Package Invoice Collision (`CreateInvoiceFromVisitAction`):**
   - **Issue:** When a patient paid a package installment during an open visit (`RecordPackagePaymentAction`), an invoice with `visit_id` and `invoice_items.source_type = 'package'` was created. On encounter completion, `CreateInvoiceFromVisitAction` queried non-void invoices by `visit_id` alone and returned that package-only invoice early without creating the clinical service invoice.
   - **Fix:** Filtered the existing-invoice lookup with `whereHas('items', fn ($q) => $q->where('source_type', 'service'))`. Both the package installment invoice and the clinical service invoice now coexist cleanly.

2. **Row-Level Payment & Amendment Sync (`ClinicalLedgerController::save()`):**
   - **Issue:** Recording a payment on a Digital Index Card row (`TreatmentLedger.tsx`) sent `payment_method` and updated `paid_amount` on `VisitTreatmentLedger`, but `ClinicalLedgerController::save()` ignored `payment_method`, never created a `PaymentTransaction`, and never updated `Invoice` or `PatientVisit` totals.
   - **Fix:** Added `payment_method` validation/normalization, tracked `$paymentDelta`, and synchronized `PatientVisit` (`total_billed`, `total_paid`, `balance_due`), any non-void clinical `Invoice` (preserving any `package` items while updating `service` items, `subtotal`, `discount_amount`, `total_amount`, `amount_paid`, `balance_due`, `payment_status`), and `PaymentTransaction` inside the transaction.

3. **Package Invoice Void Reconciliation (`BillingInvoiceController::voidInvoice()`):**
   - **Issue:** Voiding a package-linked invoice restored `PatientPackage` balances, but left `PatientVisit.total_billed` and `balance_due` inflated when the package payment had been linked to `visit_id`.
   - **Fix:** Subtracted `$packagePayment->amount_paid` from `PatientVisit.total_billed` and recalculated `balance_due = max(0, total_billed - total_paid)`.

4. **Patient Records Completion Wiring (`Patients/Workspace.tsx` & `CompleteVisitModal.tsx`):**
   - **Issue:** `Patients/Workspace.tsx` never opened `CompleteVisitModal` on `Finalize`, and `CompleteVisitModal` displayed stale `row.net_fee`.
   - **Fix:** Wired `CompleteVisitModal` in `Patients/Workspace.tsx` when `patient.active_visit_id` is present, guarded `onSave`/`onComplete` on actual save results, and computed live `Math.max(0, fee - discount_amount)` in `CompleteVisitModal.tsx`.
