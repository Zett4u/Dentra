# Scheduling Data Architecture & Single Source of Truth

**Document:** `docs/quality-control/calendar-finalization/03-scheduling-data-architecture.md`  
**Scope:** Canonical data models, relational schema, concurrency control, and transactional boundaries for appointment scheduling in DENTRA V2.  

---

## 1. Single Source of Truth Verification

A critical requirement of DENTRA V2 is that **all scheduling operations must point to the canonical `appointments` table and reference authoritative patient and practitioner records**. No parallel scheduling tables or secondary calendar registries exist.

```
       ┌────────────────────────┐
       │      tenants           │
       └───────────┬────────────┘
                   │ 1:N
       ┌───────────▼────────────┐
       │      branches          │
       └───────────┬────────────┘
                   │ 1:N
       ┌───────────▼──────────────────────────────────────────────┐
       │                     appointments                         │
       ├──────────────────────────────────────────────────────────┤
       │ id (BIGINT PK)                                           │
       │ tenant_id (FK -> tenants.id)                             │
       │ branch_id (FK -> branches.id)                            │
       │ patient_id (FK -> patients.id)                           │
       │ dentist_user_id (FK -> users.id)                         │
       │ appointment_day (DATE 'YYYY-MM-DD')                      │
       │ scheduled_start_at (DATETIME NULLABLE)                   │
       │ scheduled_end_at (DATETIME NULLABLE)                     │
       │ scheduling_type (ENUM: 'fixed_one_hour', 'open_time')    │
       │ status (ENUM: 'pending_confirmation', 'confirmed', ...)  │
       │ revision (INT DEFAULT 1 - Optimistic Concurrency)        │
       │ purpose (VARCHAR 255)                                    │
       │ notes (TEXT)                                             │
       │ cancellation_reason (VARCHAR 100 NULLABLE)               │
       │ arrival_time (DATETIME NULLABLE)                         │
       │ completed_at (DATETIME NULLABLE)                         │
       │ created_at / updated_at (TIMESTAMP)                      │
       └──────┬────────────────────┬────────────────────┬─────────┘
              │                    │                    │
              ▼                    ▼                    ▼
     ┌─────────────────┐  ┌─────────────────┐  ┌─────────────────┐
     │    patients     │  │      users      │  │ patient_visits  │
     │  (Canonical PT) │  │   (Dentist/DR)  │  │(Encounter Link) │
     └─────────────────┘  └─────────────────┘  └─────────────────┘
```

---

## 2. Table Schemas & Foreign Keys

### 2.1 Canonical `appointments` Table
- `id`: Primary Key (Big Integer unsigned auto-increment).
- `tenant_id`: Multi-tenant isolation boundary. Indexed with `branch_id`.
- `branch_id`: Physical clinic branch context.
- `patient_id`: Foreign key referencing `patients.id`. Enforces referential integrity.
- `dentist_user_id`: Foreign key referencing `users.id` (practitioner).
- `appointment_day`: Date string (`YYYY-MM-DD`). Used for daily indexing and bucketing.
- `scheduled_start_at` / `scheduled_end_at`: Timestamp boundaries in the branch's local timezone.
- `scheduling_type`: Enums `fixed_one_hour` vs `open_time`.
- `status`: Canonical status string (`pending_confirmation`, `confirmed`, `checked_in`, `in_chair`, `completed`, `cancelled`, `no_show`).
- `revision`: Integer incremented on each update for optimistic locking.

### 2.2 Practitioner Schedules & Operating Hours
- `dentist_schedules`:
  - `tenant_id`, `branch_id`, `dentist_user_id`.
  - `mon_working`, `tue_working`, `wed_working`, `thu_working`, `fri_working`, `sat_working`, `sun_working` (Boolean).
  - `mon_start`, `mon_end`, ... (Time '09:00:00' to '17:00:00').
  - `lunch_start`, `lunch_end` (Time '12:00:00' to '13:00:00').
  - `slot_duration_minutes` (Default 60).
- `dentist_profiles`:
  - `tenant_id`, `user_id`.
  - `specialization`, `license_number`, `is_verified` (Boolean).
  - `leave_dates` (JSON array of unavailable dates `['2026-12-25', ...]`).

### 2.3 Tokens & Notification Delivery
- `appointment_tokens`:
  - `appointment_id`, `token_hash`, `token_type` (`confirm` | `reschedule`), `expires_at`, `used_at`.
  - Enforces single-use confirmation links and 60-second resend cooldowns.
- `calendar_change_events` (Transactional Outbox):
  - `tenant_id`, `branch_id`, `event_type` (`created` | `rescheduled` | `cancelled` | `status_changed`), `appointment_id`, `revision`.
  - Guarantees realtime calendar synchronization without race conditions.

---

## 3. Concurrency & Collision Prevention Architecture

### 3.1 Double-Booking Prevention Algorithm
To prevent concurrent users from booking or dragging two appointments into the same dentist time slot, DENTRA V2 executes a strict 2-tier concurrency lock:
1. **Tier 1 — Row-Level Pessimistic Lock (`SELECT ... FOR UPDATE`):**
   ```sql
   SELECT * FROM dentist_profiles 
   WHERE tenant_id = ? AND user_id = ? 
   FOR UPDATE;
   ```
   Locks the practitioner's scheduling context, ensuring sequential evaluation of conflicting bookings.
2. **Tier 2 — Interval Overlap Verification Under Lock:**
   ```sql
   SELECT id FROM appointments 
   WHERE tenant_id = ? 
     AND dentist_user_id = ? 
     AND id != ? 
     AND status IN ('pending_confirmation', 'confirmed', 'checked_in', 'in_chair')
     AND scheduled_start_at < ? 
     AND scheduled_end_at > ? 
   FOR UPDATE;
   ```
   If any row matches the half-open interval, the transaction immediately throws `overlapping_appointment` (HTTP 409) and rolls back.

### 3.2 Optimistic Revision Control
- Every appointment entity includes an integer `revision` (starting at 1).
- Frontend requests supply `expected_revision`.
- If `locked->revision !== data['expected_revision']`, the backend rejects the write with HTTP 409 (`STALE_REVISION`).
- The client receives the rejection, invokes `info.revert()`, and refreshes the calendar events.

---

## 4. Transactional Boundaries & After-Commit Email Notifications

A critical architectural guarantee: **patient emails must never be sent during drafts, uncommitted transactions, or aborted edits**.

```php
DB::transaction(function () use ($appointment, $data, $actor, ...) {
    // 1. Pessimistic locks
    // 2. Validate availability, operating hours, lunch break
    // 3. Update appointment record and increment revision
    $locked->update($updates);

    // 4. Invalidate obsolete tokens
    $tokenService->revokeActiveTokens($locked->id);

    // 5. Register after-commit callback for notifications
    DB::afterCommit(function () use ($locked, $tokenData, $tenantId) {
        SendAppointmentConfirmationEmailJob::dispatch(
            (int) $locked->id,
            (int) $tokenData['token_id'],
            (string) $tokenData['raw_token'],
            $tenantId
        );
    });

    // 6. Record outbox event inside same transaction
    $changePublisher->record(...);

    return $locked->fresh();
}, 3);
```

- If an exception occurs (e.g., deadlock, database timeout, or validation error), the transaction rolls back completely.
- Because the email job is registered in `DB::afterCommit`, the job is **only queued if and when the database successfully commits**.
