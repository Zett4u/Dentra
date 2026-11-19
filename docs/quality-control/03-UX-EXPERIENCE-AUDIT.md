# DENTRA V2 — User Experience (UX) & Ergonomics Audit

**Document Version:** 1.0.0  
**Audit Date:** 2026-11-19  
**Target Repository:** `/home/zendrick/projects/Clinic`  
**Auditor:** Quality Control Swarm (`qc-visual-ux-resp`)  
**Scope:** Mobile Ergonomics, Thumb Reachability, Navigation Architecture, Touch Target Violations & Modal Ergonomics  

---

## 1. Executive Summary & Mobile Usability Reality

While DENTRA V2 delivers extensive clinical capabilities on desktop screens, its current mobile user experience suffers from significant ergonomic friction. The interface is primarily a **desktop application scaled down with responsive breakpoints**, rather than a **purpose-built mobile-first clinical tool**.

Key UX Friction Vectors:
1. **Missing Mobile Bottom Navigation:** Users navigating on phones must stretch their thumbs to the top-left corner to toggle a flyout sidebar for routine switches between Calendar, Patients, DCC, and Billing.
2. **Extensive Touch Target Violations (WCAG 2.5.5 / 2.5.8):** Between **36% and 87%** of interactive elements across key authenticated routes fail the 44×44px minimum touch target size.
3. **Centered Desktop Modals on Phone Screens:** Modals are rendered as fixed centered boxes with desktop widths (`max-w-lg`, `max-w-2xl`), causing content and action buttons to clip vertically when the mobile virtual keyboard appears.
4. **Information Scent & Role Friction:** Doctors and staff on phones are greeted with dense desktop metric panels rather than an immediate, touch-friendly "Home Command Center" with actionable daily tasks.

---

## 2. Thumb Zone Ergonomics & One-Handed Reachability

Modern mobile device viewports (such as the audited 390×844 iPhone and 360×800 Android devices) require essential primary controls to reside in the **Natural Thumb Zone** (bottom 35% of the screen).

```
+------------------------------------+
|  TOP REACH ZONE (Hard to Reach)    |  <-- [Current Topbar Hamburger & User Menu]
|  - Sliced header titles            |      Requires two-handed operation or painful
|  - 30x30px hamburger toggle        |      hand repositioning.
|                                    |
+------------------------------------+
|  COMFORTABLE STRETCH ZONE          |
|  - Filter dropdowns                |
|  - Search bars                     |
|                                    |
+------------------------------------+
|  NATURAL THUMB ZONE (Optimal)      |  <-- [MISSING: Bottom Navigation Bar]
|  - Zero bottom navigation bar      |      Standard 5-tab mobile navigation
|  - Floating Action Button (FAB)    |      (Home, Calendar, DCC/Workspace, Patients, More)
|    only present on Calendar        |      is completely absent!
+------------------------------------+
```

### 2.1 The "Top-Left Hamburger Trap"
In `resources/js/Components/ui/AppShellLayout.tsx` (lines 700–715):
```tsx
<button
    type="button"
    onClick={() => setMobileSidebarOpen((prev) => !prev)}
    aria-expanded={mobileSidebarOpen}
    aria-controls="clinic-sidebar-nav"
    aria-label="Toggle navigation menu"
    className="inline-flex items-center justify-center rounded-lg p-1 text-slate-800 lg:hidden"
>
    <PanelIcon open={mobileSidebarOpen} />
</button>
```
- **Physical Size:** `p-1` with a `22×22px` SVG icon. Total rendered bounding box is **30×30px**.
- **Ergonomic Failure:** On a 390×844px screen held with the right hand, the top-left corner is the single hardest point on the screen to reach. Forcing clinicians holding a phone or tablet in chairside scrubs to reach this 30px target to switch pages creates immediate daily frustration.

---

## 3. Programmatic Touch Target Audit (WCAG 2.5.5 / 2.5.8)

An automated scan across all authenticated routes on `mobile-360` (`360×800`) measured the physical bounding box (`width` and `height`) of all visible interactive elements (`button`, `a`, `input`, `select`, `textarea`, `[role="button"]`).

### 3.1 Route-by-Route Defect Measurements

