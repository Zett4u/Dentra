# Phase 10B — 24: Remediation & Change Log

- **Repository:** `/home/zendrick/projects/Clinic`
- **Target Staging DB Status:** **Read-Only Inspected (Not Yet Deployed / Mutated Pending Owner Approval)**

---

## 1. Application Code Changes (Local Repository)

| File | Summary of Minimal Change |
|---|---|
| `app/Models/Invoice.php` | Added `resolvedVerifiedPaid()`, `resolveCanonicalPaymentStatus(...)`, and `canonicalPaymentStatus()` as the single source of truth. |
| `app/Http/Controllers/Web/BillingInvoiceController.php` | Updated `index()` SQL filters (`unpaid`, `partial`, `paid`) & KPI `unpaid_count`/`paid_count` to match financial `balance_due` parity with Dashboard/Reports; updated `export()` CSV to eager load `payments` and write `$inv->canonicalPaymentStatus()`; updated `transformInvoice()` to use `resolvedVerifiedPaid()` & `resolveCanonicalPaymentStatus(...)` (fixes `#56`, `#4`, `6` `₱0.00` invoices, and header-only package list rows). |
| `app/Domains/Patient/Services/PatientProfileService.php` | Replaced inline payment-status ternary with `$inv->resolvedVerifiedPaid()` and `Invoice::resolveCanonicalPaymentStatus(...)` (fixes `₱0.00` invoices & guarantees 1:1 parity with `BillingInvoiceController`). |
| `app/Domains/Billing/Actions/RecordPaymentTransactionAction.php` | Hardened duplicate payment guard to reject whenever `(float) $lockedInvoice->balance_due <= 0.0` (regardless of stale `payment_status` string) and derive `$newStatus` canonically. |
| `app/Domains/Export/Services/TenantDataExportService.php` | Eager-loaded `payments` on invoice query and exported `$inv->canonicalPaymentStatus()`. |
| `app/Domains/Migration/Services/LegacyMigrationService.php` | Derived canonical `payment_status` during invoice writes via `Invoice::resolveCanonicalPaymentStatus(...)` while preserving preflight anomaly flags (`LEGACY_PARTIAL_STATUS_FULLY_PAID_TX`), and replaced empty `""` `previous_payment_status`/`new_payment_status` values on imported `PaymentTransaction` rows with validated defaults. |
| `resources/js/Pages/Billing/InvoiceShow.tsx` | Fixed `isFullyPaid` check for `safeTotal <= 0.001` finalized/paid zero-value invoices so badge renders `Paid` and hides `Record Payment`. |
| `app/Console/Commands/ReconcileInvoiceStatusesCommand.php` | Created reversible, `--tenant`-required, `--invoice-ids`-scopable, `--dry-run` / `--rollback` Artisan command (`dentra:reconcile-invoice-statuses`). Never alters amounts, timestamps, or header-only invoices without child transactions; stores full before/after map in `security_audit_events`. |

---

## 2. Read-Only Staging Dry-Run Preview (`dentra_staging` `Tenant #27`)

Executed read-only against live `dentra_staging` (`invoices = 100`, `payment_transactions = 58` unchanged):

```json
[
  {
    "id": 58,
    "invoice_number": "INV-20260827-5694",
    "db_status": "unpaid",
    "canonical_status": "partial",
    "total": 2800,
    "tx_net": 2000,
    "balance_due": 800
  },
  {
    "id": 110,
    "invoice_number": "INV-20261001-5571",
    "db_status": "unpaid",
    "canonical_status": "paid",
    "total": 400,
    "tx_net": 400,
    "balance_due": 0
  }
]
```

- **Header-Only Paid Invoices (`39` rows):** `0` rows selected/touched (tx count = `0`, excluded cleanly).
- **Approved Scoped Staging Execution Commands (Pending Owner Authorization & Staging Deploy + DB Backup):**
  1. `php artisan dentra:reconcile-invoice-statuses --tenant=27 --invoice-ids=58,110 --dry-run --json`
  2. `php artisan dentra:reconcile-invoice-statuses --tenant=27 --invoice-ids=58,110 --json`
  3. Reversible rollback if needed: `php artisan dentra:reconcile-invoice-statuses --tenant=27 --rollback --audit-id=<returned_audit_id>`
