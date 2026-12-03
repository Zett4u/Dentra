# Phase 10D — 38: Dry-Run Reconciliation Report (`Tenant #27`)

- **Rehearsal Database:** Restored verbatim copy of `dentra_staging_db.sql.gz` (`PHASE10D-PRE-REPAIR-20261203T100000Z`) + verified Legacy V1 snapshot `source_dominguez_db.sql.gz` (`PHASE9-DOMINGUEZ-20261203T080000Z`)
- **Fail-Closed Verification:** Both `dentra:reconcile-phase10c` and `dentra:reconcile-invoice-statuses` default safely to dry-run whenever `--apply` is omitted (`--dry-run` also supported).

---

## 1. Dry-Run Command A Output (`dentra:reconcile-phase10c`)

Command:
```bash
php artisan dentra:reconcile-phase10c --tenant=27 --branch=29 --source=/tmp/p10d_source.sql.gz --json
```
Result:
```json
{
    "mode": "dry_run",
    "tenant_id": 27,
    "tenant_name": "Dominguez Dental Aesthetic",
    "batch": "PHASE10C-DOMINGUEZ-RECONCILE",
    "missing_session_ledgers_to_insert": 34,
    "missing_tooth_records_to_insert": 16,
    "existing_ledgers_paid_to_backfill": 46,
    "treatment_plan_items_to_insert": 220,
    "ledger_paid_delta_total": 67675,
    "audit_event_id": null
}
```

## 2. Dry-Run Command B Output (`dentra:reconcile-invoice-statuses`)

Command:
```bash
php artisan dentra:reconcile-invoice-statuses --tenant=27 --invoice-ids=58,110 --json
```
Result:
```json
{
    "tenant_id": 27,
    "dry_run": true,
    "invoice_changes_count": 2,
    "transaction_status_updates_count": 2,
    "audit_event_id": null,
    "invoice_changes": [
        {
            "invoice_id": 58,
            "invoice_number": "INV-20260827-5694",
            "previous_payment_status": "unpaid",
            "new_payment_status": "partial",
            "total_amount": 2800,
            "verified_paid": 2000,
            "balance_due": 800
        },
        {
            "invoice_id": 110,
            "invoice_number": "INV-20261001-5571",
            "previous_payment_status": "unpaid",
            "new_payment_status": "paid",
            "total_amount": 400,
            "verified_paid": 400,
            "balance_due": 0
        }
    ],
    "transaction_status_updates": [
        {
            "transaction_id": 53,
            "invoice_id": 58,
            "payment_number": "PAY-LEG-000004",
            "previous_new_payment_status": "",
            "updated_new_payment_status": "partial"
        },
        {
            "transaction_id": 80,
            "invoice_id": 110,
            "payment_number": "PAY-LEG-000031",
            "previous_new_payment_status": "",
            "updated_new_payment_status": "paid"
        }
    ]
}
```

**Post-Dry-Run Mutation Check:** `ledgers=55`, `paid>0=0`, `plans=0`, `inv110=unpaid` — confirmed **zero database writes**.

---

## 3. Rehearsal Execution, Idempotency & Rollback Proof (Restored Staging Copy)

Executed `--apply` on the throwaway copy of `dentra_staging` (`clinic_v2_phpunit_p10d_rehearsal`, dropped on exit):
- **Apply Output:** `+34` card-only ledger rows, `+16` FDI tooth rows, `+46` ledger `paid_amount` backfills (`+₱67,675.00`), `+220` `treatment_plan_items`, `+2` invoice status fixes (`#58 -> partial`, `#110 -> paid`).
- **Second `--apply` (Idempotency):** `0` inserts, `0` tooth rows, `0` ledger backfills, `0` plan items, `0` invoice/transaction changes, `0` duplicate crosswalks (`1,432` unique total).
- **`PatientFinancialSummaryService` across all `201` patients:** Catch during rehearsal found & fixed `$visitLedgerPaidCents[0]` double-counting `₱52,025.00` on `visit_id = null` rows! Re-verified final output across all `201` patients: `idx_fee = 137,590`, `idx_disc = 14,750`, `idx_net = 122,840`, `idx_paid = 119,700`, `idx_bal = 3,140`, `bill_tot = 466,665`, `bill_paid = 463,525`, `bill_due = 3,140`, `pkg_rem = 541,200`, `tot_out = 544,340`, `false_credit_with_debt = 0`, `plan_items = 220`, `plan_active_est = 26,370`.
- **Rollback Verification:** Restored throwaway copy cleanly back to `ledgers=55, paid>0=0, plans=0, teeth=16, crosswalks=1162, inv110=unpaid`.
