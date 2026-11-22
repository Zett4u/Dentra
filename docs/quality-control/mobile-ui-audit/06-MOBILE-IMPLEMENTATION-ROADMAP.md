# 06 — ONE-PANEL-AT-A-TIME MOBILE IMPLEMENTATION ROADMAP

**Project:** DENTRA V2  
**Audit Date:** 2026-11-22  
**Execution Strategy:** Strictly **ONE PANEL AT A TIME**, with human review and sign-off after each panel. Desktop layouts (`>=1024px`) and the **Protected Calendar UI (`/app/calendar`)** remain completely untouched throughout every stage.

---

## Recommended Implementation Sequence

### Phase 1 (Panel 1): Active Clinical Encounter & Patient Workspace Digital Index Card (`/app/clinical/encounters/{visit}` & `/app/patients/{id}`)
- **Priority:** **#1 (Highest — Resolves P0 Collision `MOB-DEF-01`, P1 Ledger Table `MOB-DEF-07`, and P2 Header Height `MOB-DEF-09`)**
- **Why First:** The active clinical encounter workspace currently has a **P0 visual collision** where the floating bottom `ClinicalActionToolbar` overlaps the bottom navigation area and clips action buttons (`No Show`), and the Digital Index Card (`TreatmentLedger.tsx`) is an 11-column horizontal-scroll table on mobile. Fixing this first immediately unblocks chairside mobile clinical usability.
- **Dependencies:** None.
- **Scope:**
  1. Fix `ClinicalActionToolbar.tsx` mobile docking so it never collides with `MobileBottomNav` or clips right-hand buttons.
  2. Add a `<768px` mobile chairside index-card row presentation to `TreatmentLedger.tsx` while preserving the 11-column desktop table on `>=768px`.
  3. Auto-compact `PersistentPatientHeader.tsx` on mobile when viewing non-Overview tabs (`Appointments`, `Package`, `Treatment`, `Billing`, `Timeline`).
- **Components Potentially Affected:**
  - `resources/js/Components/Clinical/ClinicalActionToolbar.tsx`
  - `resources/js/Components/Clinical/TreatmentLedger.tsx`
  - `resources/js/Pages/Patients/Components/PersistentPatientHeader.tsx`
  - `resources/js/Pages/Patients/Workspace.tsx`
  - `resources/js/Pages/Clinical/Workspace.tsx`
- **Regression Risks:** Must preserve all existing `data-testid` attributes, append-only ledger validation, row locking, and desktop table rendering.
- **Acceptance Criteria:**
  - Zero overlap between `ClinicalActionToolbar` and `MobileBottomNav` at `320×568` – `430×932`.
  - All encounter actions (`Save`, `Complete Visit`, `Avail Package`, `Revert`, `No-Show`) accessible without horizontal clipping.
  - Digital Index Card entries readable and editable on `320px–430px` without horizontal table panning.

---

### Phase 2 (Panel 2): Workforce Management Console (`/app/admin/workforce`)
- **Priority:** **#2 (Resolves P0 Desktop Table Clipping `MOB-DEF-02` on Team-Based Bottom Dock Tab 2)**
- **Why Second:** `Workforce` is a primary bottom-dock tab for Team-Based administrators and a core admin module in All-in-One, yet all 6 of its sub-tabs render wide desktop tables without `mobileCard`.
- **Dependencies:** None.
- **Scope:**
  1. Implement `mobileCard` renderers for Tab 1 (`Staff`), Tab 2 (`Verification`), Tab 3 (`Schedule`), Tab 4 (`Invitation`), and Tab 6 (`Role`), plus a mobile employee card list for Tab 5 (`Matrix`).
  2. Place the `Invite` button inline in the header and make the multi-dropdown filter toolbar collapsible on mobile.
- **Components Potentially Affected:**
  - `resources/js/Pages/Admin/Workforce.tsx`
- **Regression Risks:** Low (`DataTable` `mobileCard` only renders below `md` (`<768px`); desktop tables remain 100% identical).
- **Acceptance Criteria:**
  - All 6 Workforce tabs display complete employee/doctor/schedule/invitation information and action buttons (`View & Access`, `Verify PRC`, `Configure Schedule`) in vertical mobile cards with zero horizontal table scrolling at `320×568` – `430×932`.

---

### Phase 3 (Panel 3): Admin Overview Home (`/app/admin`) & Standalone `/app/more` Sync
- **Priority:** **#3 (Resolves P1 `4,981px` Scroll Depth `MOB-DEF-06`, P1 `/app/more` Desync `MOB-DEF-03`, and P2 Duplicate Controls `MOB-DEF-13`)**
- **Why Third:** `/app/admin` is the primary `Home` landing screen for administrators in both All-in-One and Team-Based modes. Currently, zero KPIs are visible on the initial `390×844` screen and the page is nearly `5,000px` tall.
- **Dependencies:** None.
- **Scope:**
  1. Consolidate the duplicate scope toggle + branch `<select>` header on `/app/admin`.
  2. Default `ClinicOnboardingWizard` to its compact collapsed state on mobile viewports (`<768px`).
  3. Hide the redundant 7-tile `Clinic Administration Modules` grid on mobile (`hidden lg:block`).
  4. Arrange the 4 KPI summary cards into a compact `2×2` mobile grid above the fold and render `Recent Operational Activity` as mobile list items instead of a 4-column HTML table.
  5. Sync `MobileHomeController::more()` and `Pages/More/Index.tsx` with `resolveMoreMenuSections()` so `/app/more` matches the `More` bottom sheet in both modes.
