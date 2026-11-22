# 01 — DENTRA V2 COMPLETE MOBILE UI AUDIT

**Project:** DENTRA V2 — Multi-Tenant Dental Practice Management & Clinical Platform  
**Repository:** `/home/zendrick/projects/Clinic`  
**Audit Date:** 2026-11-22  
**Audit Scope:** Complete Mobile UI Audit, Screenshot Evidence & Interaction Inventory (Read-Only Baseline Investigation)  
**Protected Interface Notice:** The Appointment Calendar UI (`/app/calendar`) is **FINISHED AND PROTECTED**. It is documented in this audit strictly as an observational baseline; zero visual, layout, or styling changes are proposed for Calendar.

---

## 1. Executive Summary

DENTRA V2 has a strong architectural foundation for mobile navigation and clinical workflows, including:
- A native-style persistent 5-tab bottom navigation bar (`MobileBottomNav.tsx`) with `motion/react` spring indicators, safe-area inset awareness (`env(safe-area-inset-bottom)`), and `>= 44x44px` touch targets.
- Intelligent **Clinic Operations Mode** separation (`solo_practice` / All-in-One vs `team_based` / Team-Based Practice) that dynamically adapts the administrator's bottom dock and `More` bottom sheet menu.
- Purpose-built mobile card representations (`useIsMobile(768)`) already implemented in core operational modules: **Appointment Calendar** (`MobileAgendaView.tsx`), **Patient Registry** (`MobilePatientCard.tsx`), **Reception & Queue Desk** (`Staff/Dashboard.tsx`), **Doctor Command Center** (`DCC/CommandCenter.tsx`), **Follow-Up Center** (`FollowUp/Index.tsx`), and **Billing & POS** (`Billing/Index.tsx`).

However, when evaluated holistically across all 19 mobile-accessible panels at `320×568` through `430×932`, **the application exhibits a split personality between native-feeling operational screens and desktop-compressed administrative/clinical screens**:

1. **Extreme Vertical Scroll Depth on Home & Dashboards (`4,881px` – `5,279px` on Admin Overview):** On a standard `390×844` mobile screen, Admin Overview (`/app/admin`) is nearly **6 full viewport heights tall** (`4,981px`) due to stacked metadata pills, an onboarding wizard, a 7-tile quick-action grid, 4 tall KPI cards, a doctors readiness list, an alerts card, and a 4-column HTML table at the bottom.
2. **Unadapted Desktop DataTables in All Administration Panels (`Workforce`, `Branches`, `Reports`, `Packages & Services`, `Audit Logs`, `Exports`):** While `DataTable.tsx` supports a `mobileCard` prop, **none of the 6 Clinic Administration modules pass `mobileCard`**. Consequently, every administrative table renders as a multi-column horizontal scroll container (`overflow-x-auto`) on mobile phones, forcing users to pan horizontally across 5 to 8 columns to see statuses or tap row actions.
3. **Divergence Between `More` Bottom Sheet and Standalone `/app/more` Route:** Tapping `More` on the bottom navbar opens `BottomSheet` powered by client-side `resolveMoreMenuSections()` (which respects `team_based` vs `solo_practice` deduplication and section naming). However, navigating directly to `/app/more` renders `Pages/More/Index.tsx` using server-side `MobileHomeController::more()`, which ignores `operations_mode`, uses legacy section titles (`Practice Operations`), duplicates bottom-dock items (`Admin Overview`, `Workforce Management`, `Branch Management`, `Management Reports`), and adds a redundant `Clinic Administration` button at the bottom.
4. **Desktop-Dense Sub-Navigation & Filter Toolbars:** Modules like `Workforce Management` (6 horizontal tab pills + Invite CTA + 3 filter dropdowns + search input), `Follow-Up Center` (3 mode buttons + 6 sub-tab pills + search + doctor filter + date range), and `Clinic Settings` (duplicate `AdminModuleNav` pill bar + embedded Data Portability section duplicating `/app/admin/exports`) stack multiple control bars above the fold, pushing actual data below `650px–900px` of vertical chrome.
5. **Chairside Digital Index Card / Treatment Ledger Mobile Compression:** Inside `Patients/Workspace.tsx` (`?tab=ledger`) and `Clinical/Workspace.tsx`, the canonical Digital Index Card (`TreatmentLedger.tsx`) renders a dense multi-column ledger table and multi-button action toolbars designed for desktop width, requiring horizontal scrolling during chairside mobile use.

