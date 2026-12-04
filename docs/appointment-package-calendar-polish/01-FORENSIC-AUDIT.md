# Forensic Audit Report — Patient Package Lifecycle, Appointment Details Drawer & Responsive Google Calendar

**Branch:** `feat/google-style-calendar-overlap` (branched cleanly from `staging` @ `80b72a1`)  
**Base Commit on Feature Branch:** `6944feb` (`feat(calendar): Google Calendar-style overlapping TimeGrid & mobile Day View`)  
**Audit Date:** 2026-12-04

---

## 1. Current Repository & Working Tree State

- Feature branch `feat/google-style-calendar-overlap` holds committed FullCalendar overlap changes (`6944feb`, unpushed) cleanly atop `staging` (`80b72a1`).
- Unrelated dirty working-tree files and untracked documentation/scripts exist from prior release tasks and must remain untouched.
- Local MySQL (`clinic_v2_testing`) contains **33 synthetic `[GCAL-SHOWCASE]` appointments** across `2026-12-05` and `2026-12-07` through `2026-12-11` (`branch_id = 1`, `tenant_id = 1`), which must be explicitly audited and removed prior to finalization without affecting real appointments or financial/clinical records.

---

## 2. Workstream Audits, Confirmed Defects & Root Causes

### Workstream A — Appointment Details Sheet (`AppointmentQuickView.tsx`)

- **Current Implementation:** `resources/js/Pages/Appointments/Components/AppointmentQuickView.tsx` renders a `480px–540px` right slide-over on desktop and a `max-h-[90dvh]` bottom sheet on `< 640px` screens with Details and Billing & Payments tabs.
- **Confirmed Defects:**
  1. **Flat Action Dumping:** Lines 946–1110 place up to 10 heterogeneous buttons (`View Patient Record`, `Duplicate`, `Start Visit`, `Check In`, `Confirm`, `Send Reminder`, `Cancel`, `No-Show`, `Reschedule`, `Close`) inside one wrapping footer container. On mobile (`390×844` / `375×812`), buttons wrap across 3 awkward rows; on desktop, critical CTAs share identical visual emphasis with destructive actions.
  2. **Spacious Vertical Stacking on Desktop:** Metadata rows stack as single full-width rows inside a `h-dvh` panel, leaving large vertical whitespace above a compressed bottom toolbar while burying Practitioner/Branch context.
  3. **No Dedicated Mobile Action Hierarchy:** Mobile scales down desktop patterns instead of prioritizing primary clinical/reception CTA (`Check In` / `Confirm` / `Start Visit`), secondary utilities (`Reschedule`, `Send Reminder`, `View Patient Record`, `Duplicate`), and cleanly separated exception/destructive actions (`No-Show`, `Cancel`).

### Workstream B — Patient Package Membership Lifecycle (`Void`, `Cancel`, `History`)

- **Current Implementation:**
  - Schema (`database/migrations/2026_01_01_000059_create_clinic_packages_and_enrollments_tables.php`): `patient_packages.status` is `string(20)` (`'ACTIVE'`, `'COMPLETED'`, `'CANCELLED'`) with no actor, timestamp, or reason columns for cancellation or voiding (`cancelled_at`, `cancelled_by_user_id`, `cancellation_reason`, `voided_at`, `voided_by_user_id`, `void_reason`). `package_payments` links to `invoices` and `payment_transactions` with immutable payment rows unless individually voided.
  - Backend: `PatientPackageController` exposes only `index`, `enroll`, `recordPayment`. There are **no endpoints or domain actions** to cancel an active membership or void a mistaken/duplicate enrollment, nor an auditable membership lifecycle history endpoint/payload.
  - Financial Integration (`app/Domains/Billing/Services/PatientFinancialSummaryService.php` line 101): queries `->where('status', '!=', 'CANCELLED')`, meaning introducing `VOIDED` without updating `PatientFinancialSummaryService` and `RecordPackagePaymentAction` would risk leaking voided package totals into `financial_status` or permitting payments on voided packages.
  - Frontend (`resources/js/Components/Clinical/PatientPackageTab.tsx`, reused in Patient Records `RegistryShell.tsx` and DCC `Workspace.tsx`): offers `Record Payment` and `Change Package` only. No `Cancel Membership`, `Void Membership`, `Membership History`, or structured confirmation modal exists.
- **Root Causes:** Package termination was only modeled implicitly via `EnrollPatientPackageAction` (`replace_active = true`) writing `[Replaced: ...]` into `notes`, without distinct operational semantics between **Void** (mistake/duplicate enrollment, restricted to void-authorized staff `billing.void_invoice`) and **Cancel** (valid membership terminated early under `billing.write`), nor dedicated audit columns/UI timeline.

### Workstreams C & D — Google Calendar Desktop & Mobile Day View Overlap

