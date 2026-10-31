# S1-07.1 Appointment Foundation — Security & Privacy Architecture

## 1. Multi-Tenant and Branch Isolation

- **Fail-Closed Context**: All appointment operations require resolved `TenantContext` and `BranchContext`. Any request with missing or mismatched context aborts immediately with 403.
- **Cross-Tenant Prevention**: Patient IDs and Dentist IDs are strictly resolved within the caller's active tenant (`where('tenant_id', $tenantId)`). If an actor supplies a patient ID from another tenant, a 404 response is returned to avoid leaking existence.
- **Branch Enforcement**: Staff members cannot book appointments for branches they are not assigned to unless they possess verified `isOrgAdminBypass`.
- **Dentist Verification Check**: Appointments can only be booked for dentists holding active verified credentials in `dentist_profiles` (`verification_status = 'verified'` and `status = 'active'`). Unverified, suspended, or revoked dentists are rejected with 422.

---

## 2. Concurrency & Double-Booking Prevention

- **Transactional Row Locking**:
  ```php
  DentistProfile::where('tenant_id', $tenantId)
      ->where('user_id', $dentistUserId)
      ->lockForUpdate()
      ->first();
  ```
  This guarantees strict mutual exclusion across concurrent PHP workers attempting to schedule for the same practitioner simultaneously.
- **Half-Open Interval Overlap Arithmetic**:
  Two intervals $[S_1, E_1)$ and $[S_2, E_2)$ conflict if and only if:
  $$S_1 < E_2 \land E_1 > S_2$$
  The SQL validation condition:
  ```sql
  WHERE dentist_user_id = ?
    AND status NOT IN ('cancelled', 'no_show')
    AND scheduled_start_at < ?
    AND scheduled_end_at > ?
  ```
  prevents overlapping bookings regardless of varying durations or concurrent worker submissions. Conflicting attempts return HTTP 409 `overlapping_appointment`.
- **Patient-Day Collision Prevention**:
  A patient is restricted to one active appointment per day. Attempting to book a second appointment on the same calendar day returns HTTP 409 `duplicate_appointment`.

---

## 3. PHI Minimization & Audit Trail Integrity

- **Structured Security Event**: Emits `appointment.created` via `SecurityAuditService::logSecurityEvent(...)`.
- **Zero Plaintext PHI in Audit Trail**:
  The audit log context explicitly excludes patient names, birth dates, phone numbers, email addresses, and clinical notes. The logged payload contains strictly non-sensitive relational identifiers and ISO 8601 timestamps:
  ```json
  {
      "appointment_id": 501,
      "tenant_id": 1,
      "branch_id": 1,
      "dentist_user_id": 10,
      "patient_id": 101,
      "scheduling_type": "fixed_one_hour",
      "appointment_day": "2026-11-04",
      "scheduled_start_at": "2026-11-04 09:00:00",
      "scheduled_end_at": "2026-11-04 10:00:00"
  }
  ```
- **OWASP ASVS / ISO 27001 Compliance**: Conforms to ISO 27001:2022 A.8.15 and ASVS 5.0.x L2/L3 audit requirements.
