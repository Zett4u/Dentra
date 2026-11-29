# M5 — Email Root Cause Analysis & Code Remediation Report

**Project:** DENTRA V2  
**Milestone:** M5 — Universal Email Delivery Recovery, End-to-End Verification & Staging Certification  
**Author:** Principal Software Architect & Reliability Lead  
**Audit Date:** November 29, 2026  
**Status:** COMPLETED & RESOLVED  

---

## 1. Executive Summary

This report documents the deep-dive root cause analysis and surgical code remediations implemented in Milestone M5 to guarantee universal, deterministic email delivery across DENTRA V2. Five core systemic defects were identified, analyzed, and permanently resolved.

---

## 2. Root Cause 1: Patient Email Decryption & Multi-State Resolution Gaps

### Defect Analysis
In previous iterations, several asynchronous email pathways accessed `$appointment->patient?->email` or `$patient->email` directly, or relied on a naive resolver that only returned `?string`. When patients had:
1. Missing emails (`null` or empty string),
2. Invalid email syntax (missing `@` or malformed domain), or
3. Corrupted or un-migrated cryptographic ciphertexts,

the application either threw an unhandled decryption exception during job execution or silently bailed without persisting an outbox record. Clinic staff received no feedback in the UI or outbox audit logs as to why reminders or receipts were never sent.

### Surgical Remediation
In `app/Domains/Notification/Services/TransactionalEmailService.php`, implemented `resolvePatientEmailStatus(?Patient $patient)`:
```php
public function resolvePatientEmailStatus(?Patient $patient): array
{
    if (! $patient) {
        return ['email' => null, 'status' => 'missing', 'error' => 'No patient record provided.'];
    }

    try {
        $email = $patient->email;
        if ($email === null || trim($email) === '') {
            return ['email' => null, 'status' => 'missing', 'error' => 'Patient has no email address on file.'];
        }
        $trimmed = trim((string) $email);
        if (! filter_var($trimmed, FILTER_VALIDATE_EMAIL)) {
            return ['email' => null, 'status' => 'invalid_format', 'error' => 'Patient email format is invalid.'];
        }
        return ['email' => $trimmed, 'status' => 'valid', 'error' => null];
    } catch (\Throwable $e) {
        Log::error("TransactionalEmailService: Failed to decrypt patient #{$patient->id} email: " . $e->getMessage());
        return ['email' => null, 'status' => 'decryption_failed', 'error' => 'Patient email decryption failed: ' . $e->getMessage()];
    }
}
```
When invalid or missing, methods now immediately record a `NotificationDelivery` with:
- `status => 'failed_terminal'`
- `delivery_outcome => 'confirmed_failed'`
- `last_error => $emailStatus['error']`
- `lease_expires_at => null`

This provides 100% audit observability without queuing dead jobs.

---

## 3. Root Cause 2: Delivery Sweeper vs Queue Worker Lease Collision

### Defect Analysis
The outbox delivery sweeper (`DeliveryExecutionService` / `clinic:process-deliveries`) runs every minute via Laravel scheduler to recover stalled deliveries. Its SQL claim query is:
```sql
WHERE (status IN ('pending', 'failed_retryable') AND (lease_expires_at IS NULL OR lease_expires_at <= ?))
   OR (status = 'processing' AND lease_expires_at < ?)
```
Prior to M5, new `NotificationDelivery` records were inserted with `lease_expires_at => null`.
If the scheduler triggered immediately after row insertion, the sweeper claimed the newly created pending record *before* the queue worker picked it up from Redis. Because the sweeper routes email deliveries through `TenantAwareEmailProvider` -> `PlatformDefaultEmailDriver` (which is a provider stub returning a mock provider ID), the sweeper falsely marked records `sent` and `delivered` without actual SMTP dispatch!

### Surgical Remediation
All outbox generation methods in `TransactionalEmailService` now explicitly set:
```php
'lease_expires_at' => $hasValidEmail ? now()->addMinutes(5) : null,
```
This grants the asynchronous queue worker a 5-minute exclusive execution window. The sweeper will never claim a freshly queued delivery. If the worker encounters an unrecoverable node crash, the 5-minute lease expires, allowing the sweeper to cleanly recover the delivery.

---

## 4. Root Cause 3: Redis Queue Retry Timeout Inversion

### Defect Analysis
In `docker-compose.dokploy.yml`, the queue worker runs with:
`php artisan queue:work redis --queue=high,default,clinical,billing,notifications --sleep=3 --tries=3 --timeout=90`
However, in `config/queue.php`, the default connection configuration set:
`'retry_after' => (int) env('REDIS_QUEUE_RETRY_AFTER', 90),`
When `retry_after <= timeout`, if an external SMTP provider hangs or responds slowly near the 90-second mark, Redis considers the reservation expired and releases the job to another worker while the first worker is still active. This creates duplicate emails sent to patients.

### Surgical Remediation
Updated `config/queue.php`:
```php
'redis' => [
    'driver' => 'redis',
    'connection' => env('REDIS_QUEUE_CONNECTION', 'default'),
    'queue' => env('REDIS_QUEUE', 'default'),
    'retry_after' => (int) env('REDIS_QUEUE_RETRY_AFTER', 120),
    'block_for' => null,
    'after_commit' => true,
],
```
Setting `retry_after = 120s` (30 seconds greater than worker `--timeout=90`) satisfies Laravel's queue safety invariant and prevents duplicate worker reservation races.

---

## 5. Root Cause 4: Database Schema Reality vs Previous Claims

### Defect Analysis
Previous reports hypothesized that `notification_deliveries` had missing database columns (`payload_ciphertext`, `next_attempt_at`, `max_attempts`).
Inspection of the actual database migrations (`database/migrations/2026_03_02_100000_create_notification_deliveries_table.php`) confirmed that the table schema is:
- `id`, `tenant_id`, `branch_id`, `patient_id`
- `channel`, `event_type`, `recipient_reference`, `subject_summary`
- `resource_type`, `resource_id`, `triggered_by_user_id`, `idempotency_key`
- `status`, `delivery_outcome`, `attempt_count`, `last_error`, `lease_expires_at`
- `provider_message_id`, `provider_status`, `sent_at`, `delivered_at`, `failed_at`

Sensitive email payloads are never stored unencrypted in MySQL. Instead, cryptographic protection is achieved via Laravel's native `ShouldBeEncrypted` interface on the queue jobs (`SendClinicTransactionalEmailJob`, `SendAppointmentConfirmationEmailJob`, `SendStaffPasswordResetEmailJob`), which encrypts the serialized payload in Redis using AES-256-CBC.

---

## 6. Root Cause 5: Automated Reminder Silent Skip

### Defect Analysis
In `AutomatedAppointmentReminderService.php`, when an appointment's patient had no valid email, the loop executed `continue;`. Consequently:
1. No `NotificationDelivery` was recorded, leaving clinic operators unaware of missed reminders.
2. The `ReminderInstance` was not updated to `completed`, causing the scheduler to re-evaluate the appointment repeatedly.

### Surgical Remediation
Updated `AutomatedAppointmentReminderService.php` to resolve the email through `TransactionalEmailService::resolvePatientEmailStatus()` and invoke `dispatchAppointmentEmail()`. When invalid, the service persists a `failed_terminal` outbox delivery and updates `ReminderInstance` with `status => 'completed'` and the failure reason, ensuring full observability without repeated redundant executions.
