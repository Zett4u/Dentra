# S1-07.3 Security and Privacy — Appointment Status Lifecycle Management

## 1. Multi-Tenant Authorization & Isolation
- **Tenant Context**: All appointment queries enforce tenant scoping via `Appointment::where('tenant_id', $tenantContext->tenantId)`. Cross-tenant status manipulation returns `404 Not Found`, preventing existence probing or cross-tenant data leakage.
- **Branch Context**: Staff can only manage status for appointments assigned to their active physical branch (`branch_id`). Cross-branch status manipulation returns `403 Forbidden`.
- **Subscription Guard**: Read-only subscription states (e.g., past due or expired) block all lifecycle status transitions with `403 Forbidden` (`SUBSCRIPTION_READ_ONLY`).

## 2. Protected Health Information (PHI / IIHI) Governance & Data Boundary

### A. Database Storage Classification (Individually Identifiable Health Information)
- Under HIPAA Privacy Rule (45 CFR § 164.514) and the Philippine Data Privacy Act of 2012 (RA 10173), clinical reason codes (e.g., `patient_illness`) and staff operational cancellation/no-show notes stored in `appointment_status_histories` constitute **Individually Identifiable Health Information (IIHI / PHI)** because they are directly linked via foreign key (`appointment_id`) to an identifiable patient record.
- **Protections Applied**:
  - Strictly guarded inside MySQL behind tenant and branch row-level isolation.
  - Accessible only to authorized clinical staff and receptionists with authenticated branch capabilities (`appointments.manage_status`).
  - Strict data minimization: no raw patient identifiers (names, contact numbers, diagnoses) are duplicated into the audit ledger table.

### B. Filesystem Logs & Real-Time Broadcasts (Strict Zero-PHI Boundary)
- **Application & Security Audit Logs (`storage/logs/`, `SecurityAuditService`)**:
  - Enforce a strict **Zero-PHI policy**.
  - Log records transmit strictly opaque identifiers: `actor_id`, `actor_type`, `tenant_id`, `branch_id`, `appointment_id`, `from_status`, `to_status`, `revision`, and `ip_address`.
  - Clinical reason codes, patient names, and free-text cancellation notes are completely redacted/excluded from application log files.
- **Server-Sent Events (`GET /app/calendar/stream`)**:
  - `CalendarChangePublisher` events (`appointment.confirmed`, `appointment.cancelled`, `appointment.no_show`) transmit strictly minimal payload: `appointment_id`, `status`, `revision`, `branch_id`, and `actor_id`.
  - Zero PHI is transmitted over SSE event streams, preventing passive eavesdropping on real-time channels.

## 3. Concurrency & Replay Attack Defense
- **Optimistic Locking**: Every mutation requires matching `expected_revision`. Stale client requests receive `409 Conflict` (`OPTIMISTIC_LOCK_CONFLICT`), preventing concurrent staff from overwriting status transitions or overwriting a newer reschedule with a stale status change.
- **Idempotency Protection**:
  - Repeated POST requests bearing an identical `Idempotency-Key` and matching payload are resolved from the idempotency cache, returning the previously committed 200 outcome without re-executing state transitions or generating redundant audit entries.
  - Reusing an `Idempotency-Key` with a different payload is rejected with `422 Unprocessable Entity` (`IDEMPOTENCY_KEY_REUSED`).
  - Independent non-idempotent attempts to mutate an already-cancelled or terminal appointment return `422 Unprocessable Entity` (`TERMINAL_STATUS_MUTATION_DENIED`).
