# 04 — MOBILE UX DEFECT REGISTER

**Project:** DENTRA V2  
**Audit Date:** 2026-11-22  
**Classification Scale:**
- **P0:** Critical usability, layout collision, or accessibility blocker on mobile viewports.
- **P1:** Major mobile workflow problem, horizontal clipping/overflow, or severe navigation inconsistency.
- **P2:** Significant visual density, vertical stacking, or duplication issue degrading native-app feel.
- **P3:** Minor refinement or typographic/spacing polish.

---

## 1. Executive Defect Summary Table

| Defect ID | Priority | Panel | Summary | Screenshot Evidence |
| :--- | :---: | :--- | :--- | :--- |
| **MOB-DEF-01** | **P0** | Active Clinical Encounter (`/app/clinical/encounters/{visit}`) | Floating bottom `ClinicalActionToolbar` collides with bottom viewport area, hides bottom navigation bar, clips right-side buttons (`No Show` / `Complete`), and overlaps ledger totals underneath | `team-based/clinical-encounter/390x844-clinical-encounter-initial.png` |
| **MOB-DEF-02** | **P0** | Workforce Management (`/app/admin/workforce`) | All 6 Workforce tabs (`Staff`, `Verification`, `Schedule`, `Invitation`, `Matrix`, `Role`) render wide desktop HTML tables without `mobileCard`, clipping status badges and `View & Access` / `Verify` / `Configure Schedule` action buttons off-screen | `team-based/workforce/390x844-workforce-tab1-staff-initial.png`, `320x568-workforce-tab1-staff.png`, `390x844-workforce-tab2-verification.png`, `390x844-workforce-tab3-schedules.png`, `390x844-workforce-tab6-roles-matrix.png` |
| **MOB-DEF-03** | **P1** | Standalone More Page (`/app/more`) | Server-side `MobileHomeController::more()` ignores `operations_mode` (`team_based` vs `solo_practice`), rendering outdated `Practice Operations` and `Administration` lists that contradict the `More` bottom sheet and include a 3rd redundant `Clinic Preferences & Settings` link | `team-based/navigation/390x844-standalone-more-page-full.png` vs `team-based/navigation/390x844-more-bottom-sheet-open.png` |
| **MOB-DEF-04** | **P1** | Data Portability & Exports (`/app/admin/exports`) | `Export Selected Branch` button overflows and clips past the right border of the header card because the branch `<select>` and button sit in a non-wrapping `flex items-center gap-1.5` row | `team-based/exports/390x844-exports-initial.png` |
| **MOB-DEF-05** | **P1** | Follow-Up Center (`/app/follow-ups`) & Audit Logs (`/app/audit-logs`) | Filter `<select>` dropdowns (`Filter by Doctor: All Doctors (Branch-Wide)` and `Actor / Staff User: All Workforce Users`) bleed past the right border of their white card containers on `320px–390px` viewports | `team-based/follow-ups/390x844-followups-initial.png`, `team-based/audit-logs/390x844-audit-logs-initial.png` |
| **MOB-DEF-06** | **P1** | Admin Overview (`/app/admin`) | Extreme `4,981px` (`5,279px` at `320px`) vertical scroll height; zero clinical or financial KPIs are visible on the initial `390×844` viewport due to stacked metadata pills, uncollapsed onboarding checklist, and a redundant 7-tile "Clinic Administration Modules" grid | `all-in-one/home/390x844-home-initial.png`, `team-based/home-admin-overview/390x844-admin-overview-fullpage.png` |
| **MOB-DEF-07** | **P1** | Patient Workspace (`/app/patients/{id}`) & Clinical Encounter | Digital Index Card (`TreatmentLedger.tsx`) renders an 11-column desktop HTML table (`Date`, `TDY`, `Tooth`, `Procedure`, `Fee`, `Discount`, `Net`, `Paid`, `Balance`, `Status`, `Actions`) inside an `overflow-x-auto` container without a mobile chairside card view | `team-based/patient-workspace/390x844-patient-workspace-digital-index-card-initial.png`, `320x568-patient-workspace-digital-index-card.png` |
| **MOB-DEF-08** | **P1** | Management Reports (`/app/admin/reports`) | `Branch Operational Breakdown` 7-column `DataTable` lacks a `mobileCard` renderer, clipping `Active Queue`, `Open Recalls`, `Collected MTD`, and `Open Balance` off-screen on mobile | `team-based/reports/390x844-reports-fullpage.png`, `320x568-reports-initial.png` |
| **MOB-DEF-09** | **P2** | Patient Workspace (`/app/patients/{id}`) | `PersistentPatientHeader` consumes `~600px` of vertical height on every tab (`Overview`, `Appointments`, `Package`, `Treatment`, `Billing`, `Timeline`), leaving only `~180px` above the bottom navbar for actual tab content | `team-based/patient-workspace/390x844-patient-workspace-digital-index-card-initial.png` |
| **MOB-DEF-10** | **P2** | Billing & POS (`/app/billing`) | 4 oversized 1-column summary cards (`~470px`) + multi-row filter toolbar (`~360px`) push the entire invoice list below the initial `390×844` fold (0 invoices visible without scrolling) | `team-based/billing/390x844-billing-initial.png`, `320x568-billing-initial.png` |
| **MOB-DEF-11** | **P2** | Follow-Up Center (`/app/follow-ups`) | 4 stacked layers of top chrome (3 vertical mode buttons + 2 full-width action buttons + search/doctor/date filter card + 6 horizontal sub-tab pills) consume `~640px` before the first follow-up card | `team-based/follow-ups/390x844-followups-initial.png` |
| **MOB-DEF-12** | **P2** | Clinic Settings (`/app/admin/settings`) & Reports (`/app/admin/reports`) | Triplicated "Data Portability & Cryptographic Exports" console: embedded at the bottom of `Clinic Settings`, embedded at the bottom of `Management Reports`, and hosted at `/app/admin/exports` | `team-based/settings/390x844-clinic-settings-fullpage.png`, `team-based/reports/390x844-reports-fullpage.png`, `team-based/exports/390x844-exports-initial.png` |
| **MOB-DEF-13** | **P2** | Admin Overview (`/app/admin`) | Duplicate Scope Controls in Header Card (`Active Branch` / `All Clinic Branches` segmented buttons sit directly above a `<select>` dropdown that also has `All Clinic Branches` and branch names) | `all-in-one/home/390x844-home-initial.png` |
| **MOB-DEF-14** | **P2** | Operational Mobile Home (`/app/home`) | `Quick Actions` 2×2 grid (`Doctor Command Center` / `Reception Desk`, `Appointments`, `Patient Records`) duplicates the persistent bottom navbar tabs (`Workspace`, `Calendar`, `Patients`) right below it | `team-based/doctor-home/390x844-doctor-home-fullpage.png`, `team-based/reception-home/390x844-staff-home-fullpage.png` |
| **MOB-DEF-15** | **P3** | All Admin Sub-Panels (`Workforce`, `Branches`, `Reports`, `Packages & Services`, `Exports`, `Audit Logs`, `Settings`) | Breadcrumb header renders BOTH `Admin Overview` link on the left AND a `← Back to Overview` button pill on the right (or wrapping to a second row), plus truncates page title (`Cli...`, `Cryptographic Data Exp...`) | `team-based/packages-services/390x844-services-catalog-tab-fullpage.png`, `team-based/exports/390x844-exports-initial.png` |

