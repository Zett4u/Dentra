# 02 — Strict Branch Data Isolation

## Why Global Scope Alone Was Insufficient

`App\Scopes\BranchScope` skips automatic `where('branch_id', ...)` filtering whenever `$branchContext->isOrgAdminBypass()` returns `true` (`org_owner` / `admin` roles). Without explicit active-branch filtering on operational queries, switching between **Makati Flagship Branch** and **BGC Satellite Branch** as an `org_owner` or `admin` could leak appointments, patients, or capacity counts from other branches.

## Operational Endpoints Enforcing Active Branch Isolation

All appointment-related web and operational endpoints explicitly scope queries to `(int) $branchContext->getBranchId()`, regardless of `isOrgAdminBypass()`:

| Surface / Controller | Isolation Mechanism |
| --- | --- |
| `AppointmentCalendarController::index()` | Filters calendar feeds and initial `$patientsQuery` strictly to `(int) $branchContext->getBranchId()`, ignoring any `?branch_id=` query parameter. |
| `AppointmentCalendarController::events()` | Returns calendar range events strictly where `branch_id = $activeBranchId`. |
| `AppointmentCalendarController::slots()` | Evaluates dentist and hourly availability using only `$activeBranchId` hours, blocked dates, and appointments. |
| `AppointmentCalendarController::capacity()` | Computes per-hour `used` / `remaining` capacity strictly for `(int) $branchContext->getBranchId()`, ignoring spoofed `?branch_id=` params. |
| `AppointmentCalendarController::patients()` | Scopes patient search and suggestion lists strictly to `(int) $branchContext->getBranchId()`. |
| `AppointmentCalendarController::appointmentsDirectoryResponse()` | Filters the Appointments Directory strictly where `branch_id = $activeBranchId`. |
| `AppointmentCalendarController::reschedule()` | Resolves target `Appointment` strictly where `branch_id = $activeBranchId` (cross-branch appointment IDs return `404`). |
| `CreateAppointmentAction` & `RescheduleAppointmentAction` | Writes and capacity-checks strictly against `(int) $branchContext->getBranchId()` and rejects mismatched callers with `403 UNAUTHORIZED_BRANCH`. |
| `FollowUpCenterController`, `StaffDashboardController`, `DoctorCommandCenterController`, `MobileHomeController` | Filter operational `Appointment` queries explicitly with `->where('branch_id', $branchId)`. |

## Client-Side State Reset on Branch Switch

When `branch.id` updates via the Global Active Branch switcher:

- `Calendar.tsx` clears `selectedAppointment`, `reschedulingAppointment`, `duplicatingAppointment`, `isCreateModalOpen`, `selectedSearchPatient`, `patientSuggestions`, `patientAppts`, `searchQuery`, `patientSearchError`, `feedErrorBanner`, and `successBanner`, resets selected dentist filters, and re-fetches range events.
- `CreateAppointmentModal.tsx` clears `slots`, `selectedSlots`, `slotUnavailableReason`, `blockedDateReason`, `branchConfig`, `dayCountInfo`, `errorMessage`, and `conflictWarning`, and updates the default dentist if the previous dentist does not belong to the new active branch.
