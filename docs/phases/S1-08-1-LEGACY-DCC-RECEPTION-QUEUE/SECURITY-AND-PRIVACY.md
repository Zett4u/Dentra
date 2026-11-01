# DENTRA V2 — S1-08-1 SECURITY, PRIVACY & CONCURRENCY AUDIT

## 1. Multi-Tenant Fail-Closed Isolation

- **Tenant Scoping**: All models (`QueueTicket`, `QueueTicketCounter`, `DentistStatusLog`, `QueueAssignmentLog`) utilize the `BelongsToTenant` trait and `TenantScope`. Any attempt to access models without an active tenant context fails closed with `RuntimeException`.
- **Branch Restriction**: Branch membership is strictly validated on all actions. A staff member or dentist belonging to Branch A1 cannot mutate, reassign, or call queue tickets belonging to Branch A2 without explicit branch membership.
- **Cross-Tenant Resistance**: Tested under adversarial cross-tenant requests. Queries strictly return HTTP 404 (preventing existence leaks) or HTTP 403 (forbidden).

---

## 2. Concurrency & Replay Protection

- **Atomic Sequence Numbering**: `QueueNumberService` utilizes MySQL `SELECT ... FOR UPDATE` on `queue_ticket_counters`. Race condition tests verified that concurrent check-ins for the same doctor yield sequential monotonic numbers (e.g. 1, 2) without gaps, duplicates, or counter drift.
- **Idempotency Replay**: Check-in requests accept an optional `idempotency_key`. Replaying the same key with the same payload returns the previously issued ticket with HTTP 200 (`already_queued => true`) without incrementing counters or creating duplicate rows.
- **Payload Collision Detection**: Reusing an idempotency key with a conflicting payload (different `patient_id` or `dentist_user_id`) is strictly rejected with HTTP 422 (`ValidationException`).
- **Atomic Reassignment Serialization**: Alternate dentist assignments use row-level locking and monotonic revision increments (`revision_before` -> `revision_after`).

---

## 3. Privacy & PHI Minimization

- **Real-Time Outbox Events**: `calendar_change_events` and SSE payload streams carry only non-sensitive operational identifiers:
  ```json
  {
    "id": 102,
    "change_type": "queue.ticket_created",
    "change_date": "2026-11-01",
    "queue_ticket_id": 45,
    "dentist_user_id": 8,
    "appointment_id": 23,
    "revision": 1
  }
  ```
  No patient names, mobile numbers, chart numbers, or diagnostic complaints are broadcast over SSE or stored in unencrypted change logs.
- **Front-Desk Data Minimization**: Frontend components display only necessary identification details (first name, last initial, queue code) for reception and waiting area contexts.

---

## 4. Clinical Safety Invariants

- **History Preservation**: In Legacy V1, when a doctor transitioned to `break_time`, current consultation records were deleted from `doctor_active_consultations`. In DENTRA V2, this vulnerability has been eradicated: consultations are safely paused or retained with timestamps; zero patient visits are ever deleted.
- **Preservation of Scheduled Dentist**: When an alternate dentist accommodates a patient (`AssignAlternateDentistAction`), `scheduled_dentist_user_id` is permanently preserved while `dentist_user_id` is updated to the attending doctor. This ensures accurate clinical scheduling audits and billing reconciliation.
- **Doctor Availability Enforcement**: A doctor on `rest_day` cannot be assigned to any queue ticket, and a doctor cannot switch to `rest_day` while an active consultation is in progress.

