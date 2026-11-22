# 02 — COMPLETE MOBILE PANEL INVENTORY

**Project:** DENTRA V2  
**Audit Date:** 2026-11-22  
**Total Panels Inspected:** 19 Mobile-Accessible Panels & Surfaces  

---

## 1. Master Panel Inventory Summary

| # | Panel Name | Route(s) | Primary React Component | Backend Controller | Accessible Roles | Operations Mode Behavior | Mobile Card Support (`<768px`) | Vertical Height (`390×844`) | Status / Classification |
| :- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **01** | **Login Gateway** | `/login` | `Pages/Auth/LoginNotice.tsx` | `FrontendFoundationController@loginNotice` | Public / Unauthenticated | Shared | Responsive single-column card | `~844px` | Clean / Keep as-is |
| **02** | **Admin Overview (Admin Home)** | `/app/admin`, `/app/foundation` | `Pages/Admin/Dashboard.tsx` | `ClinicAdminController@dashboard` | `org_owner`, `admin`, `branch_admin` | Default `Home` for Admin in both modes | Stacked cards + raw 4-col HTML table at bottom | `4,981px` (`5,279px` at `320px`) | Needs Mobile Redesign |
| **03** | **Operational Mobile Home** | `/app/home` | `Pages/Home/Index.tsx` | `MobileHomeController@index` | `doctor`, `staff` (Receptionist / Assistant), `admin` (via direct URL) | Default `Home` for non-admin staff | Native cards & list items | `~1,850px` | Improve (Deduplicate Quick Actions) |
| **04** | **More Bottom Sheet** | Triggered via `More` tab | `Components/mobile/MobileBottomNav.tsx` + `BottomSheet.tsx` | Client-side `resolveMoreMenuSections` | All authenticated roles | **Team-Based:** 4 Admin items. **All-in-One:** 3 Operation + 7 Admin items. | Native bottom sheet (`max-h-[90dvh]`) | `~680px` | Accepted / Keep as-is |
| **05** | **Standalone More Page** | `/app/more` | `Pages/More/Index.tsx` | `MobileHomeController@more` | All authenticated clinic roles | **Defect:** Server controller ignores `operations_mode` | Native grouped list cards | `~1,420px` | Fix Data Sync with Sheet |
| **06** | **Appointment Calendar (PROTECTED)** | `/app/calendar` | `Pages/Appointments/Calendar.tsx` + `MobileAgendaView.tsx` | `AppointmentCalendarController@index` | All clinical & front-desk roles; Admin in All-in-One | Dock tab in All-in-One & Staff; hidden from Team Admin dock | **Protected:** Month grid + `MobileAgendaView` Day/Agenda cards | `844px` (`h-screen overflow-hidden`) | **PROTECTED — DO NOT TOUCH** |
| **07** | **Doctor Command Center (DCC)** | `/app/dcc` | `Pages/DCC/CommandCenter.tsx` | `DoctorCommandCenterController@index` | `doctor`, verified dentist `org_owner`/`admin`, Admin in All-in-One | `Workspace` tab in All-in-One & Doctor dock | Uses `useIsMobile(768)` custom mobile cards | `~2,650px` | Improve (High vertical stacking) |
| **08** | **Reception & Queue Desk** | `/app/staff/dashboard`, `/app/reception` | `Pages/Staff/Dashboard.tsx` | `StaffDashboardController@index` | `staff` (Receptionist), Admin (via `Operation` in All-in-One) | `Workspace` tab for Staff; in `More -> Operation` for All-in-One Admin | Uses `useIsMobile(768)` custom mobile cards | `~2,480px` | Improve (Form & filter stacking) |
| **09** | **Patient Registry Directory** | `/app/patients` | `Pages/Patients/RegistryShell.tsx` + `MobilePatientCard.tsx` | `PatientDirectoryController@index` | `doctor`, `staff`, Admin in All-in-One | `Patients` tab on dock in All-in-One & Staff | Uses `useIsMobile(768)` + `MobilePatientCard` | `~1,920px` | Improve (Header & filter toolbar height) |
| **10** | **Patient Workspace & Digital Index Card** | `/app/patients/{patient}` (`?tab=overview\|appointments\|package\|ledger\|billing\|timeline`) | `Pages/Patients/Workspace.tsx` + `PersistentPatientHeader.tsx` + `TreatmentLedger.tsx` | `PatientDirectoryController@show` | `doctor`, `staff` (limited clinical), Admin | Accessible from Patient Registry | Overview/Timeline use cards; **`TreatmentLedger` uses wide HTML table** | `~2,100px` | Rebuild Mobile Presentation (Header & Ledger) |
| **11** | **Active Clinical Encounter Workspace** | `/app/clinical/encounters/{visit}`, `/app/clinical/patients/{patient}/workspace` | `Pages/Clinical/Workspace.tsx` + `PatientEncounterHeader.tsx` + `ClinicalActionToolbar.tsx` | `ClinicalWorkspaceController@show` | `doctor`, verified dentist Admin | Launched from DCC or Patient Header (`In Chair · Open DCC`) | **No `mobileCard`** — wide `TreatmentLedger` + multi-button toolbar | `~2,350px` | Rebuild Mobile Presentation |
| **12** | **Follow-Up Center** | `/app/follow-ups` | `Pages/FollowUp/Index.tsx` + `AvailabilityReviewDrawer.tsx` | `FollowUpCenterController@index` | `staff`, `doctor`, Admin in All-in-One | In `More -> Operation` for All-in-One & Staff | Uses `useIsMobile(768)` mobile cards for all 3 modes | `~2,200px` | Improve (3-tier filter/tab chrome) |
| **13** | **Billing & POS Invoices** | `/app/billing` | `Pages/Billing/Index.tsx` + `BirOfficialReceiptDocument.tsx` | `BillingInvoiceController@index` | `staff`, Admin in All-in-One | In `More -> Operation` for All-in-One & Staff | Uses `useIsMobile(768)` mobile cards | `~2,150px` | Improve (Toolbar & summary card height) |
| **14** | **Workforce Management Console** | `/app/admin/workforce` (`?tab=directory\|doctors\|schedules\|invitations\|matrix\|roles`) | `Pages/Admin/Workforce.tsx` + `MemberDetailDrawer.tsx` | `ClinicAdminController@workforce` | `org_owner`, `admin`, `branch_admin` | Dock tab (`Workforce`) in Team-Based; in `More -> Administration` in All-in-One | **NO `mobileCard`** — all 6 tabs render wide desktop tables (`overflow-x-auto`) | `~1,650px` – `2,400px` | Rebuild Mobile Presentation |
| **15** | **Branch Management** | `/app/admin/branches` | `Pages/Admin/Branches.tsx` + `BranchFormModal.tsx` | `ClinicAdminController@branches` | `org_owner`, `admin`, `branch_admin` | Dock tab (`Branch`) in Team-Based; in `More -> Administration` in All-in-One | **NO `mobileCard`** — 6-column desktop `DataTable` | `~1,150px` | Rebuild Mobile Presentation |
| **16** | **Management Reports** | `/app/admin/reports` | `Pages/Admin/Reports.tsx` | `ClinicAdminController@reports` | `org_owner`, `admin`, `branch_admin` | Dock tab (`Reports`) in Team-Based; in `More -> Administration` in All-in-One | **NO `mobileCard`** — 4 KPI cards + 7-col & 5-col desktop `DataTable`s | `~2,100px` | Rebuild Mobile Presentation |
| **17** | **Clinic Packages & Services** | `/app/admin/packages-services` (`?tab=packages\|services`) | `Pages/Admin/PackagesServices.tsx` + `Pages/Billing/Packages.tsx` + `ServiceCatalogPanel.tsx` | `ClinicPackagesServicesController@index` | `org_owner`, `admin` | In `More -> Administration` in both modes | `Packages` tab has `useIsMobile(768)` cards; **`Services` tab has 5-col desktop table + 6-field form** | `~1,850px` | Improve (`Services` tab needs mobile cards) |
| **18** | **Clinic Settings & Preferences** | `/app/admin/settings`, `/app/admin/preferences` | `Pages/Admin/Preferences.tsx` | `ClinicAdminController@settings` | `org_owner`, `admin` | In `More -> Administration` in both modes | Vertical form cards, but includes redundant `AdminModuleNav` & duplicate Exports table | `~2,380px` | Improve (Remove duplicate nav & duplicate exports block) |
| **19** | **Data Portability & Exports** | `/app/admin/exports` | `Pages/Admin/Exports.tsx` | `ClinicAdminController@exports` | `org_owner`, `admin` | In `More -> Administration` in both modes | **NO `mobileCard`** — 7-column desktop `DataTable` | `~1,250px` | Rebuild Mobile Presentation |
| **20** | **Audit Logs** | `/app/audit-logs` | `Pages/Admin/AuditLogs.tsx` | `AuditTrailController@index` | `org_owner`, `admin` | In `More -> Administration` in both modes | **NO `mobileCard`** — 7-column desktop `DataTable` + 9 filter pills | `~2,450px` | Rebuild Mobile Presentation |
| **21** | **Account Profile & Security** | `/app/profile` | `Pages/Profile/Index.tsx` | `UserProfileController@edit` | All authenticated users | Accessed via top-right user avatar dropdown $\rightarrow$ `My Profile` | Responsive form cards | `~1,580px` | Keep as-is (Well-structured) |

