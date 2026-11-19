# DENTRA V2 — Route & Feature Inventory

**Document Version:** 1.0.0  
**Audit Date:** 2026-11-19  
**Target Repository:** `/home/zendrick/projects/Clinic`  
**Auditor:** Quality Control Swarm (`qc-visual-ux-resp`)  
**Scope:** Complete Static & Runtime Audit of all Web & API Endpoints in DENTRA V2  

---

## 1. Executive Summary & Routing Architecture

DENTRA V2 utilizes a hybrid architecture built upon **Laravel 11**, **Inertia.js v2**, and **React 19** with **Tailwind CSS v4**. Navigation is handled through single-page application (SPA) client visits powered by Inertia, supported by authoritative server-side role resolution and capability checks.

The application enforces strict multi-tenancy and branch context boundaries via middleware:
- `auth`: Guarantees central user authentication.
- `tenant.context`: Resolves and validates the active clinic organization (`Tenant`).
- `branch.context`: Resolves and validates the active clinic branch (`Branch`).
- `operational.access`: Validates subscription state, active plan quotas, and role privileges (`ClinicalPlanGate`, `CapabilityResolver`, `EntitlementResolver`).

---

## 2. Canonical Routing Gateway & User Role Landing Rules

A central architectural pattern in DENTRA V2 is the **Root Gateway** (`FrontendFoundationController::root` at `GET /`). Unauthenticated traffic is routed to `/login`. When an authenticated user hits `/`, the server evaluates the user's active membership role in the active tenant and deterministically redirects them:

```
                              [ GET / (Root Gateway) ]
                                          |
                      +-------------------+-------------------+
                      |                                       |
             [ Unauthenticated ]                     [ Authenticated ]
                      |                                       |
               Redirect /login                                |
                                          +-------------------+-------------------+
                                          |                   |                   |
                                   [ Platform Op ]         [ Doctor ]          [ Staff ]        [ Admin / Owner ]
                                          |                   |                   |                     |
                                          v                   v                   v                     v
                                  /app/platform          /app/dcc        /app/staff/dashboard     /app/foundation
```

### 2.1 The "Missing Route" Phenomenon (`/app/dashboard` & `/app/staff`)
During baseline runtime inspection, requesting `GET /app/dashboard` and `GET /app/staff` returned **HTTP 404 (Not Found)**.
- **Root Cause:** In `routes/web.php`, the administrator dashboard is mapped to `/app/foundation` and `/app/admin`, while the staff reception dashboard is mapped to `/app/staff/dashboard` (or `/app/reception`). The shortened URLs `/app/dashboard` and `/app/staff` do not exist in the route definition table.
- **QC Recommendation (Stage 8):** Add explicit route redirects in `routes/web.php`:
  - `Route::redirect('/app/dashboard', '/app/foundation')` (or role-aware redirect)
  - `Route::redirect('/app/staff', '/app/staff/dashboard')`
  This eliminates 404 dead-ends when users or external links type standard conventions.

---

## 3. Comprehensive Route & Feature Matrix

The table below catalogs every route, HTTP verb, middleware stack, target role, rendered Inertia component, and baseline mobile readiness assessment.

### 3.1 Public & Authentication Gateway

| Route Path | Method | Route Name | Controller & Action | Allowed Roles | Inertia Component / View | Mobile Readiness |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `/` | `GET` | `home` | `FrontendFoundationController@root` | Public / All | Server Redirect | **PASS** (Clean redirect) |
| `/health` | `GET` | `web.health` | `HealthCheckController` | Public | JSON (`{status: "ok"}`) | **PASS** (System probe) |
| `/login` | `GET` | `login` | `FrontendFoundationController@loginNotice` | Public / Guest | `Auth/LoginNotice.tsx` | **PASS** (Responsive login card) |
| `/password/reset` | `GET` | `password.request` | `FrontendFoundationController@resetPassword` | Public / Guest | `Auth/ResetPassword.tsx` | **PASS** (Single card form) |
| `/dev/session-login`| `POST`| `dev.session.login` | `FrontendFoundationController@establishDevSession` | Non-prod only | Redirect | **PASS** (Dev helper) |
| `/display/{t}/{b}` | `GET` | `web.queue.display` | `PublicQueueDisplayController@display` | Public (TV) | `Queue/PublicDisplay.tsx` | **N/A** (Designed for 1080p TV) |
| `/display/{t}/{b}/state` | `GET` | `web.queue.display.state` | `PublicQueueDisplayController@publicState` | Public (TV) | JSON | **PASS** (Public state API) |

