# DENTRA Notification Reliability Architecture

**Date:** 2026-12-05

---

## 1. End-to-End Guarantees Verified in Code & Tests

1. **Post-Commit Dispatch (`DB::afterCommit()`):** `TransactionalEmailService` dispatches `SendClinicTransactionalEmailJob` only after the enclosing database transaction commits, preventing phantom emails on rolled-back appointments, payments, or clinical visits.
2. **Idempotency & Duplicate Prevention:** `NotificationDelivery` tracks `idempotency_key`, `claim_token`, and `lease_expires_at` (5-minute lease). `EvaluateRemindersJob` evaluates due reminders via `ReminderEngineInterface` without duplicating existing reminder deliveries.
3. **Tenant Isolation:** `SendClinicTransactionalEmailJob` scopes `NotificationDelivery::withoutGlobalScopes()->where('tenant_id', $this->tenantId)->where('id', $this->deliveryId)` and sets `TenantContext` strictly from the persisted `tenant_id` for the duration of the job, restoring the prior context in `finally`.
4. **Encrypted Queue Payloads (`ShouldBeEncrypted`):** Job arguments (including recipient email) are encrypted in Redis.
5. **Retry & Terminal Failure Semantics:**
   - Invalid recipient format (`! filter_var(..., FILTER_VALIDATE_EMAIL)`): immediately `failed_terminal` (no retries).
   - Blocked by staging policy (`$sentMessage === null`): immediately `failed_terminal` (`Outbound email blocked by staging recipient safelist.`).
   - Transient SMTP/transport exceptions: `markFailedRetryable(..., backoffSeconds: 60)` up to 3 attempts, then `markFailedTerminal(...)`.
   - Errors logged to `SecurityAuditService` redact email addresses (`[REDACTED_EMAIL]`).
6. **Worker & Scheduler Parity:** `docker-compose.dokploy.yml` passes identical `MAIL_*` and `MAIL_DELIVERY_MODE` variables to `dentra_staging_app`, `dentra_staging_worker`, and `dentra_staging_scheduler`.
7. **Clinical Safety:** Notification exceptions are caught inside `SendClinicTransactionalEmailJob::handle()` and never corrupt appointment, payment, or clinical records.