- **Current Implementation:** `ClinicCalendar.tsx`, `AppointmentEvent.tsx`, `Calendar.tsx`, and `resources/css/clinic-calendar.css` use FullCalendar v7 (`@fullcalendar/react@7.1.5`) with `slotEventOverlap={true}` and `eventOrder="start,-duration,allDay,title"`.
- **Confirmed Defects (Observed in `6944feb` Mobile Screenshots):**
  1. **Forced Horizontal Panning on Mobile Day View:** When `maxDayOverlapColumns > 3` (`2026-12-11` Scenario F), `ClinicCalendar.tsx` sets `min-width: 560px` on `.fc-dentra-view-timeGridDay`. This widens *all* rows across the day (even afternoon single-column events `2–3`, `3–4`, `4–5` expand to `463px` on a `390px` screen), clipping card right edges and forcing users to horizontally pan just to read appointments.
  2. **Oversized Mobile Time Axis Gutter (`80px`):** `allDayText="Open Time"` causes FullCalendar v7's axis label measurement to allocate `80px` (`~21%` of a `375px` screen) to the hour column, starving appointment columns on phones.
  3. **Dense Multi-Column Readability & Overflow Strategy:** FullCalendar v7's native `slotEventOverlap` is already percentage-based (`insetInlineStart` / `insetInlineEnd`), capable of fitting 1–5 simultaneous cascading columns inside `330px–368px` (on `375–412px` mobile) *once* the wasted axis width and forced `560px` `min-width` are fixed — paired with adaptive compact card typography (`>= 4` columns) and a clean **Concurrent Cluster Sheet** (`Overlap Cluster Inspector`) for high-concurrency inspection and guaranteed scroll clearance above the mobile `+` FAB.

---

## 3. Existing Reusable Components & Capabilities

- **Backend Auth / Capabilities:** `CapabilityResolver` (`billing.view`, `billing.write`, `billing.void_invoice`, `billing.process_payment`), `BranchContext`, `TenantContext`, `SecurityAuditService::logSecurityEvent`.
- **Frontend Primitives:** `AppointmentQuickView.tsx`, `PatientPackageTab.tsx` (shared across Patient Records and Clinical Workspace DCC), `ConfirmDialog.tsx`, `Drawer.tsx`, `ClinicCalendar.tsx`, `AppointmentEvent.tsx`, `formatPeso.ts`.

---

## 4. Planned Changes & Migration Requirements

1. **Database Migration:** Add `cancelled_at`, `cancelled_by_user_id`, `cancellation_reason`, `voided_at`, `voided_by_user_id`, `void_reason` (with foreign keys `nullOnDelete` and nullable columns) to `patient_packages`. Safe, additive, zero data loss.
2. **Backend Domain & Controller (`Workstreams B & E`):**
   - `CancelPatientPackageAction` (`DB::transaction` + `lockForUpdate()`, requires non-empty `reason`, `ACTIVE` -> `CANCELLED`, preserves all payments/invoices/ledger, logs `billing.patient_package.cancelled`).
   - `VoidPatientPackageAction` (`DB::transaction` + `lockForUpdate()`, requires non-empty `reason`, `ACTIVE`/`COMPLETED` -> `VOIDED`, blocks future payments/usage, preserves all historical payments/invoices without issuing fake refunds, logs `billing.patient_package.voided`).
   - Update `RecordPackagePaymentAction`, `PatientFinancialSummaryService`, `PatientPackageController`, `PatientProfileService`, `AuditTrailController`, and `routes/web.php`.
3. **Frontend (`Workstreams A, B, C, D`):**
   - Enhance `PatientPackageTab.tsx` with `More Actions` (`Cancel Membership`, `Void Membership`, `Membership History`), financial-consequence confirmation modal requiring reason, and full lifecycle badges (`ACTIVE`, `COMPLETED`, `CANCELLED`, `VOIDED`, `EXPIRED`) + auditable history timeline.
   - Redesign `AppointmentQuickView.tsx` into a crisp enterprise Desktop slide-over drawer + Mobile-native bottom sheet with Primary / Secondary / Destructive action hierarchy and preserved `Billing & Payments` tab + tests.
   - Refine `ClinicCalendar.tsx`, `AppointmentEvent.tsx`, `Calendar.tsx`, and `clinic-calendar.css` to eliminate forced mobile horizontal panning (`~44px` compact axis gutter, responsive percentage cascading overlap up to high concurrency + Cluster Inspector sheet when needed + FAB bottom clearance + desktop polish).
4. **Showcase Cleanup & Documentation:** Verify & clean up the 33 `[GCAL-SHOWCASE]` rows before finalizing, run all PHPUnit, Vitest, `tsc`, `vite build`, and multi-viewport Playwright checks, and write docs `02`–`08`.
