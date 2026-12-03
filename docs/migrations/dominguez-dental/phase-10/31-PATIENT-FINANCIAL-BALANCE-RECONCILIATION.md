# Phase 10C — 31: Patient Financial Balance Reconciliation (Tenant #27)

- **Canonical Service:** `App\Domains\Billing\Services\PatientFinancialSummaryService`
- **All 201 Imported Patients Audited (`dominguez_cutover_20261203T080000Z` vs `dentra_staging`)**

---

## 1. Tenant-Wide Before vs After Financial Summary (`Tenant #27`)

| Metric across All `201` Patients | Pre-10C Live `dentra_staging` | After Code Fix Only | After Code Fix + `dentra:reconcile-phase10c --apply` |
|---|---:|---:|---:|
| Clinical Ledger Gross Fees (`index_card_totals.fee`) | `₱79,515.00` | `₱79,515.00` | **`₱137,590.00`** *(+34 card-only items)* |
| Clinical Ledger Discounts (`index_card_totals.discount`) | `₱8,700.00` | `₱8,700.00` | **`₱14,750.00`** |
| Clinical Ledger Net (`index_card_totals.net`) | `₱70,815.00` | `₱70,815.00` | **`₱122,840.00`** |
| Clinical Ledger Paid (`index_card_totals.paid`) | `₱0.00` *(BUG)* | `₱0.00` *(awaits data sync)* | **`₱119,700.00`** |
| Clinical Ledger Balance (`index_card_totals.balance`) | `₱70,815.00` *(BUG: `23` patients phantom!)* | `₱70,815.00` *(awaits data sync)* | **`₱3,140.00`** *(Exact Invoice Unpaid Match!)* |
| Billing Invoiced Total (`billing_totals.total`) | `₱466,665.00` | `₱466,665.00` | **`₱466,665.00`** |
| Billing Verified Paid (`billing_totals.paid`) | `₱463,525.00` | `₱463,525.00` | **`₱463,525.00`** |
| Billing Unpaid Balance (`billing_totals.balance_due`) | `₱3,140.00` | `₱3,140.00` | **`₱3,140.00`** |
| Active Package Remaining (`package_remaining_balance`) | `₱535,200.00` *(BUG: deducted ₱6k draft!)* | **`₱541,200.00`** | **`₱541,200.00`** |
| Deduplicated Patient `total_outstanding` | **`₱606,015.00`** *(`+₱61,675` net distortion!)* | `₱612,015.00` *(until ledger paid backfill)* | **`₱544,340.00`** *(`₱3,140` + `₱541,200`)* |
| False `'CREDIT'` Status While Owing Money | `5` patients (`v2_pid: 125,126,142,144,195`) | **`0` patients** | **`0` patients** |
| Active Treatment Plan Estimate (`treatment_plan_totals.active_estimate`) | *Missing* | `₱0.00` | Separate `scheduled`/`pending` estimates (never mixed into debt) |

---

## 2. Canonical Summary Rules Established

1. **Integer-Cents Arithmetic:** All fee, discount, net, paid, balance, and package computations use `PatientFinancialSummaryService::toCents()` / `fromCents()`.
2. **Ledger vs Invoice Anti-Double-Counting:** `total_outstanding` sums standalone unpaid invoices + per-visit `max(visitLedgerBalance, visitInvoiceBalance)` + active package remaining balances.
3. **Never Emit False `'CREDIT'` With Open Debt:** Whenever `totalOutstandingCents > 0`, `financial_status` is strictly `'PARTIALLY PAID'` (if `totalCollectedCents > 0`) or `'UNPAID'`, never `'CREDIT'` or `'PAID'`.
4. **Packages Strictly Exclude `'draft'` and `'voided'` Payments:** Draft package installments (`₱6,000` on `patient_packages` `#13` & `#15`) remain visible as draft records without prematurely lowering `remaining_balance`.
