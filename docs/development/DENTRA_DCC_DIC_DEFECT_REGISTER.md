  # DENTRA V2 — DCC & DIC Defect Register

  **Date:** 2026-11-27  
  **Branch:** `development/module-3`  
  **Classification:** Severity 1 (Critical), Severity 2 (High), Severity 3 (Medium), Severity 4 (Low)  
  **Outstanding Defects:** **0 OPEN (All 8 Closed & Verified)**  

  ---

  ## Defect Summary Table

  | Defect ID | Severity | Module | Description | Resolution Status | Verified By |
  |---|---|---|---|---|---|
  | **DEF-DCC-01** | Sev 1 (Critical) | DIC Profile | Patient #7 returns HTTP 500 when opening record | **CLOSED** | Unit + Simulation + Playwright |
  | **DEF-DCC-02** | Sev 2 (High) | Billing Navigation | `View all invoices` links to missing route `/app/billing/invoices` | **CLOSED** | Unit + HTTP 302 test + Playwright |
  | **DEF-DCC-03** | Sev 1 (Critical) | Financial Ledger | Completed packages cause false `CREDIT` balance (Patients #3, #10) | **CLOSED** | Simulation |
  | **DEF-DCC-04** | Sev 2 (High) | Treatment Ledger | Duplicate status badge displayed and manual editable select | **CLOSED** | Vitest + Visual |
  | **DEF-DCC-05** | Sev 2 (High) | Treatment Ledger | Procedure column had stacked secondary remarks input; cluttered row | **CLOSED** | Vitest + Playwright |
  | **DEF-DCC-06** | Sev 1 (Critical) | Checkout Payment | Partial payment on multiple procedures lacks target allocation | **CLOSED** | Simulation + Committed DB Transaction |
  | **DEF-DCC-07** | Sev 3 (Medium) | Calendar | MiniCalendar date click does not drill or highlight date | **CLOSED** | Vitest + Playwright |
  | **DEF-DCC-08** | Sev 2 (High) | Invoicing & Checkout | `CreateInvoiceFromVisitAction.php`: Undefined variable `$pkgAmount` when completing visit with package payment | **CLOSED** | PHPUnit (VisitCompletionTest 8/8) |

  ---

  ## Detailed Defect Records

  ### DEF-DCC-01: Undefined `$patientId` in `PatientProfileService.php`
  - **Severity:** 1 — Critical
  - **Symptoms:** Attempting to view Patient #7 (`/app/patients/7`) triggered `ErrorException: Undefined variable $patientId @ app/Domains/Patient/Services/PatientProfileService.php:202`.
  - **Root Cause:** When mapping visit document attachments in `$rawVisits->map(...)`, the closure inherited `$canReadClinicalNotes` but missed `$patientId`.
  - **Affected File:** `app/Domains/Patient/Services/PatientProfileService.php:167`
  - **Fix:** Added `$patientId` to `use ($canReadClinicalNotes, $patientId)`.
  - **Verification Evidence:** Live Playwright navigation to `/app/patients/7` returned HTTP 200; profile, visits, and document attachments rendered cleanly.

  ---

  ### DEF-DCC-02: Missing `/app/billing/invoices` Route
  - **Severity:** 2 — High
  - **Symptoms:** Clicking "View all invoices" on the patient billing tab opened a dead link resulting in HTTP 404.
  - **Root Cause:** The URL `/app/billing/invoices` was hardcoded in `BillingTab.tsx`, but no such route was registered in `routes/web.php` (invoices are part of `/app/billing`).
  - **Affected Files:**
    - `resources/js/Pages/Patients/Components/Tabs/BillingTab.tsx:544`
    - `routes/web.php:273`
  - **Fix:**
    - Updated link to `/app/billing?search=${encodeURIComponent(patient.chart_number)}`.
    - Added redirect route `Route::get('/billing/invoices', ...)` redirecting to `app.billing.index`.
  - **Verification Evidence:** Playwright navigation to `/app/billing/invoices` redirected with HTTP 302 to `http://127.0.0.1:8000/app/billing` (HTTP 200).

  ---

  ### DEF-DCC-03: Completed Packages Excluded from Net Obligation
  - **Severity:** 1 — Critical
  - **Symptoms:** Patients #3 and #10, who completed their orthodontic packages, displayed a status of `CREDIT` with negative balance instead of `PAID`.
  - **Root Cause:** In `PatientFinancialSummaryService.php`, package queries filtered strictly for `status = 'ACTIVE'`. Completed packages were excluded from the net obligations calculation, while their verified payments were included in `totalCollectedCents`, leading to `totalCollectedCents > totalNetCents`.
  - **Affected File:** `app/Domains/Billing/Services/PatientFinancialSummaryService.php:98-105, 205-256`
  - **Fix:** Expanded the package status filter to query all non-cancelled packages (`status != 'CANCELLED'`), correctly summing package net obligations for completed packages.
  - **Verification Evidence:**
    - Patient #3: `financial_status: PAID`, `outstanding: 0`, `credit: 0`
    - Patient #10: `financial_status: PAID`, `outstanding: 0`, `credit: 0`

  ---

  ### DEF-DCC-04: Duplicate Status Badges and Manual Select in Ledger
  - **Severity:** 2 — High
  - **Symptoms:** Treatment ledger rows rendered two separate status badges (procedure status and payment status) in the same column, creating visual clutter and confusion. Some interfaces allowed manual selection of automated status values.
  - **Root Cause:** Redundant call to `renderPaymentStatusBadge` alongside `renderLedgerStatusBadge` in `TreatmentLedger.tsx`.
  - **Affected File:** `resources/js/Components/Clinical/TreatmentLedger.tsx:556, 680`
  - **Fix:** Removed redundant badge call in both desktop table view and mobile card view. The status column now renders strictly one automated pill (`Completed`, `Locked`, `Partial`, `Pending`, `Scheduled`, `Cancelled`).
  - **Verification Evidence:** Verified in Vitest test suite and component tests.

  ---

  ### DEF-DCC-05: Procedure Column Cluttered with Secondary Remarks Input
  - **Severity:** 2 — High
  - **Symptoms:** Procedure column header was labeled "Procedure / Clinical Finding" or "Procedure / Remarks" and row featured two stacked text inputs (finding + remarks).
  - **Root Cause:** Legacy layout carried secondary input inside procedure cell instead of relying on clinical consultation notes and single procedure entry.
  - **Affected Files:**
    - `resources/js/Components/Clinical/TreatmentLedger.tsx`
    - `resources/js/Pages/Patients/RegistryShell.tsx`
  - **Fix:**
    - Standardized column header to `Procedure`.
    - Removed stacked secondary input in desktop row and mobile card, providing strictly 1 input for Procedure name.
  - **Verification Evidence:** Verified in Vitest suites and live Playwright execution (screenshot `09_dcc_patient_workspace.png`).

  ---

  ### DEF-DCC-06: Missing Target Allocation for Multi-Procedure Partial Payments
  - **Severity:** 1 — Critical
  - **Symptoms:** In an encounter with multiple unpaid procedures (e.g., 3 procedures at ₱1,500 each = ₱4,500 total), paying ₱1,500 at checkout automatically applied via FIFO to Procedure 1, even if the patient explicitly paid for Procedure 2.
  - **Root Cause:** `CompleteClinicalEncounterAction.php` strictly applied payments in database ID order without supporting a clinician target selection.
  - **Affected Files:**
    - `app/Domains/Clinical/Actions/CompleteClinicalEncounterAction.php:186-224`
    - `app/Http/Controllers/Web/ClinicalWorkspaceController.php:387`
    - `resources/js/Components/Clinical/CompleteVisitModal.tsx`
  - **Fix:**
    - Added `target_ledger_id` parameter to `CompleteClinicalEncounterAction.php` and `ClinicalWorkspaceController.php`.
    - When provided, sorted billable rows so `target_ledger_id` is processed first, with remaining amount cascading via FIFO.
    - Added "Apply Payment Starting With" dropdown and live allocation preview to `CompleteVisitModal.tsx`.
  - **Verification Evidence:** Database simulation proved that paying ₱1,500 targeting Procedure 2 resulted in Procedure 2 marked ₱1,500 paid (`PAID IN FULL`), while Procedures 1 and 3 remained unpaid at ₱0.00.

  ---

  ### DEF-DCC-07: MiniCalendar Small-Date Selection Non-Functional
  - **Severity:** 3 — Medium
  - **Symptoms:** Clicking dates in the desktop sidebar mini-calendar failed to drill down or highlight dates in the main full-calendar grid.
  - **Root Cause:** Missing `selectedDate` prop propagation and absence of `.fc-dentra-day-selected` CSS styles.
  - **Affected Files:**
    - `resources/js/Pages/Appointments/Components/ClinicCalendar.tsx`
    - `resources/js/Pages/Appointments/Calendar.tsx`
  - **Fix:** Bound `handleMiniCalendarSelectDate` to calendar state and applied styling.
  - **Verification Evidence:** Vitest calendar suites pass, Playwright date selection verified.

  ---

  ### DEF-DCC-08: Undefined Variable `$pkgAmount` in `CreateInvoiceFromVisitAction.php`
  - **Severity:** 2 — High
  - **Symptoms:** Finalizing a clinical visit with package downpayment or installment failed with `ErrorException: Undefined variable $pkgAmount @ app/Domains/Billing/Actions/CreateInvoiceFromVisitAction.php:263`.
  - **Root Cause:** In `CreateInvoiceFromVisitAction.php:263`, line items for package installments checked `if ($pkgPayment && $pkgAmount > 0)` and used `$pkgAmount` as `unit_price_snapshot` and `line_total`, but `$pkgAmount` was not declared (only `$pkgCents` was derived).
  - **Affected File:** `app/Domains/Billing/Actions/CreateInvoiceFromVisitAction.php:67`
  - **Fix:** Added `$pkgAmount = $pkgPayment ? (float) ($pkgPayment['amount'] ?? 0) : 0.0;` alongside `$pkgCents` derivation.
  - **Verification Evidence:** PHPUnit `tests/Feature/Clinical/VisitCompletionTest.php` executed cleanly with 8/8 tests passed (76 assertions), including `test_complete_visit_with_package_payment_only` and `test_complete_visit_with_combined_treatment_and_package_payment`.
