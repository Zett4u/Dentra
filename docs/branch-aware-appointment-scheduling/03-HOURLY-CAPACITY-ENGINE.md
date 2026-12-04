# 03 — Per-Branch Hourly Capacity Engine

## Core Service

Hourly capacity accounting and enforcement are implemented in `App\Domains\Appointment\Services\BranchCapacityService`:

- **`getHourlyIntervalsForRange(start, end, timezone)`**: Splits `[start, end)` into half-open wall-clock hourly buckets (`HH:00` to `HH+1:00`) using strict overlap semantics (`apptStart < hourEnd && apptEnd > hourStart`).
- **`getBranchDayHourlyCapacity(branch, appointmentDay, excludeAppointmentId, lockRows)`**: Returns branch open/closed status, blocked date state, branch timezone, configured `max_appointments_per_hour`, and per-hour `used`, `capacity`, `remaining`, and `available` counts for that branch only.
- **`evaluateIntervalCapacity(branch, startDt, endDt, excludeAppointmentId, lockRows)`**: Computes `max_used`, bottleneck `remaining`, `available`, and per-hour bucket breakdown across every hour touched by a single-hour or multi-hour booking.
- **`lockBranchAndAssertHourlyCapacity(tenantId, branchId, startDt, endDt, excludeAppointmentId)`**: Runs inside `DB::transaction()`, acquires a row-level `lockForUpdate()` on the target `Branch` and overlapping `Appointment` rows, validates blocked dates/horizon/advance notice rules, and throws `409 Conflict` (`error: 'branch_hourly_capacity_exceeded'`) if any spanned hourly bucket is full.

## Status Filtering (`CAPACITY_CONSUMING_STATUSES`)

In `App\Models\Appointment`:

```php
public const CAPACITY_CONSUMING_STATUSES = [
    'pending_confirmation',
    'confirmed',
    'checked_in',
    'seated',
    'needs_reschedule',
];
```

Appointments marked `cancelled`, `no_show`, or `completed` do not consume branch hourly capacity.

## Rescheduling & Existing Appointment Preservation

- Editing or rescheduling passes `$excludeAppointmentId` so an appointment never counts against its own existing slot usage while validating the target time window.
- Reducing a branch's `max_appointments_per_hour` setting prevents new bookings once usage meets or exceeds the lower limit without mutating or deleting already-scheduled appointments.
