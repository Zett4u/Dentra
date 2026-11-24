# DENTRA V2 — Module 2.3 Test & Acceptance Evidence Reconciliation Matrix

**Document ID:** `docs/testing/DENTRA_MODULE2_3_ACCEPTANCE_EVIDENCE_MATRIX.md`
**Phase:** Module 2.3 — Phase E
**Date:** 2026-11-25

---

## 1. Reconciled Local Verification Suite Results (`2026-11-25` Observed)

| Suite / Check | Exact Command | Execution Timestamp (`+08:00`) | Observed Totals & Duration | Exit Code | Status |
|---|---|---|---|---|---|
| **Module 1 PHPUnit Suites** *(Fresh Module 2.3 Run)* | `docker exec dentra-web php artisan test tests/Feature/Module1AuthOnboardingSubscriptionTest.php tests/Feature/Auth/AutomaticClinicOnboardingTest.php tests/Feature/Auth/XoftwareSSOFlowTest.php` | `00:18:40` -> `00:19:18` | **`24 passed (208 assertions)`** (`6` + `3` + `15`) in `36.97s` | `0` | **`PASS`** |
| **Module 2 PHPUnit Suite** | `docker exec dentra-web php artisan test tests/Feature/Module2ContextRbacVerificationEntitlementsTest.php` | `00:05:20` -> `00:05:57` | **`7 passed (85 assertions)`** in `36.09s` | `0` | **`PASS`** |
| **Combined Authorization PHPUnit** | `docker exec dentra-web php artisan test tests/Feature/Module2ContextRbacVerificationEntitlementsTest.php tests/Feature/AuthorizationAndEntitlementRepairTest.php` | `00:05:57` -> `00:06:33` | **`11 passed (210 assertions)`** in `34.86s` | `0` | **`PASS`** |
| **Workforce PHPUnit Suite** | `docker exec dentra-web php artisan test tests/Feature/Workforce/ClinicWorkforceManagementTest.php` | `00:06:33` -> `00:07:05` | **`12 passed (121 assertions)`** in `32.31s` | `0` | **`PASS`** |
| **Financial Integrity Incident PHPUnit** | `docker exec dentra-web php artisan test tests/Feature/FinancialIntegrityIncidentTest.php` | `00:07:05` -> `00:07:36` | **`8 passed (86 assertions)`** in `30.65s` | `0` | **`PASS`** |
| **POS Financial Integrity PHPUnit** | `docker exec dentra-web php artisan test tests/Feature/PosFinancialIntegrityTest.php` | `00:07:36` -> `00:07:38` | **`6 passed (18 assertions)`** in `0.61s` | `0` | **`PASS`** |
| **Vitest Suites (`DentistVerificationRemediation`, `UnifiedWorkforceManagement`, `ClinicAdminConsolidation`)** | `docker run --rm -v /home/zendrick/projects/Clinic:/app -w /app flexzone-chromium:test npx vitest run resources/js/__tests__/DentistVerificationRemediation.test.tsx resources/js/__tests__/UnifiedWorkforceManagement.test.tsx resources/js/__tests__/ClinicAdminConsolidation.test.tsx` | `00:05:40` -> `00:05:50` | **`3 files, 23 passed`** (`12` + `5` + `6`) in `7.04s` | `0` | **`PASS`** |
| **Module 2 Playwright E2E Suite** | `docker run --rm --network host -e PLAYWRIGHT_BASE_URL=http://127.0.0.1:8000 -e PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium -v /home/zendrick/projects/Clinic:/app -w /app flexzone-chromium:test npx playwright test tests/e2e/modules/02-context-rbac-verification-entitlements.spec.ts` | `00:08:29` -> `00:11:17` | **`6 passed`** (`0` failed, `0` skipped, **`0` console/page errors**) in `2.7m` | `0` | **`PASS`** |
| **Production Vite Build** | `docker run --rm -v /home/zendrick/projects/Clinic:/app -w /app flexzone-chromium:test npm run build` | `00:08:11` -> `00:08:29` | **`✓ 3588 modules transformed`** in `14.28s` | `0` | **`PASS`** |
| **Global TypeScript Check** | `docker run --rm -v /home/zendrick/projects/Clinic:/app -w /app flexzone-chromium:test npx tsc --noEmit` | `00:05:05` -> `00:05:40` | **2 pre-existing `TS2339` errors** in untouched [`InvoiceShow.tsx:123-124`](file:///home/zendrick/projects/Clinic/resources/js/Pages/Billing/InvoiceShow.tsx#L123-L124); `0` errors in Module 2/2.1 files | **`2`** | **`FAIL` (Global Pre-Existing Outside Scope)** |

- **Note on Module 1 Playwright Suite (`01-auth-onboarding-unpaid-subscription.spec.ts`):** Previously reported `4 passed in 46.9s` (`0` console/page errors) in [`DENTRA_MODULE_EXECUTION_REPORT.md`](file:///home/zendrick/projects/Clinic/docs/testing/DENTRA_MODULE_EXECUTION_REPORT.md#L137-L138) on `2026-11-24` (code unchanged since Module 1 approval; `57` PNG screenshots on disk in `docs/testing/evidence/module-01/`, plus `41` PNG screenshots in `docs/testing/evidence/module-02/`).

---

## 2. Preserved Forensic Financial Records (Read-Only MySQL Verification `2026-11-25T00:19:18+08:00`)

Verified read-only on `clinic_v2_testing` (`dentra-s0-mysql`) after all Module 1–2.3 PHPUnit & Playwright executions:

1. `invoices.id = 5`: `INV-20261124-0001`, `total_amount="30.00"`, `amount_paid="30.00"`, `balance_due="0.00"`, `invoice_status="finalized"`, `payment_status="paid"`, `updated_at="2026-11-24 07:29:18"` (**INTACT**)
2. `invoice_items.id = 3`: `invoice_id=5`, `line_total="30.00"`, `updated_at="2026-11-24 07:29:18"` (**INTACT**)
3. `payment_transactions.id = 3`: `PAY-20261124-0001`, `amount="30.00"`, `action="payment"`, `updated_at="2026-11-24 07:29:18"` (**INTACT**)
4. `package_payments.id = 3`: `amount_paid="30.00"`, `status="completed"`, `updated_at="2026-11-24 07:29:18"` (**INTACT**)
5. `patient_packages.id = 1`: `contract_amount="30.00"`, `remaining_balance="0.00"`, `status="COMPLETED"`, `updated_at="2026-11-24 07:29:18"` (**INTACT**)
6. `patient_visits.id = 25`: `status="completed"`, `receipt_number="INV-20261124-0001"`, `total_billed="30.00"`, `total_paid="30.00"`, `updated_at="2026-11-24 07:29:18"` (**INTACT**)
7. `security_audit_events.id = 4451`: `action="clinical_encounter.completed"`, `resource_id="25"`, `occurred_at="2026-11-24 07:29:19"` (**INTACT**)
