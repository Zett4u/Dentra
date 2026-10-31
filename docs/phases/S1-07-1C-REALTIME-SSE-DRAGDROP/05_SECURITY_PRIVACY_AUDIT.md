# S1-07.1C Security & Clinical Privacy Audit

## 1. Zero-PHI Real-Time Streaming Audit
Under HIPAA and GDPR clinical compliance rules, notification channels must minimize protected health information:
- **SSE Stream Inspection**:
  - Payloads contain strictly: `event_id`, `change_type`, `appointment_id`, `dentist_user_id`, `change_date`, `revision`, `branch_id`.
  - Field audit: Zero patient names, phone numbers, email addresses, chart numbers, diagnoses, or procedure descriptions are transmitted across `/app/calendar/stream`.
- **Authorized Data Hydration**:
  - When the client receives a `calendar.changed` event, it executes an authenticated HTTP request (`GET /app/calendar/events?start=...&end=...`) via standard session cookies.
  - The endpoint enforces existing tenant filtering and data presentation masking.

## 2. Authentication & Authorization Enforcement
1. **HttpOnly Cookie Authorization**:
   - `EventSource` connections require the same-origin `dentra_session` cookie. Query-string bearer tokens and URL credentials are strictly forbidden.
2. **Fail-Closed Context**:
   - `CalendarStreamController` rejects connections where `TenantContext::current()` is null or unverified, returning `403 Forbidden`.
3. **Capability Resolution**:
   - Rescheduling mutations require `appointments.reschedule`.
   - Streaming requires `appointments.view` or `appointments.create`.
   - Revoked staff sessions are terminated automatically upon next stream handshake (<= 25s).

## 3. Audit Logging
Every appointment mutation emits a structured security audit log to `storage/logs/laravel.log`:
```json
{
  "timestamp": "2026-10-30T18:25:43+00:00",
  "actor_type": "user",
  "actor_id": 223,
  "tenant_id": 75,
  "action": "appointment.rescheduled",
  "resource_type": "appointment",
  "resource_id": 35,
  "ip_address": "172.21.0.1",
  "context": {
    "appointment_id": 35,
    "tenant_id": 75,
    "branch_id": 112,
    "dentist_user_id": 225,
    "patient_id": 87,
    "scheduling_type": "fixed_one_hour",
    "appointment_day": "2026-11-04",
    "from_start_at": "2026-11-04 11:00:00",
    "scheduled_start_at": "2026-11-04 14:00:00",
    "from_revision": 1,
    "to_revision": 2
  }
}
```

