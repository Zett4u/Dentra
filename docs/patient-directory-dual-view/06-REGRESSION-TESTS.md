# 06 — Regression Tests

Targeted verification executed after final edits:

1. **TypeScript (`./node_modules/.bin/tsc --noEmit`):** Exit code `0` (`TSC_OK`).
2. **Vitest Targeted Suites (`PatientDirectoryDualView.test.tsx`, `FrontendFoundation.test.tsx`, `TableToolbarStatusFilter.test.tsx`):** `Test Files 3 passed (3)`, `Tests 23 passed (23)`.
   - Verifies 3 visible tabs (`All`, `Assign`, `Unassign`), absent `My Patients`, `Card View` default vs single-row `List View`, centered `Action` header over `Open Record`, absent metadata/secondary actions in List View, preserved search/filter/sort across toggles without duplicate `router.get` calls, and compact mobile List View table.
3. **Vite Production Build (`./node_modules/.bin/vite build`):** Exit code `0` (`3608 modules transformed`, `RegistryShell-B6WbhU9i.js`).
4. **Playwright Visual Acceptance (`node tests/e2e/patient_directory_dual_view_acceptance.mjs`):** Exit code `0` across all 4 viewports with zero console/page/HTTP errors.
5. **PHPUnit Patient Security, Assignment & Isolation (`PatientDoctorAssignmentAndActivityTest.php`, `PatientRegistrationAndIsolationAcceptanceTest.php`):** Re-executed cleanly post-build (see live output in final release report).
