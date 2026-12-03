# Phase 10C — 32: Invoice, Payment & Package Consistency

---

## 1. Invoice & Payment Transaction Parity (`100` Invoices, `58` Payment Transactions)

| Group | Count | Total Fees (PHP) | Verified Paid (PHP) | Balance Due (PHP) | Notes |
|---|---:|---:|---:|---:|---|
| Itemized Service Invoices (`invoice_items = 120`) | `61` (`6` at `₱0.00`, `4` unpaid/partial, `51` paid) | `₱297,040.00` | `₱293,900.00` | `₱3,140.00` | `0` item sum vs `total_amount` mismatches; `0` payment transaction sum vs `amount_paid` mismatches. |
| Header-Only Legacy Paid Invoices (`INV-PKG-*` / no child TX) | `39` | `₱169,625.00` | `₱169,625.00` | `₱0.00` | Valid V1 historical settlement records (`payment_status='paid'`); no synthetic transactions fabricated (`Invoice::resolvedVerifiedPaid()` preserves `amount_paid`). |
| Zero-Value Finalized Invoices (`#70,#73,#77,#79,#83,#85`) | `6` | `₱0.00` | `₱0.00` | `₱0.00` | Fixed across `Invoice::resolveCanonicalPaymentStatus()`, `BillingInvoiceController`, `PatientProfileService`, `InitializeClinicalEncounterAction` (DCC), `InvoiceShow.tsx`, Dashboard & Reports. |
| **Invoice `#56` (`V2 id = 110`, `INV-20261001-5571`)** | `1` | `₱400.00` | `₱400.00` | `₱0.00` | Matches dropped `treatment_session_items#39` (`O Tooth 11`). DB `payment_status='unpaid'` -> canonical **`'paid'`** (pending `dentra:reconcile-invoice-statuses --tenant=27 --invoice-ids=58,110` apply). |
| **Invoice `#4` (`V2 id = 58`, `INV-20260827-5694`)** | `1` | `₱2,800.00` | `₱2,000.00` | `₱800.00` | Partial payment (`₱2,000` tx paid). DB `payment_status='unpaid'` -> canonical **`'partial'`** (pending approval). |
| **All Invoices Combined** | **`100`** | **`₱466,665.00`** | **`₱463,525.00`** | **`₱3,140.00`** | **`0.00` Delta vs Legacy V1.** |

---

## 2. Package Contract, Payments & ₱1,000 Variance Investigation (`22` Packages, `37` Payments)

| Category | Count | Contract (PHP) | Remaining (PHP) | Verified Findings |
|---|---:|---:|---:|---|
| Active Packages (`status = 'ACTIVE'`) | `20` | `₱674,400.00` | **`₱541,200.00`** | `2` packages (`#13` `₱1,000`, `#15` `₱5,000`) hold `draft` payments totaling `₱6,000`. `PatientFinancialSummaryService` previously subtracted `'draft'` rows -> fixed to exclude `'draft'` & `'voided'`. |
| Completed Packages (`status = 'COMPLETED'`) | `2` (`#7`, `#9`) | `₱40,000.00` | `₱0.00` | Legacy `#9` (`patient_packages#2`): `₱20k` contract, `₱20k` paid. Legacy `#7` (`v2_pid=126`, source `patient_package_id=1`): **`₱1,000.00` Source Overpayment Variance** verified directly in V1 `package_payments`: payment `#1` (`₱1,000`), `#2` (`₱19,000`, `new_balance=0`), `#3` (`₱1,000`, `previous_balance=0 -> new_balance=0`). |
| **Total Package Contracts** | **`22`** | **`₱714,400.00`** | **`₱541,200.00`** | **Source exception preserved verbatim; zero invented adjustments or negative balances.** |

---

## 3. Reversal / Void & Duplicate Collection Verification

- `ClinicAdminWorkspaceService` (`buildDashboardOverview` + `getReportsData`): fixed so `'refund'`, `'void'`, and `'reversal'` `PaymentTransaction` rows are subtracted from `'payment'` collections (matching `Invoice::resolvedVerifiedPaid()`).
- `BillingInvoiceController::index()`: fixed KPI `$summary` (`total_billed`, `total_collected`, `total_outstanding`, `unpaid_count`, `paid_count`, `void_count`) to compute from `resolvedVerifiedPaid()` & `resolveCanonicalPaymentStatus()`.
- `RecordPaymentTransactionAction` blocks any payment exceeding canonical verified balance (`INV-20261001-5571` returns HTTP `422` when `₱0.00` due).