---

## 2. Detailed Panel-by-Panel Inspection

### Panel 02: Admin Overview (`/app/admin`)
- **Component:** `resources/js/Pages/Admin/Dashboard.tsx`
- **Initial Screen (`390×844`):** Shows top app header, a metadata header card (`Tenant`, `Scope`, `Role` pills, `Active Branch` / `All Clinic Branches` segmented control, branch `<select>`), `ClinicOnboardingWizard` (4 step cards + progress bar), and the top half of `Clinic Administration Modules` (7 quick-action tiles).
- **Full Scrolling Content (`4,981px` tall):**
  1. Metadata & Scope Switcher Header
  2. Clinic Onboarding Checklist (`ClinicOnboardingWizard.tsx`)
  3. Clinic Administration Modules (7-tile grid: `Workforce`, `Branches`, `Packages & Services`, `Reports`, `Data Exports`, `Clinic Settings`, `Audit Logs`)
  4. 4 Summary Cards: `Today's Appointments`, `Live Waiting-Room Queue`, `Collections & Balances`, `Follow-Ups & Recalls`
  5. `Doctors & Workforce Readiness` card (3 counter tiles + doctor list + `Schedules →`, `Verification →`, `Manage Workforce →` links)
  6. `Administrative Alerts` card
  7. `Recent Operational Activity` card (raw 4-column HTML `<table>`: `Activity`, `Event Code`, `Actor`, `Recorded`)
