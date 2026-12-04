# 05 — Branch Isolation & Branch Management Verification

## 1. Branch Configuration & Isolation Controls

- **Configurable Branch Scheduling Settings:**
  - Each branch stores `max_appointments_per_hour`, `operating_hours` (operating days, open/close times, lunch/interval settings), and `timezone`.
  - Audited in `tests/Feature/Appointments/AppointmentCapacityAndDurationTest.php`, `tests/Feature/Admin/BranchSourceOfTruthTest.php`, and `tests/Feature/Admin/ClinicAdminConsolidationAndTimezoneTest.php` (all passing).
- **Strict Branch Isolation:**
  - Global active branch context (`POST /app/context/switch-branch`) updates active branch across Calendar and booking modals.
  - `BranchCapacityService::lockBranchAndAssertHourlyCapacity()` scopes occupancy queries explicitly by `branch_id` and locks only the active branch row.
  - Bookings at Branch A never decrement remaining capacity at Branch B, and non-operating hours/days (such as closed Sundays on default Mon–Sat schedule) reject booking with `HTTP 409 BRANCH_CLOSED_ON_DAY`.
- **Safe Capacity Reduction:**
  - Lowering `max_appointments_per_hour` preserves already-committed appointments while rejecting new overlapping bookings above the updated threshold (`AppointmentCapacityAndDurationTest`).
