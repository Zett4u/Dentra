# 04 — Strict Single-Row Compact List View Design

## Column Contract (`compactListColumns`)
Rendered inside `DataTable` (`testId="patients-directory-list-table"`, `density="compact"`, `tableLayout="fixed"`) across **all** viewports (`390px`, `768px`, `1366px`, `1440px`) without reverting to stacked mobile cards:

| Column | Desktop / Tablet (`>= 640px`) | Mobile (`390px`) | Presentation |
|---|---|---|---|
| **Patient** | Visible | Visible | Single-line `truncate` clickable patient name (`handleOpenProfile`) |
| **Chart Number** | Visible (`#DEV-0001`) | Hidden (`hidden sm:table-cell`) | Monospace single-line chart identifier |
| **Assignment Status** | `Assignment Status` | `Status` (`Assigned` / `Unassigned`) | Derived strictly from `Boolean(pt.assigned_doctor_id)`; zero icons |
| **Action** | `Action` (`Open Record`) | `Action` (`Open Record`) | Single `Open Record` button right-aligned (`w-[106px]`+) |

## Removed From List View
- Visit counts, masked phone numbers, masked emails, last visit dates, branch labels, assigned doctor names, pediatric pills, `Appointment`, `Transfer`, `Release`, action dropdowns, and extra icons are omitted from List View while preserved in Card View.
