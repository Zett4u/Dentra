# DENTRA V2 — Phase S1-07.1A Scope Specification
## Premium Google Calendar-Style UI & FullCalendar Standard v7 Integration

### 1. Architectural Mission
Upgrade the S1-07.1 appointment calendar interface into a production-grade, Google Calendar-style scheduling workspace using the open-source MIT-licensed **FullCalendar Standard v7 React** library, styled strictly with Legacy V1 visual identity tokens (`#0e2238`, `#122a50`, `#c5a059`, `#2897b3`, Inter) and secured by DENTRA V2 fail-closed multi-tenant boundaries.

### 2. In Scope
1. **FullCalendar Standard v7 Package Integration:**
   - `@fullcalendar/react` (v7.1.3, MIT license).
   - `@fullcalendar/react/themes/classic` (theme plugin).
   - `@fullcalendar/react/daygrid` (Month view).
   - `@fullcalendar/react/timegrid` (Week & Day hourly views).
   - `@fullcalendar/react/list` (Agenda view).
   - `@fullcalendar/react/interaction` (Click handlers).
   - `temporal-polyfill` (v1.0.6, MIT license).
2. **Google Calendar Usability Standard:**
   - Multi-view switching: Month (`dayGridMonth`), Week (`timeGridWeek`), Day (`timeGridDay`), Agenda (`listWeek`).
   - Clean toolbar navigation: "Today", previous/next period arrows, dynamic date title.
   - Practitioner filter dropdown and authoritative clinic branch indicator.
   - Event quick-view modal on appointment click (Google Calendar detail popover pattern).
   - Click-to-book on date/slot triggering existing `CreateAppointmentModal`.
3. **Responsive Visual Polish:**
   - Responsive layout parity across Desktop (1440x900 & 1366x768), Tablet (768x1024), and Mobile (390x844).
   - Elimination of double-dots and horizontal overflow on narrow screens.
   - Distinct, accessible appointment status chips (Scheduled, Confirmed, In Progress, Completed, Cancelled, No-Show).
4. **Backend Integration:**
   - Bounded date-range querying in `AppointmentCalendarController`.
   - `/app/calendar/events` JSON feed with `no-store, private` cache controls.
   - Preservation of existing `CreateAppointmentAction` concurrency locks, duplicate checks, and zero-PHI auditing.

### 3. Out of Scope (Strict Restrictions)
- Modification of backend transactional scheduling domain logic.
- Installation of commercial FullCalendar Premium Scheduler plugins (resource timeline/columns).
- Live drag-and-drop / event resizing mutation (explicitly disabled: `editable={false}`).
- External Google Calendar API synchronization or third-party tracking scripts.
- Unrelated clinical modules (walk-in triage, treatment charting, billing).
- Auto-merging feature branch into mainline without explicit authorization.
