# DENTRA V2 — Phase Zero UI/UX Audit (System-Wide Reconstruction)

**Audit Scope:** Complete frontend repository audit covering `resources/js/Pages/`, `resources/js/Components/`, `resources/js/Layouts/`, and `resources/css/` across Staff, Patients, Appointments, Clinical, DCC, FollowUp, Billing, Admin, Platform, and Core Shell modules.
**Audit Mode:** Read-only inspection (Phase Zero). Zero application code modified.

---

## 1. Protected Areas — Strict Do-Not-Touch Boundary

The following four surfaces are **verified and locked**. Downstream reconstruction phases **MUST NOT** modify, redesign, or regress them:

| # | Protected Surface | Exact File(s) & Location | Guardrail Notes |
|---|---|---|---|
| 1 | **Reception User Menu & Account Dropdown Panel** | `resources/js/Components/ui/AppShellLayout.tsx` (lines 1056–1361, `#user-menu-panel`, `data-testid="user-menu-button"`, `data-testid="user-menu-panel"`) | Unified single `My Profile` link, same-row role badge, org/branch switchers, capability pills, and destructive `Sign Out` button. |
| 2 | **Public Waiting-Room TV Display** | `resources/js/Pages/Queue/PublicDisplay.tsx` (lines 1–875) | Standalone 16:9 multi-doctor calling bay display, Web Audio chime, Fullscreen toggle, strict `LAST NAME, F.` zero-PHI formatting. |
| 3 | **Account Profile Page** | `resources/js/Pages/Profile/Index.tsx` (lines 1–387) | Own-profile name/email/phone editor and context standing cards. |
| 4 | **Account Settings & Security Interface** | `resources/js/Pages/Profile/Index.tsx` (password/security update section & strength meter) | Current-password verification (`Hash::check`), password strength criteria, and security audit trail integration. |

---

## 2. Executive Summary & System-Wide Baseline Metrics

| Metric | Observed Baseline | Target Standard | Gap / Finding |
|---|---:|---|---|
| Total Page TSX Files (`resources/js/Pages/`) | **52** | Standardized shell & layout | 36 wrap `AppShellLayout`; 3 use `PublicSiteLayout`; 13 are sub-components/standalone. |
| Total `<table>` Implementations | **54** (+1 unused `DataTable` primitive) | Standardized `DataTable` + `Pagination` | **0 of 54** tables use `Components/ui/DataTable.tsx` (`@tanstack/react-table`). |
| Shared `<Pagination>` Adoption | **3 pages** (`Admin/Staff`, `Platform/Accounts`, `Platform/Monitoring`) | All paginated listings | **4 distinct pagination patterns** exist; **21+ multi-row list tables have ZERO pagination**. |
| Shared `<RowActionMenu>` Adoption | **0 pages** | Overflow menus for 3+ row actions | Every table renders inline action buttons (frequently wrapping or crowding columns). |
| Shared `<StatusBadge>` Adoption | **0 pages** | Single accessible badge primitive | **257 ad-hoc `rounded-full` pill spans** across 55 files with inconsistent sizing/contrast. |
| Tables Missing `overflow-x-auto` Wrapper | **2 clinical data tables** (+2 thermal slips) | 100% overflow-safe | `TreatmentLedger.tsx:1226` (12-col index card!) and `PatientPackageTab.tsx:420` (7-col) clip horizontally. |
| Column Alignment Defects | **12+ tables** | Text left, numeric/currency right, badges/counts center, actions right | Left-aligned currency (`Balance Due`), left-aligned 8-role matrix, center-aligned timestamps, `TH` vs `TD` class mismatches. |
| Dual Lockfile / Dependency Drift | **4 packages missing** in `package-lock.json` | Single canonical lockfile | `package-lock.json` lacks `@radix-ui/react-alert-dialog`, `@radix-ui/react-dropdown-menu`, `@tanstack/react-table`, `sonner` (present in `pnpm-lock.yaml`). |

---

## 3. Navigation, Sidebars & Layout Shell Audit

