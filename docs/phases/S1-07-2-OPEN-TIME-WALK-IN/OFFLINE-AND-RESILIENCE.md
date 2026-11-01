# S1-07.2 Open-Time Appointments & Walk-In Intake — Offline & Resilience Architecture

## 1. Resilience & High-Availability Safeguards

The clinic reception environment requires robust error handling, rapid recovery from transient network disconnects, and strict protection against accidental double submissions.

---

## 2. Technical Mechanisms

### 2.1 Idempotent Intake Registration
- Clients generate a unique UUID v4 `idempotency_key` when opening the intake drawer.
- The `walk_in_intakes` table enforces a database-level unique constraint on `(tenant_id, idempotency_key)`.
- If a network retry occurs or the receptionist double-clicks the submit button, the database catches the duplicate key and returns the already-created record with HTTP 201 without creating duplicate clinic visits.

### 2.2 Transactional Integrity
- Both `CreateOpenTimeAppointmentAction` and `RegisterWalkInArrivalAction` execute inside atomic database transactions (`DB::transaction`).
- The duplicate check utilizes pessimistic locking (`lockForUpdate`) where necessary to prevent race conditions during concurrent arrivals.

### 2.3 SSE Reconnection & Gap Recovery
- Walk-in arrival events emitted through `CalendarChangePublisher` write to MySQL outbox table `calendar_change_events` and publish to Redis Pub/Sub.
- If the browser loses connectivity (e.g. tablet sleep or Wi-Fi roaming), upon reconnecting the client passes `Last-Event-ID`.
- The server replays missed changes up to 200 events; if the disconnect exceeds the buffer window, the server dispatches a `resync` signal forcing a pristine REST feed refresh.
