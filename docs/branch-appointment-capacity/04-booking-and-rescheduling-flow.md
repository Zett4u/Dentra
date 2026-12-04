# Booking & Rescheduling Flow

## Staff Multi-Hour Checkbox Selection

Implemented in `resources/js/Pages/Appointments/CreateAppointmentModal.tsx`:

1. Staff selects **Patient**, **Branch** (when multi-branch authorized), **Doctor**, **Appointment Date**, and **Fixed Slot** mode.
2. `/app/calendar/slots` returns per-interval availability including `capacity`, `used`, `remaining`, `duration_minutes`, and `conflict_reason`.
3. Staff checks one or more **consecutive hourly checkboxes**:
   - e.g. checking `08:00 AM - 09:00 AM`, `09:00 AM - 10:00 AM`, and `10:00 AM - 11:00 AM` produces `08:00 AM - 11:00 AM` and `3 hrs (180 min)`.
   - The Booking Summary updates live with Branch, Date, Time range, Total Duration, and minimum Capacity Availability (`min(remaining) / max_appointments_per_hour`).
4. **Nonconsecutive Validation:**
   - Selecting checkboxes with a gap (e.g. `08:00` and `10:00` without `09:00`) displays an inline alert (`Selected hourly intervals must be consecutive without gaps.`) and disables `Save Appointment`.
   - Backend also rejects nonconsecutive arrays cleanly with `422 NONCONSECUTIVE_SLOTS`.

## Editing & Rescheduling

1. Clicking **Reschedule** from `AppointmentQuickView` opens the drawer pre-populating date, branch, doctor, and all matching consecutive checkboxes across `[scheduled_start_at, scheduled_end_at)`.
2. Rescheduling is blocked in QuickView for completed and active-visit statuses (`completed`, `checked_in`, `seated`, `in_progress`, `in_treatment`, `in_chair`) and enforces optimistic concurrency via `expected_revision` and `Idempotency-Key`.
3. Changing hours, date, doctor (after unlocking Reassign for non-doctor roles), or branch validates target availability atomically while releasing source hours in the same `DB::transaction`.
