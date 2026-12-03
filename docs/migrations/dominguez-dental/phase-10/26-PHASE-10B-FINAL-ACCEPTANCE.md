# Phase 10B — 26: Final Acceptance Report

- **Acceptance Date (PHT):** `2026-12-03`
- **Target System:** `/home/zendrick/projects/Clinic` (Remediated Locally) & `https://clinicstaging.xoftwarex.com` (`dentra_staging` `Tenant #27`, Pre-Deploy / Pre-DB-Sync)
- **Final Classification:** **`PARTIAL`** *(Local application root-cause remediation & automated PHPUnit/Vitest/TypeScript regression suites **PASS**; staging deployment & owner-authorized scoped DB reconciliation for Invoice `#56` & `#4` **PENDING**)*

---

## 1. Required Case Verification Status

| Case / Scope | Local Remediated App + Test Result | Live `clinicstaging.xoftwarex.com` (`dentra_staging`) Current State |
|---|---|---|
| **Invoice #56** (`V2 id=110`, `INV-20261001-5571`, `₱400`, `PAY-LEG-000031`) | `PAID` across Billing Index, Filters, CSV, Patient Workspace Ledger (`PAY-LEG-000031`), InvoiceShow, Dashboard/Reports, & `422` guard (**PASS**) | InvoiceShow & Patient Workspace show `paid` + `PAY-LEG-000031` (`₱400`); **HOWEVER**, pending deploy & DB sync, `?status=unpaid` still returns `#110` (`has_110=YES`), CSV exports `UNPAID`, DB column is `unpaid`. |
| **Invoice #4** (`V2 id=58`, `INV-20260827-5694`, `₱2,800` / `₱2,000` `PAY-LEG-000004` / `₱800` due) | `PARTIAL` across Billing Index, Filters, CSV, Patient Workspace Ledger (`PAY-LEG-000004`), Dashboard/Reports, & cap guard (**PASS**) | InvoiceShow & Patient Workspace show `partial` + `PAY-LEG-000004` (`₱2,000`); DB column & CSV export still say `unpaid` pending deploy & DB sync. |
| **3 Genuinely Unpaid Invoices** (`#7`, `#17`, `#20`, `₱2,340`) | `UNPAID`, `0` tx, `₱2,340.00` due (**PASS**) | `UNPAID`, `0` tx, `₱2,340.00` due (**PASS**) |
| **33 Package + 6 Zero-Value Legacy Paid** (`39` rows) | Preserved header-only paid totals (`0` tx invented); `6` zero-value finalized invoices fixed to render **`PAID`** (**PASS**) | DB preserved untouched; `6` zero-value invoices still render `unpaid` in staging UI pending deploy. |
| **Tenant Totals (`100` inv / `58` tx)** | `₱466,665` billed / `₱463,525` paid / `₱3,140` due (**PASS**) | `₱466,665` billed / `₱463,525` paid / `₱3,140` due (`0` staging DB mutations executed). |

---

## 2. Explicit Patient Ledger Finding Summary

Both Invoice `#56` (`PAY-LEG-000031`, `₱400.00`) and Invoice `#4` (`PAY-LEG-000004`, `₱2,000.00`) **already appear with full transaction details inside the Patient Workspace Billing tab (`/app/patients/137` and `/app/patients/125`)** with canonical `paid` and `partial` statuses; the inconsistency resided in the persisted `invoices.payment_status` DB column (`'unpaid'`), raw-column SQL filtering/counting (`?status=unpaid` returning `#56`), raw-column CSV exports, zero-value invoice `paid` derivation, and relation-loaded package invoice hydration in `BillingInvoiceController`.

---

## 3. Exact Next Steps Required to Promote Phase 10B to `PASS`

1. Owner reviews and approves deploying the local Phase 10B remediation commit(s) to staging (`https://clinicstaging.xoftwarex.com`).
2. Take a fresh `dentra_staging` MySQL backup (`Phase 10B pre-reconcile backup`).
3. Execute the approved tenant-scoped & invoice-scoped command:
   ```bash
   php artisan dentra:reconcile-invoice-statuses --tenant=27 --invoice-ids=58,110 --dry-run --json
   php artisan dentra:reconcile-invoice-statuses --tenant=27 --invoice-ids=58,110 --json
   ```
4. Re-verify `?status=unpaid` (`4` rows, excludes `#110`), `?status=paid` (`96` rows, includes `#110`), CSV export, Patient `#137` / `#125` ledgers, and Dashboard/Reports in a live browser session.
