# 05 — Staff Directory Responsive Table Redesign

**Route:** `/app/admin/staff`  
**Component:** `resources/js/Pages/Admin/Staff.tsx`

---

## 1. Layout & Density Improvements

Refined `directoryColumns` and `<DataTable>` props in `Admin/Staff.tsx` while keeping search, role/status/branch filters, column sorting, pagination, mobile cards, `Manage Member` modal, and Branch Matrix view intact:

1. **Compact Table Density:** Added `density="compact"` on `<DataTable testId="team-members-table">` to tighten cell padding across all 7 columns (`TEAM MEMBER`, `CODE`, `ROLE`, `CLINICAL STANDING`, `BRANCH`, `STATUS`, `ACTIONS`).
2. **Team Member Column:** Constrained column width (`min-w-[190px] max-w-[260px]`), kept member name truncated smoothly beside crisp `SSO` / `Local` badges (with full tooltip text `"Xoftware X SSO"` / `"Local clinic account"`), and truncated long email addresses (`truncate max-w-[220px]`) with full email hover `title`.
3. **Concise Role & Standing Columns:** Renamed `'Role & Sub-Category'` to **`Role`** (left-aligned with compact badge/sub-label) and tightened `'Clinical Standing'` (`Verified (PRC-...)` / `Unverified PRC` / `Support / Non-Clinical`).
4. **Branch Multi-Assignment Handling:** Renamed `'Assigned Branches'` to **`Branch`**, allowed branch chips up to `max-w-[165px]` (visually verified so `"Makati Flagship Branch"` & `"BGC Satellite Branch"` render without clipping), and capped visible chips to 2 per row with a `+N more` overflow chip (tooltip listing additional branches).

---

## 2. Responsive Behavior

- **Desktop (`1440x900`, `1366x768`) & Tablet (`768x1024`):** Zero horizontal page overflow (`scrollWidth === clientWidth`).
- **Mobile (`390x844`):** Automatically switches to `mobileCard` (`data-testid="staff-card-*"`) stacked cards (`08-staff-mobile-390.png`).
