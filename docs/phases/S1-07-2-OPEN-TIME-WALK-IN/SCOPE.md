# S1-07.2 Open-Time Appointments & Walk-In Intake — Scope & Boundaries

## 1. Executive Summary & Objective

Phase **S1-07.2** delivers real clinic intake workflows for **Open-Time Appointments** and **Walk-In Scheduling** in DENTRA V2, building directly upon the approved FullCalendar Standard v7 and Legacy V1 design system.

### Primary Clinical Workflows
1. **Open-Time Appointment Booking**: Receptionists schedule patients for a specific day without reserving an hourly time slot. Open-time entries appear in the all-day / Open-Time lane on the calendar, display an distinguishable "Open" chip, and do NOT block hourly time slots from being booked by fixed appointments.
2. **Physical Walk-In Arrival Intake**: Patients arriving at the clinic without a prior reservation are registered directly at the front desk. The system records arrival timestamp, links to existing appointments for today if present, assigns an optional preferred dentist, and publishes realtime SSE updates without exposing PHI.
3. **Unregistered Walk-In Patient Handoff**: For first-time walk-in patients, the booking drawer provides immediate quick-search feedback and a direct handoff link to the Patient Registration Shell.

---

## 2. In-Scope Deliverables

1. **Database Schema & Migrations**:
   - `walk_in_intakes` table (`2026_01_01_000039_create_walk_in_intakes_table.php`):
     - Foreign keys: `tenant_id`, `branch_id`, `patient_id`, `appointment_id` (nullable), `preferred_dentist_user_id` (nullable), `registered_by_user_id`.
     - Fields: `arrival_day`, `arrived_at`, `intake_status` (enum: `pending_intake`, `triaged`, `seated`, `cancelled`, `no_show`), `source` (`reception_walk_in`, `kiosk_self_checkin`), `notes`, `idempotency_key`.
     - Indexes: `idx_walkin_tenant_branch_day`, `idx_walkin_patient_day`, unique `idx_walkin_tenant_idempotency`.
   - `WalkInIntake` model with multi-tenant scoping (`BelongsToTenant`), branch scoping, and relationship hooks on `Patient` and `Appointment`.

2. **Domain Architecture (`app/Domains/Appointment/`)**:
   - `CreateOpenTimeAppointmentAction`: Creates appointments with `scheduling_type = 'open_time'`, `scheduled_start_at = null`, `scheduled_end_at = null`, enforces multi-tenant boundary, branch assignment, verified doctor status, and duplicate patient-day booking invariants. Emits zero-PHI audit log and records outbox SSE event.
   - `RegisterWalkInArrivalAction`: Atomically registers walk-in arrival, automatically links today's existing appointment if found, rejects duplicate arrivals on same day, enforces idempotency keys, emits zero-PHI audit log, and publishes `walk_in.registered` outbox event.
   - `CalendarChangePublisher`: Extended with `WALK_IN_REGISTERED = 'walk_in.registered'`.

3. **Web Controllers & Form Requests**:
   - `WalkInIntakeController`:
     - `POST /app/walk-ins`: Validated walk-in registration with branch authorization and idempotency support.
     - `GET /app/walk-ins/today`: Query endpoint returning active walk-in intake count for current branch day.
   - `StoreWalkInIntakeRequest`: Validates strict input types, enforces tenant/branch context, and checks `appointments.create` capability.
   - `AppointmentCalendarController`:
     - Updated `index` and `events` queries to load `open_time` appointments via `whereBetween('appointment_day', ...)` alongside timed appointments.
     - Formats `allDay = true` for FullCalendar rendering in the Open-Time header lane.
     - Passes `walkInsTodayCount` to Inertia page props.

4. **Frontend UI Integration (`CreateAppointmentModal.tsx`)**:
   - Enabled `open_time` scheduling option with informative queue-handling notice banner.
   - Added `walk_in` segmented option (hidden during reschedule) with "Live Intake" today indicator and "Any available / Unassigned" dentist selection.
   - Added patient quick-search filter and "+ Register New Patient" link to `/app/patients-shell`.
   - Dynamic submit button labels: "Book Appointment", "Create Open-Time Visit", and "Register Walk-In Arrival".

5. **Visual Freeze & Verification Compliance**:
   - Zero modifications to approved calendar visual styles, navy/gold palette, and 7-day mobile week layout.
   - 15 PHPUnit tests across `OpenTimeAppointmentTest` and `WalkInIntakeTest`.
   - 352 passing tests across full PHPUnit suite.
   - 24 passing Vitest tests.
   - Strict TypeScript and ESLint compliance (0 errors).
   - Playwright end-to-end browser test in `open_time_and_walk_in.spec.ts` capturing 9 synthetic screenshots across mobile, tablet, and desktop.

---

## 3. Strict Out-of-Scope Boundaries

The following capabilities remain strictly deferred to subsequent milestones:
- Digital queue ticket printing and physical kiosk dispensing (S1-08).
- Multi-chair clinical triage workflow and clinical chart assignment (S1-09).
- Automated SMS / Viber arrival notification broadcasts (S1-10).
- Payment intake or billing deposit creation for walk-in patients (S1-11).
