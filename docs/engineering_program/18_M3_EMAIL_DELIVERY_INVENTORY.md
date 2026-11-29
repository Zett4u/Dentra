# DENTRA V2 — MILESTONE M3: UNIVERSAL ASYNCHRONOUS EMAIL DELIVERY INVENTORY
**Milestone:** M3 — System-Wide Asynchronous Email Audit & Outbox Hardening  
**Target:** 1,000 Clinic Scalability & Sub-200ms UI Latency  
**Audit Date:** 2026-11-29  
**Status:** COMPLETE AUDIT INVENTORY & GAP IDENTIFICATION  

---

## 1. Executive Summary & Objective

In accordance with the DENTRA V2 reliability mandate, no patient, doctor, or receptionist action in the clinic may be blocked by synchronous network transport or third-party SMTP latency. In high-volume clinical operations across hundreds of clinics, synchronous SMTP connections introduce unquantifiable latency spikes (5,000ms – 30,000ms), cause worker thread starvation, and risk losing patient communication whenever SMTP timeouts abort database transactions.

Milestone M3 guarantees that:
1. **Zero Synchronous Email Dispatch:** Every email-producing workflow in the application delegates execution to a background queue worker.
2. **Transactional Outbox Persistence:** Every delivery intent is persisted in `notification_deliveries` synchronously before the database transaction commits (`DB::afterCommit`), ensuring zero message loss if queues restart.
3. **Queue Prioritization:** Jobs route to dedicated Redis queues (`high`, `notifications`, `billing`, `clinical`) matching the Dokploy multi-queue worker priority configuration.
4. **End-to-End Payload Encryption:** All queued jobs carrying Personally Identifiable Information (PII), Protected Health Information (PHI), or authentication tokens implement `Illuminate\Contracts\Queue\ShouldBeEncrypted` (AES-256-CBC) to prevent plaintext exposure in Redis memory or failed job tables.
5. **Deterministic Failure Recovery:** The outbox sweeper (`clinic:process-deliveries`) safely leases, retries, and handles dead-letter fallbacks without user intervention.

---

## 2. Complete Inventory of Email-Producing Workflows

Exhaustive static analysis of the entire `app/` codebase confirms that **only three queued jobs** and **two mailables** execute email delivery across the entire platform. There are **zero** synchronous `Mail::` calls in any HTTP controller or domain action.

### Summary Matrix