- **Components Potentially Affected:**
  - `resources/js/Pages/Admin/Dashboard.tsx`
  - `resources/js/Components/Admin/ClinicOnboardingWizard.tsx`
  - `resources/js/Pages/More/Index.tsx`
  - `app/Http/Controllers/Web/MobileHomeController.php`
- **Regression Risks:** Low (preserve `data-testid="quick-action-*"` in DOM or scope visibility cleanly so desktop/unit tests pass).
- **Acceptance Criteria:**
  - All 4 daily KPI summary counters are visible on the initial `390×844` viewport of `/app/admin`.
  - Total vertical scroll height of `/app/admin` reduced by `>40%` on mobile.
  - `/app/more` matches the `More` bottom sheet in both `team_based` and `solo_practice` modes.

---

### Phase 4 (Panel 4): Shared `TableToolbar` & Admin Modules (`Reports`, `Exports`, `Packages & Services`, `Settings`, `Audit Logs`)
- **Priority:** **#4 (Resolves P1 Button/Select Card Overflows `MOB-DEF-04`, `MOB-DEF-05`, P1 Reports Table `MOB-DEF-08`, and P2 Triplicated Exports `MOB-DEF-12`)**
- **Why Fourth:** Cleans up the remaining administrative panels in one cohesive pass by fixing the shared `TableToolbar` `<select>` overflow, fixing the `Export Selected Branch` button overflow on `/app/admin/exports`, adding `mobileCard` to `Management Reports` and `Clinic Services`, and deduplicating the embedded export consoles.
- **Dependencies:** None.
- **Scope:**
  1. Fix `TableToolbar.tsx` filter `<select>` width constraints so dropdowns never bleed outside card borders on `320px–390px`.
  2. Fix `Pages/Admin/Exports.tsx` flex-wrap so `Export Selected Branch` fits cleanly inside the header card, and add `mobileCard` to the exports `DataTable`.
  3. Add `mobileCard` to `Branch Operational Breakdown` in `Pages/Admin/Reports.tsx` and arrange its 4 KPIs in a `2×2` mobile grid.
  4. Add `mobileCard` to `ServiceCatalogPanel.tsx` (`Clinic Services` tab) and make the 6-field `Add New Service` form collapsible or modal-triggered on mobile.
  5. Remove or collapse the duplicate embedded Data Portability sections at the bottom of `Clinic Settings` and `Management Reports`.
- **Components Potentially Affected:**
  - `resources/js/Components/ui/TableToolbar.tsx`
  - `resources/js/Pages/Admin/Exports.tsx`
  - `resources/js/Pages/Admin/Reports.tsx`
  - `resources/js/Components/Admin/ServiceCatalogPanel.tsx`
  - `resources/js/Pages/Admin/Preferences.tsx`
  - `resources/js/Pages/Admin/AuditLogs.tsx`
- **Regression Risks:** Low.
- **Acceptance Criteria:**
  - Zero right-edge card overflows across `Exports`, `Audit Logs`, `Reports`, and `Packages & Services` at `320×568` – `430×932`.

---

### Phase 5 (Panel 5): Front-Desk & Operational Panels (`Follow-Up Center`, `Billing & POS`, `Operational Home`, `Reception`, `DCC`)
- **Priority:** **#5 (Resolves P2 Top-Chrome Stacking `MOB-DEF-10`, `MOB-DEF-11`, `MOB-DEF-14`)**
- **Why Fifth:** These panels already render mobile cards via `useIsMobile(768)`, so their core data rows are mobile-safe; this final phase compacts their top KPI cards and filter toolbars so records appear above the initial fold.
- **Dependencies:** Phase 4 (`TableToolbar.tsx` fix).
- **Scope:**
  1. `FollowUp/Index.tsx`: Fix `Filter by Doctor` select overflow, convert the 3 section buttons into a compact segmented control, and show bulk actions contextually.
  2. `Billing/Index.tsx`: Convert the 4 summary cards from a 1-column stack into a compact `2×2` grid on mobile (`grid-cols-2 lg:grid-cols-4`) so invoice cards appear above the fold.
  3. `Home/Index.tsx` (`/app/home`): Deduplicate `Quick Actions` tiles that repeat the persistent bottom navbar tabs (`Workspace`, `Calendar`, `Patients`).
- **Components Potentially Affected:**
  - `resources/js/Pages/FollowUp/Index.tsx`
  - `resources/js/Pages/Billing/Index.tsx`
  - `resources/js/Pages/Home/Index.tsx`
- **Regression Risks:** Low.
- **Acceptance Criteria:**
  - First invoice card on `/app/billing` and first follow-up card on `/app/follow-ups` are visible on the initial `390×844` viewport without scrolling.
