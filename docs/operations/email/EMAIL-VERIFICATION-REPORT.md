# DENTRA Email Verification Report

**Date:** 2026-12-05  
**Branch:** `feat/pwa-30day-remember-auth`

---

## 1. Automated Verification Results (Observed in This Session)

- **`OperationalEmailDeliveryPolicyTest`:** **4 passed** (allowlist mode block + `/api/health` status, operational mode allow + `/api/health` ready, `To`/`Cc`/`Bcc` allowlist enforcement, queued job `failed_terminal` recording).
- **`ClinicBrandedEmailIdentityTest`:** **5 passed**.
- **`SmtpIntegrationAndDynamicSenderTest`:** **12 passed**.
- **Pint:** **4 files passed** (`config/mail.php`, `app/Providers/AppServiceProvider.php`, `app/Http/Controllers/Api/V1/HealthCheckController.php`, `tests/Feature/Notification/OperationalEmailDeliveryPolicyTest.php`).
- **Baseline Notes on Other Pre-Existing Suites:**
  - `BranchReplyToAndEmailWorkflowsTest`: 4/5 passed; 1 failed due to unrelated pre-existing dirty file `PatientProfileService.php` calling `effectiveBirthYear()`.
  - `Slice6FollowUpCenterParityTest`: 8/10 passed; 2 failed with `401` after `AuthenticateSession` was enabled because those tests call `actingAs($userA)` then `actingAs($userB)` in the same method without flushing the session.

## 2. Workflow Coverage Matrix (All 7 Required Workflows)

| Workflow | Trigger | Recipient | Dispatch Mechanism | Failure Behavior | Automated Evidence | Remaining Blocker |
|---|---|---|---|---|---|---|
| **A. Appointment Creation** | `CreateAppointmentAction` / `CreateOpenTimeAppointmentAction` | Patient email (`resolvePatientEmailStatus`) | `TransactionalEmailService::dispatchAppointmentEmail` (`DB::afterCommit`, `SendClinicTransactionalEmailJob`) | Missing/invalid email marks `failed_terminal`; appt never rolled back | `SmtpIntegrationAndDynamicSenderTest`, `AppointmentSchedulingTest` | Live staging SMTP auth & inbox receipt |
| **B. Appointment Rescheduling** | `RescheduleAppointmentAction` | Patient email | `dispatchAppointmentEmail(..., 'appointment.rescheduled')` (`DB::afterCommit`) | Detects actual schedule change; idempotency key prevents duplicate | `BranchReplyToAndEmailWorkflowsTest` (reschedule test impacted by dirty `PatientProfileService::effectiveBirthYear`) | Live staging SMTP auth & inbox receipt |
| **C. Appointment Cancellation** | `AppointmentLifecycleService` | Patient email | `dispatchAppointmentEmail(..., 'appointment.cancelled')` (`DB::afterCommit`) | Only fires after commit; failed email does not revert cancel | `SmtpIntegrationAndDynamicSenderTest` | Live staging SMTP auth & inbox receipt |
| **D. Appointment Reminders** | `EvaluateRemindersJob` → `AutomatedAppointmentReminderService` | Eligible patient email | `dispatchAppointmentEmail(..., 'appointment.reminder')` | 5-min lease + idempotency key prevents duplicate reminders | `SmtpIntegrationAndDynamicSenderTest` | Live staging scheduler & inbox receipt |
| **E. Follow-up Center** | `FollowUpCenterController` | Eligible follow-up patient email | `dispatchFollowUpReminderEmail` (`DB::afterCommit`) | Excludes completed/cancelled; tenant-scoped | `Slice6FollowUpCenterParityTest` (8/10 passed; 2 `actingAs` test-harness 401s under `AuthenticateSession`) | Live staging SMTP auth & inbox receipt |
| **F. Staff Invitations** | `FrontendFoundationController::storeInvitation` / `resendInvitation` | Invited staff email | `dispatchWorkforceInvitationEmail` (`high` queue) | Expiring token, tenant-scoped, resend supported | `SmtpIntegrationAndDynamicSenderTest`, `ClinicWorkforceManagementTest` | Live staging SMTP auth & inbox receipt |
| **G. Password Reset** | `PasswordResetController` / `FrontendFoundationController::resetMemberPassword` | Registered local-auth staff email | `SendStaffPasswordResetEmailJob` (`high` queue, `ShouldBeEncrypted`) | Rejects OIDC/passwordless accounts; rotates `remember_token` & invalidates sessions; PHI-redacted errors | `DirectLoginAndLogoutTest`, `PwaRememberDeviceAuthTest` | Live staging SMTP auth & inbox receipt |

## 3. Infrastructure & Controlled Inbox Verification Status

- **SMTP STARTTLS (`mail5009.site4now.net:587`):** **PASS** (`SSL.com TLS Issuing RSA CA R1`, `Verify return code: 0 (ok)`, `250 OK`).
- **Live Dokploy Container Inspection & Controlled Real-Email Send:** **`BLOCKED` / `NOT YET EXECUTED`** — SSH to `187.124.139.188` returned `Permission denied (publickey,password)` in this session, and live Dokploy environment updates/deploys require explicit owner authorization.

## 3. Required Steps to Complete Controlled Live Verification

1. Owner authorizes Dokploy Staging deployment with `MAIL_MAILER=smtp`, `MAIL_DELIVERY_MODE=allowlist`, and `MAIL_ALLOWED_RECIPIENTS=<approved-test-mailbox>`.
2. Trigger 1 direct SMTP test + 1 queued appointment/staff email to `<approved-test-mailbox>`.
3. Verify inbox receipt, `From`/`Reply-To`, `SPF`/`DKIM`/`DMARC` headers, and `notification_deliveries.status = sent`.
4. Only after controlled verification passes, obtain owner approval to switch `MAIL_DELIVERY_MODE=operational` (clearing `MAIL_ALLOWED_RECIPIENTS`) for live clinic recipients.
