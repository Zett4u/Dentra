# S1-07.2 Open-Time Appointments & Walk-In Intake — Security & Privacy Architecture

## 1. Compliance with Philippine Data Privacy Act (RA 10173) & Healthcare Security Standards

Phase S1-07.2 strictly complies with DENTRA V2 security baselines, ensuring zero leak of Protected Health Information (PHI) across outbox events, SSE streams, log entries, and client responses.

---

## 2. Security Boundaries & Enforcement

### 2.1 Multi-Tenant Isolation
- The `WalkInIntake` model enforces `BelongsToTenant` and global `TenantScope`.
- Queries attempt to cross tenant boundaries are immediately blocked, returning HTTP 404 (preventing entity existence discovery).
- Direct foreign keys on `tenants` and `branches` with cascading deletes ensure referential isolation.

### 2.2 Branch Authorization
- Walk-in registration requests require `X-Branch-Id` header matching the active branch membership.
- Receptionists or staff members from another branch attempting to register arrivals for an unauthorized branch receive HTTP 403 `BRANCH_ACCESS_DENIED`.

### 2.3 Verified Doctor Credentialing
- Open-time appointments assigned to a dentist require that the dentist's profile has `verification_status = 'verified'`.
- Unverified or suspended dentists cannot receive open-time bookings (HTTP 422 `DENTIST_NOT_VERIFIED`).
- Walk-in intakes allow `preferred_dentist_user_id` to be null ("Any available / Unassigned"), preventing clinical bottlenecks when patients arrive without a specific doctor preference.

### 2.4 Zero-PHI Audit Logging & SSE Payload Privacy
- Audit logs emitted via `SecurityAuditService` record:
  - `action`: `'appointment.created'` or `'walk_in.arrival_registered'`
  - `tenant_id`, `branch_id`, `user_id`
  - Synthetic identifiers: `appointment_id`, `patient_id`, `walk_in_id`
  - Zero patient names, phone numbers, email addresses, or clinical chart numbers.
- SSE outbox events (`calendar_change_events`) contain only entity metadata:
  ```json
  {
      "event_id": 482,
      "change_type": "walk_in.registered",
      "tenant_id": 1,
      "branch_id": 1,
      "entity_id": 105,
      "timestamp": "2026-10-31T12:40:00Z"
  }
  ```
  The client initiates an authenticated REST refetch to retrieve updated authorized records.

### 2.5 Subscription Boundary Enforcement
- Expired or suspended tenant subscriptions enter read-only mode.
- Requests to create open-time appointments or register walk-in arrivals are rejected at the form request layer with HTTP 403 (`CapabilityResolver::can('appointments.create')` returns false).
