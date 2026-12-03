# Phase 10B — 22: Ledger & Payment Status Root-Cause Analysis

- **Investigation Date (PHT):** `2026-12-03`
- **Target Staging System:** `https://clinicstaging.xoftwarex.com` (`dentra_staging` `Tenant #27`, `Branch #29`, Batch `PHASE9-DOMINGUEZ-20261203T081000Z`)
- **Investigation Mode:** Read-only code inspection + live `dentra_staging` container/HTTP kernel queries

---

## 1. Direct Answer to Owner Question (Invoice #56 & Invoice #4 in Patient Ledger)

> *"When you say the ledger is mismatched, do you mean the patient's individual ledger shows Invoice #56 as unpaid, or does it show the ₱400 payment missing entirely?"*

**Observed Live Behaviour on `dentra_staging` (`patient_id = 137`, `Invoice #56` / V2 `id = 110`):**
- On the **Patient Workspace Billing Tab (`/app/patients/137` -> `PatientProfileService::getProfile`)**, the `₱400.00` payment (`PAY-LEG-000031`, `LEGACY-TX-31`, `cash`, `2026-10-01 17:45:05`) **is NOT missing**, and the derived `billing` row displays `payment_status = "paid"`, `amount_paid = 400`, `balance_due = 0`.
- On **Patient `#125` (`/app/patients/125`, `Invoice #4` / V2 `id = 58`)**, the `₱2,000.00` payment (`PAY-LEG-000004`, `LEGACY-TX-4`, `cash`, `2026-08-27 12:33:34`) **is NOT missing**, and the derived `billing` row displays `payment_status = "partial"`, `amount_paid = 2000`, `balance_due = 800`.
- **Where the system IS broken/mismatched (4 verified defects across DB, SQL filters, CSV export, zero-value transform, and package-invoice list hydration):**
  1. **Database & Importer Raw Status Trust (`LegacyMigrationService.php:2674-2677`, `2833-2834`):** Importer accepted raw Legacy V1 `invoices.payment_status` strings (`""` -> fallback `'unpaid'` on `#56`; `'unpaid'` on `#4`) and blank `payment_transactions.new_payment_status = ""` instead of resolving canonical status against verified `derived_paid` / `derived_balance`. Result: `dentra_staging` DB stores `payment_status = 'unpaid'` on both `#110` (`#56`) and `#58` (`#4`).
  2. **Billing Index SQL Filters & KPIs Read Raw DB `payment_status` (`BillingInvoiceController.php:97-103, 220-221`):**
     - `GET /app/billing?status=unpaid` returned `5` invoices including **`#110` (`INV-20261001-5571` / `#56`)**, even though `#110` rendered `PAID` / `₱0.00` balance!
     - `GET /app/billing?status=paid` returned `95` invoices and **excluded `#110` (`#56`)**.
     - `summary.unpaid_count = 5` conflicted with Dashboard & Reports (`ClinicAdminWorkspaceService.php:476`: `open_invoices_count = 4`, using `balance_due > 0`).
  3. **CSV & Portability Exports Read Raw DB `payment_status` (`BillingInvoiceController.php:191`, `TenantDataExportService.php:380`):** Both exports output `UNPAID` for `#56` (`#110`) and `#4` (`#58`).
  4. **Zero-Value Finalized Invoices Transformed to `unpaid` (`BillingInvoiceController.php:1277`, `PatientProfileService.php:310`, `InvoiceShow.tsx:185`):** All three checked `$verifiedPaid <= 0` *before* checking `$totalAmount == 0` / `$balanceDue == 0`, flipping the `6` legitimate `₱0.00` finalized invoices (`#70, #73, #77, #79, #83, #85`) from DB `'paid'` to UI **`UNPAID`** and leaving `Record Payment` visible on zero-balance invoices in `InvoiceShow.tsx`.
  5. **Empty Eager-Loaded Payments Bug on `Billing/Index` (`BillingInvoiceController.php:1261`):** Checked `if ($inv->relationLoaded('payments'))` without `&& $inv->payments->isNotEmpty()`, zeroing out `$verifiedPaid` on any relation-loaded invoice with `0` child `payment_transactions` (the `33` header-only `INV-PKG-*` invoices).

---

## 2. Live Database vs UI Parity Snapshot (Before Deployment/DB Remediation)

| Invoice | DB `payment_status` | DB Paid / Due | `Billing/Index` Row | `?status=unpaid` | `?status=paid` | Patient Workspace (`BillingTab`) | Reports (`open_invoices_count`) | CSV Export |
|---|---|---|---|---|---|---|---|---|
| **#56** (`V2 id=110`, `₱400`) | `unpaid` | `400` / `0` | `paid` | **Included (BUG)** | **Excluded (BUG)** | `paid` (`PAY-LEG-000031`) | Excluded (`4` open) | **`UNPAID` (BUG)** |
| **#4** (`V2 id=58`, `₱2,800`) | `unpaid` | `2,000` / `800` | `partial` | Included (`open`) | Excluded | `partial` (`PAY-LEG-000004`) | Included (`4` open) | **`UNPAID` (BUG)** |
| **#7, #17, #20** (`₱2,340`) | `unpaid` | `0` / `2,340` | `unpaid` | Included (`open`) | Excluded | `unpaid` (`0` tx) | Included (`4` open) | `UNPAID` |
| **#70,#73,#77,#79,#83,#85** (`₱0`) | `paid` | `0` / `0` | **`unpaid` (BUG)** | Excluded | Included | **`unpaid` (BUG)** | Excluded | `PAID` |
| **33 `INV-PKG-*`** (`₱169,625`) | `paid` | `169,625` / `0` | *Zeroed if eager empty (BUG fixed)* | Excluded | Included | `paid` (`header-only`) | Excluded | `PAID` |

---

## 3. Clinical Index Card Observation (Non-Invoice Scope Note)

For Patient `#125` (`Visit #60` = `#4`, `Visit #83` = `INV-20260917-7286`), Legacy V1 `visit_treatment_ledger` rows did not store historical `paid_amount` allocations (`paid_amount = 0.00`), so `index_card` rows display historical `paid_amount = 0` separate from `invoices` (`billing_totals.paid = 74,400`, `balance_due = 800`). No clinical ledger payment rows were altered or synthesized in this phase.
