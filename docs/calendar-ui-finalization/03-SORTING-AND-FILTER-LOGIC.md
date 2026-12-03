# 03 — Sorting & Filter Logic

## Status Filters
Shared tabs across both general and patient-filtered views:
- `All Appointments` (`all`)
- `Upcoming` (`upcoming`)
- `Past` (`past`)
- `Cancelled` (`cancelled`)

Tabs render accurate server-computed counts in a single horizontally scrollable strip on narrow screens and preserve active selection when toggling between `Card View` and `List View`.

## Sort Fields & Directions
Implemented identically in `AppointmentCalendarController::appointmentsDirectoryResponse` (SQL) and `resources/js/Pages/Appointments/utils/patientAppointmentSort.ts` (client helper):

| Field (`sort_by`) | Ascending (`sort_dir=asc`) | Descending (`sort_dir=desc`) | Secondary Tie-Break |
|---|---|---|---|
| `date` | Oldest first (`appointment_day ASC`) | Newest first (`appointment_day DESC`) | Open-time flag, `TIME(scheduled_start_at)`, `id` |
| `time` | Earliest first (`TIME ASC`, timed before Open Time) | Latest first (`TIME DESC`, timed before Open Time) | `appointment_day`, `id` |
| `patient` | Patient Name A–Z (`last_name`, `first_name ASC`) | Patient Name Z–A (`last_name`, `first_name DESC`) | Date newest first, Open-time flag, `id DESC` |
| `status` | Workflow order (`in_progress` -> `checked_in` -> `confirmed` -> `pending_confirmation` -> `needs_reschedule` -> `completed` -> `no_show` -> `cancelled` -> `transferred`) | Reverse workflow order | Date newest first, Open-time flag, `id DESC` |
| `doctor` | Doctor A–Z (`first_name`, `last_name ASC`) | Doctor Z–A (`first_name`, `last_name DESC`) | Date newest first, Open-time flag, `id DESC` |

## Default Sort Rules & View-Switch Preservation
- Selecting `Upcoming` defaults to `date` + `asc` (`Oldest first`) before an explicit user sort change (`hasExplicitSort`).
- Selecting `Past`, `Cancelled`, or `All Appointments` defaults to `date` + `desc` (`Newest first`).
- Switching between `Card View` and `List View` never changes `activeFilter`, `sortField`, or `sortDir`.
- Pagination (`Previous` / `Next` via `onPageChange`) passes `filter`, `sort_by`, `sort_dir`, and `page` to the backend so global sorting holds across paginated pages.
