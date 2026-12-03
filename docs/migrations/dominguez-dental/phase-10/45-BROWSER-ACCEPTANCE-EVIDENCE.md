# Phase 10D — 45: Live Staging Browser Acceptance Evidence

- **Current Status:** **`NOT VERIFIED` (Blocked Pending Step 6 Approval & Live Staging Deployment)**
- **Staging URL:** `https://clinicstaging.xoftwarex.com` (`Tenant #27` Dominguez Dental Aesthetic)

---

## 1. Honest Execution Disclosure

Interactive browser walkthrough of live staging (`https://clinicstaging.xoftwarex.com`) has **NOT** been executed yet because:
1. Per Phase 10D Step 5 Approval Gate, reviewed code changes have not been committed, pushed, deployed, or applied (`php artisan migrate` / `--apply`) to live `dentra_staging` yet.
2. Live browser acceptance against stale pre-10D staging data would reflect pre-reconciliation bugs rather than Phase 10D results.

*(Note: Backend Inertia HTML/JSON responses across all target views ARE already verified locally via `Phase10CDataIntegrityRecoveryTest` (`test_http_cross_screen_inertia_parity_overpaid_package_and_non_fdi_tooth_preservation`), and UI components compile cleanly via Vitest `23/23`, `tsc --noEmit` `0`, and `vite build` `0`.)*

---

## 2. Step 7 Browser Acceptance Test Plan (To Execute Immediately After Approved Step 6 Deploy & Apply)

Using authorized owner/test interaction on `https://clinicstaging.xoftwarex.com` (zero PII in captured screenshots/artifacts, zero synthetic real-patient emails or transactions):

| Case Category | Verification Scope on Deployed UI |
|---|---|
| `T1` — Card-Only Clinical Ledger Recovery | Open patient with `visit_id = NULL` procedures; confirm Treatment Ledger renders all completed billed procedures (`34` recovered tenant-wide), exact paid/balance (`₱0` if settled), and tooth records (`+16` FDI) |
| `T2` — Settled Ledger Payment Sync | Open patient among the `46` backfilled ledger rows; confirm phantom debt is gone and `Overview`, `Ledger`, and `Financial` tabs agree to the centavo |
| `T3` — Active Scheduled & Pending Treatment Plans | Open patient with imported `treatment_plan_items`; confirm `pending` / `scheduled` (`₱26,370.00` tenant-wide estimate), `completed`, `cancelled`, and `archived` (`#93`, raw `''`) display accurately without inflating collectible balance |
| `T4` — Invoice `#58` (`#4`, `partial`) & `#110` (`#56`, `paid`) | Verify `/app/billing` & `/app/billing/invoices/{id}` display matching `partial` (`₱2,000 / ₱2,800`, due `₱800`) and `paid` (`₱400 / ₱400`, due `₱0`) status with collection blocked on `#110` |
| `T5` — Package Contracts & Draft/Overpay Rules | Verify `/app/billing/packages` & patient packages show `₱541,200.00` active remaining (`#13`/`#15` `₱6,000` drafts excluded) and `#7` (`₱21,000` paid / `₱20,000` contract, `₱0` rem) |
| `T6` — Non-FDI Tooth Preservation & Attachments | Verify DCC displays valid FDI records cleanly, preserves non-FDI tokens verbatim, and authorized private attachment loads on encounter `#84` |
| `T7` — Cross-Tenant Isolation Check | Confirm non-Dominguez access & `Tenant #15` / `Tenant #6` remain isolated with zero console/page errors |