### 3.1 Primary Application Shell (`resources/js/Components/ui/AppShellLayout.tsx`, re-exported via `resources/js/Layouts/AppShellLayout.tsx`)
- **Desktop Sidebar (`#clinic-sidebar-nav`, lines 790–973):**
  - Persistent on `lg+` (`>= 1024px`), collapsible between `lg:w-68` (expanded) and `lg:w-13` (icon rail), persisted via `saas_sidebar_open` cookie and `sessionStorage` scroll restoration.
  - Scrollbar chrome suppressed via `.dentra-scrollbar-hidden` + inline `scrollbarWidth: 'none'`.
  - Section hierarchy (Clinic Users):
    - **Core Operations:** `Home` (`mobileOnly`), `Dashboard` (`mobileOnly`, non-admin), `Reception` (`/app/staff/dashboard`), `Doctor Command Center` (`/app/dcc`), `Calendar` (`/app/calendar`), `Follow-Up Center` (`/app/follow-ups`).
    - **Patients:** `Patient Records` (`/app/patients`), `Clinic Packages` (`/app/billing/packages`).
    - **Financial:** `Billing` (`/app/billing`).
    - **Administration:** `Admin Dashboard` (`mobileOnly`), `Staff Management`, `Doctors & Verification`, `Workforce Schedules`, `Branch Management`, `Roles & Permissions`, `Management Reports`, `Clinic Settings`, `Audit & Activity Logs`.
  - Section hierarchy (Platform Super Admin):
    - **PLATFORM:** `Overview`, `Clinics & Branches`, `Account Management`, `Support & Messages`, `Monitoring`.
    - **SYSTEM:** `Platform Settings`.
  - **Corrections Required (Shell — Excluding Protected User Menu):**
    - `AppShellLayout` uses raw inline SVGs (`PanelIcon`, `MenuDrawerIcon`) while all nav items use Bootstrap Icons (`bi-*`) — standardize non-protected chrome icons or keep minimal SVG toggle consistent.
    - Missing `print:hidden` utility on `<aside id="clinic-sidebar-nav">`, sticky `<header>`, and `<MobileBottomNav>` — causes the entire navigation chrome to print on `window.print()`.
    - `PageHeader` (`Components/ui/PageHeader.tsx`) is only adopted by 2 pages (`Billing/InvoiceShow.tsx`, `Foundation/Index.tsx`); the other 34+ `AppShellLayout` pages hand-code inconsistent hero headers (padding, typography, button heights).

### 3.2 Mobile Navigation (`resources/js/Components/mobile/MobileBottomNav.tsx` & `resources/js/lib/mobileNav.ts`)
- Fixed 5-tab bar (`z-[1030]`, `lg:hidden`) with `motion/react` `layoutId` spring pill and `BottomSheet` "More" hub.
- **Finding:** `BottomSheet.tsx` is only consumed inside `MobileBottomNav.tsx`; no other mobile table filter/action sheets use it yet. Needs `print:hidden`.

### 3.3 Secondary / Module-Local Sidebars & Sub-Navigation
| Component | Location | Usage | Audit Findings & Required Corrections |
|---|---|---|---|
| `AdminModuleNav` | `resources/js/Components/Admin/AdminModuleNav.tsx` | All 13 `Pages/Admin/*` pages | Provides breadcrumb (`Admin Dashboard > Module`), read-only subscription banner, and optional 4-card seat governance grid. Well-structured, but links back to `/app/admin` which is hidden (`mobileOnly`) from the desktop sidebar—verify breadcrumb clarity so desktop admins do not get confused about reaching Admin Dashboard. Needs `print:hidden`. |
| `CalendarSidebar` | `resources/js/Pages/Appointments/Components/CalendarSidebar.tsx` | `Pages/Appointments/Calendar.tsx` | Secondary left panel (`#calendarSidebar`) with `MiniCalendar`, doctor filters, status filters, and `CalendarLegend`. Uses custom thin scrollbar (`clinic-calendar.css:80–100`). Cleanly isolated from main shell, needs `print:hidden`. |
| Duplicate Admin Legacy Routes | `Admin/Team.tsx`, `Admin/Invitations.tsx`, `Admin/StaffMatrix.tsx`, `Admin/Exports.tsx` | Standalone pages alongside consolidated `Admin/Staff.tsx` & `Admin/Reports.tsx` | Consolidated `Admin/Staff.tsx` has 3 tabs (Members, Invitations, Branch Matrix) and `Admin/Reports.tsx` embeds Exports, yet standalone `Team.tsx`, `Invitations.tsx`, `StaffMatrix.tsx`, and `Exports.tsx` still duplicate the same tables with **inconsistent pagination** (e.g., `Admin/Staff.tsx` paginates Team Members via `<Pagination>`, while `Admin/Team.tsx` has **no pagination**). Standardize shared table components across both or consolidate. |

---

## 4. Complete Module-by-Module UI, Table, Alignment & Pagination Audit

> **Alignment Legend:** Standard enterprise clinical table rules:
> - **Text / Identifiers / Dates:** `text-left`
> - **Status Badges / Counts / Checkboxes / Tooth #:** `text-center`
> - **Currency / Fees / Balances / Durations / File Sizes:** `text-right` + `tabular-nums`
> - **Row Actions:** `text-right` (and matching `<th>` / `<td>` classes)