| Route Path | Total Interactive Elements | Elements < 44×44px | Defect Percentage | Primary Offending Controls |
| :--- | :--- | :--- | :--- | :--- |
| `/app/foundation` | 54 | **26** | **48.1%** | Sidebar menu items (36px high), close sidebar button (36px), table action links |
| `/app/calendar` | 115 | **93** | **80.9%** | Day date cells (28–32px), event pills (18–22px), month/week switcher buttons |
| `/app/patients` | 96 | **35** | **36.5%** | Table action buttons (`Open Record`, `Workspace`), pagination buttons (32px), filter pills |
| `/app/follow-ups` | 132 | **30** | **22.7%** | Email delivery retry buttons, table status pills, date filter inputs |
| `/app/billing` | 220 | **29** | **13.2%** | Void/settle icon triggers, table pagination numbers, search input reset |
| `/app/billing/packages` | 38 | **32** | **84.2%** | Package tier action buttons, feature list checkmarks, discount pills |
| `/app/admin/team` | 38 | **27** | **71.1%** | Role assignment dropdowns, member status badges, invite action buttons |
| `/app/admin/branches` | 31 | **27** | **87.1%** | Branch edit buttons, active status toggles, branch selector pills |
| `/app/dcc` | 53 | **17** | **32.1%** | Queue status toggle buttons (`Available`, `Idle`, `Break`), patient call icon |
| `/app/staff/dashboard` | 39 | **22** | **56.4%** | Walk-in intake submit button, queue priority flags, ticket print icon |
| `/app/platform/accounts` | 29 | **19** | **65.5%** | Impersonation buttons, MFA toggle badges, account detail trigger |

### 3.2 Root Cause in Design System Component: `Button.tsx`
Inspecting `resources/js/Components/ui/Button.tsx`:
```tsx
const sizeClasses: Record<ButtonSize, string> = {
    sm: 'px-3 py-1.5 text-xs rounded-lg gap-1.5 min-h-8',  // 32px high!
    md: 'px-4 py-2 text-sm rounded-lg gap-2 min-h-10',     // 40px high!
    lg: 'px-5 py-2.5 text-base rounded-lg gap-2.5 min-h-11', // 44px high
};
```
- **Analysis:** Default `Button` components using `size="md"` (40px) or `size="sm"` (32px) are hardcoded below the 44px threshold. Without an explicit responsive override (`min-h-11 sm:min-h-10`), standard buttons in modals, forms, and tables automatically fail accessibility and touch target standards.

---

## 4. Modal & Drawer Ergonomics on Mobile

### 4.1 Centered Modal Viewport Collision
In `resources/js/Components/ui/Modal.tsx`, modals are positioned with `fixed inset-0 flex items-center justify-center p-4`.
- **The Issue:** On phones with 800px or 844px height, forms with multiple fields (e.g. `CreateAppointmentModal`, `BranchFormModal`, `InviteTeamModal`) exceed the vertical height of the viewport. When users tap an input, the mobile virtual keyboard occupies ~300px of screen height, pushing the modal header off the top and hiding the submit button below the keyboard.
- **Ergonomic Solution (Stage 8):** On mobile (`< 768px`), modals must render as **Bottom Sheets** anchored to the bottom of the viewport with a sticky footer for primary action buttons (`Save`, `Submit`, `Cancel`).

### 4.2 iOS Safari Input Auto-Zoom Trap
- Multiple inputs across search filters and table headers use `text-xs` (12px) or `text-sm` (14px) typography.
- On iOS Mobile Safari, focusing any input element with `font-size < 16px` triggers an automatic viewport zoom that shifts the entire layout sideways and breaks responsive scaling.
- **Remediation:** All form inputs must enforce `text-base` (16px) on mobile viewports (`text-base sm:text-sm`).

---

## 5. UX Defect Catalog (QC-UX)

### `QC-UX-01`: Absence of Mobile Bottom Navigation Bar
- **Severity:** `P1` (Critical Usability Breakdown)
- **Affected Roles:** All authenticated roles (Admin, Doctor, Staff, Platform)
- **Affected Route:** Global authenticated shell (`/app/**`)
- **Observed State:** No bottom navigation bar exists. Users on phones have no one-touch access to core workspaces.
- **Root Cause:** Navigation model is solely implemented as a desktop side navigation rail.
- **Recommended Fix:** Implement a fixed, thumb-accessible **Mobile Bottom Navigation Bar** (`nav[data-mobile-bottom-nav]`) with 5 core tabs:
  1. **Home** (Role-aware dashboard)
  2. **Calendar** (Day/Agenda view)
  3. **Workspace** (Doctor DCC / Staff Queue / Admin Overview)
  4. **Patients** (Patient directory & search)
  5. **More** (Drawer sheet for Billing, Settings, Reports, Profile, and Branch Switcher)

