# DENTRA V2 — Final Regression Results (Phase 2)

**Date:** 2026-11-25  
**Branch:** `development/module-3`  
**Baseline:** `91e4961e410dc4adb951094e8484337cd9cb7f68`  
**Isolated Test Database:** `clinic_v2_phpunit_test` on `dentra-s0-mysql`

---

## Executed Checks (Post-Final-Edit)

| Check | Command | Observed Result | Duration |
| :--- | :--- | :--- | :--- |
| **Full Backend PHPUnit Suite** | `docker exec dentra-web php artisan test` | **936 passed (7,071 assertions)** — 0 failed, 0 skipped | `222.32s` |
| **Targeted Appointment, Queue, Clinical & Billing Suite** | `docker exec dentra-web php artisan test tests/Feature/Appointment/Slice2CalendarParityTest.php tests/Feature/Queue/SharedDccWorkflowVerificationTest.php tests/Feature/Clinical/PatientWorkspaceBillingSyncTest.php tests/Feature/Clinical/VisitCompletionTest.php tests/Feature/Billing/FormalInvoicingAndPaymentTest.php` | **31 passed (290 assertions)** — 0 failed, 0 skipped | `99.02s` |
| **TypeScript Static Check** | `./node_modules/.bin/tsc --noEmit` | **0 errors** | Included in frontend gate |
| **Full Frontend Vitest Suite** | `./node_modules/.bin/vitest run --no-cache` | **42/42 files, 297/297 tests passed** | `45.37s` |
| **Vite Production Bundle** | `./node_modules/.bin/vite build` | **Succeeded** (`3,588` modules) | `11.56s` |
