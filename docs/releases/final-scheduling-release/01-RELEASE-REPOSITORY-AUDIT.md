# 01 — Release Repository & Git State Audit

**Audit Date:** 2026-12-04 (`+08:00`)  
**Repository:** `/home/zendrick/projects/Clinic`  
**Remote:** `origin` (`https://github.com/Zett4u/Dentra.git`)  
**Target Release Branch:** `staging`  
**Dokploy Application:** `dentra-staging` (`Zu2ZUWc4tpETFZ4x7NdBu`, compose path `/etc/dokploy/compose/dentra-staging-cr3whh`, `autoDeploy = true`, bound to branch `staging`)

---

## 1. Git Branch & Remote Discovery

- **Active branch:** `staging`
- **Previous remote `origin/staging` HEAD:** `6be2a03` (`fix(calendar): preserve selected activeDate when scheduling from mobile/desktop views`)
- **Feature branch:** `feat/branch-appointment-capacity` (also at `6be2a03`, already fast-forward aligned with `origin/staging`)
- **Current live Dokploy server commit (`/etc/dokploy/compose/dentra-staging-cr3whh/code`):** `6be2a03`

The newest appointment-capacity, multi-hour scheduling, concurrency, clinical UI/financial parity, mobile FAB clearance, and Sunday-schedule test fixes reside in the local working tree on top of `6be2a03` (held locally unpushed per prior user instruction until final release authorization).

---

## 2. Scoped Release Files vs. Preserved Unrelated Working-Tree Files

### Scoped Release Changes Included in Staging Commit

- **Backend Models, Actions, Services, Controllers, Form Requests:**
  - `app/Models/Appointment.php`
  - `app/Domains/Appointment/Actions/CreateAppointmentAction.php`
  - `app/Domains/Appointment/Actions/CreateOpenTimeAppointmentAction.php`
  - `app/Domains/Appointment/Actions/RescheduleAppointmentAction.php`
  - `app/Domains/Appointment/Services/BranchCapacityService.php`
  - `app/Domains/Appointment/Services/DentistAvailabilityService.php`
  - `app/Domains/Patient/Services/PatientProfileService.php`
  - `app/Http/Controllers/Web/AppointmentCalendarController.php`
  - `app/Http/Requests/StoreAppointmentRequest.php`
  - `app/Http/Requests/RescheduleAppointmentRequest.php`
- **Frontend Modules & UI Fixes:**
  - `resources/js/lib/appointmentDuration.ts`
  - `resources/js/Components/Clinical/OverviewFinancialSummaryCards.tsx`
  - `resources/js/Components/Clinical/ClinicalActionToolbar.tsx`
  - `resources/js/Components/Workforce/CredentialReviewCard.tsx`
  - `resources/js/Pages/Appointments/Calendar.tsx`
  - `resources/js/Pages/Appointments/CreateAppointmentModal.tsx`
  - `resources/js/Pages/Appointments/Components/AppointmentEvent.tsx`
  - `resources/js/Pages/Appointments/Components/AppointmentQuickView.tsx`
  - `resources/js/Pages/Appointments/Components/MobileAgendaView.tsx`
  - `resources/js/Pages/Appointments/Components/PatientAllAppointmentsView.tsx`
  - `resources/js/Pages/Clinical/Workspace.tsx`
  - `resources/js/Pages/DCC/CommandCenter.tsx`
  - `resources/js/Pages/Patients/Workspace.tsx`
  - `resources/js/Pages/Patients/Components/PersistentPatientHeader.tsx`
  - `resources/js/Pages/Patients/Components/Tabs/AppointmentsTab.tsx`
  - `resources/js/Pages/Patients/Components/Tabs/LedgerTab.tsx`
  - `resources/js/Pages/Patients/Components/Tabs/OverviewTab.tsx`
  - `resources/js/Pages/Staff/Dashboard.tsx`
  - `resources/js/types/inertia.ts`
- **Automated Tests & Release Documentation:**
  - `tests/Feature/Appointments/AppointmentCapacityAndDurationTest.php`
  - `tests/Feature/Appointment/AppointmentSchedulingTest.php`
  - `tests/Feature/Appointment/ConcurrentSchedulingSafetyTest.php`
  - `tests/Feature/Appointment/RealtimeCalendarTest.php`
  - `tests/Feature/Notification/BranchReplyToAndEmailWorkflowsTest.php`
  - `resources/js/__tests__/AppointmentCalendar.test.tsx`
  - `resources/js/__tests__/BranchCapacityAndBookingUi.test.tsx`
  - `resources/js/__tests__/AppointmentsTabUX.test.tsx`
  - `docs/appointment-capacity-engine/` & `docs/releases/final-scheduling-release/`

### Preserved Unrelated Working-Tree Files (Explicitly Left Untouched & Unstaged)

- `public/favicon*`, `public/icon-*.png`, `public/apple-touch-icon.png`, `public/manifest.json`, `public/images/screenshots/`, `resources/img/`
- `resources/views/app.blade.php`, `resources/views/welcome.blade.php`, `resources/js/Pages/Errors/RestrictedAccess.tsx`
- Unrelated docs & local e2e scripts (`docs/migrations/*`, `docs/acceptance/*`, `docs/design/*`, `docs/post_m1*`, `docs/ui-refinements/*`, `docs/ui-ux/*`, `docs/onboarding_and_acceptance/*`, `.agents/skills/*`, `AGENTS.md`, `scripts/*`, `tests/e2e/*`, `tests/Feature/Auth/Phase86OwnerAccountLinkingTest.php`).

---

## 3. Governance & Obsidian Constraints Verified

- Read `/mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB/START-HERE.md`, `04-Governance/Definition-of-Done.md`, and `01-WS1-DENTRA/Tasks/WS1-004-Appointments.md` (`01-WS1-DENTRA/Dashboard.md` is currently empty `0` bytes; will not invent dashboard claims).
- Strictly isolated to Clinic/WS1 repository; zero edits to WS2 notes or production resources.
