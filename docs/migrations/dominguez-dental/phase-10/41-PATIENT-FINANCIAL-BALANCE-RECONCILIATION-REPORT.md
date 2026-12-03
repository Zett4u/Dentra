# Phase 10D — 41: Patient Financial Reconciliation Report (`201` Patients)

**Single Authoritative Domain Service:** `App\Domains\Billing\Services\PatientFinancialSummaryService`

- **Environment Distinction:** Post-10D column reflects **isolated rehearsal** against a throwaway restore of `PHASE10D-PRE-REPAIR-20261203T100000Z`; live `dentra_staging` remains pre-10D (`ledgers=55`, `paid>0=0`, `has_plan_table=no`), live browser acceptance is **`NOT VERIFIED`**, and production cutover is **`NOT AUTHORIZED`**.

---

## 1. Before vs After Reconciliation Across All `201` Patients (`Tenant #27`)

| Metric | Current Live `dentra_staging` (Pre-10D) | Verified Post-10D Rehearsal (`201` Patients) | Expected Target | Match? |
|---|---:|---:|---:|---|
| Patients Checked | `201` | `201` | `201` | **EXACT** |
| Ledger Gross Fee (`index_card_totals.fee`) | `₱79,515.00` | **`₱137,590.00`** | `₱137,590.00` | **EXACT** |
| Ledger Discount (`index_card_totals.discount`) | `₱8,700.00` | **`₱14,750.00`** | `₱14,750.00` | **EXACT** |
| Ledger Net (`index_card_totals.net`) | `₱70,815.00` | **`₱122,840.00`** | `₱122,840.00` | **EXACT** |
| Ledger Paid (`index_card_totals.paid`) | `₱0.00` *(BUG)* | **`₱119,700.00`** | `₱119,700.00` | **EXACT** |
| Ledger Balance (`index_card_totals.balance`) | `₱70,815.00` *(BUG)* | **`₱3,140.00`** | `₱3,140.00` | **EXACT** |
| Billing Total Invoiced (`billing_totals.total`) | `₱466,665.00` | **`₱466,665.00`** | `₱466,665.00` | **EXACT** |
| Billing Verified Paid (`billing_totals.paid`) | `₱463,525.00` | **`₱463,525.00`** | `₱463,525.00` | **EXACT** *(fixed `visit_id=null` deduplication!)* |
| Billing Balance Due (`billing_totals.balance_due`) | `₱3,140.00` | **`₱3,140.00`** | `₱3,140.00` | **EXACT** |
| Active Package Remaining (`package_remaining_balance`) | `₱535,200.00` *(BUG)* | **`₱541,200.00`** | `₱541,200.00` | **EXACT** |
| Combined Patient `total_outstanding` | **`₱606,015.00`** *(BUG)* | **`₱544,340.00`** | **`₱544,340.00`** | **EXACT** |
| False `'CREDIT'` Patients Owing Money | `5` patients | **`0`** | `0` | **EXACT** |
| Separate Treatment Plan Active Estimate | `0` | **`₱26,370.00`** | Separate non-debt estimate | **EXACT** |

---

## 2. Canonical Calculation Hardening Implemented

1. Fixed `visit_id = NULL` paid deduplication in `PatientFinancialSummaryService::forPatients()` so card-only ledger rows + standalone service invoices never double-count `billing_totals.paid` (`₱515,550` -> `₱463,525`).
2. Excluded `package_payments.status = 'draft'` (`₱6,000.00` on packages `#13` & `#15`) and `'voided'` from active package deductions (`₱535,200` -> `₱541,200`).
3. Excluded `VisitTreatmentLedger::isNonCollectibleStatus()` (`cancelled`, `planned`, `scheduled`, `archived`) from collectible clinical charges/debt.
4. Enforced invariant: whenever `totalOutstandingCents > 0`, `financial_status` is strictly `'PARTIALLY PAID'` or `'UNPAID'` (eliminating false `'CREDIT'` on `5` patients).
