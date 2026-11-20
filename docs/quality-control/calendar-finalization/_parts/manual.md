## A. Legacy manual cross-reference (`calendar,dcc,followupcenter.docx`)

Source: `/mnt/c/Users/Zendrick/Downloads/legacy/calendar,dcc,followupcenter.docx` (text extracted; ~540 non-empty lines, ~230 embedded screenshots not reviewed here). The manual is **UI-descriptive only**: it documents labels and intents, and says nothing about validation rules, conflict rules, hours, holidays, breaks or email content. Those come from code (sections C–F).

### A.1 Calendar (manual section "CALENDAR")
| Manual item | Statement |
|---|---|
| Toggle Sidebar / Command Center | Expand/collapse sidebar (quick access to Command Center). |
| New Appointment / Create | Opens slide-over (drawer) modal to create appointment. |
| Navigation | Today, Previous, Next. |
| Views | Month / Week / Day / Agenda. |
| Search Assigned Patient | Search patient "assigned to the selected schedule". |
| Doctors filter | A specific doctor or "All Doctors". |
| Status filter | e.g. "Pending Confirmation". |
| Quick Add (+) | Quick appointment creation from calendar. |

### A.2 Schedule Appointment drawer
- **Patient Name** – search; results show **only patients actively assigned to the user**.
- **Attending Doctor** – displayed, **locked so doctors cannot change the assigned doctor**.
- **Purpose of Visit** (free text; examples: General Consultation, Cleaning); **Clinical Notes** (free text).
- **Appointment Preview**: Patient, Email, Doctor, Date, Time, Status (e.g. Pending).
- **Scheduling Type**: *Fixed Slot* (specific time slot) vs *Open Time* (flexible visit, "Duration: Open Time (Flexible Visit)", date only).
- Start Date & Time (calendar + clock pickers); **End Time (Same Day)** for fixed slots.
- **"Patients Booked on This Day"** counter shown for the selected date.
- Buttons: Cancel, Save Appointment.

### A.3 Appointment Details & Billing drawer
- Header: patient profile (name, patient ID, age, gender, phone, email), attending doctor.
- **Appointment Details tab**: Summary (Date, Duration e.g. "1-hour", Purpose/Service, Status e.g. Confirmed); Attending Doctor (specialty, availability status e.g. "Available Today"); Patient Context (snapshot); Clinical Notes ("No Clinical Notes Added" empty state); Quick Actions: **Send Reminder**, **Reschedule**.
- **Billing & Payments tab**: Treatment Total, Paid Amount, Balance Due; Billing Transactions & Invoices list.
- Action buttons: Close, More Options, **Copy Link**, **Duplicate**, **Check In**, **Start Visit**.

### A.4 Doctor Command Center (DCC) – scheduling-relevant parts
- Live Queue: Now Serving, Next in Queue, Waiting count; actions Workspace, Revert, No Show.
- Appointments (today): columns Appointment code, time, patient, **type (Fixed / Walk-in / Open Time)**, **status (Scheduled, Current, No show, Completed)**, actions by status: **Check In, View Record, Reschedule, Next Patient, Workspace**.
- Pending Walk-ins: patient number, doctor, name, check-in time, waiting time, start action; empty state "No pending walk-ins". Walk-in registration: select patient, "Assign to Primary Doctor" toggle, Add Walk-in.
- "Today's Appointments" full-list modal.
- Workspace actions relevant to status: Revert, No Show, Complete, Close.

### A.5 Follow-Up Center
- Purpose: monitor and manage appointment-confirmation emails; view delivery status, last attempt, resend.
- Section filters (tabs): **All, Pending, Confirmed, Inactive/Missed, With Balance, Ready to Schedule**.
- Filters: Date (default "All Pending"), Schedule Status (all/pending/confirmed), Email Status (sent/failed), Search Patient, Apply, Reset; row checkboxes + **Bulk Resend Confirmation Emails**.
- Per-tab actions:
  | Tab | Actions |
  |---|---|
  | All | Remind, Reschedule, Cancel, Patient Record, Confirm (pending only), Send (confirmation) |
  | Pending | Confirm, Send, Reschedule, Cancel, Patient Record |
  | Confirmed | Remind, Reschedule, Cancel, Patient Record |
  | Inactive / Missed | Review Availability, Send Reminder, Patient Record |
  | With Balance | Send (payment reminder), View Billing, Patient Record |
  | Ready to Schedule | Review (submitted availability → choose slot), Cancel, Patient Record |
- Manual says Inactive/Missed includes "missed, cancelled, or inactive" patients.

### A.6 Manual gaps (things not documented → must be taken from code or decided)
Operating hours, lunch/break, holidays, slot length/default duration, conflict rules, max patients per day, cancellation reasons, status-transition rules, email subjects/bodies, token expiry, drag-and-drop, resize, settings modal, preferences, live-update stream, ICS/Apple calendar export.