---

## 2. Current Mobile UI Condition by Layer

| Layer | Current Condition | Native-App Readiness | Summary |
| :--- | :--- | :--- | :--- |
| **Bottom Navbar (`MobileBottomNav.tsx`)** | Production-Grade | **9.5 / 10 (Accepted)** | Fixed 5-tab dock (`h-16`), frosted-glass surface, Lucide icons, spring active pill, role & operations-mode aware. **Positioning and structure are accepted and protected.** |
| **More Bottom Sheet (`BottomSheet.tsx`)** | Production-Grade | **9.0 / 10** | Swipe-to-dismiss sheet with branch/organization switchers, clean operations-mode sectioning (`Operation` & `Administration`), and single sign-out CTA. |
| **Top Application Header (`AppShellLayout.tsx`)** | Good with minor crowding | **7.5 / 10** | Sticky `h-16` header with subscription days-left pill, notification bell popover, and user avatar dropdown. Clean on `390px+`, slightly tight on `320px`. |
| **Protected Calendar (`/app/calendar`)** | **FINISHED & PROTECTED** | **9.5 / 10 (Do Not Touch)** | Custom single-row mobile toolbar, Lightswind expandable search bar, Google Calendar month grid, `MobileAgendaView` day/agenda cards, off-canvas drawer. **Protected.** |
| **Operational Panels (`Reception`, `DCC`, `Patients`, `Follow-Up`, `Billing`)** | Functional Mobile Cards, High Vertical Chrome | **7.0 / 10** | Use `useIsMobile(768)` to render mobile cards instead of wide tables, but suffer from tall stacked KPI headers, multi-row filter toolbars, and long vertical scroll depth. |
| **Admin Overview (`/app/admin`)** | Desktop Grid Stacked Vertically | **5.5 / 10** | Renders all desktop sections in a single `4,981px`-tall column; includes redundant 7-tile quick-action grid and a raw HTML table at the bottom. |
| **Admin Modules (`Workforce`, `Branches`, `Reports`, `Packages/Services`, `Settings`, `Exports`, `Audit Logs`)** | Desktop Tables in Horizontal Scroll Containers | **4.5 / 10** | Breadcrumb headers + multi-select toolbars + unadapted `DataTable` (`overflow-x-auto`) without `mobileCard` renderers. |
| **Clinical & Patient Workspace (`/app/patients/{id}`, `/app/clinical/encounters/{id}`)** | Desktop Header + Wide Ledger Table | **5.5 / 10** | `PersistentPatientHeader` stacks tall demographic/SPI alert blocks above 6 horizontal tabs; `TreatmentLedger` requires horizontal scrolling on mobile. |

---

## 3. All-in-One Configuration (`solo_practice`) Assessment

### 3.1 What the User Sees After Login
- **Landing Route:** `/app/admin` (**Admin Overview**).
- **Bottom Navigation Bar (5 Tabs):**
  1. **Home** (`/app/admin`) — Lucide `Home`
  2. **Calendar** (`/app/calendar`) — Lucide `CalendarDays`
  3. **Workspace** (`/app/dcc`) — Lucide `ClipboardList`
  4. **Patients** (`/app/patients`) — Lucide `Users`
  5. **More** (`/app/more` sheet trigger) — Lucide `LayoutGrid`
- **More Bottom Sheet Contents:**
  - **Context Switcher:** `Switch Active Branch` dropdown (`Makati Flagship Branch`, etc.).
  - **Section 1 — `Operation`:**
    1. `Reception` (`/app/staff/dashboard`)
    2. `Follow-Up Center` (`/app/follow-ups`)
    3. `Billing` (`/app/billing`)
  - **Section 2 — `Administration`:**
    1. `Workforce Management` (`/app/admin/workforce`)
    2. `Branch Management` (`/app/admin/branches`)
    3. `Management Reports` (`/app/admin/reports`)
    4. `Clinic Packages & Services` (`/app/admin/packages-services`)
    5. `Audit Logs` (`/app/audit-logs`)
    6. `Clinic Settings` (`/app/admin/settings`)
    7. `Data Portability & Exports` (`/app/admin/exports`)
  - **Footer Action:** `Sign Out of Clinic Session` button.

