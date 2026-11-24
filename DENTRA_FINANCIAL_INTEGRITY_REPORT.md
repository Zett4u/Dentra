# DENTRA V2 — Financial Integrity Forensic & Repair Report (`INV-20261124-0001`)

**Date**: 2026-11-24  
**Incident Reference**: Receipt / Invoice `INV-20261124-0001` (`PAY-20261124-0001`)  
**Severity**: Critical (P0 Financial Integrity)  
**Status**: Root Causes Identified, Repaired, and Verified via Automated Forensic Tests A–J (Original Database Evidence Preserved Intact)

---

## 1. Executive Summary & Answers to the 5 Mandatory Forensic Questions

On `2026-11-24 07:29:18 UTC`, completing clinical encounter `#25` (`patient_visits.id = 25`) for Patient `#3` (`Zendrick Gango`) generated an **Official Payment Receipt** for **`INV-20261124-0001`** showing:
- **Procedure**: `test (Installment)`
- **Fee**: `₱30.00`
- **Paid**: `₱30.00`
- **Payment status**: `PAID IN FULL`
- **VAT**: `₱0.00`
- **Total billed**: `₱30.00`
- **Amount Paid Today**: `₱30.00`

even though the user did not intentionally tender or confirm any payment.

### Direct Answers to the 5 Forensic Questions

| # | Forensic Question | Definitive Answer | Forensic Proof |
|---|---|---|---|
| **1** | **Was a payment transaction actually inserted?** | **YES** | `payment_transactions.id = 3` (`payment_number = 'PAY-20261124-0001'`, `action = 'payment'`, `amount = 30.00`, `payment_method = 'cash'`, `reason = 'Doctor Chair Visit Checkout'`) and `package_payments.id = 3` (`amount_paid = 30.00`, `status = 'completed'`) were physically inserted into MySQL at `2026-11-24 07:29:18`. |
| **2** | **Was the invoice balance changed?** | **YES** | `invoices.id = 5` (`invoice_number = 'INV-20261124-0001'`) was created with `total_amount = 30.00`, `amount_paid = 30.00`, `balance_due = 0.00`, `payment_status = 'paid'`. Simultaneously, `patient_packages.id = 1` had its `remaining_balance` mutated from `30.00` to `0.00` and `status` changed from `'ACTIVE'` to `'COMPLETED'`. |
| **3** | **Was a payment allocation created?** | **YES** | `package_payments.id = 3` allocated `₱30.00` against `patient_packages.id = 1` (`visit_id = 25`, `invoice_id = 5`), and `invoice_items.id = 3` snapshotted `test Installment` (`unit_price_snapshot = 30.00`, `line_total = 30.00`) on `invoices.id = 5`. |
| **4** | **Did a webhook confirm a payment?** | **NO** | No payment gateway or Xoftware X webhook was involved. The transaction was created synchronously by `POST /app/clinical/encounters/25/complete` (`CompleteClinicalEncounterAction::execute`). |
| **5** | **Did the receipt simply display the invoice total as paid?** | **NO for `INV-20261124-0001` (a real payment row was auto-submitted by `CompleteVisitModal`), PLUS a secondary display/status bug existed for `₱0.00` invoices** | For `INV-20261124-0001`, `CompleteVisitModal.tsx` automatically checked `recordPackagePayment = true` and pre-filled `packagePaymentAmount = "30"` (`Math.min(1000, packageBalance)`) when opening the modal! Additionally, `CreateInvoiceFromVisitAction.php`, `BirOfficialReceiptDocument.tsx`, and `InvoiceShow.tsx` contained a secondary bug where invoices with `total_amount = 0` or `balance_due <= 0` were evaluated as `paid` (`PAID`). |

---

## 2. Preserved Live Database Evidence (Untouched)

In compliance with the forensic preservation rule, **zero rows were deleted or altered** in the live database. The preserved records in `dentra-s0-mysql` are:

