# Phase 10C — 30: Treatment Plan & History Reconciliation

- **New V2 Table / Model:** `treatment_plan_items` (`App\Models\TreatmentPlanItem`)
- **Legacy Source Tables Inspected:** `treatment_plan_items` (`220` rows across `47` patients), `treatment_history` (`265` rows)

---

## 1. Legacy `treatment_plan_items` Breakdown (`220` Rows)

| Source `status` | Count | Linked to Executed Session (`tsi`) | Linked `visit_id_completed` | Total Standard Fee (PHP) | Classification & Handling in V2 |
|---|---:|---:|---:|---:|---|
| `pending` | `100` | `0` | `0` | `0.00` | Imported as `status = 'pending'`; shown in Patient Treatment Plans (not billed until completed) |
| `scheduled` | `18` | `0` | `0` | `28,770.00` | Imported as `status = 'scheduled'`; includes `7` pre-paid items (`paid = std_fee, balance = 0`) preserved verbatim |
| `completed` | `88` | `88` (`100%`) | `55` (exact visit) + `33` (`null` / card-only) | `136,790.00` | Imported as `status = 'completed'` with `linked_ledger_id` pointing to V2 `visit_treatment_ledgers` row; never creates duplicate debt |
| `cancelled` | `13` | `0` | `0` | `73,000.00` | Imported as `status = 'cancelled'`; excluded from active estimates & debt |
| `''` (blank, `#93`) | `1` | `1` (`session#27` `O Tooth 11`, `#56`) | `0` | `800.00` | Imported as `status = 'archived'`, `raw_legacy_status = ''`, `linked_ledger_id -> tsi #39`, preserving `paid=400, balance=400` ambiguity without guessing |
| **Total** | **`220`** | **`89` (with blank `#93`)** | **`55`** | **`239,360.00`** | **Zero double-counting with `visit_treatment_ledgers` or `total_outstanding`** |

---

## 2. `265` `treatment_history` Rows Audit Verdict

Inspection of all `265` `treatment_history` rows in `source_dominguez_db.sql.gz` confirmed:
- `session_id IS NULL`: `265 / 265` (`100%`).
- `action` breakdown:
  - `procedure_added`: **`220`** (1:1 log of the `220` `treatment_plan_items`)
  - `procedure_updated`: **`32`**
  - `procedure_cancelled`: **`13`** (1:1 log of the `13` `cancelled` `treatment_plan_items`)
- **Verdict:** `treatment_history` does **not** hold missing executed procedures or unbilled charges; it is purely the Legacy Treatment Plan mutation log. Preserved intact in the Phase 9 source archive & audit register.

---

## 3. Canonical Rules Enforced Across Code & UI

1. `VisitTreatmentLedger::isNonCollectibleStatus()` treats `'cancelled'`, `'planned'`, `'scheduled'`, and `'archived'` as **non-collectible** in `PatientFinancialSummaryService`, `InitializeClinicalEncounterAction`, `DigitalIndexCardRepository`, `FollowUpCenterController`, and `TreatmentLedger.tsx`.
2. `PatientProfileService` & `LedgerTab.tsx` render `treatment_plan_items` and `treatment_plan_totals` (`active_estimate`, `pending_count`, `scheduled_count`, `completed_count`) in a clearly labeled **Separate Estimate (Not Billed Until Completed)** section without inflating collectible `total_outstanding`.
3. `OverviewTab.tsx` surfaces active `Treatment Plan Estimate` banner cleanly while keeping `Total Outstanding` strictly equal to deduplicated collectible ledger/invoice + active package balances.