### 4.1 Staff & Reception (`resources/js/Pages/Staff/`)
| Page / Table | Line | Cols | Current Column Alignments | Mobile Fallback | Pagination Status | Required Corrections |
|---|---:|---:|---|---|---|---|
| `Staff/Dashboard.tsx` — Today's Appointments Table | L961 | 5 | `PATIENT`(L), `SCHEDULE`(L), `DOCTOR`(L), `STATUS`(L), `ACTION`(R) | Card list exists for walk-in tab; **Appointments table lacks mobile card swap** (`overflow-x-auto` only) | **Custom client-side stepper** (L1142–1196, `APPOINTMENTS_PER_PAGE`, `«` / `»` buttons, no page-size selector) | 1. Migrate custom stepper to shared `<Pagination>` (or `DataTable` + `<Pagination>`). 2. Center `STATUS` column (`text-center`). 3. Add mobile card view (`md:hidden`) for Appointments table. 4. Replace raw inline SVG printer icon (L1514) and Unicode `✓` (L1468) with Bootstrap Icons. |

### 4.2 Patients (`resources/js/Pages/Patients/`)
| Page / Table | Line | Cols | Current Column Alignments | Mobile Fallback | Pagination Status | Required Corrections |
|---|---:|---:|---|---|---|---|
| `Patients/RegistryShell.tsx` — Main Directory (`#assignedPatientsTable`) | L1176 | 4 | `Name`(L), `Assigned Doctor / Branch`(L), `Contact & Visits`(L), `Actions`(`text-end` on TH, inconsistent with `text-right`) | Yes (`MobilePatientCard.tsx` via `!isMobile` JS hook) | **Custom Laravel paginator `.links.map`** (L1459–1501, no page-size selector, uses `#354a78` instead of `#122a50`) | 1. Replace custom `.links.map` with shared `<Pagination>` adapter (keeping server-side Inertia routing). 2. Migrate to `DataTable` + `RowActionMenu` for row actions (currently multi-button cluster). 3. Replace JS `isMobile` conditional swap with responsive CSS or unified `DataTable` `mobileCard` prop to prevent hydration flash. 4. Normalize `#dfe6e8` borders and `#354a78` button hues to standard tokens. |
| `Patients/RegistryShell.tsx` — Patient Modal: Appointments History | L2338 | 4 | `Date`(L), `Schedule`(L), `Doctor`(L), `Status`(L) | `overflow-x-auto` only | **None** (unbounded render) | Center `Status`; add client pagination if >10 rows; adopt `StatusBadge`. |
| `Patients/RegistryShell.tsx` — Patient Modal: Digital Index Card (`profile-index-card-table`) | L2478 | 7 | `Date`(L), `Tooth`(L), `Procedure / Remarks`(L), `Clinician`(L), `Net Fee`(R), `Paid`(R), `Balance`(R) | `overflow-x-auto` only | **None** | Center `Tooth`; enforce `tabular-nums` on monetary columns; add print trigger parity with Clinical `TreatmentLedger`. |
| `Patients/RegistryShell.tsx` — Patient Modal: Invoices Table | L2546 | 6 | `Invoice #`(L), `Status`(L), `Total`(R), `Paid`(R), `Balance`(R), `Action`(R) | `overflow-x-auto` only | **None** | Center `Status`; adopt `StatusBadge` + `tabular-nums`. |

### 4.3 Appointments (`resources/js/Pages/Appointments/`)
| Page / Component | Tables | Layout / Sidebar | Pagination Status | Required Corrections |
|---|---:|---|---|---|
| `Appointments/Calendar.tsx` + 8 sub-components (`ClinicCalendar`, `CalendarToolbar`, `CalendarSidebar`, `MiniCalendar`, `MobileAgendaView`, `AppointmentEvent`, `AppointmentQuickView`, `CalendarLegend`) + `CreateAppointmentModal.tsx` | 0 | FullCalendar v7 (`h-screen overflow-hidden`) + `#calendarSidebar` + `MobileAgendaView` | Date-window navigation (Prev/Next/Today) | 1. Standardize `CreateAppointmentModal.tsx` and `AppointmentQuickView.tsx` onto `Components/ui/Modal.tsx` / `Drawer.tsx` (currently custom modal wrappers). 2. Replace ad-hoc status pills with `StatusBadge`. 3. Add optional printable Daily Schedule sheet (see Print Audit). |
| `Appointments/PatientConfirmation.tsx` | 0 | `PublicSiteLayout` | N/A | Clean public confirmation flow; standardize `Button` & `StatusBadge` tokens. |