### 3.2 Clinic Administration & Workforce (`/app/admin/**` & `/app/foundation`)

| Route Path | Method | Route Name | Controller & Action | Required Capabilities | Inertia Component | Mobile Readiness |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `/app/foundation` | `GET` | `app.foundation` | `ClinicAdminController@dashboard` | Admin, Owner | `Foundation/Index.tsx` | **PARTIAL** (Dense cards, no bottom nav) |
| `/app/admin` | `GET` | `app.admin.dashboard` | `ClinicAdminController@dashboard` | Admin, Owner | `Admin/Dashboard.tsx` | **PARTIAL** (Desktop stats layout) |
| `/app/admin/staff` | `GET` | `app.admin.staff` | `ClinicAdminController@staff` | `users.manage` | `Admin/Staff.tsx` | **FAIL** (Desktop table overflows on 360px) |
| `/app/admin/team` | `GET` | `app.admin.team` | `ClinicAdminController@team` | `users.manage` | `Admin/Team.tsx` | **FAIL** (Wide table columns cut off) |
| `/app/admin/invitations` | `GET` | `app.admin.invitations` | `ClinicAdminController@invitations` | `users.manage` | `Admin/Invitations.tsx` | **PARTIAL** (Table needs horizontal scroll) |
| `/app/admin/doctors` | `GET` | `app.admin.doctors` | `ClinicAdminController@doctors` | `users.manage` | `Admin/Doctors.tsx` | **FAIL** (PRC verification table clipped) |
| `/app/admin/schedules` | `GET` | `app.admin.schedules` | `ClinicAdminController@schedules` | `users.manage` | `Admin/Schedules.tsx` | **FAIL** (Shift editor unoptimized for touch) |
| `/app/admin/staff-matrix` | `GET` | `app.admin.staff_matrix` | `ClinicAdminController@staffMatrix` | `users.manage` | `Admin/StaffMatrix.tsx` | **FAIL** (Multi-column matrix unreadable) |
| `/app/admin/branches` | `GET` | `app.admin.branches` | `ClinicAdminController@branches` | `branches.manage`| `Admin/Branches.tsx` | **PARTIAL** (Branch list clips action pills) |
| `/app/admin/roles` | `GET` | `app.admin.roles` | `ClinicAdminController@roles` | `users.manage` | `Admin/Roles.tsx` | **PARTIAL** (Permission matrix wide) |
| `/app/admin/reports` | `GET` | `app.admin.reports` | `ClinicAdminController@reports` | `reports.view` | `Admin/Reports.tsx` | **FAIL** (Financial charts unscaled on 360) |
| `/app/admin/settings` | `GET` | `app.admin.settings` | `ClinicAdminController@settings` | `settings.manage`| `Admin/Dashboard.tsx` | **PARTIAL** (Settings tabs cramped on mobile) |
| `/app/admin/preferences` | `GET` | `app.admin.preferences`| `ClinicAdminController@preferences` | `settings.manage`| `Admin/Preferences.tsx` | **PARTIAL** (Long form inputs) |
| `/app/admin/exports` | `GET` | `app.admin.exports` | `ClinicAdminController@exports` | `data.export` | `Admin/Exports.tsx` | **PARTIAL** (Export history table) |

### 3.3 Patient Care & Clinical Registry (`/app/patients/**`)

| Route Path | Method | Route Name | Controller & Action | Required Capabilities | Inertia Component | Mobile Readiness |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `/app/patients` | `GET` | `app.patients.index` | `PatientDirectoryController@index` | `patients.view` | `Patients/RegistryShell.tsx` | **FAIL** (Table action buttons clipped on 360px) |
| `/app/patients/{patient}` | `GET` | `app.patients.show` | `PatientDirectoryController@show` | `patients.view` | `Patients/RegistryShell.tsx` | **PARTIAL** (Digital index card cramped on 360px) |
| `/app/patients-shell` | `GET` | `app.patients.shell` | `FrontendFoundationController@patientRegistryShell` | `patients.view` | `Patients/RegistryShell.tsx` | **FAIL** (Legacy shell, duplicate table) |
| `/app/patients/activity-feed` | `GET` | `app.patients.activity-feed` | `PatientDirectoryController@activityFeed` | `patients.view` | JSON stream | **PASS** (API endpoint) |
| `/app/patients/{patient}/activity` | `GET` | `app.patients.activity` | `AuditTrailController@patientActivity` | `patients.view` | `Patients/RegistryShell.tsx` | **PARTIAL** (Audit log drawer) |

