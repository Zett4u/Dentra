# S1-07.3 Security and Privacy — Appointment Status Lifecycle Management

## 1. Multi-Tenant Authorization & Isolation
- **Tenant Context**: All appointment queries enforce tenant scoping via `Appointment::where('tenant_id', $tenantContext->tenantId)`. Cross-tenant status manipulation returns `404 Not Found`.
- **Branch Context**: Staff can only manage status for appointments assigned to their active physical branch (`branch_id`). Cross-branch status manipulation returns `403 Forbidden`.
- **Subscription Guard**: Read-only subscription states (e.g., past due or expired) block all lifecycle status transitions with `403 Forbidden` (`SUBSCRIPTION_READ_ONLY`).

## 2. Protected Health Information (PHI) Privacy Guard
- **Audit Table**: `appointment_status_histories` records strictly operational metadata: `(tenant_id, branch_id, appointment_id, from_status, to_status, actor_user_id, revision, reason_code, notes)`. It never logs patient chart numbers, full names, phone numbers, email addresses, or procedure clinical details.
- **SSE Events**: `CalendarChangePublisher` events (`appointment.confirmed`, `appointment.cancelled`, `appointment.no_show`) transmit strictly minimal payload: `appointment_id`, `status`, `revision`, `branch_id`, and `actor_id`.
- **Application Logs**: Monolog and Laravel log channels sanitize all HTTP request bodies; no clinical notes or patient identifiers appear in plaintext application log files.

## 3. Concurrency & Replay Attack Defense
- **Optimistic Locking**: Every mutation requires matching `expected_revision`. Stale client requests receive `409 Conflict`, preventing concurrent staff from overwriting status transitions.
- **Idempotency Protection**: Repeated POST requests bearing an identical `Idempotency-Key` are resolved from the idempotency cache without re-executing state transitions or creating duplicate audit rows.
