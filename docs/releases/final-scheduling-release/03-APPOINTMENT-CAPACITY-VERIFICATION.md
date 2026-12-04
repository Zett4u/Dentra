# 03 — Appointment Capacity Verification

## 1. Authoritative Architecture

- **Branch Hourly Capacity Lock (`BranchCapacityService::lockBranchAndAssertHourlyCapacity`):**
  1. Locks parent `branches` row (`SELECT ... FOR UPDATE`), then locks active overlapping appointments (`Appointment::scopeConsumesBranchCapacity()` + `lockForUpdate()`) within transactional DB locking (`Branch -> Patient -> DentistProfile -> Appointment`).
  2. Evaluates half-open hourly intervals `[hourStart, hourEnd)` (`appointment_start < interval_end AND appointment_end > interval_start`).
  3. Rejects any booking or reschedule that would exceed `branch.max_appointments_per_hour` on any covered interval (`HTTP 422` / `BRANCH_HOURLY_CAPACITY_REACHED`).
- **Same-Name & Same-Patient Guard (`BranchCapacityService::assertNoDuplicatePatientOrSameNameConflict`):**
  - Acquires `FOR UPDATE` on target patient & name-matched active patient rows so duplicate-chart same-name or duplicate same-patient overlapping bookings in the same hour fail safely under concurrency.
- **Dentist Concurrency Mode (`DentistAvailabilityService` & Actions):**
  - When `max_appointments_per_hour > 1`, same-dentist capacity scales up to the branch hourly limit (`3/3 -> 2/3 -> 1/3 -> Fully Booked`).
  - When `max_appointments_per_hour <= 1` (single-chair mode), overlapping appointments remain blocked with `409 overlapping_appointment`.

## 2. Verified Scenarios (`AppointmentCapacityAndDurationTest` + UI Slots)

- Capacity tiers (`1`, `2`, `3`, `5` appointments/hour): 3 separate 1-hour bookings accepted; 4th rejected.
- Multi-hour + 1-hour overlap (`cap=3`, `8 AM–11 AM` plus 1-hour bookings): consumes 1 unit per occupied hour (`8–9`, `9–10`, `10–11`), permits remaining capacity per hour independently, rejects 4th overlapping booking.
- Cancellation releases occupied intervals immediately; rescheduling releases old intervals and consumes new intervals atomically inside `DB::transaction`.
- Status lifecycle: `pending_confirmation`, `confirmed`, `checked_in`, `in_consultation`, `rescheduled` consume capacity; `cancelled`, `completed`, `no_show` release capacity.
- 4-worker `pcntl_fork` real MySQL race (`cap=3`): guarantees exactly 3 winners and 1 capacity rejection with 0 deadlocks/overbooking.
- Frontend slot pill (`CreateAppointmentModal.tsx`): displays `X / Y remaining` while capacity exists and switches to red `Fully Booked` (never `0 / 0`) when remaining capacity is 0.
