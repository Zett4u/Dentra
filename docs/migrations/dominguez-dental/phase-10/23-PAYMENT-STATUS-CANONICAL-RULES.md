# Phase 10B — 23: Canonical Payment Status Rules

- **Effective Architecture Rule:** Centralized in `App\Models\Invoice::resolveCanonicalPaymentStatus(...)`, `Invoice::resolvedVerifiedPaid()`, and `Invoice::canonicalPaymentStatus()`.

---

## 1. Canonical Integer-Cents Classification Rule

Let:
- `invoice_status` normalized lowercase
- `totalCents = max(0, round(total_amount * 100))`
- `paidCents = max(0, round(verifiedPaid * 100))`
  - Where `verifiedPaid` sums `action = 'payment'` minus `action IN ('refund', 'void')` when child `payment_transactions` exist, or preserves `invoices.amount_paid` when zero child `payment_transactions` exist (preserving legacy `33` header-only `INV-PKG-*` settlements).

| Precedence | Condition | Canonical Status | Database Schema Supported Value | Billing Display / Action Rule |
|---:|---|---|---|---|
| `1` | `invoice_status IN ('void', 'voided')` | `void` | `void` *(or `invoice_status = 'void'`)* | Voided badge; `balance_due = 0.00`; no payment actions |
| `2` | `paidCents > totalCents && paidCents > 0` | `credit` | Flagged for review *(credit / overpaid)* | Credit badge; block further payment (`balance_due = 0.00`) |
| `3` | `totalCents === 0` | `paid` *(if `storedStatus === 'paid' \|\| invoice_status === 'finalized'`)*, else `unpaid` | `paid` / `unpaid` | Settled `₱0.00` finalized invoices show `PAID` with **no** `Record Payment` action |
| `4` | `paidCents >= totalCents` (`balance_due <= 0.00`) | `paid` | `paid` | `PAID` badge; `balance_due = 0.00`; hide `Record Payment`; API returns `HTTP 422` on duplicate collection |
| `5` | `paidCents > 0 && paidCents < totalCents` (`balance_due > 0.00`) | `partial` | `partial` | `PARTIAL` / `PARTIALLY PAID` badge; collectible remaining balance = `total - verifiedPaid` |
| `6` | `paidCents === 0 && totalCents > 0` | `unpaid` | `unpaid` | `UNPAID` badge; collectible balance = `total` |

---

## 2. Query & Reporting Parity Alignment

To guarantee **100% alignment** across Billing Index, Status Filter Tabs, CSV Export, Patient Workspace (`BillingTab`), Tenant Data Export, Dashboard KPIs, and Reports:
- **Open Receivables Filter / KPI (`unpaid_count`, `open_invoices_count`):** `invoice_status NOT IN ('void', 'voided') AND balance_due > 0` (`4` open invoices on Dominguez `Tenant #27`: `#4`, `#7`, `#17`, `#20`, totaling `₱3,140.00`).
- **Partial Subset Filter (`status=partial`):** `invoice_status NOT IN ('void', 'voided') AND balance_due > 0 AND amount_paid > 0` (`1` invoice: `#4`).
- **Settled Invoices Filter / KPI (`paid_count`):** `invoice_status NOT IN ('void', 'voided') AND balance_due <= 0 AND (total_amount > 0 OR invoice_status = 'finalized' OR payment_status = 'paid')` (`96` invoices on Dominguez `Tenant #27`, including `#56`, `33` `INV-PKG-*`, and `6` `₱0.00` finalized invoices).
