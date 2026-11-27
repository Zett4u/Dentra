# DENTRA V2 — Regression Results & Verification Summary

**Date:** 2026-11-27  
**Branch:** `development/module-3`  
**Current HEAD Commit:** `d6ab7af634cc2cf496837d5390caa0f2108a808a`  
**Database Safety:** PHPUnit isolated to test database `clinic_v2_phpunit_test`; browser E2E verified against isolated test database `clinic_v2_testing`.  
**Overall Status:** **100% PASS**

---

## 1. Full Test Suite Execution Summary

| Check / Harness | Command | Result | Duration / Scope |
| :--- | :--- | :--- | :--- |
| **PHPUnit Clinical Suite** | `vendor/bin/phpunit tests/Feature/Clinical/VisitCompletionTest.php` | **8 / 8 passed** (100%) | 76 assertions (57.54s) |
| **PHPUnit Billing Suite** | `vendor/bin/phpunit tests/Feature/Billing/FormalInvoicingAndPaymentTest.php` | **7 / 7 passed** (100%) | 45 assertions (31.09s) |
| **PHPUnit Governance Suite** | `vendor/bin/phpunit Tests\Unit\DentraV2GovernanceTest` | **26 / 26 passed** (100%) | 109 assertions (0.52s) |
| **Vitest Frontend Suites** | `./node_modules/.bin/vitest run resources/js/__tests__/ClinicalWorkspaceParity.test.tsx` | **6 / 6 passed** (100%) | 6 tests passed (3.70s) |
| **Full Vitest Suite** | `./node_modules/.bin/vitest run` | **46 / 46 files passed** (100%) | 316 / 316 tests passed (83.97s) |
| **TypeScript Static Compiler** | `/home/zendrick/.local/bin/node ./node_modules/typescript/bin/tsc --noEmit` | **0 errors** (Exit 0) | Full project typechecked |
| **Production Vite Build** | `./node_modules/.bin/vite build` | **Succeeded cleanly** | 3,590 modules transformed (24.47s) |
| **Playwright Browser E2E** | Live Chromium execution | **3 flows executed & recorded** | 100% PASS (Zero HTTP 500 errors) |
| **Permanent DB Persistence** | Direct MySQL post-commit audit | **Committed in DB** (No rollback) | `INV-20261127-0007`, `PAY-20261127-0014` |

---

## 2. Live Browser & Video Artifact Evidence

All Playwright executions recorded at 1440x900 resolution with visual cursor, click animations, and action banners:

1. **`dentra_v2_completing_the_dic_step_by_step.webm`** (14,583,876 bytes, SHA-256: `fbb5cc7c402bac2065e1364d19d582d46820e559278621d7bc0227de599ed126`): Complete walkthrough of DIC completion, targeted payment, official receipt generation, and DIC reload.
2. **`dentra_v2_step_by_step_flow.webm`** (13,591,842 bytes, SHA-256: `f12ffc179494aac428dacdef2532cd8af99268707788744364fe66cfdca9f855`): Full multi-module interactive workflow.
3. **`dentra_v2_dcc_dic_full_flow.webm`** (4,680,852 bytes, SHA-256: `a557ae5e550140b70eb0e41709546afc37aaec2cc4b796092c6aafa41e99de62`): Automated full regression flow.

---

## 3. Permanent Non-Rollback Database Persistence Verification

- **Encounter:** Patient #1, Visit #1 transitioned to `completed` in MySQL (`patient_visits.status = 'completed'`).
- **Ledger Rows:**
  - Row 78: Fee ₱1,500.00, Paid ₱0.00, Balance ₱1,500.00 (Unpaid)
  - Row 79 (Target): Fee ₱1,500.00, Paid ₱1,500.00, Balance ₱0.00 (**PAID IN FULL**)
  - Row 80: Fee ₱1,500.00, Paid ₱0.00, Balance ₱1,500.00 (Unpaid)
- **Invoicing & Payments:**
  - Invoice `INV-20261127-0007`: Total ₱4,500.00, Paid ₱1,500.00, Balance Due ₱3,000.00 (Status: `PARTIAL`).
  - Transaction `PAY-20261127-0014`: Cash ₱1,500.00.
  - Idempotency guard rejected duplicate submission with 0 redundant records created.
- **DIC Patient Workspace:**
  - `/app/patients/1` displays visit completed, Row 79 paid, Rows 78/80 unpaid with active `Pay` actions, and invoice `INV-20261127-0007` with ₱3,000 balance due.
