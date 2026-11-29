# DENTRA V2 — MILESTONE M3: EMAIL FAILURE RECOVERY & RESILIENCE REPORT
**Document:** `21_M3_EMAIL_FAILURE_RECOVERY_REPORT.md`  
**Milestone:** M3 — Asynchronous Email Delivery, Fault Tolerance & Disaster Recovery  
**Target Architecture:** Multi-Tenant Resilience (1,000 Clinics, Zero Message Loss)  
**Status:** COMPLETE ARCHITECTURAL ANALYSIS & AUDIT  

---

## 1. Resilience Philosophy & Fault Domain Separation

In enterprise healthcare practice management, transactional communications (e.g. appointment confirmations, follow-up recall reminders, billing payment receipts, password reset links) represent legally significant business events. A failure in an external mail delivery vendor (e.g., Mailgun, SendGrid, Amazon SES, or local Postfix) must never:
1. Roll back or abort clinical or financial transactions in the clinic database.
2. Silently discard patient notifications without leaving an actionable, auditable trail.
3. Allow duplicate notification delivery to patients due to network timeouts.
4. Block doctor or receptionist user interface workflows.

To achieve this, DENTRA V2 decouples **Transaction Commitment** from **Notification Transport** through the Transactional Outbox Pattern and deterministic recovery daemons.

---

## 2. Failure Mode Analysis & Recovery Matrix

| Scenario | Primary Impact | Immediate Behavior | Automated Recovery Mechanism | Final State |
|---|---|---|---|---|
| **F-01: SMTP Connection Timeout** (e.g. 30s hang) | Worker execution stalls up to socket timeout | Job catches `Throwable`, increments `attempt_count`, marks `status = 'failed_retryable'`, sets `lease_expires_at = now() + 60s`. Logs sanitized error. | When lease expires, `clinic:process-deliveries` claims row and re-executes. Worker retries up to 3 times with exponential backoff. | `delivered` on retry, or `failed_terminal` after 3 attempts. |
| **F-02: Redis Worker Crash Mid-Flight** | Job dropped while in memory | Outbox row remains in `status = 'processing'` with `lease_expires_at = now() + 5m`. | `clinic:process-deliveries` identifies stale lease (`status = 'processing' AND lease_expires_at < now()`), re-claims row with new UUID `claim_token`, and dispatches. | Re-executed safely; idempotency key prevents duplicate sends. |
| **F-03: Complete Redis Broker Outage** | Queue worker unable to receive dispatches | HTTP request writes domain state and `NotificationDelivery` row (`status = 'pending'`). `DB::afterCommit` fails or enqueuing errors are swallowed safely without aborting HTTP turns. | Once Redis or MySQL recovers, `clinic:process-deliveries` queries MySQL InnoDB directly, claims pending records, and drains the backlog. | 100% message recovery without data loss. |
| **F-04: Invalid Patient Email Format** (Hard Fail) | Address fails `FILTER_VALIDATE_EMAIL` | Identified prior to mail dispatch. `NotificationDelivery` immediately marked `status = 'failed_terminal'`, `delivery_outcome = 'confirmed_failed'`. | No retry attempted; avoids burning external provider reputation or throttling limits. Logged in audit trail. | `failed_terminal` |
| **F-05: Worker Concurrency & Race Conditions** | Multiple worker instances attempt to claim the same delivery batch | Both workers attempt batch update. | Atomic SQL UPDATE with unique UUID `claim_token`: `UPDATE notification_deliveries SET status='processing', claim_token=? ... WHERE status IN ('pending', 'failed_retryable') LIMIT ?`. Only the worker matching the exact `claim_token` processes rows. | Zero duplicate deliveries. |
| **F-06: Poison Pill Job (Repeated Worker Crash)** | Job triggers unrecoverable runtime crash | `attempt_count` increments on each execution attempt. | When `attempt_count >= 3`, marked `failed_terminal`. `last_error` populated with redacted diagnostic string. Dispatches `triggerChannelFallback` (SMS / Push fallback if configured). | `failed_terminal` with audit event. |

---

## 3. Atomic Batch Claiming & Lease Mechanism

The notification outbox worker (`clinic:process-deliveries` via `DeliveryExecutionService`) implements atomic SQL-level leasing to prevent race conditions across distributed Docker containers or horizontal worker replicas:

```sql
UPDATE notification_deliveries
SET status = 'processing',
    claim_token = :worker_uuid,
    processing_started_at = :now,
    lease_expires_at = :lease_expires_at
WHERE (status IN ('pending', 'failed_retryable') AND (lease_expires_at IS NULL OR lease_expires_at <= :now))
   OR (status = 'processing' AND lease_expires_at < :now)
ORDER BY id ASC
LIMIT :batch_size;
```

### Key Safety Guarantees:
1. **Atomic Assignment:** The database row is claimed and locked in a single atomic SQL statement.
2. **Opaque Claim Token:** Only the worker thread that successfully wrote its specific UUID `claim_token` is allowed to read and process those rows (`SELECT * WHERE claim_token = :worker_uuid`).
3. **Dead-Worker Stealing:** If a container is killed `SIGKILL` or suffers hardware failure while processing, its lease will expire within 60–300 seconds. Any healthy worker can then claim the abandoned row.
4. **Idempotency Fingerprinting:** Every delivery record carries a deterministic SHA-256 `idempotency_key` based on tenant, resource ID, event type, and revision. Duplicate events within the same window return the existing delivery record rather than generating duplicate emails.

---

## 4. Observability & Audit Logging

Every lifecycle transition is recorded in `security_audit_events`:
- **`email.transactional_dispatched`:** Logged when the email is accepted by the SMTP provider. Includes `message_id`, masked recipient, tenant ID, and delivery ID.
- **`email.transactional_failed`:** Logged on transient or terminal failure with sanitized error message (zero credentials, passwords, or raw email addresses).
- **`appointment.confirmation_email_dispatched`:** Logged when a patient confirmation token is delivered.
- **`staff.password_reset_dispatched`:** Logged when an administrative password reset link is issued.

The administrative health of the email subsystem can be monitored in real time via:
```bash
php artisan clinic:reconcile-queue --report-only
```
Which reports total deliveries, pending outbox backlog, retryable failures, and stale lease counts without mutating clinic data.