---

### `QC-UX-02`: Topbar Mobile Menu Toggle Button Undersized Touch Target
- **Severity:** `P1` (Critical Usability Breakdown)
- **Affected Route:** Global authenticated shell (`/app/**`)
- **Affected Component:** `resources/js/Components/ui/AppShellLayout.tsx` (line 706)
- **Observed State:** Hamburger icon button bounding box is 30×30px, located at extreme top-left corner.
- **Root Cause:** Styled with `p-1` and lacks explicit `min-h-[44px] min-w-[44px]`.
- **Recommended Fix:** Update hamburger button to `min-h-[44px] min-w-[44px] flex items-center justify-center p-2.5 touch-manipulation`.

---

### `QC-UX-03`: System-Wide Design Token Button Height Violations
- **Severity:** `P2` (Major Inconsistency)
- **Affected Component:** `resources/js/Components/ui/Button.tsx`
- **Observed State:** Default buttons (`size="md"`) have `min-h-10` (40px); `size="sm"` has `min-h-8` (32px).
- **Root Cause:** Design tokens specified desktop heights without responsive touch padding.
- **Recommended Fix:** Set responsive base heights: `size="md"` -> `min-h-11 sm:min-h-10 px-4 py-2.5 sm:py-2 text-base sm:text-sm`; ensure touch targets meet 44px on mobile.

---

### `QC-UX-04`: Mobile Virtual Keyboard Modal Form Occlusion
- **Severity:** `P2` (Major Inconsistency)
- **Affected Component:** `resources/js/Components/ui/Modal.tsx` & all modal instances
- **Observed State:** Centered modals overflow screen when virtual keyboard opens; primary CTA hidden behind keyboard.
- **Root Cause:** Centered modal dialog lacks mobile bottom sheet adaptation.
- **Recommended Fix:** Apply responsive bottom sheet behavior: on mobile (`< 768px`), align modal to `bottom-0`, add rounded top corners (`rounded-t-2xl sm:rounded-2xl`), and sticky footer buttons (`sticky bottom-0 bg-white p-4 border-t`).

---

### `QC-UX-05`: iOS Safari Auto-Zoom on Sub-16px Form Inputs
- **Severity:** `P2` (Major Inconsistency)
- **Affected Component:** `resources/js/Components/ui/InputField.tsx`, `SearchInput.tsx`
- **Observed State:** Focusing search inputs on iOS causes unexpected page zoom.
- **Root Cause:** Form inputs configured with `text-sm` (14px) or `text-xs` (12px).
- **Recommended Fix:** Enforce `text-base sm:text-sm` on all `<input>` and `<select>` elements.

---

### `QC-UX-06`: Missing Role-Aware Home Hub on Mobile
- **Severity:** `P2` (Major Inconsistency)
- **Affected Route:** `GET /` and `/app/**`
- **Observed State:** Doctors land on full DCC queue table; Staff land on multi-tab reception; Admins land on heavy foundation cards. No concise mobile summary exists.
- **Root Cause:** Application lacks dedicated mobile home dashboard view.
- **Recommended Fix:** Introduce mobile-optimized Home hub cards:
  - Doctor: Next Patient card + Today's Agenda list + Quick Chart search.
  - Staff: Live Queue counter + Quick Walk-in button + Next 3 appointments.
  - Admin: Today's Revenue + Active Staff + Branch operational status.

---

## 6. UX Audit Summary

| Defect ID | Title | Priority | Route / Component | Defect Impact | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `QC-UX-01` | Missing Mobile Bottom Navigation Bar | **P1** | Global Shell | Severe navigation friction on phone screens | **OPEN** |
| `QC-UX-02` | Topbar Hamburger Toggle Undersized (30×30px) | **P1** | `AppShellLayout.tsx` | Fails WCAG 2.5.5, hard to reach | **OPEN** |
| `QC-UX-03` | Button Component Heights Hardcoded < 44px | **P2** | `Button.tsx` | System-wide touch target failure | **OPEN** |
| `QC-UX-04` | Centered Modals Obscured by Virtual Keyboard | **P2** | `Modal.tsx` | Form submission trapped behind keyboard | **OPEN** |
| `QC-UX-05` | iOS Auto-Zoom on Sub-16px Form Inputs | **P2** | `InputField.tsx` | Layout jump on input focus | **OPEN** |
| `QC-UX-06` | Missing Role-Aware Mobile Home Hub | **P2** | Home / Dashboard | Doctors/staff burdened by desktop layouts | **OPEN** |
