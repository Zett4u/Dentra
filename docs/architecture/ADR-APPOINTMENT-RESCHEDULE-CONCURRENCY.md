# Architecture Decision Record: Appointment Rescheduling Concurrency Control

## Status
Accepted

## Context
When multiple receptionists or dental assistants interact with the clinic calendar concurrently, two users may simultaneously attempt to drag appointments into the same time slot, or reschedule an appointment that another user has already modified or cancelled. Without strict concurrency controls, double bookings or silent data overwrites can occur.

Options considered:
1. **Frontend-Only Optimistic Checks**:
   - Disallowed: The server is the sole clinical authority; frontend checks can be bypassed or race.
2. **Pessimistic Table Locks**:
   - Causes excessive lock contention and blocks unrelated appointment queries across the clinic.
3. **Optimistic Revision Check + Row-Level Locking (`FOR UPDATE`)**:
   - Combines a versioned revision counter (`revision` on `appointments`) with row-level locks on the target appointment and atomic availability checks within an ACID database transaction.

## Decision
Implement a hybrid **Optimistic Concurrency + Transactional Row Lock** model in `RescheduleAppointmentAction`:
1. The client sends `expected_revision` with the reschedule request.
2. The backend acquires a row lock (`lockForUpdate()`) on the specific appointment record.
3. If `appointment.revision != expected_revision`, the transaction aborts immediately with `HTTP 409 Conflict` (`STALE_REVISION`).
4. An overlap query checks the target doctor's schedule within the locked transaction. If occupied, it aborts with `HTTP 422 Unprocessable Entity` (`SLOT_CONFLICT`).
5. On success, `revision` is incremented, changes are committed, and an outbox event is persisted.

## Consequences
- Guaranteed prevention of double-booking under high concurrent load.
- Immediate deterministic rejection of stale edits with automatic event rollback in the UI.
- Comprehensive security audit log generated for every successful or rejected reschedule attempt.