---

## 2. Detailed Defect Specifications

### MOB-DEF-01 (P0) — Clinical Encounter Floating Action Bar Collision
- **Panel:** Active Clinical Encounter Workspace (`/app/clinical/encounters/{visit}`)
- **Screenshot Evidence:** `team-based/clinical-encounter/390x844-clinical-encounter-initial.png`, `390x844-clinical-encounter-fullpage.png`
- **Description:** `ClinicalActionToolbar.tsx` renders a fixed/sticky bottom action bar containing `[Avail Package]`, `[Edit]`, `[Revert]`, `[No Show]`, `[Complete Visit]`, etc. On mobile viewports (`<1024px`), this toolbar is positioned at the bottom of the screen at the exact same vertical zone as `MobileBottomNav.tsx`, covering the bottom navigation bar, clipping its own right-hand buttons (`No S...`), and overlapping the `TreatmentLedger` financial totals underneath.
- **Actual Impact:** Clinicians on mobile cannot access the right-side encounter completion buttons cleanly and lose access to the bottom navigation dock while in an encounter.
- **Suggested Direction:** Dock the encounter action bar cleanly above the bottom navbar (or suppress the bottom navbar inside active full-screen chairside encounters) and use a primary 2-button bar (`Save` + `Complete Visit`) with a compact `More Actions (⋯)` sheet for secondary actions (`Avail Package`, `Revert to Waiting`, `Mark No-Show`).
- **Relevant Files:** `resources/js/Components/Clinical/ClinicalActionToolbar.tsx`, `resources/js/Pages/Clinical/Workspace.tsx`
- **Functional Risk:** Medium (must preserve all imperative `ledgerRef` and `notesAndDocsRef` save/complete callbacks).

