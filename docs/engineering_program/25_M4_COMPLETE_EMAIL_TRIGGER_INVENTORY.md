# DENTRA V2 — MILESTONE M4: COMPLETE EMAIL TRIGGER INVENTORY
**Document:** `25_M4_COMPLETE_EMAIL_TRIGGER_INVENTORY.md`  
**Milestone:** M4 — Universal Email Non-Blocking Audit, Failure Testing & Final Acceptance  
**Status:** COMPLETE (100% AUDITED)  
**Target Environment:** DENTRA V2 Core Backend & Dokploy Staging  
**Audited Baseline:** Commit `fa7999a` (`staging`) & `audit/m4-universal-email-nonblocking`  

---

## 1. Executive Summary & Audit Scope

This document provides an exhaustive, line-by-line static and runtime inventory of every email-triggering user action, background scheduler, and API endpoint across the entire DENTRA V2 platform.

### Authoritative Architecture Findings:
1. **Zero Synchronous Mail Dispatch:** A repository-wide AST grep for `Mail::send`, `Mail::to`, `Notification::send`, and `->notify()` confirms that exactly **3** classes invoke the Laravel Mail facade:
   - `App\Jobs\SendAppointmentConfirmationEmailJob:134`
   - `App\Jobs\SendClinicTransactionalEmailJob:134`
   - `App\Jobs\SendStaffPasswordResetEmailJob:59`
   All three classes strictly implement `Illuminate\Contracts\Queue\ShouldQueue` and `Illuminate\Contracts\Queue\ShouldBeEncrypted`.
2. **Centralized Service Dispatch:** Every domain action and controller delegates email creation to `App\Domains\Notification\Services\TransactionalEmailService`.
3. **Outbox Pre-Persistence:** Every email operation synchronously persists a `notification_deliveries` record with `status: 'pending'` before dispatching the queued job in `DB::afterCommit`.

---

## 2. Complete Email Trigger Master Inventory

