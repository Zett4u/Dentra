# API Contracts & Migration Notes

## Migrations

- `database/migrations/2026_12_04_000001_add_branch_scheduling_capacity_settings.php`
  - **Additive only** (zero destructive drops, safe backward defaults):
    - `branches`: `max_appointments_per_hour` (default `3`), `default_appointment_duration_minutes` (default `60`), `booking_interval_minutes` (default `60`), `min_advance_booking_minutes` (default `0`), `max_booking_horizon_days` (default `365`), `blocked_dates` (nullable JSON).
    - `appointments`: `duration_minutes` (default `60`), index `idx_appt_branch_range`.

## Endpoints Extended

1. **`GET /app/calendar/slots?dentist_user_id={id}&appointment_day={YYYY-MM-DD}&branch_id={id?}&exclude_appointment_id={id?}`**
   - Slot items now include `capacity`, `used`, `remaining`, `duration_minutes`, `hour_key`, and `conflict_reason` (`'branch_capacity_full'`, `'dentist_booked'`, `'lead_time_restricted'`).
   - Top-level `data` includes `branch_config` (`max_appointments_per_hour`, `default_appointment_duration_minutes`, `booking_interval_minutes`, `min_advance_booking_minutes`, `max_booking_horizon_days`), `hourly_capacity`, and `blocked_reason`.
2. **`GET /app/calendar/capacity?appointment_day={YYYY-MM-DD}&branch_id={id?}&exclude_appointment_id={id?}`**
   - Returns branch-wide per-hour usage/remaining map (`hours`), `is_day_open`, `is_blocked`, and `max_appointments_per_hour`. Enforces tenant & branch membership authorization (`404` on foreign-tenant branch, `403` on unauthorized branch).
3. **`POST /app/appointments` & `PATCH /app/appointments/{appointment}/reschedule`**
   - Accept optional `selected_slots: string[]` (consecutive `HH:MM:SS` or `HH:MM`), `duration_minutes: int`, `branch_id: int`, and `dentist_user_id: int` (reschedule), alongside existing `selected_slot` for full backward compatibility.
   - Return `422 NONCONSECUTIVE_SLOTS` on gapped `selected_slots` and `409 branch_hourly_capacity_exceeded` when any spanned hour exceeds capacity.
4. **`POST /app/foundation/branches` & `PATCH /app/foundation/branches/{branchId}`**
   - Persist and validate `max_appointments_per_hour`, `default_appointment_duration_minutes`, `booking_interval_minutes`, `min_advance_booking_minutes`, `max_booking_horizon_days`, and `blocked_dates`.
