# 06 — Automated Test Matrix

## Backend PHPUnit Suites (Executed via `docker exec dentra-web php artisan test`)
- **`tests/Feature/Appointments/AppointmentCapacityAndDurationTest.php` (7 tests):**
  - 1h, 2h, 3h (`duration_minutes: 60` stale client payload ignored → stored as `180 min`, `03:00 PM – 06:00 PM`), 4h, 5h (closing boundary), beyond closing time rejection (`409`), `PatientProfileService::getProfile` 180-minute exposure, `open_time` with `selected_slots: []` (`201 Created`), and `fixed_one_hour` with `selected_slots: []` (`422`).
  - Mixed-duration capacity matrix at `cap=3`, `cap=1`, and `cap=5`, adjacent `end@10:00` + `start@10:00`, staggered overlaps (`09–12`, `10–12`, `11–14`), and **same-doctor** 3 concurrent 3-hour bookings (`3->2->1->0` + 4th rejected `409`).
  - All active statuses (`pending_confirmation`, `confirmed`, `checked_in`, `seated`, `needs_reschedule`), constant alias check (`in_consultation`, `in_progress`, `in_chair`, `in_treatment`, `started`), cross-day reschedule preserving `180 min`, cancel releasing capacity + rebooking, and `completed` releasing both branch capacity and doctor slots.
  - Branch isolation (`Asia/Manila` `cap=3` vs `Asia/Tokyo` `cap=2`) and shrinking `max_appointments_per_hour` preserving existing bookings.
  - Real `pcntl_fork()` multi-process MySQL concurrency race for final capacity slot (`1` winner, `1` loser, total at 09:00 = `3`).
  - Same normalized patient name blocked (`409 duplicate_appointment`) across duplicate patient charts in the same overlapping hour while non-overlapping hours succeed.
  - Four simultaneous `pcntl_fork()` workers against MySQL: (A) 4 different patients against `cap=3` (same doctor) → 3 wins, 1 reject; (B) 4 bookings for same patient across doctors → 1 win, 3 reject; (C) 4 simultaneous reschedules on same revision → 1 win, 3 reject (`STALE_REVISION`).
- **Regression Suites Executed Together (17 suites total, 178 passed, 938 assertions):**
  - `BranchAppointmentCapacityTest`, `ConcurrentSchedulingSafetyTest`, `AppointmentSchedulingTest`, `RealtimeCalendarTest`, `OpenTimeAppointmentTest`, `CalendarPatientSearchAndHistoryTest`, `Slice2CalendarParityTest`, `AppointmentLifecycleTest`, `AppointmentConfirmationLoopTest`, `AutomatedAppointmentReminderTest`, `WalkInIntakeTest`, `BranchSourceOfTruthTest`, `BranchIsolationTest`, `QueueAppointmentWorkflowCorrectionTest`, `DentistAvailabilityScheduleResolutionTest`, `TenantDomainRoutingServiceTest`.

## Frontend TypeScript, Build & Vitest Suites
- **`./node_modules/.bin/tsc --noEmit`:** 0 errors.
- **`./node_modules/.bin/vite build`:** Built 3,610 modules to `public/build/`.
- **Vitest (`8` files, `53` tests passed):**
  - `BranchCapacityAndBookingUi.test.tsx` (includes Test 30 duration propagation across `MobileAgendaView`, `PatientAllAppointmentsView`, `AppointmentQuickView`; Test 31 cross-date reschedule preserving 180m; Test 32 `open_time` payload without `selected_slots: []`; Test 33 `Fully Booked` red badge & same-doctor clickable slots when remaining > 0)
  - `AppointmentCalendar.test.tsx`, `CalendarAppointmentDirectory.test.tsx`, `Phase96CalendarSmartPatientSearch.test.tsx`, `AppointmentsTabUX.test.tsx`, `CorporateWebsite.test.tsx`, `AdminDashboard.test.tsx`, `ClinicalWorkspaceParity.test.tsx`.
