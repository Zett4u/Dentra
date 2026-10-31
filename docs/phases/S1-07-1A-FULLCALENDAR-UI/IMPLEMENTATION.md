# DENTRA V2 — Phase S1-07.1A Implementation Details

### 1. Framework & Dependencies
- **FullCalendar React:** `@fullcalendar/react` v7.1.3 (MIT License).
- **Polyfill:** `temporal-polyfill` v1.0.6 (MIT License).
- **Plugins:**
  - `classicThemePlugin` (`@fullcalendar/react/themes/classic`)
  - `dayGridPlugin` (`@fullcalendar/react/daygrid`)
  - `timeGridPlugin` (`@fullcalendar/react/timegrid`)
  - `listPlugin` (`@fullcalendar/react/list`)
  - `interactionPlugin` (`@fullcalendar/react/interaction`)
- **Bundle Impact:** Total JS chunk after minification is 790.25 kB (230.98 kB gzip); CSS increased by only ~23 kB uncompressed.

### 2. Component Architecture
- [`ClinicCalendar.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Pages/Appointments/Components/ClinicCalendar.tsx): Wraps `FullCalendar` with imperative ref forwarding (`today()`, `prev()`, `next()`, `changeView()`), `editable={false}`, `nowIndicator={true}`, standard 60m business slots.
- [`CalendarToolbar.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Pages/Appointments/Components/CalendarToolbar.tsx): Implements Google Calendar-inspired segmented view switcher pills, date title navigation, authoritative branch context badge, practitioner filtering dropdown, and gold "+ New Appointment" CTA.
- [`AppointmentEvent.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Pages/Appointments/Components/AppointmentEvent.tsx): Custom renderer for event chips with status stripes, time label, and patient reference. Compact responsive styling for mobile.
- [`AppointmentQuickView.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Pages/Appointments/Components/AppointmentQuickView.tsx): Google Calendar-style popover displaying schedule, patient name/chart, doctor PRC credentials, branch location, and direct navigation link to patient records.
- [`CalendarLegend.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Pages/Appointments/Components/CalendarLegend.tsx): Clean bottom status bar.
- [`Calendar.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Pages/Appointments/Calendar.tsx): Central state manager handling Inertia view synchronization, click-to-book modal coordination, and real-time appointment updates.

### 3. Backend Changes
- [`AppointmentCalendarController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/AppointmentCalendarController.php):
  - Updated `index()` to buffer +/- 7 days around month parameter to support cross-month dates.
  - Added `events()` endpoint outputting JSON event objects formatted for FullCalendar with `Cache-Control: no-store, private` headers.
- [`routes/web.php`](file:///home/zendrick/projects/Clinic/routes/web.php):
  - Registered `GET /app/calendar/events` under `['auth', 'tenant.context', 'branch.context']`.