### 4.4 Clinical Workspace (`resources/js/Pages/Clinical/` & `resources/js/Components/Clinical/`)
| Component / Table | Line | Cols | Current Column Alignments | Mobile Fallback | Pagination Status | Required Corrections |
|---|---:|---:|---|---|---|---|
| `Clinical/Workspace.tsx` + `WorkspaceHeader.tsx` + `OdontogramChart.tsx` + `SoapNotesEditor.tsx` + `VisitAttachments.tsx` + `CompleteVisitModal.tsx` | 0 (delegated to child tabs) | — | Tabbed clinical workspace (`AppShellLayout` with `hideBottomNav` on `/app/clinical/encounters/*`) | Responsive tabs | N/A | Replace **39 raw inline `<svg>` icons** across Clinical components with Bootstrap Icons (`bi-*`); unify modal containers with `Components/ui/Modal`. |
| `Clinical/TreatmentLedger.tsx` — Active Treatment Ledger | L864 | 13 | `Tdy`(C), `Date`(L), `Tooth #`(L), `Procedure / Finding`(L), `Remarks / Notes`(L), `Status`(L), `Doctor`(L), `Fee`(R), `Discount`(R), `Net`(R), `Paid`(R), `Balance`(R), `Actions`(C) | `overflow-x-auto` only | **None** (encounter-scoped) | 1. Center `Tooth #` & `Status`; right-align `Actions` (currently `text-center`). 2. Replace emoji icons (`🖨️`, `📖`, `🔒`) with `bi-printer`, `bi-book`, `bi-lock-fill`. 3. Add sticky left column or compact responsive view for 13-col density on 1024–1280px laptops. |
| `Clinical/TreatmentLedger.tsx` — Digital Index Card (`digital-index-card-table`) | L1226 | 12 | `Date / Time`(L), `Tooth #`(C), `Procedure / Clinical Finding`(L), `Attending Doctor / Staff`(L), `Status`(C), `Gross Fee`(R), `Discount`(R), `Net Fee`(R), `Paid Amount`(R), `Remaining Balance`(R), `Remarks / Notes`(L), `Source`(C) | **DEFECT: Missing `overflow-x-auto`!** Wrapped in `overflow-hidden`, silently clipping rightmost columns! | **None** (grows unbounded across multi-year patient history) | 1. **URGENT:** Add `overflow-x-auto` wrapper immediately. 2. Add client-side `<Pagination>` for multi-year histories. 3. Implement dedicated printable A4 Landscape Index Card view (see Print Audit). |
| `Clinical/TreatmentLedger.tsx` — Audit History Modal (`treatment-audit-history-table`) | L1359 | 4 | `Date & Time`(L), `Action`(L), `Change Summary`(L), `Recorded By`(L) | `overflow-x-auto` | **None** | Add `<Pagination>` if >15 entries; use `StatusBadge` for Action. |
| `Clinical/PatientPackageTab.tsx` — Amortization Schedule Table | L420 | 7 | `Month Covered / Remarks`(L), `Payment Date`(L), `Method`(L), `Amount Paid`(R), `Remaining Balance`(R), `Formal Invoice`(C), `Status`(C) | **DEFECT: Missing `overflow-x-auto`!** | **None** | 1. **URGENT:** Add `overflow-x-auto` wrapper. 2. Replace `❖` and `✕` Unicode glyphs with Bootstrap Icons. |
| `Clinical/VisitReceiptModal.tsx` — Procedure Breakdown Table | L154 | 3 | `Procedure`(L), `Fee`(R), `Paid`(R) | Fits `max-w-xl` modal | N/A (receipt) | Align with BIR Official Receipt print template (see Print Audit); replace inline SVG icons with `bi-printer` / `bi-envelope`. |

### 4.5 Doctor Command Center (`resources/js/Pages/DCC/`)
| Page / Table | Line | Cols | Current Column Alignments | Mobile Fallback | Pagination Status | Required Corrections |
|---|---:|---:|---|---|---|---|
| `DCC/CommandCenter.tsx` — Next in Queue Table | L1031 | 5 | `#`(L), `PATIENT`(L), `TYPE`(L), `TIME`(L), `ACTION`(R) | Card list exists (`slice(0, 5)`) | **Hard-truncated `.slice(0, 5)`** — no pagination to inspect patients beyond #5! | 1. Replace `.slice(0, 5)` truncation with `<Pagination compact>` or expandable queue view. 2. Center `#` and `TYPE`. 3. Standardize status pills with `StatusBadge`. |
| `DCC/CommandCenter.tsx` — Today's Appointments Table | L1203 | 5 | `PATIENT`(L), `TIME`(L), `TYPE`(L), `STATUS`(L), `ACTION`(R) | `overflow-x-auto` only | **None** | Center `TYPE` & `STATUS`; add `<Pagination>` for busy clinic days; add mobile card view. |
| `DCC/CommandCenter.tsx` — Clinic-Wide Queue Table | L1487 | 5 | `#`(L), `PATIENT`(L), `DOCTOR`(L), `CHECK-IN`(L), `ACTION`(R) | `overflow-x-auto` only | **None** | Center `#`; add `<Pagination>`; consolidate inline modals onto `Components/ui/Modal`. |
| `DCC/CommandCenter.tsx` — Inline Thermal Ticket Table | L2364 | 2 | Inline styles (`width: 100%`) | Print-only | N/A | **CRITICAL DEFECT:** Duplicated inline `#thermal-ticket-print` containing hardcoded **`Dominguez Dental Aesthetics`** (L2352). Replace immediately with shared `<ThermalTicketSlip>`! |

