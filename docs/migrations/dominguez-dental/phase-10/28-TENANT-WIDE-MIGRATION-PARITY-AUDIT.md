# Phase 10C — 28: Tenant-Wide Migration Parity Audit (Tenant #27)

- **Source Snapshot:** `PHASE9-DOMINGUEZ-20261203T080000Z` (`source_dominguez_db.sql.gz`)
- **Destination Inspected (Read-Only):** `dentra_staging` (`tenant_id = 27`, `1,162` crosswalks prior to Phase 10C remediation)
- **Tenant Isolation Verified:** `Tenant #15` (`0` patients) and `Tenant #6` (`1` patient) confirmed completely untouched.

---

## 1. Entity-by-Entity Parity Register (All 201 Patients)

| Domain / Table | Legacy V1 Source | Current `dentra_staging` (Pre-10C) | Gap / Exception Classification | Proposed 10C Target |
|---|---:|---:|---|---:|
| Patients (`users_patient`) | `201` | `201` (`201` branch assignments) | **MATCH** (`0` missing, `0` orphans) | `201` |
| Workforce Users | `6` | `6` (`+1` SSO `User #28` = `7`) | **MATCH** | `6 (+1)` |
| Doctor-Patient Assignments | `55` | `55` | **MATCH** | `55` |
| Patient Release Logs | `3` | `3` | **MATCH** | `3` |
| Appointments | `231` | `232` (`231` imported + `1` QA test) | **MATCH** | `232` |
| Queue Tickets / Counters | `81` / `34` | `81` / `34` | **MATCH** (`20` blank statuses safely mapped) | `81` / `34` |
| Patient Visits (+ Standalone Medical Records) | `65 + 7 = 72` | `72` (`57 completed`, `15 open`) | **MATCH** (`0` orphaned visits) | `72` |
| Clinical Notes | `37` matched + `7` standalone + `28` visit notes | `72` (`57` locked) | **MATCH** | `72` |
| Treatment Cards | `47` (`47` unique patients) | `0` card table | **Classified Archive** (linked via `treatment_plan_items.legacy_card_id`) | `47` preserved via `legacy_card_id` |
| Treatment Sessions (`visit_id != NULL`) | `34` (`55` items across `25` pts) | `55` `visit_treatment_ledgers` rows | **IMPORTED WITH WRONG `paid_amount = 0.00`** on `46` settled items (`₱67,675.00`) | `55` (`paid_amount` synced) |
| Treatment Sessions (`visit_id IS NULL`) | `18` (`34` items across `16` pts) | **`0` ROWS (DROPPED!)** | **MISSING** (`11` patients have `0` ledger rows at all; `5` partial; `₱52,025.00` net missing) | **`34` recovered** (`visit_id = null`) |
| Valid FDI Teeth (`session_items` 55 + 34) | `16` + `16` (`32` total FDI/convertible) | `16` (`from 55` only) | **`16` MISSING** from dropped card-only sessions | **`32` valid FDI records** (`16` new) |
| Non-FDI Tooth Tokens (`session_items` / `plan_items`) | `12` / `16` | `12` preserved in `visit_treatment_ledgers.tooth_number` | Preserved verbatim (`16` plan tokens pending import) | All preserved verbatim |
| Treatment Plan Items (`47` patients) | `220` (`100 pending`, `18 scheduled`, `88 completed`, `13 cancelled`, `1 ''`) | **`0` ROWS (`treatment_plan_items` table missing in V2)** | **MISSING ACROSS ALL 47 PATIENTS** (`11` patients have plans only & 0 ledger) | **`220` imported** into `treatment_plan_items` |
| Treatment History Audit Rows | `265` (`220 add, 32 upd, 13 cancel`) | `0` rows | **AUDIT ARCHIVE CONFIRMED** (`100%` `session_id = NULL`, plan change log only — no lost performed treatments) | Preserved in source & Phase 10C audit |
| Invoices | `100` (`₱466,665.00`) | `100` (`₱466,665.00`) | `#110` (`#56`) & `#58` (`#4`) DB `payment_status='unpaid'` (`39` header-only `INV-PKG` preserved) | `100` (`#110 -> paid`, `#58 -> partial`) |
| Invoice Items | `120` | `120` | **MATCH** (`0` line sum variance across `61` itemized invoices) | `120` |
| Payment Transactions | `58` (`₱293,900.00`) | `58` (`₱293,900.00`) | **MATCH** (`2` blank `new_payment_status` rows flagged) | `58` |
| Patient Packages | `22` (`₱714,400.00` contract / `₱541,200.00` rem) | `22` (`20` ACTIVE, `2` COMPLETED) | `1` source overpayment `#7` (`₱21k` paid vs `₱20k`); `PatientFinancialSummaryService` falsely deducted `₱6k` draft payments | `22` (`₱541,200.00` active rem) |
| Package Payments | `37` (`35 completed ₱174,200`, `2 draft ₱6,000`) | `37` | **MATCH** | `37` |
| Visit Attachments | `1` on disk + `2` missing (`#1`, `#2`) + `13` unreferenced | `1` | **LEGITIMATE DOCUMENTED EXCEPTION** | `1` |
| Total Unique Affected Patients (Plans/Sessions/Ledger Paid) | `47` unique patients | — | `47` missing plans, `16` missing completed procedures (`11` empty ledger, `5` partial), `23` phantom ledger balances (`₱67,675`) | **`0` gaps post-10C** |
