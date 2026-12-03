# Phase 10C — 29: Clinical Treatment Ledger Reconciliation

- **Target Model / Table:** `App\Models\VisitTreatmentLedger` (`visit_treatment_ledgers`)
- **Legacy Source Tables:** `treatment_cards` (`47`), `treatment_sessions` (`52`), `treatment_session_items` (`89`), `treatment_plan_items` (`220`)

---

## 1. Exact Discrepancies Identified

1. **Missing `34` Completed Procedures (`18` Sessions Where `visit_id IS NULL`):**
   - Legacy V1 allowed dentists to lock completed treatment sessions (`status = 'locked_completed'`) directly from a patient's Treatment Card (`card_id`) without first creating a `patient_visits` record.
   - `18` sessions -> **`34` `treatment_session_items`** across **`16` patients**:
     - Gross Fee: `₱58,075.00`
     - Discount: `₱6,050.00`
     - Net Amount: `₱52,025.00`
     - Paid Amount (linked `treatment_plan_items.paid`): `₱52,025.00` (`₱0.00` remaining)
   - Cross-check vs Legacy V1 `invoices`: **`16/18`** sessions match an exact same-day no-visit service invoice 1:1 to the cent (including **Session `#27` = `O Tooth 11` ₱400.00 = Invoice `#56` `INV-20261001-5571`**), and the remaining **`2/18`** (`#24`, `#39` for legacy patient `#36`) settle within combined same-day non-visit invoices (`INV-20260926-4167`, `INV-20261114-2894`).
2. **Zeroed `paid_amount` on Existing `55` Visit-Linked Procedures:**
   - `LegacyMigrationService.php:2292` hardcoded `'paid_amount' => 0.00` on all `55` migrated `treatment_session_items`.
   - Verifying all `89` `treatment_session_items` against their `100%`-populated `plan_item_id -> treatment_plan_items.paid` and visit service invoices confirmed:
     - **`84/89`** items have `actual_charged_fee === plan_item.paid` and settled invoices (`46` visit-linked = `₱67,675.00` + `34` unlinked = `₱52,025.00`? Note: `55 - 5 unsettled = 50` rows, `46` with `fee > 0` totaling **`₱67,675.00`** + `4` ₱0.00 rows!).
     - **`5/89`** items (`session_item_id = 2, 3, 6, 7, 9`) have `plan_item.paid = 0.00` AND unpaid service invoices totaling `₱3,140.00` (`#4`, `#7`, `#17`, `#20`).

---

## 2. Reconciled Totals (Before vs Proposed Post-10C)

| Metric (`Tenant #27`) | Pre-10C Staging (`55` rows) | Missing Card-Only (`+34` rows) | Reconciled Post-10C (`89` rows) |
|---|---:|---:|---:|
| Completed Ledger Rows (`visit_treatment_ledgers`) | `55` | `+34` | **`89`** |
| Distinct Patients with Executed Procedures | `25` | `+11` new (`+5` partial) | **`36`** |
| Ledger Gross Fee (`fee`) | `₱79,515.00` | `+₱58,075.00` | **`₱137,590.00`** |
| Ledger Discount (`discount_amount`) | `₱8,700.00` | `+₱6,050.00` | **`₱14,750.00`** |
| Ledger Net Fee (`net`) | `₱70,815.00` | `+₱52,025.00` | **`₱122,840.00`** |
| Ledger Verified Paid (`paid_amount`) | `₱0.00` *(BUG)* | `+₱52,025.00` *(+`₱67,675.00` backfill)* | **`₱119,700.00`** |
| Ledger Unpaid Balance (`net - paid`) | `₱70,815.00` *(BUG)* | `₱0.00` | **`₱3,140.00`** *(Exact Invoice Unpaid Match!)* |
| Valid FDI `patient_tooth_records` | `16` | `+16` | **`32`** |