### MOB-DEF-02 (P0) — Workforce Console Desktop Tables Without Mobile Cards
- **Panel:** Workforce Management (`/app/admin/workforce`)
- **Screenshot Evidence:** `team-based/workforce/390x844-workforce-tab1-staff-initial.png`, `320x568-workforce-tab1-staff.png`, `390x844-workforce-tab2-verification.png`, `390x844-workforce-tab3-schedules.png`, `390x844-workforce-tab6-roles-matrix.png`
- **Description:** All 6 tabs in `Pages/Admin/Workforce.tsx` (`Staff`, `Verification`, `Schedule`, `Invitation`, `Matrix`, `Role`) render wide multi-column `DataTable` instances (or raw HTML `<table>` in Tab 5) without providing the `mobileCard` prop. On `320px–430px` viewports, only column 1 (`Employee Name & Email`) and part of column 2 (`Employee ID`) are visible; role badges, branch assignments, PRC verification status, weekly schedule pills, and all row action buttons (`View & Access`, `Verify PRC`, `Configure Schedule`) are hidden off-screen to the right.
- **Actual Impact:** Even though `Workforce` is Tab 2 on the Team-Based Administrator's primary bottom navbar, the entire panel behaves like an unadapted desktop spreadsheet on mobile phones.
- **Suggested Direction:** Pass responsive `mobileCard` renderers to `DataTable` for `Staff Directory`, `Doctor Verification`, `Workforce Schedules`, `Invitations`, and `Roles`, and provide a mobile-grouped card list per employee for `Branch Matrix`.
- **Relevant Files:** `resources/js/Pages/Admin/Workforce.tsx`
- **Functional Risk:** Low (presentation-only `mobileCard` prop on `DataTable`; preserves desktop table `>=768px` untouched).

### MOB-DEF-03 (P1) — Standalone `/app/more` Route Desynchronized from `More` Bottom Sheet
- **Panel:** Standalone More Page (`/app/more`)
- **Screenshot Evidence:** `team-based/navigation/390x844-standalone-more-page-full.png` vs `team-based/navigation/390x844-more-bottom-sheet-open.png`
- **Description:** `Pages/More/Index.tsx` prioritizes server-passed `moreSummary.sections` from `MobileHomeController::more()`. Unlike client-side `resolveMoreMenuSections()`, `MobileHomeController::more()` does not inspect `operations_mode` (`team_based` vs `solo_practice`). In Team-Based mode, `/app/more` still renders `Practice Operations` (`Follow-Up Center`, `Billing`, `Clinic Packages & Services`, `Audit Logs`), `Administration` (`Admin Overview`, `Workforce Management`, `Branch Management`, `Management Reports`, `Clinic Settings`, `Data Portability & Exports`), and a third `Clinic Preferences & Settings` card at the bottom.
- **Actual Impact:** Direct visits, deep links, or browser back/forward navigation to `/app/more` show an inconsistent menu that duplicates bottom-dock tabs and exposes operational links in Team-Based mode.
- **Suggested Direction:** Update `MobileHomeController::more()` and `Pages/More/Index.tsx` to use the exact same `operations_mode` sectioning (`Operation` and `Administration`) as `resolveMoreMenuSections()`, and remove the redundant `Clinic Preferences & Settings` link from the `Account & Session` footer card.
- **Relevant Files:** `app/Http/Controllers/Web/MobileHomeController.php`, `resources/js/Pages/More/Index.tsx`
- **Functional Risk:** Low.

