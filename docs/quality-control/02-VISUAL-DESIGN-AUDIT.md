# DENTRA V2 — Visual Design Audit

**Document Version:** 1.0.0  
**Audit Date:** 2026-11-19  
**Target Repository:** `/home/zendrick/projects/Clinic`  
**Auditor:** Quality Control Swarm (`qc-visual-ux-resp`)  
**Evidence Source:** Live multi-viewport screenshot captures under `docs/quality-control/screenshots/before/`  

---

## 1. Visual Design Philosophy & Design Tokens

DENTRA V2 reconstructs the visual identity of Legacy V1 while leveraging modern Tailwind CSS v4 and React 19 component architecture. The core visual system relies on clinical trust, high information density, and distinct role-oriented workspaces.

### 1.1 Palette Analysis & Token Synchronization

```
+-----------------------------------------------------------------------------------------+
|                                DENTRA COLOR PALETTE TOKENS                              |
+-------------------+---------------------+-----------------------+-----------------------+
| Token Name        | Hex Code            | CSS Variable          | Primary Usage         |
+-------------------+---------------------+-----------------------+-----------------------+
| Brand Navy Deep   | #0e2238             | --legacy-navy-950     | Desktop sidebar bg    |
| Brand Navy Base   | #122a50             | --legacy-navy-900     | Headers, primary text |
| Brand Navy Action | #354a78             | --legacy-navy-700     | Primary CTA buttons   |
| Brand Gold Base   | #c5a059             | --legacy-gold-500     | Active nav, badge acc |
| Brand Gold Dark   | #b08c46             | --legacy-gold-600     | Border / hover gold   |
| Accent Cyan       | #2897b3 / #3091bb   | --legacy-cyan-600     | Focus rings, links    |
| Neutral Page Bg   | #f7fafc / #f4f7fb   | --legacy-page-bg      | Background surface    |
| Neutral Card Bg   | #ffffff             | --legacy-card-bg      | Content surfaces      |
| Neutral Card Border| #dfe6e8 / #cbd5e1  | --legacy-card-border  | Card/table borders    |
+-------------------+---------------------+-----------------------+-----------------------+
```

### 1.2 Design Token Inconsistencies Discovered
1. **Arbitrary Hex Clutter:** Codebase frequently uses hardcoded arbitrary Tailwind classes (`bg-[#122a50]`, `text-[#c5a059]`, `border-[#dfe6e8]`) rather than consuming the Tailwind `@theme` semantic aliases (`bg-dentra-navy`, `text-dentra-gold`) defined in `resources/css/app.css`.
2. **Dual Theme Definitions:** `resources/css/legacy-theme.css` defines CSS custom properties (`--legacy-navy-900`), while `resources/css/app.css` defines `@theme` variables (`--color-dentra-navy`). This creates slight variance in button active states across components.

---

## 2. Visual Inspection of Live Viewport Screenshots

Using direct visual inspection of rendered PNG captures across mobile (`360×800`, `390×844`), tablet (`768×1024`), and desktop (`1440×900`), the following real visual defects and design breakdowns are confirmed:

### 2.1 Calendar Month View Collapse on Mobile (`calendar-360.png`, `calendar-390.png`)
- **Observed Visual Evidence:** On mobile portrait (`360px` and `390px`), the calendar forces a desktop 7-column month grid (`SUN` through `SAT`). Each date column is compressed into approximately 48px to 52px width.
- **Visual Failure:** Appointment pills inside day cells are compressed into unreadable 2-letter truncations:
  - Day 9: `Du...`
  - Day 10: `Val...`, `Du...`, `Val...`
  - Day 11: `Aa...`, `Aa...`, `Aa...`, `+20`
  - Day 18: `Val...`, `Val...`
  - Day 19: `Val...`, `Val...`, `Val...`, `+6`
- **Impact:** Clinicians and front-desk staff cannot discern patient identity, procedure type, or appointment time from the visual interface.

### 2.2 Table Column Boundary Occlusion (`patients-360.png`, `admin-team-360.png`)
- **Observed Visual Evidence:** In `patients-360.png`, the patient directory table renders full desktop action buttons within the row. Because the table width exceeds the 360px viewport, the action column is clipped by the right screen edge.
- **Visual Failure:** Action buttons display as sliced partial strings:
  - `Open R...` (partially visible)
  - `Work...` (partially visible)
  - Calendar icon button (partially cut in half)
  - User assignment icon button (partially cut in half)