1. **`patient_visits` (`id = 25`)**:
   - `tenant_id = 1`, `branch_id = 1`, `patient_id = 3`, `doctor_id = 1`, `treating_doctor_id = 1`, `queue_ticket_id = 12`
   - `status = 'completed'`, `visit_type = 'walk_in'`
   - `started_at = '2026-11-24 07:28:51'`, `completed_at = '2026-11-24 07:29:18'`
   - `receipt_number = 'INV-20261124-0001'`, `total_billed = 30.00`, `total_paid = 30.00`, `balance_due = 0.00`
   - `visit_treatment_ledgers` count for `visit_id = 25`: **`0` rows**.
2. **`patient_packages` (`id = 1`) & `clinic_packages` (`id = 1`)**:
   - Enrolled `2026-11-22 10:53:40` into `clinic_packages.id = 1` (`package_name = 'test'`, `payment_type = 'Installment'`, `contract_amount = 30.00`, `total_payable = 30.00`).
   - Mutated at `2026-11-24 07:29:18` to `remaining_balance = 0.00`, `status = 'COMPLETED'`, while `amount_paid` remained `0.00` (exposing Defect #2 below).
3. **`package_payments` (`id = 3`)**:
   - `tenant_id = 1`, `branch_id = 1`, `patient_package_id = 1`, `visit_id = 25`, `invoice_id = 5`, `payment_transaction_id = NULL`
   - `amount_paid = 30.00`, `previous_balance = 30.00`, `new_balance = 0.00`, `payment_method = 'cash'`, `status = 'completed'`, `recorded_by_user_id = 1`
   - `remarks = 'Collected during clinical encounter completion #25'`, `created_at = '2026-11-24 07:29:18'`
4. **`invoices` (`id = 5`) & `invoice_items` (`id = 3`)**:
   - `invoice_number = 'INV-20261124-0001'`, `patient_id = 3`, `doctor_id = 1`, `visit_id = 25`, `queue_ticket_id = 12`
   - `invoice_status = 'finalized'`, `payment_status = 'paid'`, `subtotal = 30.00`, `total_amount = 30.00`, `amount_paid = 30.00`, `balance_due = 0.00`
   - `invoice_items.id = 3`: `source_type = 'package'`, `source_id = 3`, `service_name_snapshot = 'test Installment'`, `unit_price_snapshot = 30.00`, `line_total = 30.00`
5. **`payment_transactions` (`id = 3`)**:
   - `invoice_id = 5`, `payment_number = 'PAY-20261124-0001'`, `action = 'payment'`, `amount = 30.00`, `payment_method = 'cash'`
   - `previous_payment_status = 'unpaid'`, `new_payment_status = 'paid'`, `recorded_by_user_id = 1`
   - `reason = 'Doctor Chair Visit Checkout'`, `notes = 'Recorded at clinical encounter completion'`, `created_at = '2026-11-24 07:29:18'`
6. **`security_audit_events` (`id = 4451`)**:
   - `actor_type = 'user'`, `actor_id = 1`, `action = 'clinical_encounter.completed'`, `resource_type = 'patient_visit'`, `resource_id = 25`
   - `context = {"visit_id": 25, "branch_id": 1, "patient_id": 3, "total_paid": 30, "balance_due": 0, "total_billed": 30, "follow_up_decision": "none"}`

---

## 3. Root Causes Identified & Code Repairs Applied

### Defect 1 (Primary Cause of `INV-20261124-0001`): Auto-Checked & Pre-Filled Payment in `CompleteVisitModal.tsx`
- **File**: [resources/js/Components/Clinical/CompleteVisitModal.tsx](file:///home/zendrick/projects/Clinic/resources/js/Components/Clinical/CompleteVisitModal.tsx)
- **Root Cause**:
  When `CompleteVisitModal` opened, its `useEffect` ran:
  ```tsx
  const hasTreatBal = visitTotals.balance > 0;
  setRecordPaymentNow(hasTreatBal);
  setPaymentAmount(hasTreatBal ? String(visitTotals.balance) : '0');

  if (hasActivePackage && packageBalance > 0 && !hasTreatBal) {
      setRecordPackagePayment(true);
      setPackagePaymentAmount(String(Math.min(1000, packageBalance)));
  }
  ```
  Because Patient `#3` had an active installment package (`test`, `remaining_balance = ₱30.00`) and zero treatment ledger rows (`hasTreatBal = false`), opening the "Complete Visit" modal **silently checked `recordPackagePayment = true` and pre-filled `₱30.00`**. When the clinician clicked **"Finalize & Complete Visit"** to discharge the patient from the chair, the modal submitted `package_payment_amount: 30` to `POST /app/clinical/encounters/25/complete`.
- **Repair Applied**:
  - `recordPaymentNow` and `recordPackagePayment` now strictly default to **`false`** with empty amount inputs (`''`) both on initial mount and whenever the modal opens.
  - Unchecking either checkbox immediately clears its amount input.
  - A payment payload is transmitted ONLY when the clinician explicitly checks the opt-in checkbox and enters a valid positive payment amount.

### Defect 2: `CompleteClinicalEncounterAction.php` Package Accounting Desynchronization
- **File**: [app/Domains/Clinical/Actions/CompleteClinicalEncounterAction.php](file:///home/zendrick/projects/Clinic/app/Domains/Clinical/Actions/CompleteClinicalEncounterAction.php)
- **Root Cause**:
  When a package installment payment was recorded during visit completion:
  1. `$patientPackage->remaining_balance` was decremented, but `$patientPackage->amount_paid` was **never incremented** (leaving `amount_paid = 0.00` while `remaining_balance = 0.00` and `status = 'COMPLETED'`).
  2. `$packagePaymentRecord->payment_transaction_id` was never linked to the created `PaymentTransaction`.
- **Repair Applied**:
  - Increments `$patientPackage->amount_paid = round((float) $patientPackage->amount_paid + $actualPkgPay, 2);` and sets `$patientPackage->completed_at = now();` upon full settlement.
  - Links `$packagePaymentRecord->payment_transaction_id` to the created `PaymentTransaction` record.
  - Ensures `$paymentStatus` is `'UNPAID'` whenever `$totalPaid == 0`.

### Defect 3: Zero-Amount / Unpaid Invoices Falsely Marked `'paid'` (`PAID`)
- **Files**:
  - [app/Domains/Billing/Actions/CreateInvoiceFromVisitAction.php](file:///home/zendrick/projects/Clinic/app/Domains/Billing/Actions/CreateInvoiceFromVisitAction.php)
  - [resources/js/Components/Billing/BirOfficialReceiptDocument.tsx](file:///home/zendrick/projects/Clinic/resources/js/Components/Billing/BirOfficialReceiptDocument.tsx)
  - [resources/js/Pages/Billing/InvoiceShow.tsx](file:///home/zendrick/projects/Clinic/resources/js/Pages/Billing/InvoiceShow.tsx)
- **Root Cause**:
  - `CreateInvoiceFromVisitAction.php` had `elseif ($totalAmount == 0) { $paymentStatus = 'paid'; }`, which marked zero-amount consultation visits (`INV-20261122-0001`, `INV-20261122-0002`) as `paid` in MySQL despite having `₱0.00` paid and zero payment transactions.
  - `BirOfficialReceiptDocument.tsx` and `InvoiceShow.tsx` evaluated `const isFullyPaid = !isVoided && (normalizedPaymentStatus === 'paid' || balanceDue <= 0);`, stamping `PAID` whenever `balanceDue <= 0` even if `totalPaid === 0`.
- **Repair Applied**:
  - Removed the `$totalAmount == 0 => 'paid'` branch in `CreateInvoiceFromVisitAction.php`. An invoice is `'paid'` **only if** `$totalAmount > 0 && $combinedTotalPaid >= $totalAmount && $combinedTotalPaid > 0`.
  - Updated `BirOfficialReceiptDocument.tsx` and `InvoiceShow.tsx` so `isFullyPaid` requires `safeTotal > 0 && safePaid > 0 && safePaid >= safeTotal`.

### Defect 4: Authoritative Transaction-Backed Verification in `BillingInvoiceController::transformInvoice`
- **File**: [app/Http/Controllers/Web/BillingInvoiceController.php](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/BillingInvoiceController.php)
- **Root Cause**:
  `transformInvoice()` previously passed raw `amount_paid` and `payment_status` columns directly to the receipt view without cross-checking the loaded `PaymentTransaction` ledger (`action = 'payment'` minus `action = 'refund'` / `'void'`).
- **Repair Applied**:
  - Enforces the core financial invariant:
    $$\text{Amount Paid} = \max\left(0, \sum \text{Verified Payment Transactions} - \sum \text{Refund/Void Transactions}\right)$$
  - Dynamically derives `amount_paid`, `total_paid`, `balance_due`, and `payment_status` (`unpaid`, `partial`, `paid`, `void`) from verified `PaymentTransaction` records whenever `payments` is loaded.

---

## 4. Financial Incident Automated Test Matrix (Tests A through J)

All 10 mandatory financial scenarios are implemented in [tests/Feature/FinancialIntegrityIncidentTest.php](file:///home/zendrick/projects/Clinic/tests/Feature/FinancialIntegrityIncidentTest.php):

| Test ID | Scenario Description | Expected Financial State | Status |
|---|---|---|---|
| **Test A** | Create `₱30.00` invoice without payment | `amount_paid = ₱0.00`, `balance_due = ₱30.00`, `payment_status = unpaid`, `0` payment transactions | **PASS** |
| **Test B** | Complete visit with active `₱30.00` `test (Installment)` package without submitting payment (exact reproduction of `INV-20261124-0001`) | `amount_paid = ₱0.00`, `package.remaining_balance = ₱30.00`, `payment_status = UNPAID`, `show_receipt = false`, `0` payment transactions | **PASS** |
| **Test C** | Submit `₱10.00` installment / partial payment against `₱30.00` balance | `amount_paid = ₱10.00`, `balance_due = ₱20.00`, `payment_status = partial` (`PARTIALLY PAID`) | **PASS** |
| **Test D** | Submit remaining `₱20.00` installment / payment | `amount_paid = ₱30.00`, `balance_due = ₱0.00`, `payment_status = paid` (`PAID`), package `COMPLETED` | **PASS** |
| **Test E** | Submit failed/invalid payment (`₱0.00` or `₱50.00` overpayment exceeding `₱30.00`) | Rejected with `HTTP 422`, `amount_paid = ₱0.00`, `balance_due = ₱30.00`, `payment_status = unpaid` | **PASS** |
| **Test F** | Unconfirmed / unsubmitted payment request | `amount_paid = ₱0.00`, `balance_due = ₱30.00`, `payment_status = unpaid` | **PASS** |
| **Test G** | Submit duplicate payment request (same `reference_number`, same `idempotency_key`, or rapid 15s retry) | Duplicate rejected with `HTTP 422`; strictly `1` `PaymentTransaction` allocation exists | **PASS** |
| **Test H** | View, print, and query receipt/billing summary without payment | Read-only operations; `amount_paid = ₱0.00`, `balance_due = ₱30.00`, `payment_status = unpaid` unchanged | **PASS** |
| **Test I** | Attempt to manipulate frontend amount/status values (`payment_status = 'paid'`, `amount_paid = 30`, or staff fee tampering) | Tampered fee rejected with `403`, overpayment rejected with `422`, injected invoice status ignored (`unpaid`) | **PASS** |
| **Test J** | Refund / void a paid `₱30.00` package installment invoice (`POST /app/billing/invoices/{id}/void`) | Creates immutable `refund` `PaymentTransaction`, marks invoice `void`, voids `PackagePayment`, and restores `PatientPackage` `remaining_balance` to `₱30.00` (`ACTIVE`) | **PASS** |
