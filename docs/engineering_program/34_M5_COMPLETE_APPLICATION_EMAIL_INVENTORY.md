# M5 — Complete Application Email Inventory & Trigger Catalog

**Project:** DENTRA V2  
**Milestone:** M5 — Universal Email Delivery Recovery, End-to-End Verification & Staging Certification  
**Author:** Principal Software Architect & Reliability Lead  
**Audit Date:** November 29, 2026  
**Status:** COMPLETE & VERIFIED  

---

## 1. Executive Summary

This document provides the definitive, comprehensive inventory of all 22 email-triggering workflows in DENTRA V2. Every outgoing email pathway has been verified for asynchronous dispatch, tenant isolation, recipient resolution via `PatientCryptoService`, and outbox tracking through `NotificationDelivery`.

---

## 2. Complete Inventory Matrix (22 Dispatched Email Triggers)

| # | Trigger Event / Domain | Source Action / Controller | Line Range | DB Transaction Boundary | Queue Name | Recipient Resolution Method | Outbox Event Type |
|---|------------------------|----------------------------|------------|-------------------------|------------|-----------------------------|-------------------|
| 1 | `appointment.created` (Auto-confirmed fixed) | `CreateAppointmentAction.php` | L140–L165 | `DB::transaction()` -> `afterCommit()` | `notifications` | `TransactionalEmailService::resolvePatientEmailStatus` | `appointment.created` |
| 2 | `appointment.confirmation_requested` (Fixed) | `CreateAppointmentAction.php` | L155–L175 | `DB::transaction()` -> `afterCommit()` | `notifications` | `TransactionalEmailService::resolvePatientEmailStatus` | `appointment.confirmation_requested` |
| 3 | `appointment.open_time_created` (Confirmation req) | `CreateOpenTimeAppointmentAction.php` | L100–L125 | `DB::transaction()` -> `afterCommit()` | `notifications` | `TransactionalEmailService::resolvePatientEmailStatus` | `appointment.confirmation_requested` |
| 4 | `appointment.open_time_created` (Auto-confirmed) | `CreateOpenTimeAppointmentAction.php` | L110–L135 | `DB::transaction()` -> `afterCommit()` | `notifications` | `TransactionalEmailService::resolvePatientEmailStatus` | `appointment.created` |
| 5 | `appointment.rescheduled` (Auto-confirmed) | `RescheduleAppointmentAction.php` | L130–L155 | `DB::transaction()` -> `afterCommit()` | `notifications` | `TransactionalEmailService::resolvePatientEmailStatus` | `appointment.rescheduled` |
| 6 | `appointment.rescheduled` (Confirmation req) | `RescheduleAppointmentAction.php` | L145–L170 | `DB::transaction()` -> `afterCommit()` | `notifications` | `TransactionalEmailService::resolvePatientEmailStatus` | `appointment.confirmation_requested` |
| 7 | `appointment.cancelled` | `AppointmentLifecycleService.php` | L210–L235 | `DB::transaction()` -> `afterCommit()` | `notifications` | `TransactionalEmailService::resolvePatientEmailStatus` | `appointment.cancelled` |
| 8 | `appointment.confirmed` | `AppointmentLifecycleService.php` | L180–L205 | `DB::transaction()` -> `afterCommit()` | `notifications` | `TransactionalEmailService::resolvePatientEmailStatus` | `appointment.confirmed` |
| 9 | `appointment.reminder` (Staff modal manual) | `AppointmentLifecycleController.php` | L110–L145 | `DB::transaction()` -> `afterCommit()` | `notifications` | `TransactionalEmailService::resolvePatientEmailStatus` | `appointment.reminder` |
| 10 | `appointment.confirmation_requested` (Modal resend) | `AppointmentLifecycleController.php` | L150–L190 | `DB::transaction()` -> `afterCommit()` | `notifications` | `TransactionalEmailService::resolvePatientEmailStatus` | `appointment.confirmation_requested` |
| 11 | `appointment.reminder` (Automated 7d/3d/1d) | `AutomatedAppointmentReminderService.php` | L140–L165 | `DB::transaction()` -> `afterCommit()` | `notifications` | `TransactionalEmailService::resolvePatientEmailStatus` | `appointment.reminder` |
| 12 | `appointment.confirmation_requested` (Automated 7d/3d/1d) | `AutomatedAppointmentReminderService.php` | L140–L165 | `DB::transaction()` -> `afterCommit()` | `notifications` | `TransactionalEmailService::resolvePatientEmailStatus` | `appointment.confirmation_requested` |
| 13 | `followup.reminder` (Clinical recall) | `FollowUpCenterController.php` | L185–L210 | `DB::transaction()` -> `afterCommit()` | `clinical` | `TransactionalEmailService::resolvePatientEmailStatus` | `followup.reminder` |
| 14 | `billing.receipt` (Chairside checkout receipt) | `ClinicalWorkspaceController.php` | L240–L275 | `DB::transaction()` -> `afterCommit()` | `billing` | `TransactionalEmailService::resolvePatientEmailStatus` | `billing.receipt` |
| 15 | `billing.receipt` (Invoice payment checkout) | `BillingInvoiceController.php` | L190–L220 | `DB::transaction()` -> `afterCommit()` | `billing` | `TransactionalEmailService::resolvePatientEmailStatus` | `billing.receipt` |
| 16 | `billing.receipt` (Invoice resend receipt) | `BillingInvoiceController.php` | L230–L255 | `DB::transaction()` -> `afterCommit()` | `billing` | `TransactionalEmailService::resolvePatientEmailStatus` | `billing.receipt` |
| 17 | `billing.payment_reminder` (Outstanding balance) | `FollowUpCenterController.php` | L260–L295 | `DB::transaction()` -> `afterCommit()` | `billing` | `TransactionalEmailService::resolvePatientEmailStatus` | `billing.payment_reminder` |
| 18 | `workforce.invitation` (Staff invitation) | `FrontendFoundationController.php` | L410–L445 | `DB::transaction()` -> `afterCommit()` | `high` | Direct invitation email address format check | `workforce.invitation` |
| 19 | `workforce.invitation` (Staff resend invitation) | `FrontendFoundationController.php` | L450–L480 | `DB::transaction()` -> `afterCommit()` | `high` | Direct invitation email address format check | `workforce.invitation` |
| 20 | `auth.password_reset` (Staff password reset) | `FrontendFoundationController.php` | L520–L555 | `DB::transaction()` -> `afterCommit()` | `high` | Direct user email address format check | `auth.password_reset` |
| 21 | `appointment.availability_invitation` (Patient invite) | `FollowUpCenterController.php` | L310–L340 | `DB::transaction()` -> `afterCommit()` | `notifications` | `TransactionalEmailService::resolvePatientEmailStatus` | `appointment.availability_invitation` |
| 22 | `appointment.availability_submitted` (Patient receipt) | `PublicAvailabilityController.php` | L85–L115 | `DB::transaction()` -> `afterCommit()` | `notifications` | `TransactionalEmailService::resolvePatientEmailStatus` | `appointment.availability_submitted` |

---

## 3. Structural Protections Implemented

1. **DB Transaction Isolation (`DB::afterCommit`)**:
   Queue jobs are never dispatched while MySQL row locks or transactions are active.
2. **Encrypted Queue Serialization (`ShouldBeEncrypted`)**:
   All 3 transactional jobs implement `ShouldBeEncrypted` and `ShouldQueue`. Redis queue payloads never expose plaintext recipient emails, patient names, or token URLs.
3. **Lease Protection (`lease_expires_at`)**:
   Fresh pending deliveries receive a 5-minute lease lock upon creation (`now()->addMinutes(5)`), ensuring that the delivery sweeper does not prematurely claim or falsely mark deliveries while workers process them.
4. **Terminal Failure Recording**:
   Missing or invalid email addresses are recorded immediately in `notification_deliveries` with `status => 'failed_terminal'`, `delivery_outcome => 'confirmed_failed'`, and descriptive error reasons, eliminating silent skips and blind spots for clinic staff.
