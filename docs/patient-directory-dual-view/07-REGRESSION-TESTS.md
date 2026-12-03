# 07 — Regression Test Results

Targeted automated checks executed after final edits on `feat/patient-directory-dual-view`:

1. **TypeScript Check (`./node_modules/.bin/tsc --noEmit`):** Exit code `0` (`TSC_OK`).
2. **Vitest Targeted Suites (`./node_modules/.bin/vitest run resources/js/__tests__/PatientDirectoryDualView.test.tsx resources/js/__tests__/FrontendFoundation.test.tsx resources/js/__tests__/TableToolbarStatusFilter.test.tsx`):** `Test Files 3 passed (3)`, `Tests 23 passed (23)`.
   - `PatientDirectoryDualView.test.tsx` (`4/4`): 3 filter tabs + hidden `My Patients`; Card View default vs single-row List View (4 columns, truncated name, chart number, exact `Assigned`/`Unassigned`, only `Open Record`, no Card View actions/metadata, `/app/patients/102?tab=overview` navigation); shared search/filter/sort state preserved across view toggles without extra `router.get` calls; mobile List View remains compact table (not cards) with hidden `Chart Number` column.
   - `FrontendFoundation.test.tsx` (`14/14`), `TableToolbarStatusFilter.test.tsx` (`5/5`).
3. **PHPUnit Patient Assignment & Isolation Suites (`docker exec dentra-web php vendor/bin/phpunit tests/Feature/Patient/PatientDoctorAssignmentAndActivityTest.php tests/Feature/Patient/PatientRegistrationAndIsolationAcceptanceTest.php`):** `OK (12 tests, 244 assertions)`.
4. **Vite Production Build (`./node_modules/.bin/vite build`):** Exit code `0` (`3608 modules transformed`, `RegistryShell-DhXbsHNw.js`).
5. **Playwright Visual Acceptance (`node tests/e2e/patient_directory_dual_view_acceptance.mjs`):** Exit code `0` across `1440x900`, `1366x768`, `768x1024`, `390x844` with zero console/page/HTTP errors.