### 4.6 Follow-Up Center (`resources/js/Pages/FollowUp/`)
| Page / Table | Line | Cols | Current Column Alignments | Mobile Fallback | Pagination Status | Required Corrections |
|---|---:|---:|---|---|---|---|
| `FollowUp/Index.tsx` — Appointment Follow-Ups (`legacy-followup-table`) | L969 | 7 | `[Checkbox]`(C), `Patient`(L), `Schedule & Doctor`(L), `Status`(L), **`Balance Due`(L — DEFECT)**, `Email`(L), `Actions`(R) | Yes (`!isMobile` card list) | **None** (renders full array at once) | 1. **Right-align `Balance Due`** (`text-right tabular-nums`) on both `<th>` and `<td>`. 2. Center `Status`. 3. Add `<Pagination>` (shared component). 4. Adopt `DataTable` + `RowActionMenu` + `StatusBadge`. 5. Replace 5 raw `✕` modal close buttons with `Components/ui/Modal`. |
| `FollowUp/Index.tsx` — Clinical Recalls (`clinical-followup-table`) | L1428 | 6 | `Patient`(L), `Type & Interval`(L), `Due Date & Urgency`(L), `Responsible`(L), `Status & Reminders`(L), `Actions`(R) | Yes (`!isMobile`) | **None** | Add `<Pagination>`; migrate to `DataTable` + `StatusBadge` + `RowActionMenu`. |
| `FollowUp/Index.tsx` — Email Delivery Log (`email-delivery-table`) | L1553 | 6 | `ID / Timestamp`(L), `Event Type`(L), `Recipient`(L), `Subject Summary`(L), `Status / Outcome`(L), `Action`(R) | Yes (`!isMobile`) | **None** | Add `<Pagination>` (email logs grow rapidly); center `Status / Outcome`; migrate to `DataTable`. |

### 4.7 Billing, POS & Clinic Packages (`resources/js/Pages/Billing/`)
| Page / Table | Line | Cols | Current Column Alignments | Mobile Fallback | Pagination Status | Required Corrections |
|---|---:|---:|---|---|---|---|
| `Billing/Index.tsx` — Invoices & Settlements Ledger | L595 | 9 | `Invoice #`(L), `Source`(C), `Patient`(L), `Attending Dentist`(L), `Total`(R), `Amount Paid`(R), `Balance Due`(R), `Status`(C), `Actions`(R) | `overflow-x-auto` only (no mobile card swap) | **None** (major scalability risk!) | 1. **Add server/client `<Pagination>`** with page-size selector. 2. Migrate to `DataTable` with `mobileCard` prop and `RowActionMenu`. 3. Adopt `StatusBadge` + `tabular-nums`. |
| `Billing/Index.tsx` — Active Package Enrollments (`billing-clinic-packages-table`) | L912 | 8 | `Patient`(L), `Package`(L), `Contract`(R), `Paid`(R), `Remaining`(R), `Status`(C), `Last Payment`(L), `Actions`(R) | `overflow-x-auto` only | **None** | Add `<Pagination>`; migrate to `DataTable` with `mobileCard`; standardize `Modal` for payment/void/receipt dialogs (replace raw `✕`). |
| `Billing/Index.tsx` — Receipt Modal: Procedures & Payments | L1419, L1497 | 5, 5 | Procedures: `Procedure`(L), `Tooth`(C), `Fee`(R), `Discount`(R), `Net Amount`(R). Payments: `Receipt #`(L), `Action`(L), `Method / Ref`(L), `Recorded By`(L), `Amount`(R). | `overflow-x-auto` inside modal | N/A (receipt) | Fix hardcoded `Non-VAT Reg. TIN: 000-000-000-000` (L1373) to read from tenant/branch tax config; add `@media print` isolation (see Print Audit). |
| `Billing/InvoiceShow.tsx` — Itemized Procedures & Payment Ledger | L317, L411 | 6, 5 | Well-aligned (`Qty`(C), currency cols `(R)` with `tabular-nums`) | Yes (`hidden sm:block` + `sm:hidden` mobile cards) | N/A (single invoice) | Migrate inline Record Payment & Void modals to `Components/ui/Modal` / `ConfirmDialog`; add `@media print` BIR receipt sheet (see Print Audit). |
| `Billing/Packages.tsx` — Clinic Packages Catalog | L361 | 8 | `Package Name`(L), `Created Date & Creator`(L), `Payment Structure`(L), `Contract Amount`(R), `Discount`(C), `Active Enrollees`(C), `Status`(C), `Actions`(R) | Card view toggle / responsive grid | **Custom Previous/Next footer** (L643–695, no numbered pages, no page-size selector) | 1. Replace custom pagination footer with shared `<Pagination>`. 2. Migrate table to `DataTable` + `StatusBadge` + `RowActionMenu`. 3. Replace 10 inline `<svg>` icons and `❖` / `✕` glyphs with Bootstrap Icons + `Components/ui/Modal`. |