- **Responsive Issues:**
  - Extreme scroll depth (`4,981px` at `390px`; `5,279px` at `320px`).
  - Zero KPIs visible on the initial viewport without scrolling.
  - 7-tile "Clinic Administration Modules" card duplicates the bottom navbar and `More` sheet.
  - Bottom `Recent Operational Activity` table uses a raw `<table>` with `overflow-x-auto`.

### Panel 03: Operational Mobile Home (`/app/home`)
- **Component:** `resources/js/Pages/Home/Index.tsx`
- **Initial Screen (`390×844`):** Shows navy gradient greeting banner (`Good morning, Dr. ...`, role badge, clinic/branch name, date, primary CTA `Open Doctor Command Center` / `Open Reception Desk`), followed by a `2×2` KPI summary grid (`Today's Appointments`, `Active Queue` / `Waiting in Queue`, `Open Encounters` / `Today's Walk-Ins`, `Pending Confirmations`).
- **Full Scrolling Content:**
  1. Greeting Hero Banner
  2. `2×2` Operational Summary Grid
  3. `Quick Actions` `2×2` grid (`Doctor Command Center`, `Appointments`, `Patient Records`, `Follow-up Center`, `Billing & POS`, `Reports`)
  4. `Today's Upcoming Schedule` list (up to 5 appointments)
  5. `Operational Alerts` list
  6. `Recent Clinic Activity` list
