# DENTRA Notification Reliability Architecture

**Date:** 2026-12-05

---

## 1. End-to-End Guarantees Verified in Code & Tests

1. **Post-Commit Dispatch (`DB::afterCommit()`):** `TransactionalEmailService` dispatches `SendClinicTransactionalEmailJob` only after the enclosing database transaction commits, preventing phantom emails on rolled-back appointments, payments, or clinical visits.
2. **Idempotency & Atomic Lease Guard:** `NotificationDelivery` tracks `idempotency_key`, `claim_token`, and `lease_expires_at` (5-minute lease). All three transactional email jobs (`SendClinicTransactionalEmailJob`, `SendAppointmentConfirmationEmailJob`, `SendStaffPasswordResetEmailJob`) claim deliveries atomically via `NotificationDelivery::claimForDispatch()`, which refuses to re-claim `sent`, `delivered`, `failed_terminal`, actively leased `processing` rows, or `failed_retryable` rows whose backoff or 3-attempt limit has not cleared. `EvaluateRemindersJob` still evaluates due reminders via `ReminderEngineInterface` without duplicating existing reminder deliveries.
   - *Retry coupling:* `SendAppointmentConfirmationEmailJob` and `SendStaffPasswordResetEmailJob` rethrow on failure and declare `backoff(): 60` so Laravel's retry lands after the 60s `failed_retryable` lease; `SendClinicTransactionalEmailJob` does not rethrow, so its `failed_retryable` rows are not retried automatically by that job.
   - *Limitation:* Application-level idempotency cannot guarantee strict exactly-once SMTP delivery if a worker crashes *after* SMTP `250 OK` acceptance and *before* `markSent()` persists to MySQL (the lease will expire and a retry could re-send unless the SMTP/API provider supports server-side idempotency keys).
   - *Confirmed vs. Unverified:* Verified in local PHPUnit (`EmailJobIdempotencyTest`, `OperationalEmailDeliveryPolicyTest`); live Site4Now SMTP AUTH, DKIM signing, and inbox delivery remain unverified until an approved controlled single-recipient test runs (see `SENDER-DOMAIN-AUTHENTICATION.md` and `EMAIL-OPERATIONS-RUNBOOK.md`).
3. **Tenant Isolation:** `SendClinicTransactionalEmailJob` claims its delivery through `NotificationDelivery::claimForDispatch($deliveryId, $tenantId)`, whose conditional `UPDATE` is scoped by `tenant_id` and sets `TenantContext` strictly from the persisted `tenant_id` for the duration of the job, restoring the prior context in `finally`.
4. **Encrypted Queue Payloads (`ShouldBeEncrypted`):** Job arguments (including recipient email) are encrypted in Redis.
5. **Retry & Terminal Failure Semantics:**
   - Invalid recipient format (`! filter_var(..., FILTER_VALIDATE_EMAIL)`): immediately `failed_terminal` (no retries).
   - Blocked by staging policy (`$sentMessage === null`): immediately `failed_terminal` (`Outbound email blocked by staging recipient safelist.`).
   - Transient SMTP/transport exceptions: `markFailedRetryable(..., backoffSeconds: 60)` up to 3 attempts, then `markFailedTerminal(...)`.
   - Errors logged to `SecurityAuditService` redact email addresses (`[REDACTED_EMAIL]`).
6. **Worker & Scheduler Parity:** `docker-compose.dokploy.yml` passes identical `MAIL_*` and `MAIL_DELIVERY_MODE` variables to `dentra_staging_app`, `dentra_staging_worker`, and `dentra_staging_scheduler`.
7. **Clinical Safety:** Notification exceptions are caught inside `SendClinicTransactionalEmailJob::handle()` and never corrupt appointment, payment, or clinical records.