### 4.8 Clinic Administration (`resources/js/Pages/Admin/`)
| Page / Table | Line | Cols | Current Column Alignments | Mobile Fallback | Pagination Status | Required Corrections |
|---|---:|---:|---|---|---|---|
| `Admin/Dashboard.tsx` — Recent Activity Feed | L724 | 4 | `Activity`(L), `Event Code`(L), `Actor`(L), `Recorded`(R) | `overflow-x-auto` only | **None** (recent summary) | Migrate to `DataTable` with `StatusBadge` for Event Code. |
| `Admin/Staff.tsx` — Tab 1: Team Members (`team-members-table`) | L354 | 7 | `Team Member`(L), `Code`(L), `Role & Sub-Category`(L), `Clinical Standing`(L), `Assigned Branches`(L), `Status`(C), `Actions`(R) | Yes (`mobileCardSwap`) | **Shared `<Pagination>`** (L550, client-side, 10/25/50) | Migrate table to `DataTable` + `StatusBadge` + `RowActionMenu` while keeping `<Pagination>`. |
| `Admin/Staff.tsx` — Tab 2: Invitations (`invitations-table`) | L581 | 5 | `Invitee`(L), `Assigned Role`(L), `Primary Branch`(L), `Status`(C), `Actions`(R) | Yes (`mobileCardSwap`) | **None** | Add `<Pagination>` for consistency with Tab 1; adopt `DataTable` + `StatusBadge`. |
| `Admin/Staff.tsx` — Tab 3: Branch Matrix (`staff-branch-matrix-table`) | L747 | 3+N | `Personnel`(L), `Role`(L), dynamic branch columns (C) | `overflow-x-auto` only | **None** | Add sticky left column (`Personnel`) for multi-branch clinics; add `<Pagination>` if >25 staff. |
| `Admin/Team.tsx` — Legacy Standalone Team Directory (`team-members-table`) | L224 | 7 | Same as `Admin/Staff` Tab 1 | Yes (`mobileCardSwap`) | **None (DRIFT vs `Admin/Staff.tsx`!)** | Deduplicate or share component with `Admin/Staff.tsx` and add `<Pagination>`. |
| `Admin/Invitations.tsx` — Legacy Standalone Invitations (`invitations-table`) | L186 | 6 | `Invitee`(L), `Role / Category`(L), `Primary Branch`(L), `Expires At`(L), `Status`(C), `Actions`(R) | Yes (`mobileCardSwap`) | **None** | Add `<Pagination>`; unify with `Admin/Staff.tsx` Tab 2. |
| `Admin/StaffMatrix.tsx` — Legacy Standalone Matrix (`staff-branch-matrix-table`) | L133 | 3 | `Staff Member`(L), `Role & Sub-Category`(L), `Assigned Operational Branches`(L) | `overflow-x-auto` only | **None** | Unify with `Admin/Staff.tsx` Tab 3. |
| `Admin/Doctors.tsx` — Doctors & Verification (`doctors-management-table`) | L235 | 7 | `Doctor Name`(L), `PRC License #`(L), `Specialization & Chair`(L), `Prescribing / POS`(C), `Leave / Appts`(C), `Verification Standing`(C), `Actions`(R) | Yes (`mobileCardSwap`) | **None** | Add `<Pagination>`; adopt `DataTable` + `StatusBadge` + `RowActionMenu`. |
| `Admin/Schedules.tsx` — Workforce Schedules (`workforce-schedules-table`) | L286 | 5 | `Clinician`(L), `Weekly Working Shifts`(L), `Slot & Capacity`(C), `Leave / Availability`(C), `Actions`(R) | `overflow-x-auto` only | **None** | Add `<Pagination>` & mobile card view; adopt `DataTable`. |
| `Admin/Branches.tsx` — Branch Management (`branches-table`) | L159 | 7 | `Branch Location`(L), `Address & Contact`(L), `Operating Hours`(L), `Workforce`(C), `Today's Activity`(C), `Status`(C), `Actions`(R) | Yes (`mobileCardSwap`) | **None** | Add `<Pagination>` for multi-branch enterprises; adopt `DataTable` + `StatusBadge` + `RowActionMenu`. |
| `Admin/Roles.tsx` — Roles & Permissions Matrix | L137 | 9 | `Capability`(L) + **8 Role columns ALL left-aligned (DEFECT)** | `overflow-x-auto` only | N/A (fixed matrix) | Center-align the 8 role capability columns (`text-center`), add sticky first column (`Capability`), and render structured `StatusBadge` pills instead of plain text strings. |
| `Admin/Reports.tsx` — Branch Performance (`reports-branch-table`) & Exports (`exports-table`) | L300, L354 | 7, 5 | Branch: `Branch`(L), 4 counts (C), `Collected MTD`(R), `Open Balance`(R). Exports: `Archive ID`(L), `Status`(L), `SHA-256`(L), `Requested At`(L), `Download`(R). | `overflow-x-auto` only | **None** | Center `Status` in Exports table; add `<Pagination>` to Exports; add Printable Management Summary Report button (see Print Audit). |
| `Admin/Exports.tsx` — Standalone Exports (`exports-table`) | L157 | 6 | `Export ID`(L), `Status`(L), `SHA-256 Checksum`(L), `File Size`(R), `Generated At`(L), `Download`(R) | `overflow-x-auto` only | **None** | Center `Status`; add `<Pagination>`; unify with `Admin/Reports.tsx` Exports table. |
| `Admin/Preferences.tsx` — Procedure Fee Templates Table | L660 | 3 | `Keyword`(L), `Procedure / Service Name`(L), `Default Fee`(R) | `overflow-x-auto` only | **None** | Add client-side `<Pagination>` + search filter for large procedure catalogs; enforce `tabular-nums` on `Default Fee`. |
| `Admin/AuditLogs.tsx` — Clinic Audit & Activity Logs | L238 | 7 | `Timestamp`(L), `Module`(L), `Action`(L), `Actor`(L), `Resource`(L), `Summary`(L), `Inspect`(R) | Yes (`mobileCardSwap`) | **None (CRITICAL DEFECT for audit logs!)** | **URGENT:** Add server/client `<Pagination>` (audit logs grow continuously); migrate to `DataTable` + `StatusBadge`. |

