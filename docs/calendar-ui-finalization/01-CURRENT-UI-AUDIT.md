# 01 — Current UI Audit

## Scope
Audit of the existing DENTRA V2 Appointment Calendar (`resources/js/Pages/Appointments/Calendar.tsx`) and Patient Appointment Search / History components (`CalendarToolbar.tsx`, `PatientAllAppointmentsView.tsx`, `AppointmentCalendarController.php`) prior to finalization.

## Findings
1. **Patient Search & Header Interaction**
   - `AppointmentCalendarController::patients()` matched patient names and `chart_number`, but omitted blind-index lookup against `phone_lookup_hmac` despite masked phone display.
   - `CalendarToolbar.tsx` rendered oversized popover padding (`max-h-[60vh]`, `min-h-[48px]`) without arrow-key / Enter keyboard navigation (`ArrowDown`, `ArrowUp`, `Enter`, `Escape`).
   - Rapid filter switching in `Calendar.tsx::loadPatientAppointments` lacked an `AbortController` / request-sequence guard against out-of-order network responses.

2. **General Calendar vs. Patient-Filtered Views**
   - Selecting a patient opened `PatientAllAppointmentsView.tsx`, whereas browsing all branch appointments had no unified directory view sharing the status filters, Card/List switcher, sort controls, and server pagination.
   - Selecting `'directory'` was not wired into `CalendarToolbar.tsx`, `CalendarSidebar.tsx`, or `AppointmentCalendarController`.

3. **List View & Responsive Presentation**
   - A 7-column fixed table squeezed columns on `768×1024` and `390×844`, clipping status pills (`Pending Confirmation`) and patient/time strings.
   - Unnecessary secondary fields (doctor, branch, notes) crowded compact tabular rows.

4. **Sorting & Pagination Architecture**
   - Single dropdown sorting omitted explicit Ascending/Descending direction toggle, `Status` workflow ordering, `Doctor` sorting, and automatic defaults per filter (`Upcoming` -> Date Ascending, `Past` -> Date Descending).
   - Server-side `patientAppointments()` previously ordered by `COALESCE(scheduled_start_at, CONCAT(appointment_day, " 00:00:00"))`, treating `open_time` appointments as `00:00` midnight.
