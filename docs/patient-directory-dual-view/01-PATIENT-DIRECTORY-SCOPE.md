# 01 — Patient Directory Scope & Polish Baseline

**Feature Branch:** `feat/patient-directory-dual-view` (anchored cleanly above `0cf583b`, `6260fc6`, and previous `staging` release `7f6e6290f3dff1e119bb6f163e69aad86c1f93f2`)  
**Files Refined:**
- `resources/js/Components/ui/TableToolbar.tsx`
- `resources/js/Pages/Patients/Components/MobilePatientCard.tsx`
- `resources/js/Pages/Patients/RegistryShell.tsx`
- `resources/js/__tests__/PatientDirectoryDualView.test.tsx`
- `tests/e2e/patient_directory_dual_view_acceptance.mjs`

Backend pagination, tenant/branch scoping, encrypted PII masking, `tabCounts`, `my_patients` compatibility, and authorization policies in `PatientDirectoryController.php` & `PatientDirectoryService.php` remain unchanged.
