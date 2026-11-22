# 05 — MOBILE REDESIGN RECOMMENDATIONS

**Project:** DENTRA V2  
**Audit Date:** 2026-11-22  
**Guiding Principle:** Preserve all desktop (`>=1024px`) layouts, backend functionality, and protected interfaces untouched. Target mobile (`<768px`) presentation one panel at a time to eliminate horizontal table scrolling, visual collisions, control-bar bloat, and navigation duplication.

---

## 1. Classification Matrix by Panel

| Classification | Panels Included | Rationale |
| :--- | :--- | :--- |
| **1. DO NOT TOUCH (Protected)** | **Appointment Calendar (`/app/calendar`)**, **Mobile Bottom Navbar (`MobileBottomNav.tsx`)**, **More Bottom Sheet (`BottomSheet.tsx`)** | Explicitly protected and accepted. Calendar has a finished Google Calendar-grade mobile header, month grid,Lightswind expandable search bar, and `MobileAgendaView` cards. Bottom navbar and More sheet have accepted 5-tab layouts for both All-in-One and Team-Based modes. |
| **2. KEEP AS-IS** | **Login Gateway (`/login`)**, **Account Profile & Security (`/app/profile`)**, **Header Notification Bell & Account Menu** | Clean, well-proportioned mobile forms and popovers with `>=44px` touch targets and zero horizontal overflow. |
| **3. IMPROVE (Targeted Layout & Toolbar Refinement)** | **Standalone More Page (`/app/more`)**, **Operational Mobile Home (`/app/home`)**, **Doctor Command Center (`/app/dcc`)**, **Reception & Queue Desk (`/app/staff/dashboard`)**, **Patient Registry (`/app/patients`)**, **Follow-Up Center (`/app/follow-ups`)**, **Billing & POS (`/app/billing`)**, **Branch Management (`/app/admin/branches`)**, **Clinic Packages & Services (`/app/admin/packages-services`)**, **Clinic Settings (`/app/admin/settings`)**, **Data Portability & Exports (`/app/admin/exports`)**, **Audit Logs (`/app/audit-logs`)** | Already have mobile card rendering (`useIsMobile(768)` or `mobileCard`), but need filter-overflow fixes, compact `2×2` summary grids, collapsible toolbars, or deduplication of redundant blocks. |
| **4. REBUILD MOBILE PRESENTATION (`<768px` Only)** | **Admin Overview (`/app/admin`)**, **Workforce Management Console (`/app/admin/workforce`)**, **Management Reports (`/app/admin/reports`)**, **Patient Workspace & Digital Index Card (`/app/patients/{id}`) &, Active Clinical Encounter (`/app/clinical/encounters/{visit}`)** | Currently render desktop multi-column tables (`overflow-x-auto`), floating toolbar collisions (`MOB-DEF-01`), or `5,000px`-tall unprioritized vertical stacks on mobile phones. |

---

## 2. Configuration-Specific Recommendations

### A. All-in-One Configuration (`solo_practice`)
1. **Preserve the Unified 5-Tab Bottom Dock & More Sheet:**
   - Bottom Dock: `Home` (`/app/admin`), `Calendar` (`/app/calendar`), `Workspace` (`/app/dcc`), `Patients` (`/app/patients`), `More`.
   - More Sheet: `Operation` (`Reception`, `Follow-Up Center`, `Billing`) + `Administration` (`Workforce Management`, `Branch Management`, `Management Reports`, `Clinic Packages & Services`, `Audit Logs`, `Clinic Settings`, `Data Portability & Exports`).
2. **Make All-in-One Home (`/app/admin`) Immediately Actionable for a Solo Practitioner:**
   - On `<768px`, hide the redundant 7-tile `Clinic Administration Modules` block (all 7 are already in the `More` sheet).
   - Collapse the Onboarding Wizard into a 1-line progress bar (`Setup 4/7 Completed · Tap to expand`) so the solo doctor immediately sees a `2×2` daily pulse grid (`Today's Appointments`, `Live Queue`, `Collected Today`, `Open Recalls`) above the fold on initial login.
   - Keep the quick deep links on those 4 KPI cards (`Open Calendar`, `Open Queue Desk`, `Open Reports`, `Open Follow-Ups`) enabled in All-in-One mode.