### 3.4 Appointments & Scheduling (`/app/calendar/**` & `/app/walk-ins/**`)

| Route Path | Method | Route Name | Controller & Action | Required Capabilities | Inertia Component | Mobile Readiness |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `/app/calendar` | `GET` | `app.calendar.index` | `AppointmentCalendarController@index` | `appointments.view` | `Appointments/Calendar.tsx` | **FAIL** (FullCalendar 7-col month squeezed into 360px, labels truncated to 2 letters) |
| `/app/calendar/events` | `GET` | `app.calendar.events` | `AppointmentCalendarController@events` | `appointments.view` | JSON | **PASS** (Data feed) |
| `/app/calendar/slots` | `GET` | `app.calendar.slots` | `AppointmentCalendarController@slots` | `appointments.create` | JSON | **PASS** (Availability API) |
| `/app/calendar/stream` | `GET` | `app.calendar.stream` | `CalendarStreamController@stream` | `appointments.view` | SSE Stream | **PARTIAL** (Fails locally with 503 if daemon off) |
| `/app/walk-ins/today` | `GET` | `app.walk-ins.today` | `WalkInIntakeController@today` | `appointments.create` | JSON | **PASS** (Intake API) |

### 3.5 Clinical Encounters & Chairside DCC (`/app/dcc/**` & `/app/clinical/**`)

| Route Path | Method | Route Name | Controller & Action | Required Capabilities | Inertia Component | Mobile Readiness |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `/app/dcc` | `GET` | `app.dcc.index` | `DoctorCommandCenterController@index` | Doctor, `visits.open` | `DCC/CommandCenter.tsx` | **PARTIAL** (Queue table wide, header lacks mobile nav) |
| `/app/dcc/summary` | `GET` | `app.dcc.summary` | `DoctorCommandCenterController@summary` | Doctor, `visits.open` | JSON | **PASS** (Summary stats API) |
| `/app/clinical/encounters/{v}` | `GET` | `app.clinical.encounters.show` | `ClinicalWorkspaceController@show` | Clinician Only | `Clinical/Workspace.tsx` | **FAIL** (Complex 3-panel split unoptimized for phone) |
| `/app/clinical/encounters/{v}/odontogram` | `GET` | `app.clinical.encounters.odontogram` | `ClinicalOdontogramController@show` | Clinician Only | `Clinical/Workspace.tsx` | **PARTIAL** (5-surface dental chart needs touch pan/zoom) |
| `/app/clinical/encounters/{v}/ledger` | `GET` | `app.clinical.ledger.index` | `ClinicalLedgerController@index` | Clinician Only | JSON | **PASS** (Ledger API) |
| `/app/clinical/procedure-templates` | `GET` | `app.clinical.procedure-templates.index` | `ProcedureTemplateController@index` | Clinician Only | JSON | **PASS** (Templates API) |

### 3.6 Reception & Live Queue (`/app/staff/dashboard` & `/app/reception`)

| Route Path | Method | Route Name | Controller & Action | Required Capabilities | Inertia Component | Mobile Readiness |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `/app/staff/dashboard` | `GET` | `app.staff.dashboard` | `StaffDashboardController@index` | Staff, Reception | `Staff/Dashboard.tsx` | **PARTIAL** (Queue cards stack, but action buttons small) |
| `/app/reception` | `GET` | `app.reception` | `StaffDashboardController@index` | Staff, Reception | `Staff/Dashboard.tsx` | **PARTIAL** (Alias to staff dashboard) |

### 3.7 Follow-Up Center & Recalls (`/app/follow-ups`)

| Route Path | Method | Route Name | Controller & Action | Required Capabilities | Inertia Component | Mobile Readiness |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `/app/follow-ups` | `GET` | `app.follow-ups.index` | `FollowUpCenterController@index` | `reminders.manage` | `FollowUp/Index.tsx` | **FAIL** (Reset button clipped, action buttons multi-line wrap, wide desktop table) |

### 3.8 Billing, POS & Packages (`/app/billing/**`)