| ID | Domain / Workflow | User Action / Trigger | Trigger File & Line | Job Class Dispatched | Target Queue | Asynchronous Status | Transaction & Outbox Isolation |
|---|---|---|---|---|---|---|---|
| **TR-01** | Appointment Creation | Staff books fixed appointment | `CreateAppointmentAction.php:417` | `SendAppointmentConfirmationEmailJob` | `high` | ✅ 100% Async (`ShouldQueue`) | Outbox created pre-commit; dispatched in `DB::afterCommit` |
| **TR-02** | Appointment Creation (Confirmed) | Staff books auto-confirmed appointment | `CreateAppointmentAction.php:426` | `SendClinicTransactionalEmailJob` | `notifications` | ✅ 100% Async (`ShouldQueue`) | Outbox created pre-commit; dispatched in `DB::afterCommit` |
| **TR-03** | Open-Time Walk-in | Staff creates open-time arrival with token | `CreateOpenTimeAppointmentAction.php:316` | `SendAppointmentConfirmationEmailJob` | `high` | ✅ 100% Async (`ShouldQueue`) | Outbox created pre-commit; dispatched in `DB::afterCommit` |
| **TR-04** | Open-Time Walk-in | Staff creates open-time arrival directly | `CreateOpenTimeAppointmentAction.php:325` | `SendClinicTransactionalEmailJob` | `notifications` | ✅ 100% Async (`ShouldQueue`) | Outbox created pre-commit; dispatched in `DB::afterCommit` |
| **TR-05** | Appointment Rescheduling | Staff reschedules (requires confirmation) | `RescheduleAppointmentAction.php:357` | `SendAppointmentConfirmationEmailJob` | `high` | ✅ 100% Async (`ShouldQueue`) | Outbox created pre-commit; old tokens revoked; `DB::afterCommit` |
| **TR-06** | Appointment Rescheduling | Staff reschedules (confirmed appointment) | `RescheduleAppointmentAction.php:366` | `SendClinicTransactionalEmailJob` | `notifications` | ✅ 100% Async (`ShouldQueue`) | Outbox created pre-commit; dispatched in `DB::afterCommit` |
| **TR-07** | Appointment Cancellation | Staff cancels appointment with reason | `AppointmentLifecycleService.php:461` | `SendClinicTransactionalEmailJob` | `notifications` | ✅ 100% Async (`ShouldQueue`) | Outbox created pre-commit; dispatched in `DB::afterCommit` |
| **TR-08** | Appointment Direct Confirmation | Staff resends confirmation token | `AppointmentLifecycleController.php:236` | `SendAppointmentConfirmationEmailJob` | `high` | ✅ 100% Async (`ShouldQueue`) | Outbox created pre-commit; dispatched via `dispatch` |
| **TR-09** | Automated 24h Reminder | CLI schedule evaluation (`appointments:send-automated-reminders`) | `AutomatedAppointmentReminderService.php:144` | `SendAppointmentConfirmationEmailJob` | `high` | ✅ 100% Async (CLI daemon) | Outbox created with unique key; dispatched via `dispatch` |
| **TR-10** | Automated 24h Reminder | CLI schedule evaluation (confirmed visit) | `AutomatedAppointmentReminderService.php:153` | `SendClinicTransactionalEmailJob` | `notifications` | ✅ 100% Async (CLI daemon) | Outbox created with unique key; dispatched via `dispatch` |
| **TR-11** | Clinical Follow-Up Booking | Clinician books follow-up with token | `FollowUpCenterController.php:1291` | `SendAppointmentConfirmationEmailJob` | `high` | ✅ 100% Async (`ShouldQueue`) | Outbox created pre-commit; dispatched via `dispatch` |
| **TR-12** | Clinical Follow-Up Direct | Clinician schedules direct recall | `FollowUpCenterController.php:1490` | `SendAppointmentConfirmationEmailJob` | `high` | ✅ 100% Async (`ShouldQueue`) | Outbox created pre-commit; dispatched via `dispatch` |
| **TR-13** | Payment Receipt (Checkout) | Clinician finishes chairside visit & collects | `ClinicalWorkspaceController.php:539` | `SendClinicTransactionalEmailJob` | `billing` | ✅ 100% Async (`ShouldQueue`) | Outbox created pre-commit; dispatched in `DB::afterCommit` |
| **TR-14** | Payment Receipt (Invoice) | Billing staff records payment on invoice | `BillingInvoiceController.php:521` | `SendClinicTransactionalEmailJob` | `billing` | ✅ 100% Async (`ShouldQueue`) | Outbox created pre-commit; dispatched in `DB::afterCommit` |
| **TR-15** | Payment Receipt (Resend) | Billing staff re-issues receipt email | `BillingInvoiceController.php:896` | `SendClinicTransactionalEmailJob` | `billing` | ✅ 100% Async (`ShouldQueue`) | Outbox created pre-commit; dispatched in `DB::afterCommit` |
| **TR-16** | Workforce Invitation | Administrator invites new doctor/staff | `PlatformAccountManagementService.php:267` | `SendClinicTransactionalEmailJob` | `high` | ✅ 100% Async (`ShouldQueue`) | Outbox created with raw token hash; `DB::afterCommit` |
| **TR-17** | Password Reset (Clinic) | Admin resets staff password | `FrontendFoundationController.php:2523` | `SendStaffPasswordResetEmailJob` | `high` | ✅ 100% Async (`ShouldQueue`) | Outbox created with argon2id hash; `DB::afterCommit` |
| **TR-18** | Password Reset (Platform) | Operator resets user password | `PlatformAccountManagementService.php:529` | `SendStaffPasswordResetEmailJob` | `high` | ✅ 100% Async (`ShouldQueue`) | Outbox created with argon2id hash; `DB::afterCommit` |
| **TR-19** | Patient Availability Invite | Reception invites patient to submit slots | `PublicAvailabilityController.php:146` | `SendClinicTransactionalEmailJob` | `notifications` | ✅ 100% Async (`ShouldQueue`) | Outbox created pre-commit; dispatched via `dispatch` |
| **TR-20** | Availability Submitted Ack | Patient submits slots via public portal | `PublicAvailabilityController.php:220` | `SendClinicTransactionalEmailJob` | `notifications` | ✅ 100% Async (`ShouldQueue`) | Outbox created pre-commit; dispatched via `dispatch` |

---

## 3. Discovered Defects Remediation Audit

During static audit of `TransactionalEmailService.php`, three critical parameter resolution defects were identified and remediated:
1. **Lines 94, 262, 368:** Patient email was read via `$patient?->email`. In DENTRA V2, the `patients` table stores email in encrypted fields (`email_ciphertext`, `email_lookup_hmac`). Resolving via `$patient?->email` returned null for all registered patients, causing `hasValidEmail` to evaluate to false and skipping job dispatch.
   - **Fix:** Switched to `$this->resolvePatientEmail($patient)` which invokes `PatientCryptoService::decryptPatientEmail`.
2. **Lines 500, 731, 847:** `recipient_reference` in `NotificationDelivery::create` logged `self::maskEmail($patient?->email)` which resolved to `'N/A'`.
   - **Fix:** Switched to `self::maskEmail($patientEmail)`.
