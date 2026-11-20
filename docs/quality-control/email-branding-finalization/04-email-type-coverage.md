# 04 — Complete Email Type Coverage & Audit Matrix

## 1. 9 Patient-Facing Transactional Email Types
Every patient-facing email notification type in DENTRA V2 was verified for strict adherence to clinic branding:

### 1. Appointment Creation Confirmation
- **Mailable**: `App\Mail\AppointmentConfirmationMail`
- **Envelope From**: `{$clinicName} — {$branchName} <dentra@xoftwarex.com>`
- **Subject**: `Confirm Your Appointment — {$clinicName}`
- **Signatory**: `{$clinicName} / {$branchName}`
- **Key Content**: Time-limited confirmation token button (`Confirm My Appointment`), expiration notice, and doctor assignment metadata.

### 2. Appointment Rescheduled Notification
- **Mailable**: `App\Mail\ClinicTransactionalMail`
- **Envelope From**: `{$clinicName} — {$branchName} <dentra@xoftwarex.com>`
- **Subject**: `Appointment Schedule Updated — {$clinicName}`
- **Heading**: `Your Appointment Has Been Rescheduled`
- **Intro**: Clinic-centered wording: *"Your dental appointment schedule at {$clinicName} has been updated to the new date and time below."*
- **Metadata**: Details table with Old Schedule, New Schedule, Dentist, and Branch.

### 3. Appointment Cancelled Notification
- **Mailable**: `App\Mail\ClinicTransactionalMail`
- **Envelope From**: `{$clinicName} — {$branchName} <dentra@xoftwarex.com>`
- **Subject**: `Appointment Cancellation Notice — {$clinicName}`
- **Heading**: `Your Appointment Has Been Cancelled`
- **Intro**: *"This is to confirm that your appointment at {$clinicName} scheduled for [Date] has been cancelled."*
- **Metadata**: Reason for cancellation (if provided), Re-booking CTA.

### 4. Automated Milestone Reminders
- **Milestones**: 1 Week, 3 Days, 1 Day, and Morning-of-Day (Today).
- **Service**: `AutomatedAppointmentReminderService`
- **Envelope From**: `{$clinicName} — {$branchName} <dentra@xoftwarex.com>`
- **Subject**: `Appointment Reminder — {$clinicName}`
- **Heading**: Milestone-specific heading (e.g. `Appointment Today — {$clinicName}`).
- **Key Details**: Arrival instructions, clinic address, and telephone contact.

### 5. Follow-Up Center Reminders
- **Action**: Follow-Up Center Tab 1, 2, 3 patient communications.
- **Envelope From**: `{$clinicName} — {$branchName} <dentra@xoftwarex.com>`
- **Subject**: `Care Follow-Up Reminder — {$clinicName}`
- **Heading**: `Clinical Follow-Up Reminder`
- **Metadata**: Recommended return interval, care guidance, and direct clinic contact.

### 6. Availability Invitation
- **Action**: Follow-Up Center Tab 4 Availability Campaign.
- **Envelope From**: `{$clinicName} — {$branchName} <dentra@xoftwarex.com>`
- **Subject**: `Share Your Preferred Visit Schedule — {$clinicName}`
- **Heading**: `Preferred Appointment Availability Invitation`
- **Action Button**: `Select Preferred Schedule` leading to secure public scheduling portal.

### 7. Availability Submission Confirmation
- **Action**: Public availability portal response submission.
- **Envelope From**: `{$clinicName} — {$branchName} <dentra@xoftwarex.com>`
- **Subject**: `Availability Received — {$clinicName}`
- **Heading**: `We Received Your Visit Availability`
- **Intro**: *"Thank you for providing your visit availability. Our clinical scheduling team will review your preferred times and reach out with your confirmed slot."*

### 8. Outstanding Balance Payment Reminder
- **Service**: `TransactionalEmailService::dispatchPaymentReminderEmail`
- **Enforcement**: Daily rate limiting / GAP-05 duplicate suppression.
- **Envelope From**: `{$clinicName} — {$branchName} <dentra@xoftwarex.com>`
- **Subject**: `Outstanding Balance Follow-Up Notice — {$clinicName}`
- **Heading**: `Outstanding Balance Statement`
- **Metadata**: Account balance, treatment ledger breakdown, payment options.

### 9. Clinical Encounter & Billing Receipt
- **Mailable**: `App\Mail\ClinicalReceiptMail`
- **Envelope From**: `{$clinicName} — {$branchName} <dentra@xoftwarex.com>`
- **Subject**: `Clinical Visit & Payment Receipt — {$clinicName}`
- **Heading**: `Official Clinical Visit Receipt`
- **Metadata**: Official Receipt number, date, treatment items, payments recorded, and outstanding balance summary.
