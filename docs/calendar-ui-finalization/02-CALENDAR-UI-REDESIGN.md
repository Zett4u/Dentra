# 02 — Calendar UI Redesign & Unified Architecture

## Unified Components Reused
Instead of duplicating listing screens, one shared controller helper and one shared frontend directory component drive both **General Calendar Directory** (`patient === null`) and **Patient-Filtered History** (`selectedSearchPatient !== null`):

- **Backend Endpoint Architecture (`app/Http/Controllers/Web/AppointmentCalendarController.php`)**
  - `GET /app/calendar/appointments` -> `appointmentsList(Request $request)`
  - `GET /app/calendar/patients/{patientId}/appointments` -> `patientAppointments(Request $request, int $patientId)`
  - Both delegate to shared `appointmentsDirectoryResponse(Request $request, ?int $patientId)` preserving tenant isolation, branch scoping, and `appointments.view` capability checks.
  - `patients(Request $request)` now checks normalized PH phone numbers via `PhoneNormalizationService` + `PatientCryptoService::computePhoneHmac` (`phone_lookup_hmac`) alongside partial name and chart number lookup.

- **Calendar Navigation Integration (`CalendarToolbar.tsx`, `CalendarSidebar.tsx`, `Calendar.tsx`)**
  - Added `'directory'` to `CalendarViewType` (`Directory` tab on desktop toolbar, `All Appointments` in sidebar, one-tap `List`/`Grid` toggle on mobile `<768px`).
  - Kept existing FullCalendar `Month`, `Week`, `Day`, `Agenda` views and `MobileAgendaView` intact.
  - Compact keyboard-navigable patient search dropdown (`ArrowDown`, `ArrowUp`, `Enter`, `Escape`) selects a patient without duplicating contact info inside cards.

- **Dual View Presentation (`PatientAllAppointmentsView.tsx`)**
  - **Card View (default):** Displays Date, Time / Open Time, Status badge, Patient Name (in general mode only; omitted when already shown in selected-patient summary), Assigned Doctor, Branch, Service/Appointment Type, and `Open Appointment Details`.
  - **List View (Desktop/Tablet `>=768px`):** Shared `DataTable` (`density="compact"`, `tableLayout="fixed"`) with 5 columns: `Date | Time | Patient | Status | Action` (`Details ->`), truncated long names with `title` tooltip, and short unclipped status labels.
  - **List View (Mobile `<768px`):** Compact 2-line target layout per row: Row 1 (`Date` + short `Status` pill), Row 2 (`Time · Patient` truncated + `Details ->`), zero doctor/branch/service clutter, zero horizontal page overflow.
