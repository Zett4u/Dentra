# Phase 10D — 40: Treatment Plan & Clinical Ledger Verification

- **Baseline Source:** `PHASE9-DOMINGUEZ-20261203T080000Z` (`47` treatment cards, `52` sessions, `89` session items, `220` plan items, `265` history audit rows)
- **Environment Distinction:**
  - **Isolated Staging-Copy Rehearsal:** **VERIFIED** (`Phase10CDataIntegrityRecoveryTest` + throwaway copy of `PHASE10D-PRE-REPAIR-20261203T100000Z`)
  - **Live `dentra_staging` DB State:** **UNMODIFIED PRE-10D** (`patients=201`, `visit_treatment_ledgers=55`, `paid_amount>0=0`, `patient_tooth_records=16`, `treatment_plan_items=NO_TABLE`)
  - **Live Browser Acceptance:** **`NOT VERIFIED`** | **Production Readiness:** **`NOT AUTHORIZED`** (Legacy V1 remains primary)

---

## 1. Treatment Plan Items (`220` Rows Across `47` Patients)

| Category | Rehearsal / Target Count | Gross / Net Value | Handling Rule Enforced |
|---|---:|---:|---|
| `pending` | `100` | `₱0.00` | Restored into `treatment_plan_items`; informational only |
| `scheduled` | `18` | `₱28,770.00` std / `₱26,370.00` net | Active planned estimate (`₱26,370.00`); `7` pre-paid scheduled items preserve `paid_amount` without creating debt |
| `completed` | `88` | `₱136,790.00` std | Linked to executed `visit_treatment_ledgers` via `linked_ledger_id` & `visit_id_completed`; zero duplicate billing |
| `cancelled` | `13` | `₱73,000.00` std | Excluded from estimates and collectible debt |
| `archived` (`raw_legacy_status=''`, `#93`) | `1` | `₱800.00` std (`₱400.00` paid) | Preserves blank V1 status verbatim (`raw_legacy_status = ''`) and links to Session `#27` item `#39` |
| **Total Reconciled** | **`220`** | — | **220 / 220 (`0` exclusions, `0` synthetic rows)** |

---

## 2. Executed Clinical Ledger Procedures (`89` Rows) & Tooth Records (`32` FDI)

| Metric | Current Live `dentra_staging` | Post-10D Rehearsal Verified | Target Expectation |
|---|---:|---:|---|
| Executed `visit_treatment_ledgers` (`visit_id != null`) | `55` | `55` | `55` (`46` settled backfilled `+₱67,675.00`) |
| Recovered Card-Only Procedures (`visit_id = null`, `18` sessions) | `0` *(DROPPED)* | **`34`** (`16` patients) | **`34`** (`₱58,075.00` fee / `₱6,050.00` disc / `₱52,025.00` net & paid) |
| Combined Clinical Ledger Total | `55` | **`89`** | **`89` (`₱137,590` gross / `₱14,750` disc / `₱122,840` net / `₱119,700` paid / `₱3,140` due)** |
| Valid FDI `patient_tooth_records` | `16` | **`32`** (`+16` recovered) | **`32`** |
| Ambiguous Non-FDI Tooth Tokens | `12` (`tsi`) preserved | `12` (`tsi`) + `16` (`plan`) preserved | Preserved verbatim without guessing FDI coordinates |