### B. Team-Based Configuration (`team_based`)
1. **Preserve Role-Specific Bottom Docks & More Sheets:**
   - **Administrator:** `Home` (`/app/admin`), `Workforce` (`/app/admin/workforce`), `Reports` (`/app/admin/reports`), `Branch` (`/app/admin/branches`), `More` (`Clinic Packages & Services`, `Audit Logs`, `Clinic Settings`, `Data Portability & Exports`).
   - **Doctor:** `Home` (`/app/home`), `Calendar` (`/app/calendar`), `Workspace` (`/app/dcc`), `Patients` (`/app/patients`), `More` (`Follow-Up Center`).
   - **Receptionist / Staff:** `Home` (`/app/home`), `Calendar` (`/app/calendar`), `Workspace` (`/app/staff/dashboard`), `Patients` (`/app/patients`), `More` (`Reception`, `Follow-Up Center`, `Billing`).
2. **Synchronize `/app/more` Full-Page Route with the `More` Bottom Sheet:**
   - Update `MobileHomeController::more()` and `Pages/More/Index.tsx` so navigating to `/app/more` in Team-Based mode renders the exact same 4 `Administration` items as the `More` bottom sheet (and in All-in-One mode renders `Operation` + `Administration`), removing the duplicate `Clinic Preferences & Settings` card from the bottom.
3. **Focus Team-Based Admin Overview (`/app/admin`) on Governance:**
   - Hide the redundant 7-tile `Clinic Administration Modules` block on mobile.
   - Compact the 4 KPI cards into a `2×2` grid above the fold, and elevate `Doctors & Workforce Readiness` (available doctors, PRC verification pending) and `Administrative Alerts` right below the `2×2` KPI summary.

---

## 3. Panel-by-Panel Mobile Redesign Recommendations

### 3.1 Active Clinical Encounter (`/app/clinical/encounters/{visit}`) & Patient Workspace (`/app/patients/{id}`) — **[REBUILD MOBILE PRESENTATION]**
- **Fix Floating Action Bar Collision (`MOB-DEF-01`):**
  - Position `ClinicalActionToolbar` cleanly above the bottom navbar (or hide the bottom navbar inside an active chairside encounter with a clear `← Back to DCC` header button).
  - Replace the overflowing 4-button row (`[Avail Package] [Edit] [Revert] [No S...]`) with a primary 2-action sticky bar (`Save Changes` + `Complete Visit`) and an overflow `More (⋯)` menu for `Avail Package`, `Revert to Waiting`, and `Mark No-Show`.
- **Add Mobile Chairside Presentation to `TreatmentLedger.tsx` (`MOB-DEF-07`):**
  - On `<768px`, render each Digital Index Card entry as a structured mobile clinical card instead of an 11-column horizontal-scroll HTML table, while keeping the desktop 11-column table unchanged on `>=768px`.
