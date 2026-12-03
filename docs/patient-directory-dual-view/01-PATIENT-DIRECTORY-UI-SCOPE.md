# 01 — Patient Directory UI Scope & Baseline Audit

**Branch:** `feat/patient-directory-dual-view` (branched from verified `0cf583b7719ab1a9d1e5a97918e9df9d8cdb65cc`, preserving Phase 10D, Phase 11, and post-Phase-11 clinical/patient UI refinements)  
**Target Directory Surface:** `/app/patients` (`app/Http/Controllers/Web/PatientDirectoryController.php`, `app/Domains/Patient/Services/PatientDirectoryService.php`, `resources/js/Pages/Patients/RegistryShell.tsx`, `resources/js/Components/ui/TableToolbar.tsx`)

## Scope Inspected
- **Backend Pagination, Filtering & Authorization:** `PatientDirectoryController::index()` and `PatientDirectoryService` already enforce fail-closed tenant/branch isolation, `patients.list` / historical continuity checks, encrypted contact masking, B-tree / blind-index search (`search`), `assignment` filters (`all`, `assigned`, `unassigned`, `my_patients`), `doctor_id` filter, and `tabCounts`.
- **Frontend Shell:** `RegistryShell.tsx` manages live pagination, debounced search, assignment filter tabs, doctor filtering, capability-gated Card View (`MobilePatientCard` on `< 768px`, 4-column detailed `DataTable` on `>= 768px`), and patient record navigation (`router.visit('/app/patients/' + id + '?tab=overview')`).
- **Scope Boundary:** No duplicate datasets, routes, or backend filters were added. All underlying `my_patients` backend logic and authorization rules remain untouched.
