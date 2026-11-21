# 07 — Workforce Schedules Responsibility

## Target Route
`/app/admin/schedules` (`resources/js/Pages/Admin/Schedules.tsx` and `resources/js/Components/Admin/DentistScheduleModal.tsx`)

## Responsibility Boundary
All clinician scheduling and availability configuration is consolidated under **Workforce Schedules** (`/app/admin/schedules`), which provides:
- Branch selection (`branch_id` — per-branch availability)
- Working days (`mon_working` .. `sun_working`)
- Shift start and end times (`mon_start` .. `sun_end`)
- Break / lunch start and end times (`lunch_start`, `lunch_end`)
- Slot Duration (Minutes) (`slot_duration_minutes`)
- Buffer (Min) (`appointment_buffer_minutes`)
- Maximum Patients per Day (`max_patients_per_day`)
- Planned Leave / Unavailable Dates (`leave_dates`)

## Preservation of Existing Data & Appointment Availability Calculations
1. No database columns or rows in `dentist_schedules` or `dentist_profiles.leave_dates` were dropped or truncated.
2. `FrontendFoundationController::updateDentistCredentials` only updates `leave_dates` when `array_key_exists('leave_dates', $validated)` is true; omitting `leave_dates` from `DentistCredentialsModal` leaves existing `dentist_profiles.leave_dates` untouched.
3. `FrontendFoundationController::updateDentistSchedule` (`POST /app/foundation/dentists/{userId}/schedule`, invoked from `Workforce Schedules`) continues to persist both per-branch `DentistSchedule` rows and `DentistProfile.leave_dates`.
4. `DentistAvailabilityService`, `CreateAppointmentAction`, and `RescheduleAppointmentAction` continue to enforce working days, shift hours, lunch breaks, slot durations, buffers, and planned leave dates without regression.
