# 04 — Compact List View Final Design

- **Strict One-Row Directory:** `DataTable` (`testId="patients-directory-list-table"`, `density="compact"`, `tableLayout="fixed"`) across Desktop, Laptop, Tablet, and Mobile.
- **Approved Columns Only:**
  1. `Patient` (`min-w-0`, single-line `truncate` clickable patient name -> `handleOpenProfile`)
  2. `Chart Number` (`hidden sm:table-cell`, `#DEV-0001` monospace)
  3. `Status` / `Assignment Status` (`align: 'center'`, `Assigned` / `Unassigned` badge strictly from `Boolean(assigned_doctor_id)`)
  4. `Action` (`align: 'center'`, `w-[112px] sm:w-[132px] md:w-[144px]`) -> single **`Open Record`** button centered directly beneath `ACTION` (`actionCenterDeltaPx: 0` across all viewports).
- **Removed from List View:** phone, email, visit count, last visit, assigned doctor name, branch tag, `Appointment`, `Transfer`, `Release`, dropdowns, and extra icons.