- **Impact:** The UI appears visually broken and incomplete, giving users no visual indicator of what the button does.

### 2.3 Topbar Header Title Truncation (`billing-360.png`)
- **Observed Visual Evidence:** On `360×800`, the topbar header displays `Billing, POS Settlements & ...`.
- **Visual Failure:** Because the topbar reserves space for the left sidebar toggle button and right user menu avatar, the page title is truncated with an ellipsis.
- **Impact:** Contextual clarity is compromised on mobile viewports.

### 2.4 Vertical Density Overload & Button Misalignment (`dashboard-360.png`)
- **Observed Visual Evidence:** On `dashboard-360.png`, the header and introductory section stack multiple badges and buttons:
  - Badges: `DENTRA PRO`, `Seats 8/25 · v1 · Exp Dec 8, 2026`
  - Action buttons: `Staff Management` (dark navy), `Doctors` (white outline), `Reports` (green).
- **Visual Failure:** `Reports` wraps onto a second line by itself, creating an asymmetrical, ragged button group. Immediately below, 5 filter pills (`Tenant:...`, `Scope:...`, `Role:...`, `Active Branch`, `Branch Dropdown`) consume over 300px of vertical height before any operational cards or stats appear.

### 2.5 Follow-Up Center Action Wrapping (`follow-ups-360.png`)
- **Observed Visual Evidence:** Two action buttons (`Bulk Resend Confirmation Emails` and `New Clinical Follow-Up / Recall`) are placed in a 2-column grid on mobile.
- **Visual Failure:** The green button `New Clinical Follow-Up / Recall` wraps into 4 tall lines of text, creating severe visual dissonance against the 3-line blue button next to it. Furthermore, the filter row below clips the `Reset` button off-screen (`R...`).

---

## 3. Visual Defect Catalog (QC-VIS)

### `QC-VIS-01`: FullCalendar Month Grid Unreadable Truncations on Mobile
- **Severity:** `P1` (Critical Usability Breakdown)
- **Affected Route:** `GET /app/calendar`
- **Affected Component:** `resources/js/Pages/Appointments/Components/ClinicCalendar.tsx`
- **Screenshot Evidence:** `docs/quality-control/screenshots/before/calendar-360.png`, `calendar-390.png`
- **Observed State:** 7-column month grid squeezed into 360px; event pills truncated to 2 characters (`Aa...`, `Du...`, `Val...`); +20 overflow badge rendered without readable context.
- **Root Cause:** FullCalendar default view is locked to `dayGridMonth` on initial load regardless of viewport width.
- **Recommended Fix:** Detect mobile breakpoint (`< 768px`) or use responsive view switcher to automatically mount `timeGridDay` or `listWeek` / agenda view on mobile phones, with a horizontal 1-week date strip selector.

---

### `QC-VIS-02`: Patient Directory Row Action Buttons Clipped Horizontally
- **Severity:** `P1` (Critical Usability Breakdown)
- **Affected Route:** `GET /app/patients`
- **Affected Component:** `resources/js/Pages/Patients/RegistryShell.tsx`
- **Screenshot Evidence:** `docs/quality-control/screenshots/before/patients-360.png`
- **Observed State:** Rightmost action buttons (`Open Record`, `Workspace`, icon triggers) are sliced in half by the 360px viewport edge; text rendered as `Open R...`, `Work...`.
- **Root Cause:** Desktop multi-column `<table>` layout without responsive card transformation (`@media (max-width: 768px)` or Tailwind `md:hidden` card view).
- **Recommended Fix:** Implement responsive card pattern for mobile: on screens `< 768px`, render patient records as stacked cards with prominent tap target for "Open Chart", and move secondary actions to a 3-dot action menu.

---