### 4.9 Platform Control Center (`resources/js/Pages/Platform/`)
| Page / Table | Line | Cols | Current Column Alignments | Mobile Fallback | Pagination Status | Required Corrections |
|---|---:|---:|---|---|---|---|
| `Platform/Overview.tsx` | 0 | — | KPI & health cards | Responsive grid | N/A | Replace 3 raw `<svg>` icons with Bootstrap Icons. |
| `Platform/Accounts.tsx` — Global Accounts (`accounts-directory-table`) | L315 | 6 | `User Identity`(L), `Role & Details`(L), `Clinic Memberships`(L), `MFA Status`(L), `Account Status`(L), `Actions`(R) | `overflow-x-auto` only | **Shared `<Pagination>`** (L453, client-side, 10/25/50/100) | Center `MFA Status` & `Account Status`; add `mobileCard` via `DataTable`; use `StatusBadge` + `RowActionMenu`. |
| `Platform/Clinics/Index.tsx` | 0 | — | Clinic directory cards | Responsive grid | **None** | Add `<Pagination>` when clinic count scales; standardize status badges. |
| `Platform/Clinics/Show.tsx` — Members, Branches, Support Tickets | L263, L382, L484 | 5, 6, 6 | Members: `Status`(C), `Access Controls`(R). Branches: `Staff`(C), `Patients`(C), `Status`(C), `Actions`(R). Tickets: `Priority`(L), `Status`(L), `Actions`(R). | `overflow-x-auto` only | **None** on all 3 tables | Center `Priority` & `Status` in Tickets table; add `<Pagination>` to Members & Tickets; migrate to `DataTable`. |
| `Platform/Clinics/BranchShow.tsx` — Branch Staff (`branch-staff-table`) | L117 | 4 | `Name`(L), `Email`(L), `Role`(L), `Status`(C) | `overflow-x-auto` only | **None** | Add `<Pagination>` if >15 staff; adopt `DataTable` + `StatusBadge`. |
| `Platform/Support/Index.tsx` — Support Tickets Table | L286 | 7 | `Ticket`(L), `Clinic / Branch`(L), `Subject & Category`(L), `Priority`(L), `Status`(L), `Last Reply`(L), `Action`(R) | `overflow-x-auto` only | **None** | Center `Priority` & `Status`; add `<Pagination>`; migrate to `DataTable` with `mobileCard`. |
| `Platform/Support/Show.tsx` | 0 | — | Ticket thread & reply composer | Responsive layout | N/A | Adopt `StatusBadge` for ticket priority/status headers. |
| `Platform/Monitoring.tsx` — Tab 2: HTTP Telemetry Table | L920 | 8 | `Timestamp`(L), `Method`(L), `Sanitized Path`(L), `Status`(C), `Duration`(R), `DB Time`(R), `Queries`(C), `Service`(L) | `overflow-x-auto` only | **Custom Prev/Next footer** (L968–989 — inconsistent with Tabs 4 & 5 in the SAME file!) | **Replace custom HTTP pagination (L968–989) with shared `<Pagination>`** already imported on line 8! Right-align `Queries` or keep centered with `tabular-nums`. |
| `Platform/Monitoring.tsx` — Tab 3: Security Controls Table | L1064 | 7 | `Control ID`(L), `Control Name`(L), `Category`(L), `Verification Method`(L), `Severity`(C), `Status`(C), `Action`(R) | `overflow-x-auto` only | **None** (10 fixed controls) | Migrate to `DataTable` + `StatusBadge`. |
| `Platform/Monitoring.tsx` — Tab 4: Audit Trail & Tab 5: Incidents | L1308, L1626 | 8, 8 | Audit: `Timestamp`(R), `Details`(C). Incidents: `Started At`(R), `Action`(C). | `overflow-x-auto` only | **Shared `<Pagination>`** (L1429 server-side, L1766 client-side) | Standardize Action/Details column to `text-right` (matching all other modules) and Timestamp to `text-left` (currently right-aligned only here, creating cross-page visual inconsistency). |
| `Platform/Audit.tsx` — Platform Audit Logs | L141 | 6 | `Timestamp`(L), `Action Event`(L), `Actor`(L), `Target Resource`(L), `Origin IP`(L), `Details`(R) | `overflow-x-auto` only | **None (CRITICAL DEFECT)** | Add `<Pagination>`; migrate to `DataTable` + `StatusBadge`. |
| `Platform/Settings.tsx` — Sync / Webhook Events Table | L681 | 5 | `Event Type`(L), `Direction`(L), `Status`(L), **`Latency`(L — DEFECT)**, `Timestamp`(L) | `overflow-x-auto` only | **None** | Center `Status`; **right-align `Latency`** (`text-right tabular-nums`); add `<Pagination>`. |
| `Platform/Integrations/XoftwareConnection.tsx` — Sync Log Table | L740 | 7 | All 7 cols `text-left` (**`Latency` left-aligned — DEFECT**; `Status` left-aligned) | `overflow-x-auto` only | **None** | Right-align `Latency` (`tabular-nums`), center `Status` & `Direction`; add `<Pagination>`; replace raw `✕` modal close (L403). |

