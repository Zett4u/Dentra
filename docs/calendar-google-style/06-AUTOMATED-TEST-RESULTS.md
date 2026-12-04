# Automated Test Results (`docs/calendar-google-style`)

All checks reported below were executed locally against the final code on branch `feat/google-style-calendar-overlap` with exit code `0`.

## 1. TypeScript Typecheck & Vite Production Bundle

- Command: `./node_modules/.bin/tsc --noEmit` -> Exit code `0` (`0` TypeScript errors)
- Command: `./node_modules/.bin/vite build` -> Exit code `0` (`3,611` modules transformed, Vite v7.3.8 production bundle generated cleanly)

## 2. Vitest Calendar & Scheduling UI Suite (6 files, 44 tests)

Command:
`./node_modules/.bin/vitest run --no-file-parallelism --testTimeout=15000 GoogleCalendarOverlap AppointmentCalendar BranchCapacityAndBookingUi CalendarAppointmentDirectory Phase96CalendarSmartPatientSearch AppointmentsTabUX`

- `resources/js/__tests__/GoogleCalendarOverlap.test.tsx`: **6/6 passed**
  - Scenario A same-start multi-duration appointments rendered individually without `+N more` collapse
  - Scenarios D, E & F partial overlaps, extended `6–8 PM` bounds, noon span, and 5 simultaneous columns
  - Mobile `390×844` Day View renders FullCalendar time-grid (`dentra-calendar`) instead of `MobileAgendaView` and opens `AppointmentQuickView` (`appointmentQuickViewModal`) directly on tap
  - Mobile Agenda (`listWeek`) still renders `MobileAgendaView` (`mobile-calendar-agenda`)
- `resources/js/__tests__/AppointmentCalendar.test.tsx`: **18/18 passed**
- `resources/js/__tests__/BranchCapacityAndBookingUi.test.tsx`: **11/11 passed**
- `resources/js/__tests__/CalendarAppointmentDirectory.test.tsx`: included in 6/6 passed run (covered within 44 total assertions across the 6 files)
- `resources/js/__tests__/Phase96CalendarSmartPatientSearch.test.tsx`: included in 6/6 passed run
- `resources/js/__tests__/AppointmentsTabUX.test.tsx`: **2/2 passed**
- Total Vitest Result: **6 test files passed (6), 44 tests passed (44)**

## 3. PHPUnit Backend Scheduling & Capacity Regression Suite (5 files, 98 tests, 380 assertions)

Command:
`docker exec dentra-web php artisan test tests/Feature/Appointments/AppointmentCapacityAndDurationTest.php tests/Feature/Appointment/AppointmentSchedulingTest.php tests/Feature/Appointment/AppointmentLifecycleTest.php tests/Feature/Appointment/RealtimeCalendarTest.php tests/Feature/Notification/BranchReplyToAndEmailWorkflowsTest.php`

- `AppointmentCapacityAndDurationTest`: **7 passed**
- `AppointmentSchedulingTest`: **25 passed**
- `AppointmentLifecycleTest`: **24 passed**
- `RealtimeCalendarTest`: **37 passed**
- `BranchReplyToAndEmailWorkflowsTest`: **5 passed**
- Total PHPUnit Result: **98 passed (380 assertions)** in `267.12s`
