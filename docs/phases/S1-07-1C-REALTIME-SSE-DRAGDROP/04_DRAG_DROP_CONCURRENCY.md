# S1-07.1C Drag-and-Drop Rescheduling & Concurrency Control

## 1. Drag Interaction Workflow
FullCalendar Standard v7 drag interactions are configured to match Legacy V1 and Google Calendar ergonomics:
1. **User Gesture**: Receptionist drags an appointment chip across the Day, Week, or Month view grid.
2. **Event Interception**: FullCalendar's `eventDrop(info)` callback halts the auto-commit by recording `info.revert()` and extracting candidate parameters.
3. **Confirmation Modal**: `[data-testid="drag-reschedule-confirm-modal"]` opens, displaying:
   - Patient Name & Chart ID.
   - Doctor Name & Branch.
   - Original Scheduled Time.
   - Proposed New Time Slot.
4. **User Confirmation**:
   - If user clicks **Cancel**, `info.revert()` is called, immediately restoring the event to its original grid position.
   - If user clicks **Confirm Reschedule**, an authenticated `PATCH /app/appointments/{id}/reschedule` request is dispatched.

## 2. Server-Authoritative Validation Pipeline
`RescheduleAppointmentAction` enforces strict checks within a database transaction:
1. **Tenant & Branch Isolation**: Enforces `appointment.tenant_id == TenantContext::getTenantId()`.
2. **Capability Check**: Staff actor must hold `appointments.reschedule` capability.
3. **Pessimistic Row Lock**: `Appointment::where('id', $id)->lockForUpdate()->firstOrFail()`.
4. **Optimistic Revision Check**:
   - Compares incoming `expected_revision` against locked `$appointment->revision`.
   - If mismatched, aborts immediately with `409 Conflict` (`STALE_REVISION`).
5. **Dentist Double-Booking Prevention**:
   - Queries `appointments` for overlapping bookings for `$appointment->dentist_user_id` on the target slot.
   - If occupied by another active appointment, aborts with `422 Unprocessable Entity` (`SLOT_CONFLICT`).
6. **Operating Hours Validation**: Verifies the proposed slot falls within clinic working hours and not on closed days (e.g. Sundays).
7. **Atomic Commit & Outbox Record**:
   - Increments `$appointment->revision`.
   - Updates `scheduled_start_at`, `scheduled_end_at`, and `appointment_day`.
   - Inserts `calendar_change_events` outbox record inside the transaction.
   - Publishes Redis notification upon transaction commit.

## 3. Conflict Rollback & UI Feedback
If Laravel rejects the reschedule (e.g. 409 Stale Revision or 422 Double Booking):
- FullCalendar automatically executes `info.revert()`, snapping the event back to its original slot.
- A descriptive alert banner (`#calendarFeedErrorBanner`) notifies the staff member.
- In the case of a 409 conflict, the calendar initiates an immediate background refresh to align local state with the server authority.

