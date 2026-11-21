# 09 — Regression & Acceptance Test Results

## 1. PHPUnit Backend Feature Suites (Docker `dentra-web` + MySQL `clinic_v2_phpunit_test`)

Command executed:
```bash
docker exec dentra-web php artisan test \
  tests/Feature/Admin/ClinicAdminConsolidationAndTimezoneTest.php \
  tests/Feature/Billing/ClinicPackageAndEnrollmentTest.php \
  tests/Feature/Billing/Slice5PackagesAndBillingParityTest.php \
  tests/Feature/Operations/CompleteClinicOperationsAndParityTest.php \
  tests/Feature/Frontend/FrontendFoundationTest.php \
  tests/Feature/Clinical/VisitCompletionTest.php \
  tests/Feature/Queue/Slice3ReceptionAndDccParityTest.php
```

Result: **62 passed, 0 failed (442 assertions)** in 20.69s.

| Test Suite | Tests | Status | Key Coverage |
| :--- | :---: | :---: | :--- |
| `ClinicAdminConsolidationAndTimezoneTest` | 4 | **PASS** | Admin Overview (`/app/admin`), unified `/app/admin/packages-services`, legacy `/app/billing/packages` admin redirect, Reception & Doctor 403 on package management/catalog/settings, catalog CRUD + DIC Quick Add integration, historical treatment fee immutability, DIC-only chart presentation, controlled walk-in timezone test (`04:50:00 UTC -> 12:50 PM Asia/Manila`), midnight boundary & DST-aware `America/New_York` conversion. |
| `ClinicPackageAndEnrollmentTest` | 11 | **PASS** | Admin package creation/editing, Reception 403 on package creation/editing, Reception 201 on operational patient package enrollment & installment payment collection, Page 119 contractual edit-lock rule, tenant isolation. |
| `Slice5PackagesAndBillingParityTest` | 8 | **PASS** | Admin package lifecycle, subscription read-only & starter plan gates, billing source filter reconciliation, admin-only invoice void. |
| `CompleteClinicOperationsAndParityTest` | 6 | **PASS** | Follow-up center, odontogram-to-DIC ledger synchronization, DIC-only workspace standardization ignoring legacy chart preferences, POS billing sync, PHI-redacted audit trail, legacy migration. |
| `FrontendFoundationTest` | 17 | **PASS** | Desktop & mobile role-based gateway routing (`staff -> /app/staff/dashboard`, `doctor -> /app/dcc`, `admin -> /app/foundation`, mobile -> `/app/home`), tenant & capability isolation. |
| `VisitCompletionTest` | 8 | **PASS** | Visit completion, chair release, follow-up creation, treatment + package installment receipts. |
| `Slice3ReceptionAndDccParityTest` | 8 | **PASS** | Scheduled check-in, walk-in thermal slip data, DCC availability toggle, call-next, revert, no-show, cross-tenant/branch isolation. |

---

## 2. Vitest Frontend Unit & Component Suites

Command executed:
```bash
/home/zendrick/.local/bin/node ./node_modules/vitest/vitest.mjs run \
  resources/js/__tests__/ClinicAdminConsolidation.test.tsx \
  resources/js/__tests__/AdminDashboard.test.tsx \
  resources/js/__tests__/ClinicalWorkspaceParity.test.tsx \
  resources/js/__tests__/OdontogramParity.test.tsx \
  resources/js/__tests__/UnifiedClinicalWorkspaceArchitecture.test.tsx \
  resources/js/__tests__/TreatmentLedgerSharedRefactoring.test.tsx \
  resources/js/__tests__/Stage6HardeningRegression.test.tsx \
  resources/js/__tests__/Stage7PublicAndUiRegression.test.tsx \
  resources/js/__tests__/Stage8MobileExperience.test.tsx \
  resources/js/__tests__/Stage9UiShellRefinement.test.tsx
```

Result: **10 test files passed, 83 tests passed, 0 failed (100%)** in 7.40s.

---

## 3. Production Vite Asset Build

Command executed:
```bash
/home/zendrick/.local/bin/node ./node_modules/vite/bin/vite.js build
```

Result: **Succeeded in 7.20s with 0 errors** (3,557 modules transformed).
