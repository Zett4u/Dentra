# ADR-007: Calendar Concurrency Control, Real-Time SSE Transport, and Worker Capacity Hardening
**Date:** 2026-10-31  
**Status:** Accepted (S1-07.1D Hardened)  
**Context:** S1-07.1C implementation review identified concurrency race windows, outbox invalidation gaps, and worker exhaustion vulnerabilities.

---

## 1. Concurrency Locking Architecture (Gate A)

### Context & Flaw Identified
In earlier versions, `RescheduleAppointmentAction` only acquired a row lock on the moving appointment (`Appointment::lockForUpdate()`). While this protected the individual appointment from concurrent edits, it failed to serialize two different appointments competing for the same vacant dentist time slot (Reschedule vs Create or Reschedule vs Reschedule), causing potential double-bookings.

### Decision
1. **Unified Resource Lock**: Both `CreateAppointmentAction` and `RescheduleAppointmentAction` acquire a strict row lock on the doctor's record (`DentistProfile::where('user_id', $dentistUserId)->lockForUpdate()`) prior to slot verification.
2. **Stable Lock Ordering**: In rescheduling:
   - Step 1: Lock the source appointment row: `Appointment::where('id', $id)->lockForUpdate()->firstOrFail()`.
   - Step 2: Validate initial appointment state (`status === 'scheduled'`, `type !== 'open_time'`).
   - Step 3: Validate optimistic concurrency revision (`appointment.revision === expected_revision`). Return `409 STALE_REVISION` on mismatch.
   - Step 4: Lock the dentist's profile row: `DentistProfile::where('user_id', $targetDentistUserId)->lockForUpdate()`.
3. **Deadlock Resilience**: Wrapped within `DB::transaction(callback, attempts: 3)` to cleanly handle transient MySQL deadlocks with automatic exponential retry.
4. **Half-Open Interval Check**: Overlap queries use `scheduled_start_at < $slotEnd && scheduled_end_at > $slotStart`, explicitly excluding `$appointment->id` during reschedules.

---

## 2. Real-Time SSE Transport & Worker Capacity Hardening (Gate B & Gate E)

### Flaw Identified in Original Claim
Original documentation claimed that "a 25-second SSE stream timeout prevents worker exhaustion." In practice, clients immediately reconnect via `EventSource`. On an 8-worker PHP host, 8 concurrent clients permanently monopolize all 8 workers, completely starving incoming HTTP mutations (`POST /app/appointments`).

### Hardened Architecture
1. **Strict Worker Slot Budget**:
   - `CALENDAR_SSE_MAX_STREAMS` is capped at 6 (on an 8-worker server), reserving at least 2 workers exclusively for transactional HTTP mutations and health probes.
   - Slot acquisition (`acquireSlots()`) uses Redis atomic counters with TTL leases.
2. **Graceful HTTP 503 Degradation**:
   - When the slot budget is exceeded, `/app/calendar/stream` immediately rejects new SSE streams with `HTTP 503 Service Unavailable` and `Retry-After: 5`.
   - Frontend clients cleanly catch the 503 and fall back to passive polling (interval fetch), preventing denial of service.
3. **High-Water Mark Outbox Retention**:
   - Outbox table `calendar_change_events` retains events for 2 hours, pruned periodically.
   - Clients disconnecting and reconnecting supply `Last-Event-ID`. The server replays missed events from the outbox.
   - If cursor is expired or invalid, server emits `calendar.resync` with directive `cursor_expired` or `cursor_unknown`, prompting an atomic client fetch.

---

## 3. Cross-Date Range and Doctor Invalidation (Gate D)

### Flaw Identified
Moving an appointment from Date A to Date B previously published only the new appointment details. Clients viewing Date A never refreshed, retaining the ghost appointment until a full page reload.

### Decision
Outbox schema extended via migration `2026_01_01_000038`:
- `previous_date`: Original date of rescheduled appointment (null on create).
- `change_date`: Target date of appointment.
- `dentist_user_id`: Target dentist's ID.
SSE clients evaluate range intersection `[activeRange.start, activeRange.end]` against both `previous_date` and `change_date`, and doctor filters against `dentist_user_id`, ensuring instant, targeted cache invalidation with zero wasted network requests.

---

## 4. Zero-PHI Streaming Compliance (Gate F & Gate G)

All SSE payloads and lightweight status probes remain strictly compliant with ISO 27001 and ASVS Level 2:
- Zero patient personal data (no names, emails, phone numbers, or clinical notes) is transmitted across the unauthenticated or streamed channels.
- Wire payload is limited to metadata: `{ "change_type": "rescheduled", "appointment_id": 42, "dentist_user_id": 10, "previous_date": "2026-10-15", "change_date": "2026-10-31", "revision": 2 }`.
