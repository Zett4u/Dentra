# Branch Capacity & Scheduling Engine Integration (`docs/calendar-google-style`)

## Clear Architectural Boundary: Backend Validation vs. Calendar Rendering

- **Backend Capacity Enforcement (Authoritative & Unchanged)**:
  - Each branch maintains its own `max_appointments_per_hour` setting (for example, `Makati Flagship Branch = 3/hr`, `BGC Satellite Branch = 3/hr`).
  - `AppointmentCapacityService` / `BookAppointmentAction` / `RescheduleAppointmentAction` strictly enforce:
    - Per-branch hourly unit accounting across every covered 1-hour boundary for multi-hour appointments (1h, 2h, 3h, 4h, 5h),
    - Consecutive slot enforcement,
    - Cancellation and reschedule capacity release/re-allocation,
    - Doctor-level conflict prevention and duplicate patient-name-per-hour protection,
    - Transactional concurrency locking for simultaneous bookings.
- **Calendar UI Layout (Visual Only)**:
  - Upgrading FullCalendar to `slotEventOverlap={true}` changes **how appointments render visually inside the TimeGrid** (allowing simultaneous branch appointments across different doctors, overlapping multi-hour bookings, nested durations, and extended evening hours to render cleanly side-by-side without hiding cards behind `+N more`).
  - It does **not** weaken, bypass, or modify backend branch capacity validation or booking APIs.
  - Branch switching in the header continues to scope calendar feeds strictly to the active branch (`AppointmentCalendarController`), and dynamic `slotMinTime`/`slotMaxTime` bounds follow the active branch's operating hours while expanding smoothly if seeded or existing appointments extend beyond regular closing time (e.g., `6 PM – 8 PM`).

## Regression Confirmation

Running the full backend scheduling, capacity, lifecycle, realtime SSE, and branch notification test suites after all frontend calendar changes confirmed **98 passed tests (380 assertions)** with zero regressions (`AppointmentCapacityAndDurationTest`, `AppointmentSchedulingTest`, `AppointmentLifecycleTest`, `RealtimeCalendarTest`, `BranchReplyToAndEmailWorkflowsTest`).
