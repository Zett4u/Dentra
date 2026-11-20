# Legacy Clinic Calendar & Appointment Code Analysis

**Document:** `docs/quality-control/calendar-finalization/01-legacy-calendar-code-analysis.md`  
**Scope:** Deep-dive code analysis of legacy appointment scheduling, calendar interactions, and notifications in `/home/zendrick/projects/ProjectClinic - Copy` and legacy specification `/mnt/c/Users/Zendrick/Downloads/legacy/calendar,dcc,followupcenter.docx`.  
**Target Parity System:** DENTRA V2 Calendar (`/home/zendrick/projects/Clinic`)  

---

## 1. Executive Summary

The legacy clinic calendar implementation operates across two distinct layers:
1. **Frontend Architecture (`assets/js/calendar/calendar-core.js`, `mobile-calendar-controller.js`, and `resources/views/calendar/*`):**
   - Built on FullCalendar (v6 bundle) using a custom un-opinionated header toolbar (`headerToolbar: false`).
   - Implements 4 primary views: **Month** (`dayGridMonth`), **Week** (`timeGridWeek`), **Day** (`timeGridDay`), and **Agenda** (`listWeek`).
   - Supports 2 core scheduling paradigms: **Fixed Slot** (1-hour time blocks) and **Open Time** (flexible visit placed in the `allDay` lane with the custom header label `Open Time`).
   - Solves column-squishing via **Hourly Bucketing** (`Y-M-D-H`): when multiple appointments fall in the same hour, it renders the primary appointment plus a `+N more` popover pill (`window.showSlotMorePopover`).
   - Drag-and-drop rescheduling is protected by pre-drop validation, status filtering, past-date guards, doctor ownership checks, and a mandatory confirmation modal (`clinicConfirmRescheduleOverlay`).
2. **Backend Architecture (`app/Domains/Appointments/*`, `calendar.php`, and procedural service scripts):**
   - Central router `calendar.php` routes actions (`events`, `store`, `reschedule`, `status`, `patients`, `get_doctor_availability`, `get_day_count`, `get_appointment`) to `AppointmentCalendarController.php`.
   - `AppointmentService.php` enforces business invariants: past-date rejection, active appointment daily limit (1 active appointment per patient per day), doctor daily booking capacity (`max_patients_per_day`), and half-open interval overlap checks.
   - Status state machine transitions: `pending_confirmation` / `pending` $\rightarrow$ `confirmed` $\rightarrow$ `checked_in` $\rightarrow$ `in_chair` $\rightarrow$ `completed` / `cancelled` / `no_show`.
   - Notifications are dispatched asynchronously or queued via `email_queue.php` and `SendAppointmentConfirmationEmailJob`.

---

## 2. Legacy File Inventory & Responsibilities

| File Path | Lines | Key Responsibility |
|---|---|---|
| `calendar.php` | 65 | Procedural router mapping HTTP requests to `AppointmentCalendarController` actions. |
| `assets/js/calendar/calendar-core.js` | 3,180 | FullCalendar initialization, custom toolbar binding, bucketing, drag-and-drop handlers, quick editor drawer, details drawer. |
| `assets/js/calendar/mobile-calendar-controller.js` | 2,026 | Mobile touch controller, swipe gestures, month-strip navigation, bottom-sheet appointment drawer. |
| `resources/views/calendar/toolbar.php` | 185 | Calendar header toolbar: Today, Prev/Next, Title, View Switcher (Month/Week/Day/Agenda), Universal Search. |
| `resources/views/calendar/appointment-editor-drawer.php` | 2,158 | Slide-over drawer for appointment creation and editing. Patient autocomplete, attending doctor lock, slot selection, preview pane. |
| `resources/views/calendar/appointment-details-drawer.php` | 1,420 | Slide-over drawer displaying appointment details, patient summary, clinical notes, and **Billing & Payments** tab. |
| `resources/views/calendar/calendar-sidebar.php` | 240 | Mini calendar sidebar, status filters, doctor filter, walk-in counter, settings trigger. |
| `resources/views/calendar/mobile-fab.php` | 7 | Mobile floating action button (+) with `aria-label="Add Appointment"`. |
| `app/Domains/Appointments/Controllers/AppointmentCalendarController.php` | 480 | Controller handling JSON feeds, appointment CRUD, slot availability, and patient search. |
| `app/Domains/Appointments/Services/AppointmentService.php` | 560 | Core domain service for appointment scheduling, validation, rescheduling, and status transitions. |
| `app/Domains/Appointments/Services/DoctorAvailabilityService.php` | 320 | Operating hours, weekly schedules, lunch breaks, and holiday collision detector. |
| `includes/appointment_confirmation_service.php` | 210 | Generates secure confirmation tokens and triggers confirmation emails. |

---

## 3. Frontend Mechanics: FullCalendar & Interactions

### 3.1 Views & Navigation
- **View Types:**
  - `Month` $\rightarrow$ `dayGridMonth` (cell max 3 appointments before "+N more" overflow).
  - `Week` $\rightarrow$ `timeGridWeek` (hourly slots from `08:00:00` to `18:00:00`, 1-hour default duration).
  - `Day` $\rightarrow$ `timeGridDay` (detailed practitioner timeline).
  - `Agenda` $\rightarrow$ `listWeek` (chronological list view).
