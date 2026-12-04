# Branch Appointment Capacity Architecture Overview

## Objective

The DENTRA V2 Branch Management & Intelligent Appointment Capacity Engine extends the existing single-source calendar, appointment, clinical, queue, and online booking pipeline so clinics can:

1. Configure branch-level scheduling parameters (maximum appointments per hour, default appointment duration, booking interval step, minimum advance booking notice, maximum booking horizon days, operating schedule with breaks, and blocked dates / holidays).
2. Allow staff to book or edit appointments spanning one or more consecutive hourly intervals using an interactive checkbox selector with real-time per-hour capacity visibility.
3. Enforce branch hourly capacity atomically under concurrency across all entry points (Staff Calendar creation, Reschedule / Edit, Clinical Follow-Up completion, and Public Online Booking), alongside existing per-doctor non-overlap rules.

## System Extension Map (Single Scheduling Engine)

Rather than creating parallel scheduling tables, the capacity engine extends the existing transactional core:

- **Database Schema:**
  - `branches`: `max_appointments_per_hour` (unsigned small int, default `3`), `default_appointment_duration_minutes`, `booking_interval_minutes`, `min_advance_booking_minutes`, `max_booking_horizon_days`, `blocked_dates` (JSON).
  - `appointments`: `duration_minutes` (unsigned small int, default `60`) plus composite index `idx_appt_branch_range (tenant_id, branch_id, scheduling_type, status, scheduled_start_at, scheduled_end_at)`.
- **Core Domain Service:**
  - `App\Domains\Appointment\Services\BranchCapacityService`: Centralizes half-open hourly interval bucketing `[start, end)`, branch-level `lockForUpdate()` row serialization inside `DB::transaction`, validation of nonconsecutive slot arrays (`422 NONCONSECUTIVE_SLOTS`), lead time / horizon / blocked-date rule enforcement, and per-branch hourly capacity aggregation (`getBranchDayHourlyCapacity`).
- **Availability Engine:**
  - `App\Domains\Appointment\Services\DentistAvailabilityService`: Evaluates branch restrictions (`branch_holiday`, `beyond_booking_horizon`, `lead_time_restricted`), doctor availability, and branch hourly remaining counts (`capacity`, `used`, `remaining`, `conflict_reason: 'branch_capacity_full'`).
- **Entry Points Synchronized:**
  - `AppointmentCalendarController` (`GET /app/calendar`, `GET /app/calendar/slots`, `GET /app/calendar/capacity`, `POST /app/appointments`, `PATCH /app/appointments/{appointment}/reschedule`)
  - `CreateAppointmentAction` (single/multi-slot consecutive resolution, duration persistence, idempotency replay)
  - `RescheduleAppointmentAction` (multi-slot / duration edits excluding self, optional authorized doctor/branch reassignment, dual-branch calendar change outbox publication)
  - `CompleteClinicalEncounterAction` (follow-up scheduling inside transaction)
  - `PublicClinicWebsiteController` (online booking inside transaction)
