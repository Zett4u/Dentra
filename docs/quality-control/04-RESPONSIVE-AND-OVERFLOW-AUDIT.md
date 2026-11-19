# DENTRA V2 — Responsive & Viewport Overflow Audit

**Document Version:** 1.0.0  
**Audit Date:** 2026-11-19  
**Target Repository:** `/home/zendrick/projects/Clinic`  
**Auditor:** Quality Control Swarm (`qc-visual-ux-resp`)  
**Harness:** Headless Playwright multi-viewport scan across 7 standard viewports  

---

## 1. Multi-Viewport Programmatic Scan Summary

An automated responsive audit was conducted using headless Chromium across 14 representative authenticated routes and 7 standardized device viewports (totaling **98 full route evaluations**).

### 1.1 Viewports Audited

| Viewport Name | Width × Height | Device Class | Primary Orientation |
| :--- | :--- | :--- | :--- |
| `mobile-360` | 360 × 800 px | Compact Android (Galaxy S20/A50) | Portrait |
| `mobile-390` | 390 × 844 px | Standard iOS (iPhone 12/13/14/15)| Portrait |
| `mobile-430` | 430 × 932 px | Large iOS (iPhone 14/15 Pro Max) | Portrait |
| `tablet-768` | 768 × 1024 px | Portrait Tablet (iPad 10.2") | Portrait |
| `tablet-1024`| 1024 × 768 px | Landscape Tablet (iPad Air/Pro)| Landscape |
| `desktop-1280`| 1280 × 800 px| Standard Laptop (MacBook 13") | Landscape |
| `desktop-1440`| 1440 × 900 px| Wide Desktop Monitor | Landscape |

### 1.2 Programmatic Scan Findings
- **Document Root Overflow (`scrollWidth > innerWidth`):** **0 incidents detected.**
  - *Technical Explanation:* In `resources/js/Components/ui/AppShellLayout.tsx`, the outer wrapper applies `overflow-x-hidden` or `overflow-hidden` on main containers, preventing the browser window from spawning an unwanted root horizontal scrollbar.
- **Internal DOM Element Clipping & Concealed Overflow:** While the document root does not overflow, **multiple inner tables, calendar grids, action toolbars, and search filters suffer from severe internal clipping and concealed horizontal overflow** on mobile screens (`360px` to `430px`).

---

## 2. Component-Level Responsive Bottlenecks

### 2.1 FullCalendar 7-Column Grid Compression (`calendar-360.png`, `calendar-390.png`)
- **Component:** `resources/js/Pages/Appointments/Components/ClinicCalendar.tsx`
- **Observed Behavior:** On screen widths between 360px and 430px, FullCalendar renders all 7 days of the week (`SUN` to `SAT`) side by side.
- **Calculated Metric:**
  - Available width on 360px screen: `360px - 32px (margins) = 328px`.
  - Day column width: `328px / 7 = 46.8px` per column.
- **Defect:** Each event badge has ~42px of usable text width. Text strings like `Valentine, Maria` or `AaaWS1012Tx06112` are truncated to 2 letters (`Val...`, `Aa...`). The month grid is functionally unreadable on any smartphone.

### 2.2 Hardcoded Minimum Widths on Billing Tables (`Billing/Index.tsx`)
- **Component:** `resources/js/Pages/Billing/Index.tsx` (lines 1161, 1197)
- **Observed Behavior:** Table markup contains hardcoded minimum width constraints:
  ```tsx
  <table className="w-full text-xs min-w-[460px]">
  <table className="w-full text-xs min-w-[480px]">
  ```
- **Defect:** On a 360px screen, `min-w-[460px]` forces the table to be 100px wider than the screen, requiring awkward sideways finger scrolling while header summaries remain stationary.

### 2.3 Patients Directory Table Action Slicing (`patients-360.png`)
- **Component:** `resources/js/Pages/Patients/RegistryShell.tsx` (line 1118)
- **Observed Behavior:** The patient table includes 5 desktop columns (`Name/Chart`, `Assigned Doctor`, `Next Visit`, `Balance`, `Actions`). On mobile portrait, the table container scrolls horizontally, but the initial view slices through the action buttons (`Open R...`, `Work...`).
- **Defect:** Users cannot see primary clinical actions without knowing they must horizontally drag the table row.

### 2.4 Mobile Header Active Branch Pill Suppression (`AppShellLayout.tsx`)
- **Component:** `resources/js/Components/ui/AppShellLayout.tsx` (lines 720–728)
- **Observed Markup:**
  ```tsx
  {resolvedBranch && (
      <span
          data-testid="header-active-branch-pill"
          className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700"
      >
          <i className="bi bi-geo-alt-fill text-amber-600 text-[11px]" aria-hidden="true" />
          <span className="max-w-36 truncate">{resolvedBranch.name}</span>
      </span>
  )}
  ```
- **Defect:** On screens `< 640px` (`sm`), the branch pill is explicitly hidden (`hidden sm:inline-flex`). In a multi-branch dental clinic, a doctor or staff member operating on their phone has **zero visual indication of which branch they are actively charting or billing against** unless they open the user dropdown!

### 2.5 Follow-Up Center Filter Bar Clipping (`follow-ups-360.png`)
- **Component:** `resources/js/Pages/FollowUp/Index.tsx`
- **Observed Behavior:** The filter toolbar places the status dropdown, `Apply` button, and `Reset` button on a single row.
- **Defect:** The `Reset` button is clipped off the right boundary (`R...`), preventing quick filter resets on 360px devices.

---

## 3. Responsive Defect Catalog (QC-RESP)

### `QC-RESP-01`: FullCalendar Month Grid Unresponsive on Phone Viewports
- **Severity:** `P1` (Critical Usability Breakdown)
- **Affected Route:** `GET /app/calendar`
- **Affected Viewports:** `mobile-360`, `mobile-390`, `mobile-430`
- **Defect Impact:** Squeezes 7 columns into 328px; day cells 46px wide; events truncated to 2 letters.
- **Root Cause:** FullCalendar initialized with static desktop `dayGridMonth` view without responsive viewport listener.
- **Recommended Fix:** Implement responsive view initialization:
  - When `window.innerWidth < 768px`, initialize calendar in `listDay` / `timeGridDay` mode or custom mobile agenda list.
  - Provide a horizontal 1-week date strip selector at the top so users can quickly tap through days.

---

### `QC-RESP-02`: Hardcoded Desktop `min-w-[460px]` / `min-w-[480px]` on Mobile Tables
- **Severity:** `P1` (Critical Usability Breakdown)
- **Affected Route:** `GET /app/billing`, `/app/follow-ups`
- **Affected Viewports:** `mobile-360`, `mobile-390`, `mobile-430`
- **Defect Impact:** Table is 100–120px wider than viewport; requires awkward horizontal dragging; action buttons occluded.
- **Root Cause:** Inline Tailwind classes `min-w-[460px]` and `min-w-[480px]` prevent tables from adopting stacked mobile card views.
- **Recommended Fix:** Replace wide desktop tables on mobile with a stacked card view (`hidden md:block` for table, `md:hidden` for cards) where each card represents an invoice or record with clear action buttons.

---

### `QC-RESP-03`: Mobile Suppression of Active Branch Context Pill
- **Severity:** `P2` (Major Inconsistency / Clinical Risk)
- **Affected Route:** Global Shell (`/app/**`)
- **Affected Viewports:** `mobile-360`, `mobile-390`, `mobile-430`
- **Defect Impact:** Clinicians cannot see active branch context on phones; risk of scheduling or charting against wrong facility.
- **Root Cause:** Class `hidden sm:inline-flex` suppresses the pill below 640px.
- **Recommended Fix:** Keep branch pill visible on mobile: move it to a compact subtitle under the page title, or render a compact branch icon pill in the mobile topbar or bottom navigation.

---

### `QC-RESP-04`: Follow-Up Center Action Bar Horizontal Overflow
- **Severity:** `P2` (Major Inconsistency)
- **Affected Route:** `GET /app/follow-ups`
- **Affected Viewports:** `mobile-360`
- **Defect Impact:** Reset filter button is clipped off the screen edge.
- **Root Cause:** Flex row without `flex-wrap` on search filter controls.
- **Recommended Fix:** Wrap filter controls onto a structured 2-row layout on mobile with `w-full` buttons.

---

### `QC-RESP-05`: Tablet 768px Sidebar Transition Gap
- **Severity:** `P3` (Minor Polish)
- **Affected Route:** Global Shell (`/app/**`)
- **Affected Viewports:** `tablet-768` (`768×1024`)
- **Defect Impact:** At exactly 768px (iPad portrait), the desktop sidebar is hidden behind the hamburger menu (`lg:sticky` only applies at 1024px), but no bottom navigation appears, leaving the tablet in a hybrid state.
- **Root Cause:** Responsive breakpoint for sidebar expansion is set to `lg:` (1024px) rather than providing a dedicated tablet icon rail.
- **Recommended Fix:** Support collapsed icon rail on `md:` (768px) or provide bottom navigation on all devices below 1024px.

---

## 4. Responsive Audit Summary Matrix

| Viewport | Tested Routes | Root Overflow | Internal Clipping Incidents | Touch Target Defect Rate | Mobile Usability Rating |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **360×800** | 14 | 0 | 6 routes (Calendar, Patients, Billing, Follow-Up, Admin Team, Admin Branches) | 52.4% average | **POOR (Requires Stage 8 Fix)** |
| **390×844** | 14 | 0 | 5 routes (Calendar, Patients, Billing, Follow-Up, Admin Team) | 48.7% average | **POOR (Requires Stage 8 Fix)** |
| **430×932** | 14 | 0 | 4 routes (Calendar, Patients, Billing, Follow-Up) | 43.1% average | **SUB-OPTIMAL** |
| **768×1024** | 14 | 0 | 1 route (Calendar month event density) | 24.6% average | **ACCEPTABLE** |
| **1024×768** | 14 | 0 | 0 routes | 16.2% average | **GOOD** |
| **1280×800** | 14 | 0 | 0 routes | 8.1% average | **EXCELLENT** |
| **1440×900** | 14 | 0 | 0 routes | 4.3% average | **EXCELLENT** |

---

## 5. Stage 10 (v10) 12-Viewport Responsive Sweep & Overflow Verification

**Executed By:** `v10-qa-visual-perf` (v10 Wave 2)  
**Audit Date:** 2026-11-19  
**Harness:** Live Chromium (Playwright) against `http://127.0.0.1:8000` (DevHarness synthetic Org Owner, Verified Doctor, and Platform Super Admin sessions)  
**Overall Automated Sweep Result:** **12/12 Viewports PASS** (`0` horizontal overflow incidents, `0` sidebar/main overlaps, `0` header control collisions, `0` uncaught `pageerror`)

### 5.1 Complete 12-Viewport Matrix (`/app/home` — Org Owner)

| # | Viewport | Device Class | `scrollWidth` / `innerWidth` | Root Overflow | Desktop `#clinic-sidebar-nav` | Mobile `MobileBottomNav` | Sidebar/Main Overlap | Header Control Overlaps | `pageerror` | Result |
| :-: | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| 1 | **`320×568`** | Compact Small Phone (iPhone SE) | `320 / 320` | `0 px` | Off-canvas (hidden) | **Visible** | None | `0` | `0` | **PASS** |
| 2 | **`360×800`** | Compact Android | `360 / 360` | `0 px` | Off-canvas (hidden) | **Visible** | None | `0` | `0` | **PASS** |
| 3 | **`375×812`** | Standard Compact iOS | `375 / 375` | `0 px` | Off-canvas (hidden) | **Visible** | None | `0` | `0` | **PASS** |
| 4 | **`390×844`** | Standard iOS (iPhone 14/15) | `390 / 390` | `0 px` | Off-canvas (hidden) | **Visible** | None | `0` | `0` | **PASS** |
| 5 | **`412×915`** | Standard Android (Pixel/Galaxy) | `412 / 412` | `0 px` | Off-canvas (hidden) | **Visible** | None | `0` | `0` | **PASS** |
| 6 | **`430×932`** | Large iOS (Pro Max) | `430 / 430` | `0 px` | Off-canvas (hidden) | **Visible** | None | `0` | `0` | **PASS** |
| 7 | **`768×1024`** | Portrait Tablet (iPad) | `768 / 768` | `0 px` | Off-canvas (hidden) | **Visible** | None | `0` | `0` | **PASS** |
| 8 | **`1024×768`** | Landscape Tablet / Small Laptop (`lg` breakpoint) | `1024 / 1024` | `0 px` | **Visible (persistent)** | Hidden | None | `0` | `0` | **PASS** |
| 9 | **`1280×800`** | Standard Laptop | `1280 / 1280` | `0 px` | **Visible (persistent)** | Hidden | None | `0` | `0` | **PASS** |
| 10 | **`1440×900`** | Desktop Monitor | `1440 / 1440` | `0 px` | **Visible (persistent)** | Hidden | None | `0` | `0` | **PASS** |
| 11 | **`1920×1080`** | Full HD Wide Desktop | `1920 / 1920` | `0 px` | **Visible (persistent)** | Hidden | None | `0` | `0` | **PASS** |
| 12 | **`844×390`** | Mobile Landscape | `844 / 844` | `0 px` | Off-canvas (hidden) | **Visible** | None | `0` | `0` | **PASS** |

### 5.2 Multi-Role Priority Route Responsive Verification (19 Captures)

Across all 19 priority module captures in `docs/quality-control/screenshots/v10/` spanning Org Owner (`/app/home`, `/app/calendar`, `/app/staff/dashboard`, `/app/patients`, `/app/follow-ups`, `/app/billing`, `/app/admin`, `/app/admin/branches`, `/app/admin/staff`, `/app/admin/doctors`), Verified Doctor (`/app/dcc`), and Platform Super Admin (`/app/platform/overview`):
- **HTTP Status:** `200` on `19/19` routes.
- **Root Horizontal Overflow (`scrollWidth > innerWidth`):** `0/19` (`scrollWidth === innerWidth` on every route at `320px`, `390px`, and `1440px`).
- **Sidebar / Main Content Overlap (`>= 1024px`):** `0/19`.
- **Top Header Control Collisions:** `0/19`.
- **Uncaught Browser Exceptions (`pageerror`):** `0` across all 3 role sessions.

*Note: Independent responsive & visual design scoring remains reserved for the Wave 3 Independent Design Reviewer.*
