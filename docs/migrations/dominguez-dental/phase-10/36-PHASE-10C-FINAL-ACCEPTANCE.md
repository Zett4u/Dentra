# Phase 10C — 36: Final Acceptance Report

- **Initiative:** DENTRA Phase 10C — Full Clinical & Financial Data Integrity Recovery (`WS1 Only`)
- **Target Clinic:** `dentra_staging` `Tenant #27` (`Dominguez Dental Aesthetic`, `Branch #29`)
- **Migration Baseline:** Snapshot `PHASE9-DOMINGUEZ-20261203T080000Z` | Import Batch `PHASE9-DOMINGUEZ-20261203T081000Z`
- **Final Classification:** **`PARTIAL`** *(Steps 1–8 Complete & Verified Locally; Step 10 Staging Deployment, Approved DB Execution of `dentra:reconcile-phase10c` & `dentra:reconcile-invoice-statuses`, and Step 11 Live Multi-Patient Browser Acceptance Pending Owner Approval)*

---

## 1. Executive Summary of Audited Findings

Across **all `201` imported Dominguez patients**, **Legacy V1 source totals and DENTRA V2 clinical/financial displays diverged due to two combined root causes**:
1. **Incomplete Importer Coverage (`47` Unique Affected Patients):**
   - **`220 / 220` Legacy `treatment_plan_items`** across `47` patients were never imported (because V2 had no `treatment_plan_items` table).
   - **`34 / 89` executed procedures** (`18` `treatment_sessions` with `visit_id = NULL`, **`₱52,025.00` net / `₱52,025.00` paid**, **`16` patients**, `16` FDI teeth) were dropped (leaving **`11` patients with zero clinical ledger rows** despite completed treatments & paid invoices, and **`5` patients partially missing history**).
   - **`46 / 55` imported ledger items** had **`paid_amount = 0.00` hardcoded** (`₱67,675.00` thrown away across `23` patients), generating **`₱67,675.00` of phantom unpaid ledger balances** inside `PatientFinancialSummaryService` (`total_outstanding = ₱606,015.00` instead of `₱544,340.00`).
2. **Inconsistent Cross-Screen Calculators (`6` Divergent Code Bugs Fixed):**
   - `PatientFinancialSummaryService` counted **`₱6,000` of `'draft'` package payments**, lowering `package_remaining_balance` (`₱535,200` vs `₱541,200`), returned **false `'CREDIT'` on `5` patients owing money**, and mixed `planned`/`scheduled` ledger rows into collectible debt.
   - `InitializeClinicalEncounterAction` (DCC), `DigitalIndexCardRepository`, `FollowUpCenterController`, `ClinicAdminWorkspaceService` (Dashboard & Reports), and `BillingInvoiceController::index` had separate rules for `cancelled`/planned rows, `₱0.00` finalized invoices, refunds/voids, standalone invoices in DCC Overview, and `$tx->recorded_at` timestamps.

---

## 2. Phase 9 Exceptions Final Verdict (`11` Items Revisited)

1. `265` `treatment_history` rows -> **Legitimate card plan audit log (`220 add, 32 update, 13 cancel`, `100% session_id = NULL`) — Preserved.**
2. `18` card-only sessions (`visit_id=null`) -> **Legitimate completed sessions (all `18` match same-day V1 invoices) — Recoverable via `dentra:reconcile-phase10c`.**
3. `34` unlinked `treatment_session_items` -> **Mis-excluded by importer (`₱52,025` completed care + `16` FDI teeth) — Recoverable via `dentra:reconcile-phase10c`.**
4. `132` open/scheduled/cancelled/blank `treatment_plan_items` -> **Recoverable into `treatment_plan_items` (`100 pending`, `18 scheduled`, `13 cancelled`, `1 blank=''` `#93` preserved `archived`).**
5. `88` completed `treatment_plan_items` -> **Recoverable into `treatment_plan_items` (`status='completed'`, `linked_ledger_id` -> executed ledger without double debt).**
6. `12 + 16` non-FDI tooth tokens -> **Ambiguous source notation preserved verbatim without inventing FDI teeth.**
7. `₱1,000` package variance (`patient_packages#7`, V1 `#1`) -> **Genuine V1 duplicate/overpayment (`₱1k + ₱19k + ₱1k = ₱21k` vs `₱20k` contract, `rem=0`) — Preserved verbatim.**
8. `39` paid invoices without child TXs (`₱169,625`) -> **Legitimate V1 `INV-PKG` / header-only records — Preserved cleanly.**
9. Invoice `#56` (`id=110`) & `#4` (`id=58`) status mismatch -> **DB backfill ready via `dentra:reconcile-invoice-statuses --tenant=27 --invoice-ids=58,110`.**
10. Missing attachments `#1` & `#2` (`visit 5, 8`) -> **Source disk absence documented — Preserved without fabrication.**
11. `13` unreferenced disk files -> **Unreferenced source files preserved safely on source disk.**

---

## 3. Approval Gates Required to Complete Step 10 & Step 11

1. Explicit owner approval to create fresh backup of `dentra_staging`, deploy local WS1 code (`php artisan migrate`), and execute:
   - `php artisan dentra:reconcile-phase10c --tenant=27 --branch=29 --source=/path/to/source_dominguez_db.sql.gz --apply --json`
   - `php artisan dentra:reconcile-invoice-statuses --tenant=27 --invoice-ids=58,110 --json`
2. Post-remediation read-only SQL check (`Tenant #27` totals: `89` ledgers `₱122,840` net / `₱119,700` paid / `₱3,140` due, `220` plan items, `₱541,200` active pkg rem, `₱544,340` total outstanding, `0` false `'CREDIT'`, `Tenants #15 & #6` untouched).
3. Interactive multi-patient staging browser walkthrough across desktop & mobile (`NOT VERIFIED` until deployed).
