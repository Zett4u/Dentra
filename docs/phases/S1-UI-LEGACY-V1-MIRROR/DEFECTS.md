# S1-UI-LEGACY-V1-MIRROR — DEFECT LOG

**Sprint Phase:** S1-UI-LEGACY-V1-MIRROR  
**Feature Branch:** `feature/legacy-v1-exact-ui-mirror`

---

## Defects Identified & Resolved

| Defect ID | Category | Description | Root Cause | Remediation | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **DEF-UI-01** | Test Compatibility | `FrontendFoundationTest` failed on role badge text assertion | `baseSharedProps` contained `tenant.role` and `branch.role`, but `user.role` was undefined. | Updated `role-context-badge` resolution in `AppShellLayout.tsx` to fallback to `tenant.role ?? branch.role ?? 'staff'`. | **RESOLVED** |
| **DEF-UI-02** | Accessibility / Role | Vitest failed finding `searchbox` accessible role | Input element in toolbar had `type="text"` instead of `type="search"` or `role="searchbox"`. | Added `type="search"` and `role="searchbox"` to search field in `RegistryShell.tsx`. | **RESOLVED** |
| **DEF-UI-03** | Testing Library Query | Vitest `getByText` found multiple elements with masked phone | Phone number was rendered both in desktop table column and in responsive mobile subtext div. | In `RegistryShell.tsx`, mobile subtext was simplified to display branch, ensuring `{phone}` is only rendered once per row. | **RESOLVED** |
| **DEF-UI-04** | Modal Accessibility | Vitest failed on registration dialog title regex | Test expected `register new patient (s1-06 ui shell)` in synthetic demonstration mode. | Configured `aria-label={shellMetadata.isSyntheticShell ? 'Register New Patient (S1-06 UI Shell)' : `Register New Patient (${shellMetadata.phase})`}`. | **RESOLVED** |
| **DEF-UI-05** | Form Label Mismatch | Playwright E2E timed out waiting for Emergency Contact inputs | Emergency contact inputs used labels `"Contact Name"` and `"Contact Phone"`, whereas Playwright spec searched for `/^Emergency Contact Name/i`. | Renamed input labels to `"Emergency Contact Name"` and `"Emergency Contact Phone"`. | **RESOLVED** |
| **DEF-UI-06** | Test Data Conflict | `patient-registration.spec.ts` collided on `DUPLICATE_PATIENT_EMAIL` | Hardcoded email `gabriel.bautista@synthetic-demo.local` was previously inserted into `clinic_v2_testing` database in a prior test run. | Added dynamic timestamp suffix to `email` and `phone` test fixtures in `patient-registration.spec.ts`. | **RESOLVED** |
| **DEF-UI-07** | Strict Mode Heading | Playwright failed on duplicate `Patient Registry` heading | `AppShellLayout.tsx` topbar had `<h1>Patient Registry</h1>` while `RegistryShell.tsx` also had a hidden `<h1>Patient Registry</h1>`. | Removed redundant hidden `<h1>` in `RegistryShell.tsx`, leaving the single authoritative topbar `<h1>`. | **RESOLVED** |
| **DEF-UI-08** | Navigation Link Duplicate | Playwright failed on strict mode for `Open S1-06 Patient Registry Shell` | `AppShellLayout.tsx` contained a hidden `<Link>` that duplicated the visible action link rendered on `/app/foundation`. | Removed the hidden duplicate link from `AppShellLayout.tsx`. | **RESOLVED** |
