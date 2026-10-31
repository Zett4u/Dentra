# S1-07.1D Gate G — Security, Tenant Isolation & Stream Authorization Matrix

## 1. Security Architecture & Threat Model

The real-time calendar subsystem exposes two endpoints:
- `GET /app/calendar/stream` (Long-lived SSE transport)
- `GET /app/calendar/stream/status` (Lightweight JSON probe for fallback polling)

Both endpoints are protected by fail-closed authorization filters and continuous in-stream re-evaluation.

---

## 2. Authorization Matrix Verification

Tested empirically in `tests/Feature/Appointment/RealtimeCalendarTest.php`:

| Test Vector | Request Context | Expected Response | Enforced Invariant | Result |
| :--- | :--- | :--- | :--- | :--- |
| **Unauthenticated** | Guest without valid session | `302 /login` or `401 Unauthorized` | Fail-closed authentication guard | **PASS** |
| **Patient Role** | Authenticated user with role `patient` | `403 UNAUTHORIZED_CAPABILITY` | Only authorized staff/doctors can view calendar stream | **PASS** |
| **Unassigned Branch Staff** | Active staff member not assigned to requested branch | `403 UNAUTHORIZED_CAPABILITY` | Multi-branch tenant data isolation | **PASS** |
| **Cross-Tenant Actor** | User belonging to Tenant A attempting to access Tenant B | `404 Not Found` or `403 Forbidden` | Absolute multi-tenant isolation | **PASS** |
| **Forged Query Parameters**| Client passes `?tenant_id=999&branch_id=888` | Ignored; server derives context from authenticated session | Server-authoritative context derivation | **PASS** |
| **Revoked Mid-Stream** | User status changed to `suspended` while stream open | Stream terminates; emits `calendar.unauthorized` | Mid-stream authorization re-evaluation every 3s | **PASS** |
| **Session Expired** | Database session deleted or exceeds idle lifetime | Stream terminates immediately | Live database session check | **PASS** |

---

## 3. Privacy Integrity & Zero PHI Leakage

### Endpoint Probe Sanitization (`/app/calendar/stream/status`)
- Returns strictly: `{"ok": true, "cursor": 142}`
- Header: `Cache-Control: no-store, private`
- **Zero internal channel names, queue names, tenant keys, or clinician IDs leaked**.

### Event Stream Payload Sanitization
- Payloads contain strictly:
  `{"event_id": "142", "change": "appointment.rescheduled", "appointment_id": 99, "revision": 3, "previous_date": "2026-11-04", "change_date": "2026-11-06", "dentist_user_id": 10}`
- **Zero patient names, phone numbers, email addresses, diagnosis details, or medical notes are transmitted via SSE**.
- Full patient details are fetched by the browser through the authenticated, encrypted REST API `/app/calendar/events` with tenant and role ACL checks.