### 3.2 How Modules Are Organized & Accessible
- **Unified Override Access:** In `solo_practice`, a doctor-owner or solo administrator can seamlessly transition between clinical work (`Workspace` $\rightarrow$ `/app/dcc`, `Calendar`, `Patients`), front-desk operations (`More` $\rightarrow$ `Operation` $\rightarrow$ `Reception`, `Follow-Up Center`, `Billing`), and practice governance (`Home` $\rightarrow$ `/app/admin` and `More` $\rightarrow$ `Administration`).

### 3.3 Key Findings in All-in-One Configuration
- **Navigation Duplication Inside Admin Overview (`/app/admin`):** The Admin Overview page renders a 7-button **"Clinic Administration Modules"** card (`Workforce`, `Branches`, `Packages & Services`, `Reports`, `Data Exports`, `Clinic Settings`, `Audit Logs`) right near the top of the screen. Every single one of those 7 buttons duplicates the `Administration` section inside the `More` bottom sheet, consuming `~310px` of prime above-the-fold vertical screen space before the solo practitioner sees a single appointment or queue number.
- **Excessive Vertical Scrolling on Home (`4,981px` at `390×844`):** When a solo doctor opens `Home` (`/app/admin`), the initial `390×844` viewport is entirely consumed by:
  1. Top app header (`64px`)
  2. Tenant / Scope / Role pill card + Active Branch / All Clinic Branches toggle + branch select dropdown (`~145px`)
  3. Clinic Onboarding Checklist card (`~360px`)
  4. Clinic Administration Modules 7-tile grid (`~310px`)
  **Result:** On initial load at `390×844`, **zero daily clinical or financial KPIs are visible above the fold**. The user must scroll past `~880px` just to reach "Today's Appointments" and "Live Waiting-Room Queue".
- **Dual Settings URLs:** The quick-action tile on `/app/admin` links to `/app/admin/preferences`, whereas the `More` sheet links to `/app/admin/settings`. Both render `Pages/Admin/Preferences.tsx`.

---

## 4. Team-Based Configuration (`team_based`) Assessment

### 4.1 Role-Based Landing Pages & Navigation

| Role | Post-Login Landing | Bottom Navigation Bar (5 Tabs) | More Sheet Sections |
| :--- | :--- | :--- | :--- |
| **Clinic Owner / Admin (`org_owner`, `admin`, `branch_admin`)** | `/app/admin` (Admin Overview) | `Home` (`/app/admin`), `Workforce` (`/app/admin/workforce`), `Reports` (`/app/admin/reports`), `Branch` (`/app/admin/branches`), `More` | **Administration:** `Clinic Packages & Services`, `Audit Logs`, `Clinic Settings`, `Data Portability & Exports` |
| **Doctor / Dentist (`doctor`)** | `/app/dcc` (Doctor Command Center) or `/app/home` | `Home` (`/app/home`), `Calendar` (`/app/calendar`), `Workspace` (`/app/dcc`), `Patients` (`/app/patients`), `More` | **Operation:** `Follow-Up Center` (role-scoped) |
| **Receptionist / Staff (`staff`)** | `/app/staff/dashboard` (Reception) or `/app/home` | `Home` (`/app/home`), `Calendar` (`/app/calendar`), `Workspace` (`/app/staff/dashboard`), `Patients` (`/app/patients`), `More` | **Operation:** `Reception`, `Follow-Up Center`, `Billing` |

