# 01 — Current Admin Navigation Audit

## Scope
Evidence-based audit of the Clinic Admin sidebar, role capability resolution, package management, clinic settings, service/procedure fee catalog, doctor management, workforce schedules, and timezone lifecycle prior to changes.

## Audit Findings

| Area | Pre-Implementation State | Root Cause Identified |
| :--- | :--- | :--- |
| **Admin Overview** | Missing from desktop Clinic Admin sidebar. | `AppShellLayout.tsx` defined the `/app/admin` item inside `adminItems` with `mobileOnly: true` (`SidebarNav.tsx` applied `lg:hidden`). |
| **Package Management** | Shown in Reception and Doctor sidebars; `/app/billing/packages*` allowed any user with operational `billing.view` / `billing.write`. | `NavigationCapabilityModel.php` set `modules.packages => $canReadBilling` without separating patient-facing package info from administrative package/catalog management. `ClinicPackageController` checked only `billing.view` / `billing.write` without requiring Clinic Administrator standing. |
| **Service & Procedure Fee Catalog** | Embedded inside `Admin/Preferences.tsx` (`/app/admin/settings` / `/app/admin/preferences`) separately from Clinic Packages. | No unified administrative destination existed; `FrontendFoundationController::storeProcedureTemplate` also permitted `doctor` role writes. |
| **Default Clinical Chart View** | `Admin/Preferences.tsx` rendered a 3-option selector (`digital_index_card`, `odontogram`, `split`) and `Clinical/Workspace.tsx` rendered a 3-button view switcher. | `InitializeClinicalEncounterAction.php` read `tenants.default_clinical_chart` (defaulting to `'split'`). |
| **Doctors & Verification (`/app/admin/doctors`)** | Displayed `Leave / Appts` and `Verification Standing` columns, mounted `DentistScheduleModal` in-page (`Slot Duration (Minutes)`, `Buffer (Min)`, `Planned Leave / Unavailable Dates`), and included a leave-dates input inside `DentistCredentialsModal`. | Scheduling responsibilities overlapped between `/app/admin/doctors` and `/app/admin/schedules`. |
| **Timezone Discrepancy** | Walk-in and queue timestamps displayed 8 hours behind `Asia/Manila` (e.g., `12:50 PM` local displayed as `Arrived 04:50 AM`). | PHP (`config('app.timezone') = 'UTC'`) and MySQL (`@@session.time_zone = SYSTEM` = UTC) persist `queue_tickets.check_in_time`, `started_at`, `completed_time`, `patient_visits.started_at`, etc. in **UTC** (`now()`), but `StaffDashboardController`, `DoctorCommandCenterController`, `PublicQueueDisplayController`, `MobileHomeController`, `FollowUpCenterController`, and `LedgerEditLogPresenter` called `->format('h:i A')` directly on the UTC `Carbon` object without converting to the branch's IANA timezone. Additionally, `Branch::getTimezone()` fell back directly to `'Asia/Manila'` without reading the clinic's configured `tenants.timezone`. |
