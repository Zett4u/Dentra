# DENTRA V2 — P6 Final Remaining Defects & Documented Limitations

**Date:** 2026-11-25  
**Branch:** `development/module-3`

---

## 1. Environment Blockers (Acceptance Gate)
- **`BLK-P6-01` (Environment Blocker — Live Browser E2E):**
  - `chrome_devtools` MCP server is not available in the browser agent session (no browser/devtools tools exposed).
  - Playwright CLI in WSL cannot launch Chromium due to missing shared libraries (`libnspr4.so`, `libnss3.so`).
  - **Impact:** Live browser E2E scenarios (`Scenario A` through `Scenario F` in `DENTRA_V2_P6_BROWSER_ACCEPTANCE_RESULTS.md`) could not be executed in this environment.

---

## 2. Residual Low/Medium Items (Non-Blocking for Stabilization, Documented for Follow-Up)
1. **`RES-P6-01` (Low — Mobile/Desktop DCC Field Variance):**
   - Desktop `dccAppointmentColumns` and `walkInColumns` in `DCC/CommandCenter.tsx` omit `queue_code` (visible on mobile cards and in Full Modal List); mobile appointment cards omit `Reschedule` for un-ticketed confirmed appointments; `availableWalkIns` does not compute/display elapsed `waiting_time`.
2. **`RES-P6-02` (Low — Mobile 4-KPI Strip Visibility):**
   - In `Clinical/Workspace.tsx`, the 4-KPI current-visit summary strip uses `hidden md:block`, hiding it on `< md` viewports.
3. **`RES-P6-03` (Low — Pre-Invoice Row Payments & Mixed Checkout Allocation):**
   - Row payments recorded on an open visit prior to invoice creation emit their `PaymentTransaction` at encounter completion (`CreateInvoiceFromVisitAction`) rather than before an invoice exists.
   - `RecordPaymentTransactionAction` distributes invoice-level payments across `VisitTreatmentLedger` rows by `visit_id` without subtracting `source_type = 'package'` portions on combined checkout invoices.