### 4.2 Key Findings in Team-Based Configuration
- **Administrator Navigation Separation Works Cleanly in Bottom Bar & Sheet:** The Team-Based administrator's bottom dock (`Home`, `Workforce`, `Reports`, `Branch`, `More`) and `More` sheet (`Clinic Packages & Services`, `Audit Logs`, `Clinic Settings`, `Data Portability & Exports`) are cleanly separated from daily clinical tabs (`Calendar`, `Workspace`, `Patients`) and have zero duplication between the dock and the sheet.
- **Contradiction Inside Team-Based Admin Overview (`/app/admin`):** Even though Team-Based mode hides operational tabs (`Calendar`, `Reception`, `Follow-Up`) from the administrator's bottom navigation and `More` sheet, the **Admin Overview page (`/app/admin`) still renders operational deep-link CTAs** inside its KPI cards (`Open Appointment Calendar` $\rightarrow$ `/app/calendar`, `Open Live Queue Desk` $\rightarrow$ `/app/staff/dashboard`, `Open Follow-Up Center` $\rightarrow$ `/app/follow-ups`), AND still renders the 7-tile "Clinic Administration Modules" grid (which duplicates `Workforce`, `Branches`, `Reports` on the bottom dock and `Packages`, `Exports`, `Settings`, `Audit Logs` in the More sheet).
- **Operational Role Home (`/app/home` for Doctor & Receptionist) vs Workspace (`/app/dcc` & `/app/staff/dashboard`):**
  - When a Doctor or Receptionist taps `Home` (`/app/home`), they see `Pages/Home/Index.tsx` (greeting banner, 4 KPI cards, Quick Actions grid, Upcoming Appointments, Operational Alerts, Recent Activity).
  - When they tap `Workspace` (`/app/dcc` for Doctor, `/app/staff/dashboard` for Receptionist), they see a second 4-card KPI grid at the top of `DCC` or `Reception`, followed by urgent action banners, walk-in forms, doctor availability cards, and queue/appointment lists.
  - Several quick actions on `/app/home` (`Doctor Command Center` / `Reception Desk`, `Appointments`, `Patient Records`) duplicate the bottom navigation bar tabs (`Workspace`, `Calendar`, `Patients`) right below it.

---

## 5. Comparison: All-in-One vs Team-Based Configurations

| Dimension | All-in-One (`solo_practice`) | Team-Based (`team_based`) | Shared vs Configuration-Specific Recommendation |
| :--- | :--- | :--- | :--- |
| **Target Persona** | Solo dentist-owner or small practice where one account handles admin, reception, clinical charting, and billing. | Multi-staff dental clinic with distinct administrative governance, front-desk receptionists, and chairside doctors. | **Keep Configuration-Specific.** Do not merge their bottom navbars or More menus. |
| **Admin Bottom Dock** | `Home`, `Calendar`, `Workspace`, `Patients`, `More` | `Home`, `Workforce`, `Reports`, `Branch`, `More` | **Accepted & Protected.** Current dock division is well-suited to each workflow. |
| **Admin More Sheet** | `Operation` (`Reception`, `Follow-Up`, `Billing`) + `Administration` (7 items) | `Administration` only (`Packages & Services`, `Audit Logs`, `Clinic Settings`, `Data Portability & Exports`) | **Accepted.** Keep this exact division; sync standalone `/app/more` route to match. |
| **Admin Home (`/app/admin`)** | Needs fast glanceable today's clinical/queue/collection pulse + quick jump to chairside/reception without scrolling `5,000px`. | Needs high-level governance pulse (branch performance, workforce readiness, PRC verification alerts, collections, audit trail) without redundant 7-tile nav grids. | **Shared Component, Mode-Aware Prioritization.** Remove the redundant 7-tile "Clinic Administration Modules" block and compact the header/onboarding/KPI cards so daily pulse is visible above the fold. |
| **Operational Staff (`doctor`, `staff`)** | Uses standard operational 5-tab dock (`Home`, `Calendar`, `Workspace`, `Patients`, `More`). | Uses standard operational 5-tab dock (`Home`, `Calendar`, `Workspace`, `Patients`, `More`). | **Shared.** Operational roles share the same clinical/front-desk panels across modes. |

---

## 6. Navigation Assessment

1. **Bottom Navbar (`MobileBottomNav.tsx`):**
   - **Strengths:** Fixed positioning (`z-[1030]`), `64px` height + `env(safe-area-inset-bottom)`, crisp Lucide icons, active teal spring pill (`layoutId="dentra-bottom-nav-indicator"`), zero horizontal overflow even at `320px`.
   - **Verdict:** **Accepted as-is.** No changes to positioning or tab allocation.
2. **More Bottom Sheet (`MobileBottomNav.tsx` + `BottomSheet.tsx`):**
   - **Strengths:** Smooth spring animation, swipe-to-dismiss handle, clean branch switcher, exact items for Team-Based vs All-in-One.
   - **Issue Found:** The standalone `/app/more` full-page route (`MobileHomeController::more()` + `Pages/More/Index.tsx`) does not use the same `operations_mode` logic as the `More` bottom sheet. If a user refreshes `/app/more` or visits it directly, they see an outdated menu structure.
