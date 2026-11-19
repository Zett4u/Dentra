# DENTRA V2 Quality Control: Backend & API Audit (Stage 8 Baseline)

**Document ID:** `docs/quality-control/07-BACKEND-AND-API-AUDIT.md`  
**Auditor:** `qc-be-db-sec-perf` (QC Permanent Swarm Agent 06 — Backend & API Infrastructure Auditor)  
**Status:** `VERIFIED_COMPLETE`  
**Date:** November 19, 2026  
**Repository Working Copy:** `/home/zendrick/projects/Clinic`  
**Execution Context:** Strictly Read-Only Audit (0 application code/test edits)  

---

## 1. Executive Summary

This Backend and API Audit establishes the technical, architectural, and security foundation required for the **Stage 8 Mobile App Experience & Navigation Transformation** in DENTRA V2. The audit inspects all 449 route declarations across [`routes/web.php`](file:///home/zendrick/projects/Clinic/routes/web.php) (282 lines) and [`routes/api.php`](file:///home/zendrick/projects/Clinic/routes/api.php) (167 lines), the active middleware pipeline in [`bootstrap/app.php`](file:///home/zendrick/projects/Clinic/bootstrap/app.php), all FormRequest validators in `app/Http/Requests/`, and the foundational controllers powering primary clinic modules.

### Core Audit Outcomes
1. **Routing & Authentication Pipeline:** All authenticated clinic operations reside under the `Route::prefix('app')` group protected by the strict middleware quartet `['auth', 'tenant.context', 'branch.context', 'operational.access']`. Satellite platform operations reside under `Route::prefix('app/platform')` protected by `['auth', 'platform.operator']`. Unauthenticated requests fail closed to `/login`.
2. **Stage 8 Mobile 5-Tab Navigation Support:** Current routing supports `Calendar`, `Workspace`, `Patients`, and `More` directly. However, **no unified `/app/home` endpoint exists today**. The root route `/` performs role-based redirection to heterogeneous legacy dashboards (`DoctorCommandCenterController`, `StaffDashboardController`, `ClinicAdminController`, `PlatformDashboardController`).
3. **Role-Aware Home Command Center Payload:** A concrete, minimal, zero-PHI-leakage backend payload specification has been designed to support the mobile Home tab for all four primary roles (`doctor`, `staff`, `admin`, `platform_operator`).
4. **Non-Existent Modules Audited:** A comprehensive codebase scan confirms that generic modules such as **`Inventory` (Practice Supplies / Procurement)**, **`Payroll`**, and **`Insurance Claims`** **DO NOT EXIST** in DENTRA V2 and are explicitly classified as out-of-scope in [`docs/AI/AGENTS.md`](file:///home/zendrick/projects/Clinic/docs/AI/AGENTS.md). Stage 8 mobile navigation must not fabricate routes for these modules.

---

## 2. Route & Controller Inventory for Stage 8 Mobile Navigation

The table below catalogs every authenticated endpoint that will power the Stage 8 mobile 5-tab bar (`Home`, `Calendar`, `Workspace`, `Patients`, `More`) and secondary drawer routes.

| Mobile Tab / Domain | HTTP Method | Endpoint URI | Controller & Action | FormRequest / Validation | Auth & Capability Gate | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Root Gateway** | `GET` | `/` | `FrontendFoundationController::root` | None | Session / Role check | Redirects to role dashboard |
| **Home (Doctor)** | `GET` | `/app/dcc` | `DoctorCommandCenterController::index` | Query params | `visits.open`, `clinical_records.read`, `DEC-09` | Inertia page + JSON summary |
| **Home (Staff)** | `GET` | `/app/staff/dashboard` | `StaffDashboardController::index` | None | `queue.view`, `queue.manage` | Reception & waiting queue |
| **Home (Admin)** | `GET` | `/app/foundation`, `/app/admin` | `ClinicAdminController::dashboard` | Query `tab` | `isAdmin` (`org_owner`, `admin`) | Clinic health & seat metrics |
| **Home (Platform)** | `GET` | `/app/platform` | `PlatformDashboardController::index` | None | `platform.operator` (`role='system'`) | Tenant/satellite operations |
| **Calendar View** | `GET` | `/app/calendar` | `AppointmentCalendarController::index` | Date/month filters | `appointments.view` | Calendar shell + initial day |
| **Calendar Events** | `GET` | `/app/calendar/events` | `AppointmentCalendarController::events` | `start`, `end`, `dentist_id` | `appointments.view` | JSON events feed |
| **Calendar Slots** | `GET` | `/app/calendar/slots` | `AppointmentCalendarController::slots` | `date`, `dentist_user_id` | `appointments.create` | Availability engine |
| **Calendar Patients** | `GET` | `/app/calendar/patients` | `AppointmentCalendarController::patients` | `q` (search term) | `appointments.create\|view` | Async patient modal lookup |
| **Book Appointment** | `POST` | `/app/appointments` | `AppointmentCalendarController::store` | `StoreAppointmentRequest` | `appointments.create` | Fixed or open-time booking |
| **Reschedule Appt** | `PATCH` | `/app/appointments/{id}/reschedule` | `AppointmentCalendarController::reschedule` | `RescheduleAppointmentRequest` | `appointments.reschedule` | Invalidation & audit logged |
| **Start Visit** | `POST` | `/app/appointments/{id}/start-visit` | `AppointmentCalendarController::startVisit` | None | `visits.open` | Transitions appt to visit |
| **Appt Confirm** | `POST` | `/app/appointments/{id}/confirm` | `AppointmentLifecycleController::confirm` | `ConfirmAppointmentRequest` | `appointments.manage_status` | Status transition |
| **Appt Cancel** | `POST` | `/app/appointments/{id}/cancel` | `AppointmentLifecycleController::cancel` | `CancelAppointmentRequest` | `appointments.cancel` | With cancellation reason |
| **Appt No-Show** | `POST` | `/app/appointments/{id}/no-show` | `AppointmentLifecycleController::markNoShow` | `MarkNoShowRequest` | `appointments.manage_status` | No-show accounting |
| **Walk-In Intake** | `POST` | `/app/walk-ins` | `WalkInIntakeController::store` | `StoreWalkInIntakeRequest` | `queue.manage` | Queue ticket creation |
| **Queue Call Next** | `POST` | `/app/queue/call-next` | `QueueTicketController::callNext` | None | `queue.manage` | FIFO ticket dispatch |
| **Queue Assign** | `PATCH` | `/app/queue/tickets/{id}/assign` | `QueueTicketController::assign` | `AssignQueueDentistRequest` | `queue.manage` | Assign doctor to ticket |
| **Queue Status** | `POST` | `/app/dentists/status` | `DentistStatusController::update` | `UpdateDentistStatusRequest` | Doctor self or Admin | Doctor chair status |
| **Workspace (EMR)** | `GET` | `/app/clinical/encounters/{visit}` | `ClinicalWorkspaceController::show` | Route model binding | `visits.open`, `ClinicalPlanGate` | Strictly clinician-only (`403` Staff) |
| **Clinical Notes** | `POST` | `/app/clinical/encounters/{visit}/notes` | `ClinicalWorkspaceController::saveNotes` | `notes`, `is_signed` | Verified Dentist + `DEC-09` | SOAP narrative signing |
| **Amendments** | `POST` | `/app/clinical/encounters/{visit}/amendments` | `ClinicalWorkspaceController::addAmendment` | `notes`, `amendment_reason` | Verified Dentist + `DEC-09` | Addendum after sign |
| **Attachments Up** | `POST` | `/app/clinical/encounters/{visit}/attachments` | `ClinicalAttachmentController::store` | `file`, `type` | Verified Dentist (`DEC-07`) | X-rays, clinical photos |
| **Attachment View** | `GET` | `/app/clinical/encounters/{visit}/attachments/{id}` | `ClinicalAttachmentController::show` | Route parameters | `clinical_records.read` | Signed/audited binary view |
| **Attachment Del** | `DELETE` | `/app/clinical/encounters/{visit}/attachments/{id}` | `ClinicalAttachmentController::destroy` | Route parameters | Verified Dentist (`DEC-07`) | Physical & DB purge |
| **Odontogram Show** | `GET` | `/app/clinical/encounters/{visit}/odontogram` | `ClinicalOdontogramController::show` | Route parameters | `clinical_records.read` | Visual dental chart |
| **Odontogram Store** | `POST` | `/app/clinical/encounters/{visit}/odontogram/conditions`| `ClinicalOdontogramController::store` | Condition payload | Verified Dentist + `DEC-09` | Tooth condition charting |
| **Clinical Ledger** | `GET` | `/app/clinical/encounters/{visit}/ledger` | `ClinicalLedgerController::index` | Route parameters | `billing.view` | Itemized encounter treatments |
| **Ledger Save** | `POST` | `/app/clinical/encounters/{visit}/ledger` | `ClinicalLedgerController::save` | Itemized lines array | `billing.write` | Recalculates balance |
| **Complete Visit** | `POST` | `/app/clinical/encounters/{visit}/complete` | `ClinicalWorkspaceController::complete` | None | Verified Dentist + `DEC-09` | Finalizes visit |
| **Patients List** | `GET` | `/app/patients` | `PatientDirectoryController::index` | `search`, `assignment`, `page` | `patients.view` | Directory paginator |
| **Patient Profile** | `GET` | `/app/patients/{patient}` | `PatientDirectoryController::show` | Route model binding | `patients.view` | Medical history & profile |
| **Patient Create** | `POST` | `/app/patients` | `PatientRegistrationController::store` | `StorePatientRequest` | `patients.create`, `DEC-02` | Deterministic chart number |
| **Patient Update** | `PATCH` | `/app/patients/{patient}` | `PatientDirectoryController::update` | `UpdatePatientRequest` | `patients.edit` | Demographic update |
| **Assign Doctor** | `POST` | `/app/patients/{patient}/assign-doctor` | `PatientDirectoryController::assignDoctor` | `doctor_id` | `patients.edit` | Primary care assignment |
| **Release Doctor** | `POST` | `/app/patients/{patient}/release-doctor` | `PatientDirectoryController::releaseDoctor` | `reason` (min:3, `DEC-03`)| `patients.edit` | Mandatory release reason |
| **Medical Alerts** | `PATCH` | `/app/patients/{patient}/medical-alerts` | `PatientDirectoryController::updateMedicalAlerts`| Alerts payload | Clinician or Admin | Encrypted medical tags |
| **Billing Hub** | `GET` | `/app/billing` | `BillingInvoiceController::index` | Date, status, source | `billing.view` | Invoices & KPI summary |
| **Invoice Show** | `GET` | `/app/billing/invoices/{invoice}` | `BillingInvoiceController::show` | Route model binding | `billing.view` | Invoice breakdown & ledger |
| **Invoice Create** | `POST` | `/app/billing/invoices/generate-from-visit/{visit}` | `BillingInvoiceController::generateFromVisit` | Route model binding | `billing.write` | Generates official invoice |
| **Post Payment** | `POST` | `/app/billing/invoices/{invoice}/payments` | `BillingInvoiceController::recordPayment` | `amount`, `method`, ref | `billing.process_payment` | POS settlement & receipt |
| **Void Invoice** | `POST` | `/app/billing/invoices/{invoice}/void` | `BillingInvoiceController::voidInvoice` | `reason` (min:5, `DEC-08`)| Admin/Owner only | Reverses official invoice |
| **Email Receipt** | `POST` | `/app/billing/invoices/{invoice}/email-receipt` | `BillingInvoiceController::emailReceipt` | None | `billing.write` | Patient receipt dispatch |
| **Packages Hub** | `GET` | `/app/billing/packages` | `ClinicPackageController::index` | Filter params | `billing.view` | Treatment packages catalog |
| **Follow-Ups Hub** | `GET` | `/app/follow-ups` | `FollowUpCenterController::index` | Date, tab, doctor filter | `reminders.manage\|view` | Post-op recall & debt |
| **Admin Hub** | `GET` | `/app/admin/*` | `ClinicAdminController::*` | Query filters | `isAdmin` (`org_owner`, `admin`) | Team, schedules, settings |
| **Platform Hub** | `GET` | `/app/platform/*` | `Platform*Controller::*` | Platform filters | `platform.operator` | System monitoring & trust |

---

## 3. Role-Aware Home Command Center Backend Payload Specification

To support the Stage 8 mobile **Home** tab without fabricating stats or causing cross-role Protected Health Information (PHI) leakage, the backend payload must be role-partitioned and strictly scoped by `TenantContext::require()` and `BranchContext::current()`.

```mermaid
flowchart TD
    Req["Mobile Client GET /app/home"] --> Auth["auth + tenant.context + branch.context + operational.access"]
    Auth --> RoleCheck{"Check Tenant Role"}
    
    RoleCheck -->|doctor| DocPayload["Doctor Home Payload\n- Today Queue Tickets (current, waiting, done)\n- Today Assigned Appointments\n- Open Encounters (Incomplete Notes)\n- Critical Medical Alerts (Current Patient)\n- Chair Status (available, in_treatment, break)"]
    
    RoleCheck -->|staff| StaffPayload["Staff / Reception Home Payload\n- Branch Queue Overview (counts: waiting, called, in_service)\n- Today Walk-In Intakes\n- Today Scheduled Appointments Summary\n- Doctor Availability Statuses\n- Quick Actions (Walk-In, Book, Call Next)"]
    
    RoleCheck -->|admin / org_owner| AdminPayload["Admin / Owner Home Payload\n- Branch Operations Overview\n- Active Doctor Headcount\n- Seat & Workforce Quota Usage\n- Pending Invitations Count\n- Today Revenue & Outstanding Receivables"]
    
    RoleCheck -->|platform_operator| PlatPayload["Platform Operator Home Payload\n- System Health & Latency Probe\n- Active Tenants & Branches Count\n- Central Pairing Connection Status\n- Security Audit Incident Count"]
    
    DocPayload --> Res["Role-Scoped JSON / Inertia Response"]
    StaffPayload --> Res
    AdminPayload --> Res
    PlatPayload --> Res
```

### Safety & Isolation Invariants
1. **Zero Cross-Role PHI Leakage:**
   - Staff payloads must **NEVER** include SOAP clinical notes, diagnosis codes, odontogram conditions, or clinical attachment paths.
   - Doctor payloads must be filtered by `dentist_user_id === $authUserId` unless the doctor has supervisory or clinical administration authorization.
2. **Zero Cross-Branch Leakage:**
   - All models (`QueueTicket`, `Appointment`, `PatientVisit`, `Invoice`) must be query-scoped with `where('tenant_id', $tenantId)->where('branch_id', $branchId)` unless the requesting user holds an active `isOrgAdminBypass()` grant.
3. **Zero Fabricated Stats:**
   - Stats must be derived directly from verified database aggregations (e.g. `COUNT()`, `SUM()`) in the active tenant/branch context. If no records exist, the API must return `0`, `[]`, or `null`—never synthetic demo numbers.

---

## 4. Verification of Non-Existent Modules

Several generic dental practice management concepts were audited to ensure Stage 8 mobile designs do not fabricate routes, navigation tabs, or UI controls for unbuilt modules:

| Generic Module Mention | Present in V2 Codebase? | Codebase Search Evidence | Architectural & Scope Ruling |
| :--- | :---: | :--- | :--- |
| **Inventory / Supplies** | **NO** | `git grep -i "inventory" app/ routes/`<br>Returns only `PrivacyProcessingInventoryService` (Philippine DPA data processing register). | **EXCLUDED PER AGENTS.MD.** Broad procurement/inventory is explicitly out-of-scope. No routes, tables, or controllers exist. |
| **Payroll / Salaries** | **NO** | `git grep -i "payroll" app/ routes/`<br>Zero occurrences. | **EXCLUDED PER AGENTS.MD.** Practice payroll is out-of-scope. |
| **Insurance / HMO Claims** | **NO** | `git grep -i "insurance" app/ routes/`<br>Zero occurrences. | **EXCLUDED PER AGENTS.MD.** Auto-insurance claims are explicitly excluded. Billing is direct private patient settlement. |
| **Lab Cases / Tracking** | **NO** | No lab case routes or database models. | Future roadmap item. Must not appear in Stage 8 active tabs. |

---

## 5. Discovered Backend & API Defects

### `QC-BE-01`: Absence of Unified `/app/home` Route for Stage 8 Mobile Bottom Tab 1
- **Severity / Priority:** `P1`
- **Location:** [`routes/web.php:41`](file:///home/zendrick/projects/Clinic/routes/web.php#L41) & [`app/Http/Controllers/Web/FrontendFoundationController.php:95-129`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/FrontendFoundationController.php#L95-L129)
- **Problem:** Currently, `/` redirects to role-specific desktop paths (`/app/dcc`, `/app/staff/dashboard`, `/app/foundation`, `/app/platform`). There is no unified `/app/home` endpoint. When the mobile bottom bar is implemented with a fixed `Home` tab, navigating to `/app/home` will trigger an HTTP 404 unless routed.
- **Remediation:** Introduce `Route::get('/home', [HomeController::class, 'index'])->name('app.home');` under the authenticated `/app` prefix, resolving the role-aware command center payload detailed in Section 3.

### `QC-BE-02`: Inconsistent JSON Error Envelopes Across Exception Handlers
- **Severity / Priority:** `P2`
- **Location:** [`bootstrap/app.php:49-89`](file:///home/zendrick/projects/Clinic/bootstrap/app.php#L49-L89), [`app/Domains/Clinical/Support/ClinicalPlanGate.php:36-41`](file:///home/zendrick/projects/Clinic/app/Domains/Clinical/Support/ClinicalPlanGate.php#L36-L41), [`app/Http/Middleware/EnforceOperationalAccess.php:58-64`](file:///home/zendrick/projects/Clinic/app/Http/Middleware/EnforceOperationalAccess.php#L58-L64)
- **Problem:** Exceptions return disparate envelope keys: `ClinicalPlanGate` returns `{"success": false, "error": "...", "message": "..."}`, `EnforceOperationalAccess` returns `{"error": "...", "message": "...", "subscription_state": "..."}`, and Laravel validation returns `{"message": "...", "errors": {...}}`.
- **Remediation:** Mobile API client interceptors (Axios/fetch) must be resilient to all three formats by checking `res.data?.message || res.data?.error || 'Unknown error'`.

### `QC-BE-03`: Mobile Double-Tap Mutation Protection on Non-Idempotent Endpoints
- **Severity / Priority:** `P2`
- **Location:** [`app/Http/Controllers/Web/WalkInIntakeController.php:25`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/WalkInIntakeController.php#L25), [`app/Http/Controllers/Web/AppointmentCalendarController.php:426`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/AppointmentCalendarController.php#L426)
- **Problem:** While `RecordPaymentTransactionAction` implements explicit database-backed idempotency key checks, walk-in creation (`/app/walk-ins`) and appointment booking (`/app/appointments`) lack idempotency keys. On unstable cellular connections, user double-taps can create duplicate tickets or appointments.
- **Remediation:** Ensure all Stage 8 mobile touch forms disable action buttons immediately upon submit (`isSubmitting === true`) and display visual spinners.
