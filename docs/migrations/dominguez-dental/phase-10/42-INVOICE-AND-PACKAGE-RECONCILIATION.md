# Phase 10D — 42: Invoice & Package Reconciliation

- **Environment Distinction:** Live `dentra_staging` currently still has `invoices#58.payment_status = 'unpaid'` and `invoices#110.payment_status = 'unpaid'`; reconciled DB status updates (`partial` / `paid`) below are verified in **isolated rehearsal** only. Browser acceptance is **`NOT VERIFIED`** and production cutover is **`NOT AUTHORIZED`**.

---

## 1. Target Invoice Status Repairs (`Invoice #110 / #56` & `Invoice #58 / #4`)

| Destination ID | Legacy ID | Invoice Number | Total | Verified TX Paid | Due | Current DB `payment_status` | Reconciled Target Status | Rehearsal TX Backfill |
|---:|---:|---|---:|---:|---:|---|---|---|
| **`110`** | `#56` | `INV-20261001-5571` | `₱400.00` | `₱400.00` (`PAY-LEG-000031`) | `₱0.00` | `unpaid` | **`paid`** | `tx#80` `"" -> "paid"` |
| **`58`** | `#4` | `INV-20260827-5694` | `₱2,800.00` | `₱2,000.00` (`PAY-LEG-000004`) | `₱800.00` | `unpaid` | **`partial`** | `tx#53` `"" -> "partial"` |

- Zero new `payment_transactions` fabricated; `INV-20261001-5571` remains strictly protected from duplicate collection (`HTTP 422` on payment attempt when `balance_due = ₱0.00`).
- `39` legitimate header-only paid invoices (`₱169,625.00`) remain preserved without synthetic transaction rows.
- `6` zero-value finalized invoices (`#70, #73, #77, #79, #83, #85`) classify cleanly as `'paid'` via `Invoice::resolveCanonicalPaymentStatus()`.

---

## 2. Package Contract & Balance Reconciliation (`22` Contracts, `37` Payments)

- **Active Packages (`20`):** `₱674,400.00` contract / **`₱541,200.00` remaining**.
  - Draft installments on `patient_packages` `#13` (`₱1,000.00`) and `#15` (`₱5,000.00`) total `₱6,000.00` and are excluded from collected payments & active balance deductions.
- **Completed Packages (`2` — `#7`, `#9`):** `₱40,000.00` contract / `₱0.00` remaining.
  - **`patient_packages#7` (Legacy `#1`):** `contract_amount = ₱20,000.00`, `remaining_balance = ₱0.00`, `3` completed Legacy V1 payments totaling `₱21,000.00` (`₱1,000` genuine source overpayment preserved verbatim without synthetic refund or negative balance).