3. **In-Page Secondary Navigation (Breadcrumbs, Module Navs, Tab Bars):**
   - **Redundant `AdminModuleNav` on Clinic Settings & Read-Only Pages:** `Pages/Admin/Preferences.tsx` renders `<AdminModuleNav />` at the top of the page (a horizontal scrolling pill bar with `Overview`, `Workforce`, `Branches`, `Packages & Services`, `Reports`, `Data Exports`, `Clinic Settings`), whereas `Workforce`, `Branches`, `Reports`, `Packages & Services`, `Exports`, and `Audit Logs` render a different `<header>` with an `Admin Overview / [Page]` breadcrumb and a `Back to Overview` button. This is visually and structurally inconsistent across admin sub-panels.

---

## 7. Overall Design Consistency & Native-App Feel

### What Works Well
- **Color & Surface System:** Cohesive clinical navy (`#122a50`), warm gold accent (`#c5a059`), clinical teal (`#0d9488`), and clean slate borders (`border-slate-200`).
- **Protected Calendar (`/app/calendar`):** Feels genuinely native on mobile — single-row header, spring expandable search bar, clean month grid, and tactile `MobileAgendaView` day/agenda cards.
- **Mobile Patient Cards (`MobilePatientCard.tsx`):** Clean avatar badges, pediatric indicators, medical alert pills, and touch-friendly action buttons.
- **Account Profile (`/app/profile`):** Clean two-card mobile form with password strength meter and `>= 44px` inputs.

### Major Mobile UX Issues Preventing a Native-App Feel
1. **Desktop Tables in Admin Panels (`Workforce`, `Branches`, `Reports`, `Packages & Services`, `Audit Logs`, `Exports`):** All 6 admin modules render multi-column HTML tables inside `overflow-x-auto` wrappers instead of mobile card layouts (`mobileCard`). On a `320px–390px` screen, users see 2 columns and must scroll sideways to find status badges and action buttons.
2. **Extreme Vertical Stacking on Admin Overview (`/app/admin` — `4,981px` tall) and Doctor Command Center (`/app/dcc` — `3,100px+` tall):** Every section is stacked vertically at full expansion with generous padding, requiring 5–6 screenfuls of scrolling.
3. **Redundant Navigation Blocks Inside Content Views:**
   - `/app/admin` has a 7-tile "Clinic Administration Modules" card that duplicates the bottom dock / More menu.
   - `/app/admin/settings` has `<AdminModuleNav />` at the top AND an embedded "Data Portability & Exports" card at the bottom that duplicates `/app/admin/exports`.
   - `/app/home` has a "Quick Actions" 2×2 grid that duplicates `Workspace`, `Calendar`, and `Patients` on the persistent bottom navbar directly below it.
4. **Tall Multi-Row Filter Toolbars Above Tables/Cards:** `TableToolbar.tsx` stacks a full-width search bar, full-width select dropdowns, date pickers (`From` / `To`), and multi-row filter badges vertically on mobile, pushing the first data record down by `350px–550px`.
5. **Treatment Ledger / Digital Index Card Horizontal Overflow on Mobile:** `TreatmentLedger.tsx` renders an 11-column clinical ledger table (`Date`, `TDY`, `Tooth`, `Procedure / Finding`, `Fee`, `Discount`, `Net`, `Paid`, `Balance`, `Status / Sign`, `Actions`) inside an `overflow-x-auto` container without a mobile card or compact chairside view.

---

## 8. Protected Interfaces Confirmation

- **Appointment Calendar (`/app/calendar`):** Explicitly marked **PROTECTED AND FINISHED**. Captured in `docs/quality-control/mobile-ui-audit/screenshots/protected-calendar/` strictly for baseline documentation. Zero visual, layout, or styling changes are recommended or planned for Calendar.
- **Mobile Bottom Navigation Bar (`MobileBottomNav.tsx`):** Positioning, visual design, and tab allocation for both All-in-One (`Home`, `Calendar`, `Workspace`, `Patients`, `More`) and Team-Based (`Home`, `Workforce`, `Reports`, `Branch`, `More`) are **ACCEPTED AND PROTECTED**.
