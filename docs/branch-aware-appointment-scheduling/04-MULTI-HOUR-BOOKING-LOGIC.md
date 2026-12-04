# 04 — Multi-Hour Consecutive Booking Logic

## Slot Normalization and Gap Rejection

`BranchCapacityService::resolveSelectedTimeRange()` supports both single-slot selection (`selected_slot`) and multi-interval selection (`selected_slots[]` with optional `duration_minutes`):

1. Normalizes selected times (`HH:MM` -> `HH:MM:00`), deduplicates, and sorts chronologically in the active branch timezone.
2. Verifies consecutive ordering against the step interval (`doctorSlotDurationMinutes` when supplied, otherwise `$branch->getBookingIntervalMinutes()`). Any non-consecutive gap returns `422 NONCONSECUTIVE_SLOTS` (`"Selected time intervals must be consecutive with no gaps."`).
3. Computes continuous `start_dt`, `end_dt`, and `duration_minutes` (e.g., three consecutive 60-minute slots from `09:00` to `12:00` produce `180` minutes).

## Cross-Hour Capacity Enforcement

- When creating or rescheduling a multi-hour appointment (e.g., `09:00–12:00`), `evaluateIntervalCapacity()` and `lockBranchAndAssertHourlyCapacity()` check every hourly bucket spanned by `[start_dt, end_dt)`.
- If `09:00–10:00` has `2/2 remaining`, `10:00–11:00` has `1/2 remaining`, and `11:00–12:00` has `0/2 remaining`, the multi-hour booking is rejected atomically inside the database transaction with `409 branch_hourly_capacity_exceeded` and leaves all bookings unmutated.
- Half-open interval checks ensure adjacent back-to-back boundaries (e.g. `09:00–10:00` and `10:00–11:00`) do not double-count across boundary minutes, while partial-hour overlaps (e.g. `09:30–10:30`) consume capacity in both `09:00–10:00` and `10:00–11:00`.

## Frontend Multi-Slot Experience

In `resources/js/Pages/Appointments/CreateAppointmentModal.tsx`:

- Each available interval displays its remaining branch capacity pill (`X / Y remaining`).
- Selecting consecutive intervals highlights the contiguous block and live-updates the `APPOINTMENT PREVIEW` panel (`Time`, `Total Duration`, e.g. `3 hrs (180 min)`, and bottleneck `Capacity Availability`).
- Selecting a non-contiguous slot displays clear validation feedback without silently stitching gaps.