- **Compact `PersistentPatientHeader.tsx` on Non-Overview Tabs (`MOB-DEF-09`):**
  - When `activeTab !== 'overview'` on mobile (`<768px`), render a compact sticky patient identity bar (`~88px` tall: Avatar, Name, Chart #, compact SPI allergy badge, and an `Expand Details` chevron) so 75%+ of the viewport is dedicated to the active tab (`Treatment`, `Appointments`, `Package`, `Billing`, `Timeline`).

### 3.2 Workforce Management Console (`/app/admin/workforce`) — **[REBUILD MOBILE PRESENTATION]**
- **Add `mobileCard` Renderers to All Workforce Tabs (`MOB-DEF-02`):**
  - **Tab 1 (`Staff`):** Mobile card per employee showing Name, Email, Role badge, Standing badge, Assigned Branch pills, and full-width `View & Access` + `Actions (⋯)` buttons.
  - **Tab 2 (`Verification`):** Mobile card per doctor showing Name, Specialization, PRC License # & Expiry, Verification Standing badge, and `Verify PRC` / `Edit Credentials` action buttons.
  - **Tab 3 (`Schedule`):** Mobile card per employee showing Name, Role badge, compact 7-day shift summary chips (`Mon–Sun`), and `Configure Schedule` button.
  - **Tab 4 (`Invitation`):** Mobile card per invitation showing Recipient Name/Email, Role, Expiry, Status badge, and `Resend` / `Revoke` buttons.
  - **Tab 5 (`Matrix`):** Mobile card per employee with toggleable branch assignment checkboxes instead of a wide cross-table.
  - **Tab 6 (`Role`):** Mobile card per capability row (or grouped by role accordion) instead of a 6-column horizontal matrix table.
- **Compact Header & Filters on Mobile:**
  - Place the `Invite` button inline with the breadcrumb/title header so it doesn't occupy its own vertical row below the 6 tab pills, and make the 3 filter dropdowns (`Role`, `Status`, `Branch`) collapsible behind a `Filters` toggle button on `<640px`.

### 3.3 Admin Overview (`/app/admin`) — **[REBUILD MOBILE PRESENTATION]**
- **Eliminate Above-the-Fold Clutter (`MOB-DEF-06`, `MOB-DEF-13`):**
  - Consolidate the duplicate `Active Branch / All Clinic Branches` segmented buttons and adjacent branch `<select>` into a single clean scope selector bar.
  - Default `ClinicOnboardingWizard` to its collapsed 1-line summary bar on mobile viewports (`<768px`).
  - Hide the redundant 7-tile `Clinic Administration Modules` grid on mobile (`hidden lg:block`).
  - Convert the 4 top KPI cards into a compact `2×2` mobile summary grid so all 4 daily pulse numbers are visible on the initial `390×844` screen without scrolling.
  - Convert the bottom `Recent Operational Activity` raw 4-column `<table>` into a clean mobile activity list on `<768px`.

### 3.4 Management Reports (`/app/admin/reports`) — **[REBUILD MOBILE PRESENTATION]**
- **Add `mobileCard` to `Branch Operational Breakdown` (`MOB-DEF-08`):**
  - Render each branch as a structured mobile report card (Branch Name header + `2×3` metric grid: `Workforce`, `Appts Today`, `Active Queue`, `Open Recalls`, `Collected MTD`, `Open Balance`).
- **Compact Top KPIs & Deduplicate Exports (`MOB-DEF-12`):**
  - Render the 4 report KPI cards in a `2×2` mobile grid (`grid-cols-2 lg:grid-cols-4`).
  - Replace the duplicate embedded `Cryptographic Clinic Archives` table at the bottom with a compact link button to `/app/admin/exports`.

### 3.5 Shared `TableToolbar.tsx`, `FollowUp/Index.tsx`, `Billing/Index.tsx`, `Exports.tsx`, `AuditLogs.tsx`, `Preferences.tsx` — **[IMPROVE]**
- **Fix Card Border Overflows (`MOB-DEF-04`, `MOB-DEF-05`):**
  - In `TableToolbar.tsx` and `FollowUp/Index.tsx`, make select filter wrappers full-width (`w-full sm:w-auto flex-col sm:flex-row`) on `<640px` so `<select>` elements never bleed outside their parent card borders.
  - In `Admin/Exports.tsx`, add `flex-wrap` to the branch export selector container so `Export Selected Branch` never overflows the card border.
- **Compact `Billing & POS` (`MOB-DEF-10`) & `Follow-Up Center` (`MOB-DEF-11`):**
  - In `Billing/Index.tsx`, change the 4 summary cards from a 1-column stack to a compact `2×2` grid on mobile (`grid-cols-2 lg:grid-cols-4`) so invoices appear on the initial viewport.
  - In `FollowUp/Index.tsx`, compact the 3 section mode buttons into a horizontal segmented control and hide `Bulk Resend Confirmation Emails` until rows are selected (or place it inside a compact toolbar action).
- **Deduplicate Admin Breadcrumb Back Links (`MOB-DEF-15`):**
  - Remove the redundant `← Back to Overview` pill button on mobile when `Admin Overview / [Module]` breadcrumb link is already in the exact same header row.
