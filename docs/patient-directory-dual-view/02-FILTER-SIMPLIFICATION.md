# 02 — Filter Simplification (`All`, `Assign`, `Unassign`)

## Changes Applied
In `resources/js/Pages/Patients/RegistryShell.tsx`:
- Removed the conditional doctor-only `My Patients` (`directory-tab-my_patients`) entry from `directoryTabs`.
- Standardized the visible directory filter tabs across all roles (`doctor`, `staff`, `admin`, `org_owner`, `branch_admin`) and all viewports to **exactly three tabs**:
  1. **All** (`directory-tab-all`, count = `tabCounts?.all`)
  2. **Assign** (`directory-tab-assigned`, count = `tabCounts?.assigned`)
  3. **Unassign** (`directory-tab-unassigned`, count = `tabCounts?.unassigned`)

## Preserved Behavior
- Search query, doctor dropdown filter, server counts (`tabCounts`), tenant/branch isolation, and backend `my_patients` compatibility (`PatientDoctorAssignmentAndActivityTest`) remain intact.
- Clicking **All**, **Assign**, or **Unassign** shares identical query parameters and state across both **Card View** and **List View**.