- **Navigation Actions:**
  - `Today`: moves calendar to current date.
  - `Prev` / `Next`: steps by 1 month, 1 week, or 1 day depending on active view.
  - Datepicker jump: selecting a date in the mini-calendar calls `calendar.gotoDate(selectedDate)`.
- **Search & Filtering:**
  - Universal Patient Search: input debounced by 280ms, min 2 characters. Searches assigned patients and opens appointment drawer.
  - Doctor Filter: Multi-checkbox or dropdown. Defaults to logged-in doctor for doctor role; All Doctors for staff.
  - Status Filter: Filters appointments by status (`pending_confirmation`, `confirmed`, `checked_in`, `in_chair`, `completed`, `cancelled`, `no_show`).

### 3.2 Scheduling Paradigm: Fixed Slot vs. Open Time
- **Fixed Slot (`fixed_one_hour`):**
  - Represents a specific 1-hour reserved block in the dentist's daily schedule.
  - Placed in the timeGrid slots according to `scheduled_start_at` and `scheduled_end_at`.
  - Eligible for drag-and-drop rescheduling.
- **Open Time (`open_time`):**
  - Represents a flexible walk-in or unscheduled visit expected on a specific day.
  - Rendered in FullCalendar's `allDay` slot under the custom header `Open Time`.
  - Strictly non-draggable (`editable: false`, `startEditable: false`).

### 3.3 Drag-and-Drop Rescheduling Mechanics
Legacy `calendar-core.js` lines 2990–3150 establish the strict protocol:
1. **Eligibility Guard:**
   - Rescheduling is permitted **only** for statuses: `pending_confirmation`, `pending`, `confirmed`, `needs_reschedule`, `reschedule`, `no_show`.
   - Dragging is disallowed for `completed`, `cancelled`, `checked_in`, `in_treatment` / `in_chair`.
2. **Target Date Validation:**
   - Drop target must not be in the past (`evt.start.getTime() >= Date.now() - 60000`). If in the past, `info.revert()` is called with a warning toast.
3. **Role Authorization Check:**
   - If the current user has the `doctor` role, they can only drag appointments where `doctor_id === currentUserId`. Staff and admin may reschedule any appointment.
4. **Confirmation Modal (`clinicConfirmRescheduleOverlay`):**
   - Dragging an appointment displays a modal showing:
     - Patient Name
     - Attending Practitioner
     - Branch
     - Current Time vs. Proposed New Time
     - Warning: *"Status will reset to Pending Confirmation."*
   - Clicking **Cancel**: executes `info.revert()` and removes modal.
   - Clicking **Confirm Reschedule**: executes `executeRescheduleRequest()`.
5. **Atomic API Execution:**
   - Sends POST/PATCH to server with `appointment_id`, `scheduled_start_at`, `scheduled_end_at`, and `expected_revision`.
   - On HTTP 200: displays success toast, refreshes calendar.
   - On HTTP 409 / 422: calls `info.revert()`, displays error banner with server error code.

---

## 4. Backend Rules & Scheduling Invariants

### 4.1 Collision & Overlap Prevention
- The backend evaluates half-open intervals:
  $$\text{Overlap} \iff (\text{start} < \text{existing\_end}) \land (\text{end} > \text{existing\_start})$$
- Pessimistic locking (`SELECT ... FOR UPDATE`) is applied to the practitioner profile and active appointment rows to eliminate race conditions.

### 4.2 Operating Hours & Break Windows
- Dentist working hours are configured per day of week (e.g., Monday–Saturday 09:00–17:00, Sunday off).
- Scheduled lunch break (default 12:00–13:00) is excluded from bookable slots. Any booking attempt overlapping the break is rejected with HTTP 409 (`LUNCH_BREAK_CONFLICT`).
- Doctor vacation / leave dates are cross-referenced before generating available slots.

### 4.3 Email Notification Triggers
- When an appointment is scheduled or rescheduled:
  - If confirmation is required, a secure single-use token is generated (`appointment_confirmation_tokens`).
  - An email is queued to the patient (`SendAppointmentConfirmationEmailJob`).
  - **Critical Invariant:** Email jobs are dispatched strictly inside `DB::afterCommit(...)` callbacks so that failed transactions or aborted edits never trigger erroneous emails.

---

## 5. Architectural Findings for DENTRA V2 Parity

1. **FullCalendar v7 Integration:** DENTRA V2 has `@fullcalendar/react` v7.1.3 installed with classic theme, daygrid, timegrid, list, and interaction plugins.
2. **Calendar Toolbar & Views:** DENTRA V2 `CalendarToolbar.tsx` matches the legacy toolbar design and view modes.
3. **Floating Add Button:** DENTRA V2 needs the floating Add Appointment button (+) rendered in the bottom-right corner for parity with `mobile-fab.php`.
4. **Sidebar Cleanup:** The separate "Calendar Settings" button in `CalendarSidebar.tsx` must be removed from the mini-sidebar.
5. **Business Hours Constraints:** FullCalendar should receive `businessHours`, `eventConstraint: 'businessHours'`, and `selectConstraint: 'businessHours'` to natively disallow dropping outside clinic hours.