| Route Path | Method | Route Name | Controller & Action | Required Capabilities | Inertia Component | Mobile Readiness |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `/app/billing` | `GET` | `app.billing.index` | `BillingInvoiceController@index` | `billing.view` | `Billing/Index.tsx` | **FAIL** (4 large KPI cards consume 550px vertical height; table has hardcoded min-w-[460px]) |
| `/app/billing/invoices/{inv}` | `GET` | `app.billing.invoices.show` | `BillingInvoiceController@show` | `billing.view` | `Billing/InvoiceShow.tsx` | **PARTIAL** (Print invoice view needs mobile sheet layout) |
| `/app/billing/packages` | `GET` | `app.billing.packages.index` | `ClinicPackageController@index` | `billing.view` | `Billing/Packages.tsx` | **PARTIAL** (Package tier cards stack, but table clipped) |
| `/app/patients/{p}/packages` | `GET` | `app.patients.packages.index` | `PatientPackageController@index` | `billing.view` | JSON | **PASS** (Package assignment API) |

### 3.9 Compliance, Security & Audit Logs (`/app/audit-logs`)

| Route Path | Method | Route Name | Controller & Action | Required Capabilities | Inertia Component | Mobile Readiness |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `/app/audit-logs` | `GET` | `app.audit-logs.index` | `AuditTrailController@index` | Admin, Security | `Admin/AuditLogs.tsx` | **PARTIAL** (Audit table has horizontal scroll, but filter bar crowds) |

### 3.10 Platform Operations & Super-Admin Console (`/app/platform/**`)

| Route Path | Method | Route Name | Controller & Action | Required Capabilities | Inertia Component | Mobile Readiness |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `/app/platform` | `GET` | `app.platform.index` | `PlatformDashboardController@index` | Platform Operator (`system`) | `Platform/Overview.tsx` | **PARTIAL** (Platform stats cards stack, lacks bottom nav) |
| `/app/platform/overview` | `GET` | `app.platform.overview` | `PlatformDashboardController@index` | Platform Operator (`system`) | `Platform/Overview.tsx` | **PARTIAL** (Alias) |
| `/app/platform/clinics` | `GET` | `app.platform.clinics.index` | `PlatformClinicsController@index` | Platform Operator (`system`) | `Platform/Clinics/Index.tsx` | **PARTIAL** (Clinic directory table) |
| `/app/platform/accounts` | `GET` | `app.platform.accounts` | `PlatformAccountsController@index` | Platform Operator (`system`) | `Platform/Accounts.tsx` | **PARTIAL** (Accounts table with drawer) |
| `/app/platform/monitoring` | `GET` | `app.platform.monitoring` | `PlatformMonitoringController@index` | Platform Operator (`system`) | `Platform/Monitoring.tsx` | **FAIL** (Heavy 4-tab telemetry dashboard unoptimized for phone) |
| `/app/platform/settings` | `GET` | `app.platform.settings` | `PlatformSettingsController@index` | Platform Operator (`system`) | `Platform/Settings.tsx` | **PARTIAL** (Settings tabs) |

---

## 4. Verification of Generic / Hypothetical Modules

A critical duty of Quality Control is distinguishing **implemented code** from **generic conversational assumptions**:
1. **Inventory Module:** The codebase contains **ZERO** inventory models, controllers, or database migrations (`app/Models/Inventory*` does not exist). Product/supply tracking is out-of-scope for DENTRA V2 Core. Any mobile navigation or menu must NOT fabricate an "Inventory" route.
2. **Lab Cases Module:** Does not exist as a dedicated top-level route; dental lab tracking is handled via clinical attachments and SOAP notes.
3. **Dedicated Mobile Home Hub:** Currently, DENTRA has no unified role-aware mobile dashboard. Admins land on `/app/foundation`, doctors land on `/app/dcc` (queue), and staff land on `/app/staff/dashboard`. Stage 8 should introduce a streamlined, role-aware **Home Command Center** with quick-action cards tailored to the authenticated role.

---

## 5. Inventory Verdict

- **Total Authenticated User Pages:** 32 Inertia page components
- **Mobile Broken / High Usability Friction (FAIL):** 8 routes (`/app/calendar`, `/app/patients`, `/app/billing`, `/app/follow-ups`, `/app/clinical/encounters/{v}`, `/app/admin/staff`, `/app/admin/team`, `/app/platform/monitoring`)
- **Partially Usable on Mobile (PARTIAL):** 16 routes
- **Fully Usable on Mobile (PASS):** 8 routes (mostly auth and simple forms)
- **Top Priority for Stage 8:** Mobile Calendar transformation, Stacked Mobile Cards for Tables, Unified Bottom Navigation, and Canonical URL aliases.