- **Responsive Issues:**
  - The `Quick Actions` tiles (`Doctor Command Center`/`Reception Desk`, `Appointments`, `Patient Records`) duplicate the bottom navigation bar tabs (`Workspace`, `Calendar`, `Patients`) fixed at the bottom of the screen.

### Panel 05: Standalone More Page (`/app/more`)
- **Component:** `resources/js/Pages/More/Index.tsx` + `app/Http/Controllers/Web/MobileHomeController.php`
- **Responsive & Functional Issues:**
  - Uses server-provided `moreSummary.sections` from `MobileHomeController::more()`, which does **not** check `operations_mode` (`team_based` vs `solo_practice`).
  - In Team-Based mode, `/app/more` displays `Practice Operations` (`Follow-Up Center`, `Billing`, `Clinic Packages & Services`, `Audit Logs`) and `Administration` (`Admin Overview`, `Workforce Management`, `Branch Management`, `Management Reports`, `Clinic Settings`, `Data Portability & Exports`), plus an `Account & Session` card with another `Clinic Administration` link — directly contradicting the clean `More` bottom sheet!

### Panel 06: Appointment Calendar (`/app/calendar`) — **PROTECTED**
- **Components:** `Pages/Appointments/Calendar.tsx`, `CalendarToolbar.tsx`, `ClinicCalendar.tsx`, `MobileAgendaView.tsx`, `CalendarSidebar.tsx`, `CreateAppointmentModal.tsx`, `AppointmentQuickView.tsx`.
- **Condition:** **FINISHED & PROTECTED.** Single-row mobile header with hamburger drawer toggle, `+` create button, month picker toggle, Lightswind expandable search bar, and Today date badge. Month view fits cleanly in viewport; Day and Agenda views render native `MobileAgendaView` appointment cards.

### Panel 07: Doctor Command Center (`/app/dcc`)
- **Component:** `resources/js/Pages/DCC/CommandCenter.tsx`
- **Initial Screen (`390×844`):** Shows breadcrumb (`Home / Doctor Command Center`), title, doctor status `<select>` (`Available (Ready)`, `Idle`, `Break Time`, `Rest Day`), `Today's Appointments` modal button, `+ Add Walk-In Patient` button, and a 4-card KPI grid (`Waiting in Queue`, `In Consultation`, `Today's Appointments`, `Completed Today`).
- **Full Scrolling Content (`~2,650px`):**
  1. Header & Doctor Availability Status Controls
  2. 4 KPI Counter Cards (stacked `1-col` on mobile)
  3. Urgent Action Required Banner (Incomplete SOAP notes / Pending treatment plans / Due follow-ups)
  4. `Now Serving — Active Chairside Consultation` card (with `Open Consultation Workspace`, `Complete Visit`, `Revert to Waiting`, `Mark No-Show` buttons)
  5. `My Waiting Queue` card (`Call Next Patient` button + mobile queue cards)
  6. `My Today's Branch Schedule` card
  7. `Available Walk-In Queue` card
  8. `My Today's Appointments` card (with 6 filter tabs + search bar + mobile appointment cards)
  9. `Clinical Follow-Up & Incomplete Records` 3-column grid (`Incomplete Clinical Notes`, `Pending Treatment Plans`, `Follow-Up & Recall Cases`)