| ID | Business Event | Trigger Origin / Controller / Action | Service Method | Queued Job | Queue | Mailable | Outbox Created | Encrypted? |
|---|---|---|---|---|---|---|---|---|
| **E-01** | Appointment Created (Confirmed) | `CreateAppointmentAction.php:418`<br>`CreateOpenTimeAppointmentAction.php:317` | `TransactionalEmailService::dispatchAppointmentEmail` | `SendClinicTransactionalEmailJob` | `notifications` (was default) | `ClinicTransactionalMail` | Pre-commit (`pending`) | **Remediated in M3** |
| **E-02** | Appointment Confirmation Requested | `CreateAppointmentAction.php:410`<br>`CreateOpenTimeAppointmentAction.php:309`<br>`RescheduleAppointmentAction.php:351`<br>`AppointmentLifecycleController.php:230`<br>`FollowUpCenterController.php:1281, 1472` | Direct Job Dispatch via `AppointmentTokenService` | `SendAppointmentConfirmationEmailJob` | `high` (was default) | `AppointmentConfirmationMail` | Post-dispatch in `handle()` ⚠️ | **Remediated in M3** |
| **E-03** | Appointment Rescheduled | `RescheduleAppointmentAction.php:359`<br>`AppointmentLifecycleController.php` | `TransactionalEmailService::dispatchAppointmentEmail` | `SendClinicTransactionalEmailJob` | `notifications` (was default) | `ClinicTransactionalMail` | Pre-commit (`pending`) | **Remediated in M3** |
| **E-04** | Appointment Cancelled | `AppointmentLifecycleService.php:461` | `TransactionalEmailService::dispatchAppointmentEmail` | `SendClinicTransactionalEmailJob` | `notifications` (was default) | `ClinicTransactionalMail` | Pre-commit (`pending`) | **Remediated in M3** |
| **E-05** | Appointment Reminder (Automated) | `AutomatedAppointmentReminderService.php:30`<br>`FollowUpCenterController.php:1288` | `TransactionalEmailService::dispatchAppointmentEmail` | `SendClinicTransactionalEmailJob` | `notifications` (was default) | `ClinicTransactionalMail` | Pre-commit (`pending`) | **Remediated in M3** |
| **E-06** | Clinical Follow-Up / Recall Reminder | `FollowUpCenterController.php:1300` | `TransactionalEmailService::dispatchFollowUpReminderEmail` | `SendClinicTransactionalEmailJob` | `clinical` (was default) | `ClinicTransactionalMail` | Pre-commit (`pending`) | **Remediated in M3** |
| **E-07** | Payment Receipt (Invoice) | `BillingInvoiceController.php:45` | `TransactionalEmailService::dispatchPaymentReceiptEmail` | `SendClinicTransactionalEmailJob` | `billing` (was default) | `ClinicTransactionalMail` | Pre-commit (`pending`) | **Remediated in M3** |
| **E-08** | Clinical Visit Checkout Receipt | `ClinicalWorkspaceController.php:555` | `TransactionalEmailService::dispatchClinicalReceiptEmail` | `SendClinicTransactionalEmailJob` | `billing` (was default) | `ClinicTransactionalMail` | Pre-commit (`pending`) | **Remediated in M3** |
| **E-09** | Billing Payment Reminder | `BillingInvoiceController.php` | `TransactionalEmailService::dispatchPaymentReminderEmail` | `SendClinicTransactionalEmailJob` | `billing` (was default) | `ClinicTransactionalMail` | Pre-commit (`pending`) | **Remediated in M3** |
| **E-10** | Workforce Onboarding Invitation | `PlatformAccountManagementService.php:268`<br>`FrontendFoundationController.php:1268` | `TransactionalEmailService::dispatchWorkforceInvitationEmail` | `SendClinicTransactionalEmailJob` | `high` (was default) | `ClinicTransactionalMail` | Pre-commit (`pending`) | **Remediated in M3** |
| **E-11** | Workforce Invitation Resend | `FrontendFoundationController.php:1431` | `TransactionalEmailService::dispatchWorkforceInvitationEmail` | `SendClinicTransactionalEmailJob` | `high` (was default) | `ClinicTransactionalMail` | Pre-commit (`pending`) | **Remediated in M3** |
| **E-12** | Staff Password Reset (Clinic Admin) | `FrontendFoundationController.php:2524` | Direct Job Dispatch | `SendStaffPasswordResetEmailJob` | `high` | `ClinicTransactionalMail` | None ⚠️ | Yes (`ShouldBeEncrypted`) |
| **E-13** | Staff Password Reset (Platform Operator) | `PlatformAccountManagementService.php:532` | Direct Job Dispatch | `SendStaffPasswordResetEmailJob` | `high` | `ClinicTransactionalMail` | None ⚠️ | Yes (`ShouldBeEncrypted`) |
| **E-14** | Patient Availability Invitation | `AppointmentCalendarController.php`<br>`FollowUpCenterController.php` | `TransactionalEmailService::dispatchAvailabilityInvitationEmail` | `SendClinicTransactionalEmailJob` | `notifications` (was default) | `ClinicTransactionalMail` | Pre-commit (`pending`) | **Remediated in M3** |
| **E-15** | Patient Availability Submission Acknowledged | `PublicAvailabilityController.php:146` | `TransactionalEmailService::dispatchAvailabilityConfirmationEmail` | `SendClinicTransactionalEmailJob` | `notifications` (was default) | `ClinicTransactionalMail` | Pre-commit (`pending`) | **Remediated in M3** |

---

## 3. Detailed Audit by Category

### Category A: Appointments & Scheduling
- **Trigger Points:**
  - `CreateAppointmentAction`: Evaluates clinic settings. If `requires_confirmation` is true, generates single-use cryptographically secure `AppointmentToken` and dispatches `SendAppointmentConfirmationEmailJob`. Otherwise dispatches `appointment.confirmed` through `TransactionalEmailService`.
  - `CreateOpenTimeAppointmentAction`: Mirrors the same token creation and dispatch logic for open-time arrival slots.
  - `RescheduleAppointmentAction`: If the date/time shifts and requires re-confirmation, generates token and dispatches confirmation job; otherwise dispatches `appointment.rescheduled`.
  - `AppointmentLifecycleService`: Handles cancellations (`appointment.cancelled`) and status transitions.
  - `AutomatedAppointmentReminderService`: Scheduled engine evaluating 24h, 3-day, and 7-day milestones, dispatching `appointment.reminder`.
- **Security Assessment:**
  - Appointment details contain patient first name, clinic name, scheduled date/time, and doctor name.
  - `SendClinicTransactionalEmailJob` carries PHI details in serialized Redis properties without payload encryption. **Remediation:** Implement `ShouldBeEncrypted`.
  - `SendAppointmentConfirmationEmailJob` carries the plaintext raw token in Redis properties. **Remediation:** Implement `ShouldBeEncrypted`.

### Category B: Billing, Invoices & Receipts
- **Trigger Points:**
  - `BillingInvoiceController::recordPayment`: On completing invoice payment or deposit, dispatches `dispatchPaymentReceiptEmail`.
  - `ClinicalWorkspaceController::sendReceipt`: Authorizes attending clinician or billing officer to dispatch an official visit receipt with procedure breakdown and remaining balance.
  - `BillingInvoiceController::sendReminder`: Dispatches `dispatchPaymentReminderEmail` for outstanding accounts receivable.
- **Security Assessment:**
  - Invoices and receipts contain financial data (PHP totals, balance due, invoice numbers) and clinic reference.
  - Must be routed to the `billing` queue so financial receipts are prioritized behind real-time notifications but processed ahead of bulk reminders.

