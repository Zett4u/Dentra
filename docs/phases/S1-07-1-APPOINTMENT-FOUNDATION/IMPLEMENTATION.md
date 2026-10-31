# S1-07.1 Appointment Foundation — Technical Implementation

## 1. Implemented Components

### 1.1 Database Migrations
- `database/migrations/2026_01_01_000035_create_dentist_schedules_table.php`:
  Stores weekly working hours (`mon_working` through `sun_working`), daily start/end times (default 09:00:00 - 17:00:00), lunch break (`lunch_start` default 12:00:00, `lunch_end` default 13:00:00), slot duration (60m), and branch scoping.
- `database/migrations/2026_01_01_000036_create_appointments_table.php`:
  Stores appointment records with `tenant_id`, `branch_id`, `patient_id`, `dentist_user_id`, `scheduling_type`, `appointment_day`, `scheduled_start_at`, `scheduled_end_at`, `status`, `notes`, `booked_by_user_id`, and soft delete support.
  Composite indexes:
  - `idx_appt_tenant_branch_day` (`tenant_id`, `branch_id`, `appointment_day`)
  - `idx_appt_dentist_range` (`tenant_id`, `dentist_user_id`, `scheduled_start_at`, `scheduled_end_at`, `status`)
  - `idx_appt_patient_day` (`tenant_id`, `patient_id`, `appointment_day`)

### 1.2 Eloquent Models
- `app/Models/DentistSchedule.php`: Includes `BelongsToTenant`, working day checks (`isWorkingDay`), and day time resolution (`getDayStart`, `getDayEnd`).
- `app/Models/Appointment.php`: Includes `BelongsToTenant`, `SoftDeletes`, relationships to `Patient`, `Branch`, `User` (dentist, bookedBy, cancelledBy), and scopes `scopeActive`, `scopeForDentist`, `scopeForBranch`, and `scopeForDay`.
- `app/Models/Branch.php`: Added `getTimezone(): string` defaulting to `'Asia/Manila'`.

### 1.3 Domain Logic (`app/Domains/Appointment/`)
- `DentistAvailabilityService.php`:
  Computes available 1-hour slots for a dentist at a branch on a given date.
  - Verifies dentist credentialing (`isVerified()`) and branch membership.
  - Normalizes timezone to branch timezone (`Asia/Manila`).
  - Identifies off-duty days (e.g. Sunday) and past dates.
  - Generates slots while excluding the lunch break window [12:00:00, 13:00:00).
  - Uses strictly monotonic ISO string comparison (`$startAtStr < $exEndStr && $endAtStr > $exStartStr`) to detect existing active appointment conflicts.
- `CreateAppointmentAction.php`:
  Atomically creates an appointment inside a database transaction:
  - Re-verifies tenant subscription state (fails with 403 `SUBSCRIPTION_EXPIRED_READ_ONLY` if read-only).
  - Re-verifies actor capability `appointments.create` in tenant and branch context.
  - Validates patient existence and branch assignment.
  - Validates dentist verification status and active branch membership.
  - Acquires transactional row lock on `DentistProfile`:
    `DentistProfile::where('tenant_id', $tenantId)->where('user_id', $dentistUserId)->lockForUpdate()->first();`
  - Revalidates duplicate patient-day constraint:
    `Appointment::where('tenant_id', $tenantId)->where('patient_id', $patientId)->where('appointment_day', $appointmentDay)->active()->lockForUpdate()->first();` (returns 409 `duplicate_appointment`).
  - Revalidates half-open interval overlap constraint:
    `scheduled_start_at < $scheduledEndAt AND scheduled_end_at > $scheduledStartAt` (returns 409 `overlapping_appointment`).
  - Emits scrubbed security audit event via `SecurityAuditService::logSecurityEvent(...)`.

### 1.4 Web Controllers & Requests
- `app/Http/Requests/StoreAppointmentRequest.php`: Validates inputs and enforces capability authorization.
- `app/Http/Controllers/Web/AppointmentCalendarController.php`:
  - `index`: Loads verified branch dentists, synthetic patients, and monthly appointments for the Inertia calendar view.
  - `slots`: Returns computed available slots as JSON.
  - `store`: Dispatches `CreateAppointmentAction` and handles JSON / Inertia redirects.

### 1.5 Frontend Components
- `resources/js/Pages/Appointments/CreateAppointmentModal.tsx`: Exact visual mirror of Legacy V1 `create_appointment_modal.php` with patient selection, dentist selection, scheduling type radios, date input, dynamic slot dropdown, and conflict alert banner.
- `resources/js/Pages/Appointments/Calendar.tsx`: Legacy V1 calendar view with monthly 7-column grid, month navigation, branch indicators, dentist filters, and appointment cards with status pills.
- `resources/js/Components/ui/AppShellLayout.tsx`: Activated sidebar link for `Calendar` pointing to `/app/calendar`.