### `QC-VIS-03`: Header Title Truncation on Mobile Viewports
- **Severity:** `P2` (Major Inconsistency)
- **Affected Route:** `GET /app/billing`, `/app/admin/settings`
- **Affected Component:** `resources/js/Components/ui/AppShellLayout.tsx` (lines 700–730)
- **Screenshot Evidence:** `docs/quality-control/screenshots/before/billing-360.png`
- **Observed State:** Topbar renders `Billing, POS Settlements & ...` due to narrow available width between hamburger icon and user avatar.
- **Root Cause:** Title string is lengthy and lacks a short mobile alias (`Billing` vs `Billing, POS Settlements & Cash Register`).
- **Recommended Fix:** Provide compact titles on mobile (`pageTitleCompact` prop in `AppShellLayout` or responsive conditional `Billing` below `sm`).

---

### `QC-VIS-04`: Asymmetric Button Wrapping in Foundation Dashboard Header
- **Severity:** `P2` (Major Inconsistency)
- **Affected Route:** `GET /app/foundation`
- **Affected Component:** `resources/js/Pages/Foundation/Index.tsx`
- **Screenshot Evidence:** `docs/quality-control/screenshots/before/dashboard-360.png`
- **Observed State:** Button row with 3 buttons wraps `Reports` onto a solitary second line, misaligned with left edge.
- **Root Cause:** Flex row with `flex-wrap gap-2` on buttons with long fixed text without full-width mobile container.
- **Recommended Fix:** On mobile (`< 640px`), render quick action buttons as a 2-column grid (`grid grid-cols-2 gap-2`) or horizontally scrollable pill rail.

---

### `QC-VIS-05`: Follow-Up Center Action Button Multi-Line Text Wrapping
- **Severity:** `P2` (Major Inconsistency)
- **Affected Route:** `GET /app/follow-ups`
- **Affected Component:** `resources/js/Pages/FollowUp/Index.tsx`
- **Screenshot Evidence:** `docs/quality-control/screenshots/before/follow-ups-360.png`
- **Observed State:** "New Clinical Follow-Up / Recall" wraps into 4 lines of small text inside a narrow button container.
- **Root Cause:** 2-column equal-split grid (`grid grid-cols-2`) applied to buttons with vastly unequal text lengths.
- **Recommended Fix:** Change button text to concise mobile copy ("Resend Emails", "New Follow-Up") or stack buttons full-width on mobile.

---

### `QC-VIS-06`: Doctor Schedule Badge Timestamp Unformatted Raw Seconds
- **Severity:** `P3` (Minor Visual Polish)
- **Affected Route:** `GET /app/dcc`
- **Affected Component:** `resources/js/Pages/DCC/CommandCenter.tsx`
- **Screenshot Evidence:** `docs/quality-control/screenshots/before/dcc-360.png`
- **Observed State:** Operating hours render as `Thursday 09:00:00 - 17:00:00 (Lunch 12:00:00-13:00:00)`.
- **Root Cause:** Database timestamp string rendered directly without time formatting filter (showing `:00` seconds).
- **Recommended Fix:** Format time as `9:00 AM – 5:00 PM (Lunch: 12–1 PM)`.

---

## 4. Visual Design Audit Summary

| Defect ID | Title | Priority | Route | Screenshot Evidence | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `QC-VIS-01` | FullCalendar Month Grid Unreadable on Mobile | **P1** | `/app/calendar` | `calendar-360.png` | **OPEN (Stage 8 Target)** |
| `QC-VIS-02` | Patient Table Action Buttons Sliced Off-Screen | **P1** | `/app/patients` | `patients-360.png` | **OPEN (Stage 8 Target)** |
| `QC-VIS-03` | Topbar Header Title Truncation | **P2** | `/app/billing` | `billing-360.png` | **OPEN (Stage 8 Target)** |
| `QC-VIS-04` | Dashboard Quick Action Button Asymmetric Wrap | **P2** | `/app/foundation` | `dashboard-360.png` | **OPEN (Stage 8 Target)** |
| `QC-VIS-05` | Follow-Up Center Action Button 4-Line Wrap | **P2** | `/app/follow-ups` | `follow-ups-360.png` | **OPEN (Stage 8 Target)** |
| `QC-VIS-06` | Doctor Schedule Raw Seconds Formatting | **P3** | `/app/dcc` | `dcc-360.png` | **OPEN (Stage 8 Target)** |
