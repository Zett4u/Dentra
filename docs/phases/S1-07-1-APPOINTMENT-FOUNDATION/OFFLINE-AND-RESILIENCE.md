# S1-07.1 Appointment Foundation — Offline & Resilience Architecture

## 1. Concurrency Resilience

- **Worker Serialization**: Under high traffic (e.g. clinic opening rush), multiple receptionists or automated systems attempting to book the same dentist are serialized via InnoDB row-level locking on `dentist_profiles`.
- **Database Deadlock Prevention**: Locking is performed in a fixed hierarchical order:
  1. `dentist_profiles` row
  2. `appointments` interval validation
  3. `appointments` insert
- **Atomicity**: The entire booking workflow is wrapped in `DB::transaction()`. In the event of a constraint violation or unexpected failure, all changes and audit mutations roll back completely, preventing orphaned records.

---

## 2. Subscription Expiration Resilience

- When a tenant subscription expires, the system automatically enters **Read-Only Mode**:
  - Staff and administrators can continue viewing existing appointments on the calendar.
  - Slot availability checking remains functional for viewing.
  - Write attempts (POST `/app/appointments`) fail closed with HTTP 403 `SUBSCRIPTION_EXPIRED_READ_ONLY` before any database mutation occurs.

---

## 3. Timezone & Clock Skew Resilience

- All appointment datetime values are resolved using the authoritative per-branch timezone (`Branch::getTimezone()`, defaulting to `'Asia/Manila'`).
- Availability interval calculations use explicit ISO format string comparison (`'Y-m-d H:i:s'`), preventing daylight savings, local machine clock offset, or microsecond truncation errors from causing booking collisions.
