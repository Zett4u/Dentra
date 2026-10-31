# S1-07.1D Gate F — Idempotency Protection & Durable Clinical Audit Trail

## 1. Idempotency Key Specification & Replay Mechanics

Network flakiness, proxy retries, or double-clicking by a receptionist must never create duplicate appointments or apply double reschedule operations.

### Protocol Implementation
Both `POST /app/appointments` and `PATCH /app/appointments/{id}/reschedule` support client-supplied idempotency keys:

- **Header**: `Idempotency-Key: <UUIDv4>`
- **Database Table**: `appointment_idempotency_keys`
  - Columns: `tenant_id`, `user_id`, `idempotency_key`, `appointment_id`, `request_hash`, `created_at`
  - Unique Constraint: `UNIQUE (tenant_id, user_id, idempotency_key)`
- **Request Hash Verification**:
  To protect against key misuse (accidental reuse of an old key with a different payload), the server hashes the semantic parameters:
  ```php
  $requestHash = hash('sha256', implode('|', [
      $appointment->id, $appointmentDay, $scheduledStartAt, (int) $data['expected_revision'],
  ]));
  ```

### Replay Behavior
1. If the key exists and `request_hash` matches:
   The transaction returns the already-persisted appointment record with attribute `'idempotent_replay' => true`. No new mutation or outbox event is produced.
2. If the key exists but `request_hash` differs:
   Throws `422 IDEMPOTENCY_KEY_REUSED` ("Idempotency key was already used for a different request.").
3. If the key is new:
   The key is stored atomically in `appointment_idempotency_keys` within the same database transaction.

---

## 2. Durable Clinical Audit Trail (ASVS 5.0.x / ISO 27001 Compliance)

Every appointment mutation logs an auditable security event through `SecurityAuditService::logSecurityEvent()`.

### Strict Privacy & Zero-PHI Invariant
In accordance with OWASP ASVS 5.0.x and HIPAA/GDPR clinical privacy regulations:
- The audit payload contains strictly non-sensitive identifiers and timestamps: `appointment_id`, `tenant_id`, `branch_id`, `dentist_user_id`, `patient_id`, `scheduling_type`, `from_start_at`, `scheduled_start_at`, `from_revision`, `to_revision`.
- **Zero Patient Identifiers in Audit Plaintext**: No patient names, phone numbers, email addresses, diagnosis codes, or procedure notes are ever stored unencrypted in audit logs.
- Audit records commit synchronously within `DB::transaction()` so aborted requests leave zero phantom audit entries.