- **Responsive Issues:**
  - On mobile `<640px`, the 4 KPI counter cards (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-4`) stack in a single vertical column of 4 full-width cards (`~420px` tall), pushing `Now Serving` and `Call Next Patient` below the fold! Changing those 4 KPI cards to a compact `2×2` grid on mobile would immediately bring `Now Serving` above the fold.

### Panel 08: Reception & Queue Desk (`/app/staff/dashboard`)
- **Component:** `resources/js/Pages/Staff/Dashboard.tsx`
- **Initial Screen (`390×844`):** Shows breadcrumb, title, `Public TV Display` link, `+ Walk-In Ticket` button, and 4 KPI cards (`Waiting in Queue`, `Today's Appointments`, `Today's Walk-Ins`, `Available Dentists`) stacked in a 1-column list on `<640px`.
- **Full Scrolling Content (`~2,480px`):**
  1. Header & Primary Actions (`Public TV Display`, `+ Walk-In Ticket`)
  2. 4 KPI Cards (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-4`)
  3. `Quick Walk-In Queue Intake` inline form card (Patient searchable combobox, Assign to Primary Dentist checkbox, Dentist select, `Issue Walk-In Ticket` button, `+ Register New Patient` link)
  4. `Dentist Chairside Availability` card (search input + doctor status cards)
  5. `Active Branch Waiting-Room Queue` card (mobile ticket cards with `Call`, `Reassign`, `Cancel`, `No-Show`)
  6. `Today's Branch Appointments` card (8 filter pills + search input + mobile appointment cards with `Check In`)
- **Responsive Issues:**
  - Like DCC, the 4 KPI cards use `grid-cols-1 sm:grid-cols-2`, consuming almost the entire first viewport on mobile before the receptionist reaches the Walk-In Intake or Active Queue.
  - Having both a `+ Walk-In Ticket` modal button in the header AND a permanently expanded `Quick Walk-In Queue Intake` form card right below the KPIs duplicates the walk-in intake UI and pushes the Active Waiting Queue far down the page.

### Panel 09: Patient Registry Directory (`/app/patients`)
- **Component:** `resources/js/Pages/Patients/RegistryShell.tsx` + `MobilePatientCard.tsx`
- **Initial Screen (`390×844`):** Shows breadcrumb (`Home / Patients & Billing / Patient Registry`), title, `Master Activity Feed` button, `+ Register New Patient` button, 4 assignment tabs (`All Patients`, `Assigned`, `Unassigned`, `My Patients`), search input, doctor filter dropdown, and the first `MobilePatientCard`.
- **Responsive Behavior:**
  - Uses `useIsMobile(768)` to render `MobilePatientCard` items instead of a desktop table.
  - Modals (`Register New Patient`, `Master Activity Feed`, `Assign/Transfer/Release Doctor`, `Edit Medical Alerts`) work on mobile, though the Registration modal is a very tall multi-field form inside a centered dialog.

### Panel 10: Patient Workspace & Digital Index Card (`/app/patients/{patient}`)
- **Component:** `resources/js/Pages/Patients/Workspace.tsx` + `PersistentPatientHeader.tsx` + `TreatmentLedger.tsx`
- **Initial Screen (`390×844`):**
  - `PersistentPatientHeader` renders a breadcrumb bar, a large avatar + name + badges block, demographics row, chart number copy pill, assigned doctor badge, and the full **Chairside Medical & Allergy Alert (RA 10173 SPI)** banner (`Allergies` + `Medical Alerts` boxes + `Update Alerts` button), plus action buttons (`Edit Profile`, `Book Appointment`, `Assign/Transfer Doctor`).
  - Below the header is a 6-tab horizontal bar (`Overview`, `Appointments`, `Treatment Package`, `Treatment`, `Billing & Invoices`, `Timeline & Activity`).
- **Responsive Issues:**
  - `PersistentPatientHeader` is `~520px–600px` tall on mobile and repeats at the top of every tab (`Overview`, `Appointments`, `Package`, `Treatment`, `Billing`, `Timeline`), leaving only `~200px` of visible tab content above the bottom navbar.
  - In the `Treatment` tab (`?tab=ledger`), `TreatmentLedger.tsx` renders the canonical Digital Index Card as a wide desktop table with 11 columns (`Date`, `TDY`, `Tooth`, `Procedure / Finding`, `Fee`, `Discount`, `Net`, `Paid`, `Balance`, `Status`, `Actions`), requiring extensive horizontal scrolling on `320px–430px` screens.