### Category C: Clinical Care & Follow-Ups
- **Trigger Points:**
  - `FollowUpCenterController::sendReminder`: Clinician or receptionist triggers post-operative check-in or recall reminder for a patient visit.
- **Security Assessment:**
  - Follow-up notifications contain medical recall reasons and care recommendations.
  - Must route to the `clinical` queue.

### Category D: Workforce & Account Administration
- **Trigger Points:**
  - `FrontendFoundationController::storeInvitation`: Clinic Owner invites an associate dentist or clinic receptionist.
  - `FrontendFoundationController::resendInvitation`: Re-dispatches onboarding invitation with renewed token.
  - `FrontendFoundationController::resetMemberPassword`: Clinic administrator triggers password reset link for staff.
  - `PlatformAccountManagementService::sendPasswordResetEmail`: Platform Super Admin triggers password reset for clinic owners or operators.
- **Security Assessment:**
  - Password resets and workforce invites carry time-limited capability tokens granting system access.
  - `SendStaffPasswordResetEmailJob` already implemented `ShouldBeEncrypted`, but was **missing outbox persistence** in `notification_deliveries`.
  - **Remediation:** Add `dispatchPasswordResetEmail` to `TransactionalEmailService` to create a `NotificationDelivery` outbox record (`channel: email`, `event_type: auth.password_reset`) before dispatching `SendStaffPasswordResetEmailJob`.

---

## 4. Key Gaps Identified for M3 Remediation

### Gap 1: Missing Outbox Persistence for Staff Password Resets
- **Location:** `PlatformAccountManagementService.php:532`, `FrontendFoundationController.php:2524`.
- **Defect:** Both controllers call `SendStaffPasswordResetEmailJob::dispatch(...)` directly. No row is inserted into `notification_deliveries`. If Redis restarts or drops the job, no record of the attempt exists and `clinic:process-deliveries` cannot recover it.
- **Remediation:** Unify password reset dispatch into `TransactionalEmailService::dispatchPasswordResetEmail(...)`, persisting an outbox record with `channel: 'email'` and `event_type: 'auth.password_reset'` prior to job dispatch.

### Gap 2: Deferred Outbox Insertion in Appointment Confirmations
- **Location:** `SendAppointmentConfirmationEmailJob.php:82-99`.
- **Defect:** `NotificationDelivery::updateOrCreate(...)` is invoked *inside `handle()`*. If the job is queued in Redis but crashes before worker execution, no database record exists.
- **Remediation:** Create the `NotificationDelivery` record with status `pending` inside the database transaction before `DB::afterCommit`. Pass `deliveryId` to `SendAppointmentConfirmationEmailJob`.

### Gap 3: Missing Queue Routing Specification
- **Location:** `SendClinicTransactionalEmailJob.php`, `SendAppointmentConfirmationEmailJob.php`.
- **Defect:** Neither job calls `$this->onQueue(...)`. Both fall back to the `default` queue.
- **Remediation:**
  - `SendAppointmentConfirmationEmailJob` -> `$this->onQueue('high')`
  - `SendStaffPasswordResetEmailJob` -> `$this->onQueue('high')`
  - `SendClinicTransactionalEmailJob` -> dynamic routing based on event type:
    - `auth.password_reset`, `workforce.invitation` -> `high`
    - `billing.receipt`, `billing.payment_reminder` -> `billing`
    - `followup.reminder`, `clinical.visit_receipt` -> `clinical`
    - `appointment.*` -> `notifications`

### Gap 4: Missing Payload Encryption
- **Location:** `SendClinicTransactionalEmailJob.php`, `SendAppointmentConfirmationEmailJob.php`.
- **Defect:** Neither class implements `ShouldBeEncrypted`. Redis payloads contain unencrypted emails, patient names, financial balances, and raw confirmation tokens.
- **Remediation:** Add `implements ShouldBeEncrypted, ShouldQueue` to both classes.

---

## 5. Architectural Non-Blocking Latency Mandate

To satisfy the 1,000 clinic scalability requirement:
```
Clinic User Action (HTTP Request)
       │
       ▼
1. Validate & Mutate Domain State (< 50ms)
2. Persist NotificationDelivery Outbox Row [status: 'pending'] (< 10ms)
3. Register DB::afterCommit Queue Dispatch Hook (< 1ms)
       │
       ▼ (DB Commit)
4. Dispatch Encrypted Job to Redis (< 15ms)
       │
       ▼
HTTP Response 200 / 201 (< 150ms total latency)
═════════════════════════════════════════════════════════════
Background (Asynchronous Worker):
Redis Queue Worker pops job ──► Decrypts AES-256 payload ──► Transports via SMTP ──► Updates NotificationDelivery [status: 'delivered']
```
Even if the SMTP provider takes 30 seconds to respond or fails entirely, the HTTP user request completes in < 150ms with 100% data integrity.