### MOB-DEF-04 (P1) — `Export Selected Branch` Button Overflows Card Container
- **Panel:** Data Portability & Exports (`/app/admin/exports`)
- **Screenshot Evidence:** `team-based/exports/390x844-exports-initial.png`
- **Description:** In `Pages/Admin/Exports.tsx` (lines 262–287), the branch `<select>` (`Branch: Makati Flagship Branch`) and `<button>Export Selected Branch</button>` are placed inside `<div className="flex items-center gap-1.5">` without `flex-wrap`. On `320px–430px` screens, the button is pushed past the right border of the white header card and clipped (`Ex... Sel... Br...`).
- **Actual Impact:** Visually broken card layout and partially clipped primary action button on mobile.
- **Suggested Direction:** Add `flex-wrap w-full sm:w-auto` so the branch `<select>` and `Export Selected Branch` button stack or wrap cleanly inside the card on mobile viewports.
- **Relevant Files:** `resources/js/Pages/Admin/Exports.tsx`
- **Functional Risk:** Zero (CSS flex-wrap fix).

### MOB-DEF-05 (P1) — Filter `<select>` Dropdowns Overflow Card Borders in `TableToolbar` & `FollowUp`
- **Panel:** Follow-Up Center (`/app/follow-ups`) and Audit Logs (`/app/audit-logs`)
- **Screenshot Evidence:** `team-based/follow-ups/390x844-followups-initial.png`, `team-based/audit-logs/390x844-audit-logs-initial.png`
- **Description:** In `TableToolbar.tsx` (lines 222–246) and `FollowUp/Index.tsx`, filter rows use `<div className="flex items-center gap-1.5">` with a non-shrinking `<label className="shrink-0">` (`Filter by Doctor`, `Actor / Staff User`) beside a wide `<select>` (`All Doctors (Branch-Wide)`, `All Workforce Users`). Together, their minimum width exceeds `340px`, causing the `<select>` box to protrude outside the right border of the white card container.
- **Actual Impact:** Visible right-edge box overflow on `320px–390px` screens across multiple panels.
- **Suggested Direction:** Allow filter items in `TableToolbar.tsx` and `FollowUp/Index.tsx` to stack label-above-select or apply `min-w-0 flex-1 w-full sm:w-auto` on `<640px` screens.
- **Relevant Files:** `resources/js/Components/ui/TableToolbar.tsx`, `resources/js/Pages/FollowUp/Index.tsx`
- **Functional Risk:** Zero (CSS layout constraint).

### MOB-DEF-06 (P1) — Admin Overview (`4,981px` Scroll Depth & Zero Above-the-Fold KPIs)
- **Panel:** Admin Overview (`/app/admin`)
- **Screenshot Evidence:** `all-in-one/home/390x844-home-initial.png`, `team-based/home-admin-overview/390x844-admin-overview-initial.png`, `390x844-admin-overview-fullpage.png`
- **Description:** On initial load at `390×844`, the entire screen is occupied by the metadata header card (with duplicate branch switcher controls) and the expanded `Welcome to DENTRA — Set Up Your Clinic` onboarding checklist, followed immediately by a 7-tile `Clinic Administration Modules` quick-action card that duplicates the bottom dock / More menu. The actual clinic KPIs (`Today's Appointments`, `Live Waiting-Room Queue`, `Collections & Balances`, `Follow-Ups & Recalls`) do not start until `~880px` down the page, and the total page height is `4,981px` (`5,279px` at `320px`). Additionally, the bottom `Recent Operational Activity` section renders a raw 4-column HTML `<table>`.
- **Actual Impact:** Administrators in both All-in-One and Team-Based modes must scroll through nearly 6 screenfuls of content and see zero operational metrics on initial launch.
- **Suggested Direction:**
  1. Compact the top scope bar into a single clean row (tenant/branch pill + single scope selector).
  2. Default the onboarding wizard to a compact 1-line progress banner (`Setup 4/7 Completed (57%) · Tap to expand`) on mobile once initial steps are underway.
  3. Hide the redundant 7-tile `Clinic Administration Modules` navigation block on mobile (`hidden lg:block`), since those exact destinations live in the persistent bottom dock and `More` sheet.
  4. Render the 4 top KPI summary cards in a compact `2×2` mobile grid above the fold, and convert `Recent Operational Activity` into a clean mobile activity list on `<768px`.
