# Tooth Numbering Exception Report

**Approved Policy:** `PRESERVE` — convert only unambiguous Universal tokens via verified Phase 7 rules; preserve ambiguous `1–8` and invalid values (such as `'2000'`) in clinical ledgers/audit without guessing or fabricating odontogram records.

## 1. Source Distribution (`dominguez-dental-db`, Zero PHI)
- **Valid FDI permanent (`11–48`)**: Converted/preserved natively on both `visit_treatment_ledgers` and `patient_tooth_records`.
- **Non-FDI rows (`14` rows in `treatment_session_items`, `16` rows in `treatment_plan_items`)**:

| Legacy `tooth_number` | Session Items | Plan Items | Procedure Context (Non-PHI) | Classification & Handling |
|---|---:|---:|---|---|
| `'1'` | `4` | `5` | `test`, `test 1`, `no input` | **Ambiguous (`1–8`)** — preserved on ledger, flagged `NON_FDI_TOOTH_NUMBER` / `TREATMENT_PLAN_ITEM_NON_FDI_TOOTH`, no odontogram guess |
| `'2'` | `6` | `6` | `test 2`, `today`, `Molar tube`, `Cement` | **Ambiguous (`1–8`)** — preserved on ledger, flagged `NON_FDI_TOOTH_NUMBER`, no odontogram guess |
| `'3'` | `2` | `3` | `testing 3`, `follow up`, `Molar tube + cement` | **Ambiguous (`1–8`)** — preserved on ledger, flagged `NON_FDI_TOOTH_NUMBER`, no odontogram guess |
| `'8'` | `1` | `1` | `test 8` | **Ambiguous (`1–8`)** — preserved on ledger, flagged `NON_FDI_TOOTH_NUMBER`, no odontogram guess |
| `'2000'` | `1` | `1` | `OP,RP` (fee `2000.00` typed into tooth field) | **Invalid / Typo** — preserved verbatim (`'2000'`) on `visit_treatment_ledgers.tooth_number`, flagged for clinical review |

## 2. Phase 7 Unambiguous Conversion Rules Verified
- **Unambiguous Universal permanent (`9, 10, 19, 20, 29, 30` or explicit `U1–U32` / `UNIV 1–32`)** and **primary (`A–T`)** → mapped deterministically to FDI (`19 -> 36`, `U2 -> 17`, `E -> 51`), flagged `UNIVERSAL_TOOTH_CONVERTED`, with original token retained on `visit_treatment_ledgers` and `patient_tooth_records.notes`.
- **Ambiguous `1–8` & invalid `'2000'`** → verified in both `Phase7DominguezMigrationRemediationTest` and staging dry-run (`MIG-20261202215359-7db11a84`) to produce **zero** fabricated `patient_tooth_records` rows.

**Result:** **PASS**
