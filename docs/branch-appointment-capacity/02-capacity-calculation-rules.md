# Capacity Calculation & Overlap Algorithm

## Interval Representation

Timed appointments use half-open timestamps **`[scheduled_start_at, scheduled_end_at)`** stored in the branch timezone.

An appointment `[A_start, A_end)` overlaps an hourly bucket `[H_start, H_end)` if and only if:

```text
A_start < H_end  AND  A_end > H_start
```

### Boundary Guarantees

- Adjacent appointments such as `08:00–09:00` and `09:00–10:00` do **not** overlap the adjacent hour (`09:00 > 09:00` is false; `09:00 < 09:00` is false).
- A 3-hour appointment (`08:00–11:00`) overlaps three hourly buckets: `[08:00, 09:00)`, `[09:00, 10:00)`, and `[10:00, 11:00)`, consuming `1` capacity unit in each bucket while leaving `[11:00, 12:00)` untouched.
- Partial-hour appointments (for example `08:30–10:00` or `09:30–10:00`) count against every hourly bucket they intersect.

## Capacity-Consuming Statuses

`Appointment::CAPACITY_CONSUMING_STATUSES`:
- `pending_confirmation`
- `confirmed`
- `checked_in`
- `seated`
- `needs_reschedule`

Statuses that **release or do not consume** capacity:
- `cancelled`
- `no_show`
- `completed`

## Edit & Reschedule Self-Exclusion

When editing or rescheduling appointment `#id`, `BranchCapacityService` passes `excludeAppointmentId = $id` so the appointment's own previous slot does not count against its updated window, while validating all newly overlapped hours atomically before committing.