### Panel 11: Active Clinical Encounter Workspace (`/app/clinical/encounters/{visit}`)
- **Component:** `resources/js/Pages/Clinical/Workspace.tsx` + `PatientEncounterHeader.tsx` + `ClinicalActionToolbar.tsx` + `TreatmentLedger.tsx` + `NotesAndDocsPanel.tsx`
- **Responsive Issues:**
  - `PatientEncounterHeader` + `ClinicalActionToolbar` (which renders multiple action buttons: `Quick Add Procedure`, `Add Ledger Row`, `Notes & Docs History`, `Treatment Package`, `Save Changes`, `Complete Visit`, `Revert to Waiting`, `No-Show`) stack densely at the top.
  - `TreatmentLedger` renders its 11-column desktop HTML table without a mobile chairside card layout.

### Panel 12: Follow-Up Center (`/app/follow-ups`)
- **Component:** `resources/js/Pages/FollowUp/Index.tsx`
- **Initial Screen (`390×844`):**
  - Header with title, 3 top-level mode buttons (`Appointment Follow-Ups`, `Clinical Recalls`, `Email Delivery Log`), and `+ New Clinical Recall` button.
  - 6 sub-tab pills (`Pending Confirmation`, `Confirmed`, `Missed / Inactive`, `With Balance`, `Ready to Schedule`, `All`).
  - Filter toolbar with Search input, Doctor filter select, Date Filter select, and Bulk Action bar (`Select All`, `Bulk Resend Confirmations`).
- **Responsive Behavior:**
  - Renders mobile cards (`isMobile`) for rows, which prevents horizontal overflow.
  - However, the 3 stacked navigation/filter layers (3 mode buttons + 6 sub-tab pills + search/doctor/date/bulk toolbar) consume `~580px` of vertical height before the first follow-up card appears.

### Panel 13: Billing & POS Invoices (`/app/billing`)
- **Component:** `resources/js/Pages/Billing/Index.tsx`
- **Initial Screen (`390×844`):**
  - Header with title and `Export CSV` button.
  - 4 financial summary cards (`Total Billed`, `Total Collected`, `Outstanding Balance`, `Invoice Breakdown`).
  - Filter toolbar (Search input, Source select, `From Date`, `To Date`, and 5 status filter badges: `All`, `Unpaid`, `Partial`, `Paid`, `Void`).
- **Responsive Behavior:**
  - Uses `useIsMobile(768)` to render mobile invoice cards with `Record Payment`, `Receipt`, `Email`, and `Void` buttons.
  - The 4 summary cards + multi-row filter toolbar push the first invoice card below the initial `390×844` viewport (`~780px` of top chrome).

### Panel 14: Workforce Management Console (`/app/admin/workforce`)
- **Component:** `resources/js/Pages/Admin/Workforce.tsx`
- **Sub-Tabs (6):** `Staff` (`directory`), `Verification` (`doctors`), `Schedule` (`schedules`), `Invitation` (`invitations`), `Matrix` (`matrix`), `Role` (`roles`).
- **Responsive Issues:**
  - **Zero `mobileCard` implementations across all 6 tabs.**
  - Tab 1 (`Staff`): 5-column `DataTable` (`Employee`, `System Role`, `Assigned Branches`, `Standing`, `Actions`) scrolls horizontally.
  - Tab 2 (`Verification`): 5-column `DataTable` (`Doctor`, `Specialization & Chair`, `PRC License & Expiry`, `Verification Standing`, `Actions`) scrolls horizontally.
  - Tab 3 (`Schedule`): 4-column `DataTable` (`Workforce Member`, `Role & Category`, `Weekly Branch Schedule`, `Actions`) with 7-day pill grids inside cells scrolls horizontally.
  - Tab 4 (`Invitation`): 5-column `DataTable` scrolls horizontally.
  - Tab 5 (`Matrix`): Raw multi-column cross-branch checkbox `<table>` scrolls horizontally.
  - Tab 6 (`Role`): 6-column `DataTable` permission matrix scrolls horizontally.

