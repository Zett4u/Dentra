# DENTRA V2 — EMAIL DELIVERY & AUDIT TRAIL EVIDENCE

**Date**: November 6, 2026
**Repository**: `/home/zendrick/projects/Clinic`

---

## 1. Transactional Email System Architecture & Delivery Tracking

- **Service**: [`TransactionalEmailService.php`](file:///home/zendrick/projects/Clinic/app/Domains/Notification/Services/TransactionalEmailService.php)
- **Queue Job**: [`SendClinicTransactionalEmailJob.php`](file:///home/zendrick/projects/Clinic/app/Jobs/SendClinicTransactionalEmailJob.php)
- **Mailable & Template**: [`ClinicTransactionalMail.php`](file:///home/zendrick/projects/Clinic/app/Mail/ClinicTransactionalMail.php), [`clinic_transactional.blade.php`](file:///home/zendrick/projects/Clinic/resources/views/emails/clinic_transactional.blade.php)
- **Durable Delivery Record**: [`NotificationDelivery.php`](file:///home/zendrick/projects/Clinic/app/Models/NotificationDelivery.php) (`notification_deliveries` table)

### Supported Transactional Email Events
1. `appointment.confirmation_request` — Dispatched post-commit on appointment creation (`CreateAppointmentAction`) and manual resend (`AppointmentLifecycleService::resendConfirmationEmail`).
2. `appointment.rescheduled` — Dispatched post-commit on drag-and-drop or modal reschedule (`RescheduleAppointmentAction`).
3. `appointment.cancelled` — Dispatched post-commit on appointment cancellation (`AppointmentLifecycleService::cancel`).
4. `followup.reminder` — Dispatched from the Follow-Up Center (`FollowUpCenterController::sendReminder`) for scheduled recalls and post-treatment reviews.
5. `billing.payment_receipt` — Dispatched from Chair Checkout (`ClinicalWorkspaceController::sendReceipt`) and Billing Hub (`BillingInvoiceController::recordPayment` / `emailReceipt`).

### Delivery Status Machine & Zero-PHI Invariants
- Every outbound email creates a durable `NotificationDelivery` row in `pending` state before dispatch (`DB::afterCommit`), transitions to `processing` when claimed by the worker, and records `sent` (with `provider_message_id` and `sent_at`) or `failed_retryable` / `failed_terminal` (with `error_code` and `error_message`).
- Recipient email addresses are masked (`j***@dentra.local`) in `notification_deliveries.recipient_address` and audit logs.
- Email subjects never expose diagnoses, clinical notes, or sensitive PHI.
- Authorized staff can inspect delivery status and click **Send Again** in `/app/follow-ups` (`POST /app/follow-ups/email-deliveries/{deliveryId}/retry`).

---

## 2. Tamper-Resistant Audit Trail & Patient Activity History

- **Service**: [`SecurityAuditService.php`](file:///home/zendrick/projects/Clinic/app/Services/Audit/SecurityAuditService.php)
- **Model & Table**: [`SecurityAuditEvent.php`](file:///home/zendrick/projects/Clinic/app/Models/SecurityAuditEvent.php) (`security_audit_events` table, migration `000063`)
- **Controller & UI**: [`AuditTrailController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/AuditTrailController.php), [`Admin/AuditLogs.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Pages/Admin/AuditLogs.tsx) (`/app/audit-logs`)
- **PHI Redaction**: `SecurityAuditService::scrubPhi()` recursively replaces sensitive keys (`first_name`, `last_name`, `email`, `phone`, `diagnosis`, `clinical_notes`, `prescription`, `password`, `token`, etc.) with `[MASKED_PHI]` before writing to both application logs and `security_audit_events`.