- **Relevant Files:** `resources/js/Pages/Admin/Dashboard.tsx`, `resources/js/Components/Admin/ClinicOnboardingWizard.tsx`
- **Functional Risk:** Low (desktop layout `>=1024px` remains completely unchanged).

### MOB-DEF-07 (P1) — Digital Index Card (`TreatmentLedger.tsx`) Desktop Table on Mobile
- **Panel:** Patient Workspace (`/app/patients/{id}?tab=ledger`) & Clinical Encounter (`/app/clinical/encounters/{visit}`)
- **Screenshot Evidence:** `team-based/patient-workspace/390x844-patient-workspace-digital-index-card-initial.png`, `320x568-patient-workspace-digital-index-card.png`, `team-based/clinical-encounter/390x844-clinical-encounter-fullpage.png`
- **Description:** `TreatmentLedger.tsx` renders an 11-column desktop HTML table for the Digital Index Card. On a mobile phone (`320px–430px`), viewing or editing a treatment row requires panning horizontally across 11 columns (`Date`, `TDY`, `Tooth #`, `Procedure / Finding`, `Fee`, `Discount`, `Net`, `Paid`, `Balance`, `Status / Sign`, `Actions`).
- **Actual Impact:** Difficult chairside charting and fee review on mobile devices.
- **Suggested Direction:** Preserve the canonical Digital Index Card data model and desktop table on `>=768px`, while rendering a structured mobile index-card entry view on `<768px` (each ledger row displayed as a compact clinical index card showing Date + Tooth pill + Procedure + Status badge on row 1, Fee / Discount / Paid / Balance 4-column mini-strip on row 2, and Doctor Signature + Edit/Pay actions on row 3).
- **Relevant Files:** `resources/js/Components/Clinical/TreatmentLedger.tsx`
- **Functional Risk:** Medium (must preserve all append-only ledger rules, locking semantics, and test IDs).

### MOB-DEF-08 (P1) — Management Reports Desktop `DataTable`s Without `mobileCard`
- **Panel:** Management Reports (`/app/admin/reports`)
- **Screenshot Evidence:** `team-based/reports/390x844-reports-fullpage.png`, `320x568-reports-initial.png`
- **Description:** `Pages/Admin/Reports.tsx` renders 4 tall 1-column KPI cards followed by `Branch Operational Breakdown` (7-column `DataTable` without `mobileCard`), clipping 4 of the 7 columns off-screen on mobile, and then embeds a duplicate `Cryptographic Clinic Archives` section at the bottom.
- **Actual Impact:** Branch financial and queue breakdown metrics cannot be read at a glance on mobile without horizontal scrolling.
- **Suggested Direction:** Render the 4 report KPIs in a `2×2` grid on mobile, add a `mobileCard` renderer to `Branch Operational Breakdown` (showing branch name + 2×3 metric grid per branch card), and replace the duplicate bottom export table with a clean link to `/app/admin/exports`.
- **Relevant Files:** `resources/js/Pages/Admin/Reports.tsx`
- **Functional Risk:** Low.

