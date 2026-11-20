# 01 — Email System Audit & Baseline Discovery

## 1. Executive Summary
An exhaustive audit of all outgoing transactional email pathways across DENTRA V2 was conducted to eliminate sender persona discrepancies, eradicate hardcoded staff identities, and establish strict clinic-branded representations.

Prior to this standardization, outgoing transactional emails suffered from fragmented sender resolution:
1. `AppointmentConfirmationMail` defaulted to the generic platform identity (`config('mail.from.name')` / "DENTRA V2 Clinical Platform").
2. Direct user triggering in several controllers or notifications risked exposing initiating receptionist, administrative, or doctor names as the sender identity.
3. Templates were heterogeneous, with `ClinicalReceiptMail` utilizing raw, unstyled inline HTML strings while transactional emails lacked responsive container tables, brand hierarchy, or plain-text fallbacks.

## 2. Inventory of Outgoing Email Touchpoints
The audit inventoried all patient-facing mailables, jobs, services, and notification events:

| Email Type | Mailable Class | Dispatched By / Job | Prior Sender Display | Standardized Clinic Identity |
| :--- | :--- | :--- | :--- | :--- |
| **1. Appointment Creation Confirmation** | `AppointmentConfirmationMail` | `SendAppointmentConfirmationEmailJob` | Generic Platform Name | `{$clinicName} — {$branchName}` |
| **2. Appointment Rescheduling Notice** | `ClinicTransactionalMail` | `TransactionalEmailService::dispatchAppointmentEmail` | Initiating User / Generic | `{$clinicName} — {$branchName}` |
| **3. Appointment Cancellation Notice** | `ClinicTransactionalMail` | `TransactionalEmailService::dispatchAppointmentEmail` | Initiating User / Generic | `{$clinicName} — {$branchName}` |
| **4. Automated Milestone Reminders (1W, 3D, 1D, Today)** | `ClinicTransactionalMail` | `AutomatedAppointmentReminderService` | Generic Platform Name | `{$clinicName} — {$branchName}` |
| **5. Follow-Up Center Reminders** | `ClinicTransactionalMail` | `TransactionalEmailService::dispatchFollowUpReminderEmail` | Generic / System | `{$clinicName} — {$branchName}` |
| **6. Patient Availability Invitation** | `ClinicTransactionalMail` | `TransactionalEmailService::dispatchAvailabilityInvitationEmail` | Generic / System | `{$clinicName} — {$branchName}` |
| **7. Patient Availability Confirmation** | `ClinicTransactionalMail` | `TransactionalEmailService::dispatchAvailabilityConfirmationEmail` | (Missing - newly built) | `{$clinicName} — {$branchName}` |
| **8. Outstanding Balance Payment Reminder** | `ClinicTransactionalMail` | `TransactionalEmailService::dispatchPaymentReminderEmail` | System / Generic | `{$clinicName} — {$branchName}` |
| **9. Clinical Encounter & Billing Receipt** | `ClinicalReceiptMail` | `TransactionalEmailService::dispatchClinicalReceiptEmail` | Raw inline HTML string | `{$clinicName} — {$branchName}` |

## 3. Discovered Vulnerabilities & Discrepancies
- **Doctor Persona as Sender Risk**: Doctor's name was previously vulnerable to being used as the email signatory or sender in doctor-initiated actions. Doctor identity must be strictly confined to appointment metadata (`'Dentist' => 'Dr. Clara Bautista'`), never as the email sender or signatory.
- **Cross-Tenant Branch Leaks**: When an unauthenticated background job dispatched an email without tenant bounds, invalid branch IDs could leak or mix tenant identities.
- **Missing Plain-Text Alternates**: Mailables lacked plaintext alternative bodies (`text:` view), impacting deliverability scores and spam filtering.
- **Raw Inline HTML in Receipts**: `ClinicalReceiptMail` constructed an unbranded HTML string instead of extending the design system layout.

## 4. Remediation Strategy
1. Introduce canonical data transfer object `ClinicEmailIdentity`.
2. Implement centralized `ClinicEmailIdentityResolver` with strict multi-tenant boundary checks.
3. Establish unified responsive master layout `emails/layouts/master.blade.php` featuring Navy primary `#122a50` and gold accent `#c5a059`.
4. Refactor all Mailables to explicitly assign `Envelope(from: new Address($identity->senderEmail, $identity->senderName), replyTo: [...])`.
5. Implement plain-text fallback views for all transactional mail types.