### 4.10 Core / Utility / Public Pages
| Page | Shell | Tables | Audit Notes |
|---|---|---:|---|
| `Home/Index.tsx` | `AppShellLayout` | 0 | Mobile home hub; uses `SubscriptionBadge` (`card` variant). Clean. |
| `More/Index.tsx` | `AppShellLayout` | 0 | Mobile navigation hub fallback. Clean. |
| `Foundation/Index.tsx` | `AppShellLayout` | 0 | Uses `PageHeader`. |
| `Errors/RestrictedAccess.tsx` | `AppShellLayout` | 0 | Authorization fallback screen. |
| `Auth/LoginNotice.tsx`, `Auth/ResetPassword.tsx` | `PublicSiteLayout` | 0 | Auth screens; replace 2 raw SVGs in `LoginNotice.tsx` with `bi-*`. |

---

## 5. Prioritized Reconstruction Action Plan (UI & Tables)

1. **P0 — Lockfile & DataTable Foundation:** Sync `package-lock.json` (or formalize `pnpm-lock.yaml` as sole lockfile) and upgrade `Components/ui/DataTable.tsx` to integrate `<Pagination>`, `RowActionMenu`, `StatusBadge`, sticky header/column support, and uniform `tabular-nums` alignment conventions.
2. **P0 — Immediate Overflow & Pagination Fixes:**
   - Wrap `TreatmentLedger.tsx:1226` (`digital-index-card-table`) and `PatientPackageTab.tsx:420` in `overflow-x-auto`.
   - Add `<Pagination>` to high-growth unbounded tables: `Billing/Index.tsx` (Invoices & Packages), `FollowUp/Index.tsx` (all 3 tabs), `Admin/AuditLogs.tsx`, `Platform/Audit.tsx`, `Platform/Support/Index.tsx`, and `DCC/CommandCenter.tsx` (remove `.slice(0, 5)` silent truncation).
3. **P1 — Pagination Unification:** Replace the 3 custom pagination implementations (`Staff/Dashboard.tsx`, `Patients/RegistryShell.tsx`, `Billing/Packages.tsx`, and `Platform/Monitoring.tsx` HTTP tab) with the single shared `Components/ui/Pagination.tsx`.
4. **P1 — Column Alignment Normalization:** Fix all 12+ alignment defects (`FollowUp` `Balance Due`, `Admin/Roles` 8 role columns, `Platform/Settings` & `XoftwareConnection` `Latency`, `Platform/Monitoring` right-aligned timestamps / centered action columns, `TreatmentLedger` centered actions, `Patients/RegistryShell` `text-end` vs `text-right`).
5. **P2 — System-Wide Component Consolidation:** Migrate all 54 hand-coded `<table>` views onto `DataTable`, replace 257 ad-hoc pill spans with `StatusBadge`, replace inline row button clusters with `RowActionMenu`, and standardize page headers via `PageHeader` — **strictly preserving all 4 Protected Areas**.