### MOB-DEF-09 (P2) — `PersistentPatientHeader` Consumes 70% of Viewport Across All 6 Patient Tabs
- **Panel:** Patient Workspace (`/app/patients/{id}`)
- **Screenshot Evidence:** `team-based/patient-workspace/390x844-patient-workspace-overview-initial.png`, `390x844-patient-workspace-digital-index-card-initial.png`
- **Description:** `PersistentPatientHeader.tsx` is `~600px` tall on mobile and stays fully expanded even when the user switches to `Appointments`, `Treatment Package`, `Treatment`, `Billing & Invoices`, or `Timeline & Activity`.
- **Actual Impact:** When viewing a patient's Treatment Ledger or Billing tab on mobile, 70% of the screen is static demographic header and only the bottom 20% shows the active tab's content.
- **Suggested Direction:** On mobile (`<768px`), collapse `PersistentPatientHeader` into a compact sticky identity bar (`Avatar + Name + Chart # + Allergy Alert Badge + Expand Chevron`) when on non-Overview tabs (`appointments`, `package`, `ledger`, `billing`, `timeline`), while keeping it expanded on the `overview` tab.
- **Relevant Files:** `resources/js/Pages/Patients/Components/PersistentPatientHeader.tsx`, `resources/js/Pages/Patients/Workspace.tsx`
- **Functional Risk:** Low.

### MOB-DEF-10 (P2) — Billing & POS Pushes All Invoices Below the Initial Fold
- **Panel:** Billing & POS (`/app/billing`)
- **Screenshot Evidence:** `team-based/billing/390x844-billing-initial.png`, `320x568-billing-initial.png`
- **Description:** The 4 summary cards (`Total Billed`, `Total Collected`, `Outstanding Balance`, `Packages & Installments`) stack in a 1-column list (`~470px` tall) above a multi-row filter box (`~360px` tall).
- **Actual Impact:** Zero invoices are visible on the initial `390×844` screen.
- **Suggested Direction:** Arrange the 4 Billing summary cards in a compact `2×2` grid on mobile (`grid-cols-2 lg:grid-cols-4`, saving `~240px`) and make the date-range filter collapsible behind a `Filters` toggle on mobile.
- **Relevant Files:** `resources/js/Pages/Billing/Index.tsx`
- **Functional Risk:** Low.

### MOB-DEF-11 (P2) — Follow-Up Center Multi-Layer Control Stacking
- **Panel:** Follow-Up Center (`/app/follow-ups`)
- **Screenshot Evidence:** `team-based/follow-ups/390x844-followups-initial.png`
- **Description:** Stacks 3 vertical section buttons, 2 full-width action buttons (`Bulk Resend Confirmation Emails`, `+ New Clinical Recall`), a 3-field filter card, and 6 horizontal sub-tab pills (`~640px` total height) above the first record.
- **Actual Impact:** Cramped viewport for reviewing follow-up cards.
- **Suggested Direction:** Convert the 3 section mode buttons into a single horizontal segmented control, show `Bulk Resend` only when items are selected, and fix the `Filter by Doctor` select overflow.
- **Relevant Files:** `resources/js/Pages/FollowUp/Index.tsx`
- **Functional Risk:** Low.

### MOB-DEF-12 (P2) — Triplicated Data Portability & Exports UI
- **Panel:** Clinic Settings (`/app/admin/settings`), Management Reports (`/app/admin/reports`), and Data Portability & Exports (`/app/admin/exports`)
- **Screenshot Evidence:** `team-based/settings/390x844-clinic-settings-fullpage.png`, `team-based/reports/390x844-reports-fullpage.png`, `team-based/exports/390x844-exports-initial.png`
- **Description:** The cryptographic export generator and archive history table are rendered in three separate places: (1) `/app/admin/exports`, (2) the bottom of `/app/admin/settings` (`Preferences.tsx`), and (3) the bottom of `/app/admin/reports` (`Reports.tsx`).
- **Actual Impact:** Bloats `Clinic Settings` and `Management Reports` by `~700px` each on mobile and confuses administrators with slightly different export UIs on 3 pages.
- **Suggested Direction:** Keep `/app/admin/exports` as the single canonical Data Portability & Exports console (which is already linked in the `More` sheet), and replace the duplicate embedded blocks in `Clinic Settings` and `Management Reports` with a compact link card pointing to `/app/admin/exports`.
- **Relevant Files:** `resources/js/Pages/Admin/Preferences.tsx`, `resources/js/Pages/Admin/Reports.tsx`, `resources/js/Pages/Admin/Exports.tsx`
- **Functional Risk:** Low (check if any E2E test asserts export buttons inside `Preferences` or `Reports` before removing; if so, collapse behind an accordion or keep test hooks intact).