### Panel 15: Branch Management (`/app/admin/branches`)
- **Component:** `resources/js/Pages/Admin/Branches.tsx`
- **Responsive Issues:**
  - **No `mobileCard` passed to `DataTable`.** Renders a 6-column desktop table (`Branch Location`, `Address & Contact`, `Operating Hours`, `Workforce`, `Status`, `Actions`) inside an `overflow-x-auto` container. On `390px`, the `Status` and `Edit & Hours` buttons are clipped off-screen to the right.

### Panel 16: Management Reports (`/app/admin/reports`)
- **Component:** `resources/js/Pages/Admin/Reports.tsx`
- **Responsive Issues:**
  - Header has breadcrumb, `Back to Overview`, scope toggle (`Active Branch` / `All Clinic Branches`), branch `<select>`, `Print / Save PDF` button, and `Request Data Export` button.
  - 4 KPI cards (`Total Appointments`, `Active Queue`, `Collected (Month-to-Date)`, `Open Follow-Up Recalls`).
  - **No `mobileCard` passed to either `DataTable`:**
    1. `Branch Performance Breakdown` (7 columns: `Branch`, `Workforce`, `Appts Today`, `Active Queue`, `Open Recalls`, `Collected MTD`, `Open Balance`) scrolls horizontally.
    2. `Recent Cryptographic Archives` (5 columns: `Archive ID`, `Status`, `SHA-256 Checksum`, `Requested At`, `Download`) scrolls horizontally.

### Panel 17: Clinic Packages & Services (`/app/admin/packages-services`)
- **Component:** `resources/js/Pages/Admin/PackagesServices.tsx` + `Pages/Billing/Packages.tsx` + `Components/Admin/ServiceCatalogPanel.tsx`
- **Responsive Issues:**
  - Tab 1 (`Clinic Packages`): Uses `useIsMobile(768)` in `ClinicPackagesPanel` to render mobile package cards.
  - Tab 2 (`Clinic Services`): `ServiceCatalogPanel.tsx` renders an always-expanded 6-field **"Add New Service to Catalog"** form at the top, followed by a 5-column `DataTable` (`Trigger Keyword`, `Procedure / Finding Name`, `Default Fee (PHP)`, `Status`, `Action`) **without `mobileCard`**, forcing horizontal scrolling on mobile.

### Panel 18: Clinic Settings & Preferences (`/app/admin/settings`)
- **Component:** `resources/js/Pages/Admin/Preferences.tsx`
- **Responsive Issues:**
  - Renders `<AdminModuleNav />` at the top (a 7-pill horizontal nav bar), which is inconsistent with the breadcrumb header used on other admin pages.
  - At the bottom of `/app/admin/settings`, lines 385–520 render an entire **"Data Portability & Cryptographic Exports"** card (`Export Entire Business`, `Export Branch`, and a `Recent Export Archives` 4-column HTML table) that **completely duplicates** the standalone `/app/admin/exports` module!

### Panel 19: Data Portability & Exports (`/app/admin/exports`)
- **Component:** `resources/js/Pages/Admin/Exports.tsx`
- **Responsive Issues:**
  - **No `mobileCard` passed to `DataTable`.** Renders a 7-column desktop table (`Export ID`, `Export Scope`, `Status`, `SHA-256 Checksum`, `File Size`, `Generated At`, `Download`) requiring horizontal scrolling to reach the `Download ZIP` button.

### Panel 20: Audit Logs (`/app/audit-logs`)
- **Component:** `resources/js/Pages/Admin/AuditLogs.tsx`
- **Responsive Issues:**
  - `TableToolbar` renders search input, `Actor / Staff User` select, `From Date` input, `To Date` input, and **9 module filter badges** (`All Modules`, `Patient Registry`, `Appointments`, `Queue`, `Workspace`, `Follow-Up Center`, `Billing`, `Email Deliveries`, `Clinic Governance`) that wrap into 3–4 rows on mobile (`~420px` tall).
  - **No `mobileCard` passed to `DataTable`.** Renders a 7-column desktop table (`Timestamp`, `Module`, `Action`, `Actor`, `Resource`, `Summary`, `Inspect`) requiring horizontal scrolling to tap `JSON Payload`.
