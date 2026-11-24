# DENTRA V2 — Authoritative Source-Grounded Legacy Workflow Baseline & Invariant Register

**Document ID:** `docs/testing/DENTRA_LEGACY_WORKFLOW_BASELINE.md`  
**Phase:** Phase 1 — Source Verification & Authoritative Legacy Baseline  
**Date:** 2026-11-24  
**Governing Rule:** Legacy V1 (`/home/zendrick/projects/ProjectClinic - Copy/`), `clinic_db.sql` (`65` tables), the 88-page Staff Manual, the 77-page Doctor Manual, and the 12-page Mobile PDF are the functional source of truth. DENTRA V2 is the implementation under test.

---

## 1. Verified List of Original Authoritative Source Files Inspected

Every workflow and invariant in this baseline was verified directly against the following original files on disk (no summaries or assumptions used):

### A. Original Owner-Provided Manuals & Visual References
1. **Staff Manual (88 pages, 515 embedded screenshots):**
   - Binary DOCX: [`docs/architecture/Staff Command Center Dashboard MANUAL [UPDATED].docx`](file:///home/zendrick/projects/Clinic/docs/architecture/Staff%20Command%20Center%20Dashboard%20MANUAL%20%5BUPDATED%5D.docx) (`18,191,435` bytes)
   - Full page-by-page text extraction inspected: [`scratch/manuals/staff_manual.txt`](file:///home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/scratch/manuals/staff_manual.txt) (Pages 1–88)
2. **Doctor Manual (77 pages, 425 embedded screenshots):**
   - Binary DOCX: [`docs/architecture/Doctor Command Center Dashboard MANUAL [UPDATED].docx`](file:///home/zendrick/projects/Clinic/docs/architecture/Doctor%20Command%20Center%20Dashboard%20MANUAL%20%5BUPDATED%5D.docx) (`16,477,711` bytes)
   - Full page-by-page text extraction inspected: [`scratch/manuals/doctor_manual.txt`](file:///home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/scratch/manuals/doctor_manual.txt) (Pages 1–77)
3. **Doctor Mobile Manual (12 pages, rendered & inspected page-by-page):**
   - Binary PDF: [`docs/architecture/Doctor Command Center Dashboard MOBILE.pdf`](file:///home/zendrick/projects/Clinic/docs/architecture/Doctor%20Command%20Center%20Dashboard%20MOBILE.pdf) (`841,378` bytes, Pages 1–12 inspected visually & via OCR)
4. **Desktop Manual Parity Review:**
   - [`docs/architecture/DENTRA_V2_REVISED_DOCS_MANUAL_PARITY_REVIEW_2026-11-02.md`](file:///home/zendrick/projects/Clinic/docs/architecture/DENTRA_V2_REVISED_DOCS_MANUAL_PARITY_REVIEW_2026-11-02.md)

### B. Original Legacy V1 Application Source & SQL Schema (Read-Only)
1. **Legacy V1 Root & Checklist:**
   - [`/home/zendrick/projects/ProjectClinic - Copy/TESTING_CHECKLIST.md`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/TESTING_CHECKLIST.md)
   - [`/home/zendrick/projects/ProjectClinic - Copy/database/clinic_db.sql`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/database/clinic_db.sql) (`1,896,187` bytes, SHA-256 `be5735ce2cb87f4da80d6d05c020e7fd3a7e00d198155299740a8565749bd6e1`, `65` DDL tables)
2. **Legacy V1 PHP Controllers & Endpoints Inspected:**
   - Patient Directory, Intake & Assignment: `patient_records_list.php`, `staff_assigned_patients.php`, `staff_unassigned_patients.php`, [`staff_assign_patient.php`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/staff_assign_patient.php), [`doctor_release_patient.php`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/doctor_release_patient.php), `ajax_get_patient_record.php`, `ajax_patient_clinical_intake.php`
   - Appointments & Confirmation: `calendar.php`, [`create_appointments.php`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/create_appointments.php), [`includes/appointments/appointment_creation_service.php`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/includes/appointments/appointment_creation_service.php), `confirm_appointment.php`, `confirm_appointment_action.php`
   - Reception Queue & DCC: `staff_dashboard.php`, `doctor_dashboard.php`, `cancel_queue_ticket.php`
   - Clinical Workspace, Digital Index Card, SOAP & Attachments: `ajax_treatment_card.php`, [`save_ledger_rows.php`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/save_ledger_rows.php), `amend_visit_note.php`, [`upload_visit_attachment.php`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/upload_visit_attachment.php), [`includes/components/digital_index_card.php`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/includes/components/digital_index_card.php), [`resources/views/doctor/sticky_toolbar.php`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/resources/views/doctor/sticky_toolbar.php)
   - Packages, Billing & Voiding: [`packages_list.php`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/packages_list.php), [`staff_void_invoice.php`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/staff_void_invoice.php)
   - Follow-Up & Bulk Confirmation Resend: [`admin_bulk_resend_pending_confirmations.php`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/admin_bulk_resend_pending_confirmations.php), `admin_pending_confirmations.php`
3. **Legacy V1 JavaScript Controllers (`/home/zendrick/projects/ProjectClinic - Copy/assets/js/`):**
   - `staff-operations.js`, `staff-dashboard.js`, `staff-assigned-patients.js`, `staff-unassigned-patients.js`, `staff-appointments.js`, `doctor-command-center.js`, `doctor-patients.js`, `doctor-assignments.js`, `doctor-transfers.js`, `workspace-core.js`, `workspace-ledger.js`, `workspace-odontogram.js`, `workspace-attachments.js`, `workspace-treatment-card.js`, `appointment-followup.js`, `pending_confirmation_bulk.js`.

### C. Legacy Operational Control & Migration Documents Inspected
- [`01-WS1-DENTRA/Legacy-Manual-Acceptance-Reference.md`](file:///mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB/01-WS1-DENTRA/Legacy-Manual-Acceptance-Reference.md)
- [`01-WS1-DENTRA/Legacy-Parity-Matrix.md`](file:///mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB/01-WS1-DENTRA/Legacy-Parity-Matrix.md)
- [`01-WS1-DENTRA/Real-Clinic-Journey.md`](file:///mnt/c/Users/Zendrick/Development/XOFTWARE-DEVELOPMENT-HUB/01-WS1-DENTRA/Real-Clinic-Journey.md)
- [`docs/legacy-migration/01-LEGACY-MANUAL-CONTROL-REGISTRY.md`](file:///home/zendrick/projects/Clinic/docs/legacy-migration/01-LEGACY-MANUAL-CONTROL-REGISTRY.md)
- [`docs/legacy-migration/08-LEGACY-V2-BUTTON-AND-INTERACTION-PARITY.md`](file:///home/zendrick/projects/Clinic/docs/legacy-migration/08-LEGACY-V2-BUTTON-AND-INTERACTION-PARITY.md)
- [`docs/legacy-migration/09-HISTORICAL-DATA-EXCEPTION-REGISTER.md`](file:///home/zendrick/projects/Clinic/docs/legacy-migration/09-HISTORICAL-DATA-EXCEPTION-REGISTER.md)
- [`docs/legacy-migration/10-CLINIC-OPERATOR-UAT-PACK.md`](file:///home/zendrick/projects/Clinic/docs/legacy-migration/10-CLINIC-OPERATOR-UAT-PACK.md)

---

## 2. Authoritative Legacy Invariant Register (`INV-LEG-01` to `INV-LEG-20`)

These 20 invariants are extracted directly from the original manuals and Legacy V1 PHP/JS files and must never be broken:

| Invariant ID | Legacy Source Authority | Exact Invariant Rule |
|---|---|---|
| **`INV-LEG-01`** | Staff Manual pp. 32–36; Doctor Manual pp. 33–36; `patient_records_list.php` | **Patient Registration & Directory:** First Name, Last Name, Email Address, Phone Number, and Birthday are required on the Add Patient Record form (Middle Name, Suffix, Gender, Home Address optional in manual; V2 enforces soft-duplicate detection on Name + Birthday with override reason, hard email uniqueness via HMAC, and atomic chart numbering). Newly registered patients by Staff start in `Unassigned` (`No visits` when visit count is 0). |
| **`INV-LEG-02`** | [`staff_assign_patient.php:175-193`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/staff_assign_patient.php#L175-L193) | **Doctor Self-Assignment Restriction:** A `doctor` may ONLY assign an unassigned patient to themselves (`$to_doctor_id === $currentUserId`). Attempting to assign an unassigned patient to a different doctor must return `HTTP 403 FORBIDDEN`. Staff/Admin may assign an unassigned patient to any active verified doctor. |
| **`INV-LEG-03`** | [`staff_assign_patient.php:205-234`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/staff_assign_patient.php#L205-L234) | **In-Service Transfer Lock & Ownership Guard:** A patient CANNOT be transferred while currently `in_service` / undergoing an active visit (`HTTP 409 PATIENT_IN_SERVICE`). A doctor can ONLY transfer a patient currently assigned to their own care (`HTTP 403` otherwise) and cannot transfer to the same currently assigned doctor (`HTTP 400`/`422`). |
| **`INV-LEG-04`** | [`doctor_release_patient.php:89-209`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/doctor_release_patient.php#L89-L209) | **Patient Release Future-Appointment & Reason Guard:** When a doctor releases a patient (`doctor_release_patient.php`), a release `reason` is mandatory (`HTTP 422 missing_reason`), the doctor must own the active assignment (`HTTP 403`), and release is blocked with `HTTP 409 active_future_appointments_exist` if the patient has any active future appointment (`status IN ('pending_confirmation', 'confirmed', 'needs_reschedule')`). Every release writes an audit row to `patient_release_logs`. |
| **`INV-LEG-05`** | Staff Manual pp. 42–43; Doctor Manual pp. 43–44 | **Patient Header `Avail Package` Visibility Rule:** In the Patient Record header (`PATIENT ACTIONS`), the `Avail Package` button is **only displayed when the patient does NOT already have an active clinic package** (*"NOTE: This action is only included on a patient that doesn't have a package yet."*). |
| **`INV-LEG-06`** | Staff Manual p. 14; Doctor Manual pp. 15–16; [`appointment_creation_service.php:175-250`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/includes/appointments/appointment_creation_service.php#L175-L250) | **Appointment Doctor Lock & Conflict Rules:** (1) In the Doctor's Schedule Appointment form, the `Attending Doctor` field is **locked to self** (Doctor Manual p. 16), while Staff can select or change the attending doctor (Staff Manual p. 14). (2) Appointment creation preserves existing patient-doctor ownership (never silently reassigns primary doctor). (3) Fixed 1-hour appointments (`fixed_one_hour`) reject slot conflicts and overlapping intervals (`HTTP 409 slot_conflict` / `overlapping_appointment`). (4) Open-time appointments (`open_time`) reject time-slot strings (`HTTP 422 slot_with_open_time`). (5) Same-day active duplicate appointments for the same patient are blocked or flagged (`duplicate_appointment`). |
| **`INV-LEG-07`** | [`appointment_creation_service.php:28-60`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/includes/appointments/appointment_creation_service.php#L28-L60) | **Off-Duty Schedule Conflict & Override:** When a requested appointment falls outside the doctor's duty schedule (`conflict_type = 'off_duty'`), the backend returns `HTTP 409 off_duty_schedule_conflict` (`requires_confirmation` / `can_override` permitted when a doctor books for themselves with `override_off_duty = true`). |
| **`INV-LEG-08`** | Staff Manual pp. 19–24; Doctor Manual pp. 20–25 | **Appointment Quick View 2-Tab Contract:** Opening an appointment displays two tabs: `Appointment Details` (`Details`: Summary, Attending Doctor + Specialty + Availability, Patient Snapshot, Clinical Notes, Quick Actions `Send Reminder` / `Reschedule`) and `Billing & Payments` (`Treatment Total`, `Paid Amount`, `Balance Due`, and `Billing Transactions & Invoices`), plus footer actions `Close` and `More Options` (`Copy Link`, `Duplicate`, `Check In`, `Start Visit`). |
| **`INV-LEG-09`** | Staff Manual pp. 1–9; Doctor Manual pp. 10–11; Mobile PDF pp. 11–12 | **Reception & DCC Walk-In Intake & 80mm Ticket Slip:** Both Staff (inline Walk-in panel on Staff Command Center) and Doctors (`+` button on Pending Walk-ins in DCC) can register a walk-in patient (`Select Patient`, `Assign to Primary Doctor` toggle, `Add Walk-in`). Submitting opens the `Walk-in Added Successfully` modal displaying `Queue Number`, `Patient Name`, `Assigned Doctor`, `Check-in Time`, and the three action buttons: `Print Ticket Slip`, `Public Screen`, and `Done`. |
| **`INV-LEG-10`** | [`DENTRA_V2_REVISED_DOCS_MANUAL_PARITY_REVIEW_2026-11-02.md:60`](file:///home/zendrick/projects/Clinic/docs/architecture/DENTRA_V2_REVISED_DOCS_MANUAL_PARITY_REVIEW_2026-11-02.md#L60); `01-LEGACY-MANUAL-CONTROL-REGISTRY.md` (`LEGACY-QUE-04`) | **Public Waiting Screen Zero-PHI Modernization:** While Legacy V1's raw screen showed a patient initial, DENTRA V2 enforces an approved **Zero-PHI Public Waiting Display** (`/display/{tenantSlug}/{branchSlug}`) showing ticket codes and doctor/room status only (zero patient names, initials, chart numbers, or medical data). |
| **`INV-LEG-11`** | Doctor Manual pp. 1–5; Mobile PDF pp. 1–5 | **Doctor Command Center (DCC) Live Queue & Status-Dependent Row Actions:** Live Queue displays `Now Serving` (with `Workspace`, `Revert`, `No Show`), `Next in Queue`, and `Waiting` count. The Today's Appointments list and `Full Modal List →` provide status-dependent actions: `Check In`, `View Record`, `Reschedule`, `Next Patient`, and `Workspace` (`Open Workspace`). |
| **`INV-LEG-12`** | Doctor Manual pp. 6–9; Mobile PDF pp. 5–9; [`sticky_toolbar.php`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/resources/views/doctor/sticky_toolbar.php); [`digital_index_card.php:85-148`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/includes/components/digital_index_card.php#L85-L148) | **Patient Workspace KPIs, 8 Action Buttons & Unsaved-Changes Guard:** The workspace displays `Patient Information`, `Visit Summary` (`Total Fees`, `Package Discount`, `Total Paid`, `Today's Charges`), `Digital Index Card`, `Clinical SOAP & Consultation Notes` (with `Autosaved` indicator and the 4 legacy Quick Tags: `+ Complaint`, `+ Findings`, `+ Assessment`, `+ Plan`), `Photos & Clinical Attachments` (`0/5 Max 5 images`), and the 8 action controls (`+ Add Row`, `Save`, `Docs`, `Notes` / `Notes & History`, `Revert`, `No Show`, `Complete`, `Close`). Closing with unsaved changes triggers an explicit unsaved-changes confirmation guard. |
| **`INV-LEG-13`** | Staff Manual p. 61; Doctor Manual p. 62; [`digital_index_card.php:27-39`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/includes/components/digital_index_card.php#L27-L39); [`save_ledger_rows.php`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/save_ledger_rows.php) | **Digital Index Card 11-Column Contract, Completed-Row Lock & Staff Payment-Only Rule:** (1) The 11 columns are `Tdy`, `Date`, `Treatment Procedure`, `Tooth`, `Fee`, `Disc`, `Total`, `Paid`, `Bal`, `Status`, `Act`. (2) **Completed Lock:** *"You can't edit or change the inputs once the treatment are done or completed"* (lock icon in `Act`; post-completion edits require an audited reason and log to `ledger_edit_log`). (3) **Staff Payment-Only Rule (Staff Manual p. 61):** *"Staff are only allowed to input payments or process payment inside the treatment ledger and the staff cannot edit the other text fields."* |
| **`INV-LEG-14`** | Doctor Manual p. 7; Mobile PDF p. 7; [`upload_visit_attachment.php:67-125`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/upload_visit_attachment.php#L67-L125) | **5-Image Visit Attachment Cap & Completed-Visit Upload Lock:** Maximum **5 attachments per visit** (`$count >= 5` rejected with `"Maximum 5 attachments per visit. Remove an existing image first."`). Attachments cannot be uploaded to a completed visit (`status === 'completed'` -> `HTTP 403`). |
| **`INV-LEG-15`** | [`TESTING_CHECKLIST.md:11-28`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/TESTING_CHECKLIST.md#L11-L28); [`DENTRA_V2_REVISED_DOCS_MANUAL_PARITY_REVIEW_2026-11-02.md:69`](file:///home/zendrick/projects/Clinic/docs/architecture/DENTRA_V2_REVISED_DOCS_MANUAL_PARITY_REVIEW_2026-11-02.md#L69) | **Draft vs. Finalize & No False Paid Receipt on Visit Completion (`INV-20261124-0001` Rule):** Saving treatment rows during an open consultation saves draft ledger rows without prematurely generating an invoice. Completing a visit compiles **one unified invoice (`INV-YYYYMMDD-XXXX`)**. An Official Payment Receipt showing `PAID IN FULL` is issued **only when a verified payment was actually collected** (`total_paid > 0`). Completing a visit without collecting payment must NEVER auto-check or fabricate a payment transaction. |
| **`INV-LEG-16`** | Staff Manual pp. 73–76; Doctor Manual pp. 74–77; [`packages_list.php:62-125`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/packages_list.php#L62-L125) | **Clinic Packages Uniqueness, Creator Attribution & Contractual Edit Lock (`applied_cannot_edit`):** (1) Package names must be unique (case-insensitive). (2) `created_by` and `created_at` are displayed in the `Date Created & Creator` column. (3) Once a package has been applied to one or more patients (`applied_count > 0` in `patient_packages`), editing its contract terms is disabled (`applied_cannot_edit`). |
| **`INV-LEG-17`** | Staff Manual pp. 50–60, 86–88; Doctor Manual pp. 51–61 | **Patient Package Enrollment & Installment Accounting:** A patient may hold only one active package at a time (`Avail Package Now` -> `Enroll Patient`). Recording a package installment (`Pay` / `Record Payment`) validates `amount <= remaining_balance`, decrements `remaining_balance`, increments `amount_paid`, logs to `Package Payment History` (`Date`, `Amount Paid`, `Prev Balance`, `New Balance`, `Remarks`, `Recorded By`), and generates a formal package invoice (`INV-YYYYMMDD-XXXX`). |
| **`INV-LEG-18`** | Staff Manual pp. 77–85; [`staff_void_invoice.php`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/staff_void_invoice.php) | **Billing Hub Paid vs. Unpaid Receipt Modals & Void Invoice Governance:** Billing supports searching all records, filtering by `Invoice Status` (`All`, `Unpaid`, `Paid`, `Void`) and `Billing Source` (`All Sources`, `Clinical`, `Package`). Paid invoices display `OFFICIAL PAYMENT RECEIPT - PAID` (`Paid in Full`, `Email Receipt`, `Print Receipt`). Unpaid invoices display `OFFICIAL PAYMENT RECEIPT – UNPAID` (`UNPAID`, `Email Receipt`, `Print Receipt`, `Record Payment`). Voiding an invoice requires a mandatory `reason` and logs an immutable `PaymentTransaction` (`void` / `refund`). *(Note: In V2, `Void Invoice` is restricted to Admin/Owner with automatic package/ledger balance restoration — see Section 4 item #2).* |
| **`INV-LEG-19`** | Staff Manual pp. 25–31; Doctor Manual pp. 26–32; [`admin_bulk_resend_pending_confirmations.php`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/admin_bulk_resend_pending_confirmations.php) | **Follow-Up Center 6 Canonical Queues & Bulk Resend Lock:** The Follow-Up Center provides 6 exact status sections: `All`, `Pending`, `Confirmed`, `Inactive / Missed`, `With Balance`, and `Ready to Schedule`, with filters (`Date`, `Schedule Status`, `Email Status`, `Search Patient`, `Apply`, `Reset`) and `Bulk Resend Confirmation Emails` (requiring `confirm_bulk` confirmation and concurrency/cooldown protection). |
| **`INV-LEG-20`** | [`TESTING_CHECKLIST.md:33-37, 54-56`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/TESTING_CHECKLIST.md#L33-L37) | **Responsive Single-Row Navigation & Queue Role Guards:** Workspace tabs and Patient Record tabs render in a single horizontal scrollable row (`flex-nowrap`) on tablet and mobile without awkward multi-line wrapping, and staff viewing a patient currently `In Consultation (DCC)` cannot override the doctor's active visit. |

---

## 3. Nine-Workflow Source-Grounded Acceptance Baseline (All 13 Required Attributes)

### WORKFLOW 1 — Patient Registration & Directory Search (`LEGACY-PAT-01`, `LEGACY-PAT-02`)
1. **Responsible User Role:** `staff`, `doctor`, `admin`, `org_owner`
2. **Preconditions:** Authenticated session in active tenant and branch; operational write access (`!isReadOnly`).
3. **Starting Page:** Patient Records Directory (`patient_records_list.php` -> V2 `GET /app/patients`).
4. **Exact User Actions & Sequence:**
   - Open `/app/patients`.
   - Search existing patients via `Search Patient` input and `Search` button, or toggle directory tabs (`All`, `Assigned` / `My Patients`, `Unassigned`).
   - Click `Patient Registration` (`Add Patient`) in the top toolbar to open the `Add Patient Record` modal (Staff Manual pp. 32–35; Doctor Manual pp. 33–36).
   - Enter `First Name`, `Middle Name (Optional)`, `Last Name / Surname`, `Suffix (Optional)`, `Email Address`, `Phone Number`, `Birthday` (`Month`, `Day`, `Year`), `Gender`, `Home Address (Optional)`.
   - Submit the form. If a soft-duplicate warning (`first_name + last_name + birth_date`) is raised, verify warning and submit with an explicit override reason.
   - Click `Open Record` on the newly created row and refresh the browser (`F5`).
5. **Required Fields:** `first_name`, `last_name`, `birth_date`, `phone`, `sex` (and `email` when provided/required by form validation).
6. **Validation Rules:** Normalized email uniqueness within tenant (via `email_lookup_hmac`); PH phone format normalization; soft-duplicate check on name + birthday requiring explicit override reason; atomic chart number generation (`YYYY-NNNNN`).
7. **Expected Buttons, Controls, Dialogs & Navigation:** Top toolbar (`Search Patient`, `Search`, `Filter`, `Clear`, `All Activity Logs`, `Patient Registration`), directory tabs (`All`, `Assigned` / `My Patients`, `Unassigned`), table columns (`Patient ID`, `Name`, `Contact Info`, `Assigned Doctor`, `Visits`, `Last Visit` [`No visits` when 0], `Action: Open Record`), registration success banner with chart number badge.
8. **Backend Operation:** `GET /app/patients`, `POST /app/patients` -> `PatientRegistrationController::store` -> `RegisterPatientAction`.
9. **Database Entities Affected:** `patients` (AES-256-GCM encrypted PII + HMAC blind indexes), `patient_branch_assignments`, `security_audit_events`.
10. **Expected State Transitions:** New patient record created with `status = 'active'`, assigned atomic `chart_number`, placed in `Unassigned` pool (if created by staff) or assigned to creating doctor.
11. **Next Workflow Step:** Workflow 2 (Dentist Assignment) or Workflow 3 (Appointment Scheduling) or Workflow 4 (Walk-In Check-In).
12. **Failure & Recovery Behavior:** Duplicate email or missing required fields returns `HTTP 422` validation errors inside the modal without losing user input; expired subscription returns `HTTP 403 READ_ONLY_MODE`.
13. **Permissions & Restrictions:** `patients.view`, `patients.create`; strict tenant and branch isolation (zero cross-tenant patients returned).

---

### WORKFLOW 2 — Dentist Assignment, Transfer & Release Governance (`LEGACY-PAT-03` to `LEGACY-PAT-07`)
1. **Responsible User Role:** `staff`, `admin`, `org_owner` (assign any verified doctor, transfer, release); `doctor` (self-assign unassigned patient only; transfer or release own assigned patient only).
2. **Preconditions:** Registered patient in active tenant/branch; target doctor holds active membership and verified `DentistProfile`.
3. **Starting Page:** Patient Directory (`/app/patients`) or Patient Record Modal (`/app/patients?patient_id={id}`) (Staff Manual pp. 37–47; Doctor Manual pp. 38–48; `staff_assign_patient.php`; `doctor_release_patient.php`).
4. **Exact User Actions & Sequence:**
   - **Direct Assignment:** From `Unassigned` tab, click `Assign` (Staff) or `Assign to Me` (Doctor) -> select verified doctor -> confirm.
   - **Transfer Doctor:** Open Patient Record header -> click `Transfer Doctor` -> verify `Patient` and `Current Doctor` are read-only -> select new doctor in `Transfer To` -> enter `Transfer Reason (Optional)` -> click `Transfer Patient`.
   - **Release Patient:** Open Patient Record header -> click `Release Patient` -> verify `Patient` and `Current Doctor` -> enter `Release Reason` -> click `Release Patient`.
   - **Activity Verification:** Click `All Activity Logs` in top toolbar to open `Master Clinic Activity & Transfer Feed` modal -> filter by `Transfers & Releases` -> verify chronological event row and click `Open Record`.
5. **Required Fields:** Assign/Transfer: `doctor_id` (`to_doctor_id`). Release: `reason` (mandatory in `doctor_release_patient.php:89`, optional fallback `'Patient Released'` for staff in `staff_assign_patient.php:121`).
6. **Validation Rules:**
   - `INV-LEG-02`: Doctor self-assign only (`$to_doctor_id !== $currentUserId` -> `403`).
   - `INV-LEG-03`: Cannot assign if already assigned (`400`/`409`); cannot transfer if currently `in_service` (`409 PATIENT_IN_SERVICE`); doctor can only transfer own patient (`403`) and never to self (`400`/`422`).
   - `INV-LEG-04`: Cannot release if patient has active future appointments (`409 active_future_appointments_exist`).
7. **Expected Buttons, Controls, Dialogs & Navigation:** `Assign`, `Assign to Me`, `Transfer Doctor` modal (`Cancel`, `Transfer Patient`), `Release Patient` modal (`Cancel`, `Release Patient`), `All Activity Logs` modal (`All Events`, `Services Delivered`, `Transfers & Releases`, `Visits & Notes`, `Search Patient, Doctor, or Activity`, `Open Record`).
8. **Backend Operation:** `POST /app/patients/{patient}/assign-doctor`, `POST /app/patients/{patient}/transfer-doctor`, `POST /app/patients/{patient}/release-doctor`, `GET /app/patients/activity-feed`.
9. **Database Entities Affected:** `patient_doctor_assignments` (`is_active`), `patient_release_logs`, `appointments` (future appointments re-synced on transfer), `queue_tickets` (today's waiting ticket re-synced on transfer), `security_audit_events`.
10. **Expected State Transitions:** `Unassigned` -> `Assigned (Doctor A)` -> `Assigned (Doctor B)` (on transfer) -> `Unassigned` (on release).
11. **Next Workflow Step:** Workflow 3 (Appointment Scheduling).
12. **Failure & Recovery Behavior:** Attempting release while future appointment exists returns `409`; cancelling the future appointment and retrying release succeeds cleanly.
13. **Permissions & Restrictions:** `patients.assign_doctor`, `patients.transfer_doctor`, `patients.release_doctor`; doctor activity feed scoped to doctor's assigned patients.

---

### WORKFLOW 3 — Appointment Scheduling & Patient Confirmation (`LEGACY-APT-01` to `LEGACY-APT-04`)
1. **Responsible User Role:** `staff`, `doctor`, `admin`, `org_owner`; Public `patient` (via single-use signed confirmation token).
2. **Preconditions:** Active patient and active verified dentist with configured shift schedule in branch.
3. **Starting Page:** Calendar (`/app/calendar`) or Patient Record `Create Appointment` button (Staff Manual pp. 10–24; Doctor Manual pp. 12–25; `create_appointments.php`; `appointment_creation_service.php`; `confirm_appointment.php`).
4. **Exact User Actions & Sequence:**
   - Open `/app/calendar` and verify `Toggle Sidebar`, `New Appointment`, `Today`, `Previous`/`Next`, view switchers (`Month`, `Week`, `Day`, `Agenda`), `Search Assigned Patient`, `Doctors` filter, `Status` filter, and mobile `Quick Add (+)`.
   - Click `New Appointment` (or `Create`).
   - Select patient in `Patient Name` async search (`/app/calendar/patients?q=`).
   - Verify `Attending Doctor` is **locked to self** when logged in as a `doctor` (Doctor Manual p. 16) and selectable when logged in as `staff`/`admin` (Staff Manual p. 14).
   - Enter `Purpose of Visit` and `Clinical Notes`, and verify `Appointment Preview` (`Patient`, `Email`, `Doctor`, `Date`, `Time`, `Status`) and `Patients Booked on This Day` counter (`/app/calendar/day-count`).
   - Test **Mode A — Fixed Slot (`fixed_one_hour`)**: select date and available 1-hour time slot (`/app/calendar/slots`) -> click `Save Appointment`. Then attempt an overlapping booking for the same doctor/slot and verify `409` rejection.
   - Test **Mode B — Open Time (`open_time`)**: select `Open Time` (`Duration: Open Time (Flexible Visit)`), select date -> click `Save Appointment`.
   - Click the saved calendar event to open the **Appointment Quick View Drawer** (Staff Manual pp. 19–24; Doctor Manual pp. 20–25):
     - Inspect Tab 1 (`Appointment Details` / `Details`) and Tab 2 (`Billing & Payments`).
     - Test Quick Actions & More Options: `Confirm`, `Send Reminder` (verify 60s cooldown), `Reschedule` (verify disabled for `open_time`), `Cancel`, `No-Show`, `More Options` -> `Copy Link`, `Duplicate`, `Check In`, `Start Visit`.
   - Open the public confirmation link (`/confirm-appointment?token=...`) in an unauthenticated context -> verify purpose is shown without private clinical notes -> submit confirmation -> verify single-use token consumption and expired-token rejection.
5. **Required Fields:** `patient_id`, `dentist_user_id`, `appointment_day`, `scheduling_type` (`fixed_one_hour` or `open_time`), `scheduled_start_at` (required for `fixed_one_hour`, forbidden for `open_time`), `purpose`.
6. **Validation Rules:** `INV-LEG-06` & `INV-LEG-07`: Fixed-slot overlap rejection (`409`); open-time slot rejection (`422`); same-day duplicate appointment check (`409` / warning); off-duty schedule conflict (`409`); single-use 48-hour confirmation token.
7. **Expected Buttons, Controls, Dialogs & Navigation:** `Toggle Sidebar`, `New Appointment`, `Create`, `Month`/`Week`/`Day`/`Agenda`, `Save Appointment`, `Cancel`, Quick View tabs (`Details`, `Billing & Payments`), `Send Reminder`, `Reschedule`, `Close`, `More Options` (`Copy Link`, `Duplicate`, `Check In`, `Start Visit`).
8. **Backend Operation:** `GET /app/calendar*`, `POST /app/appointments`, `PATCH /app/appointments/{appointment}/reschedule`, `POST /app/appointments/{appointment}/{confirm,cancel,no-show,start-visit}`, `POST /app/appointments/{id}/{remind,resend-confirmation}`, `GET/POST /confirm-appointment`.
9. **Database Entities Affected:** `appointments`, `appointment_status_histories`, `appointment_tokens`, `notification_deliveries`, `calendar_change_events`.
10. **Expected State Transitions:** `pending_confirmation` -> `confirmed` (via staff confirm or patient token) -> `checked_in` / `seated` / `completed`, or `rescheduled` / `cancelled` / `no_show`.
11. **Next Workflow Step:** Workflow 4 (Reception Arrival & Check-In).
12. **Failure & Recovery Behavior:** Overlapping slot or reused/expired confirmation token is rejected without corrupting existing appointment state.
13. **Permissions & Restrictions:** `appointments.view`, `appointments.create`, `appointments.update`, `appointments.cancel`; doctor locked to self on creation.

---

### WORKFLOW 4 — Reception Arrival & Walk-In Check-In (`LEGACY-QUE-01`, `LEGACY-QUE-02`, `LEGACY-QUE-04`)
1. **Responsible User Role:** `staff`, `admin`, `org_owner` (Reception Command Center); `doctor` (DCC Walk-In addition & scheduled check-in); Public Display (unauthenticated Zero-PHI TV screen).
2. **Preconditions:** Active branch; scheduled appointment for today or registered walk-in patient.
3. **Starting Page:** Staff Command Center Dashboard (`/app/staff/dashboard` or `/app/reception`) (Staff Manual pp. 1–9).
4. **Exact User Actions & Sequence:**
   - Verify the 4 Dashboard Summary KPI counters (`Patients Waiting`, `In Consultation`, `Completed Visits`, `Today's Confirmed`).
   - Verify Appointments queue filter pills (`All`, `In Consultation`, `Waiting`, `Walk-in`, `Done`, `Scheduled`, `No Show`) and `#searchWorkspace` (`Search appointments...`).
   - **Scheduled Check-In:** Locate today's `Scheduled` / `Confirmed` appointment row and click `Check In` (`POST /app/queue/tickets`).
   - **Walk-In Registration:** In the `Walk-in` panel (Staff Manual pp. 7–9), use `Select Patient`, toggle `Assign to Primary Doctor` (or select a specific attending doctor / leave unassigned), and click `+ Add Walk-in`.
   - **Walk-In Added Successfully Modal (`#walkinSuccessModal`):** Verify `Queue Number`, `Patient Name`, `Assigned Doctor`, and `Check-in Time`, plus the 3 buttons: `Print Ticket Slip` (80mm thermal layout), `Public Screen`, and `Done`.
   - **Unassigned Walk-In Routing & Cancellation:** Assign an unassigned walk-in (`Assign` -> `PATCH /app/queue/tickets/{ticket}/assign`), reassign a waiting ticket, or cancel a waiting ticket (`Cancel` -> `POST /app/queue/tickets/{ticket}/cancel`).
   - **Duplicate Check-In Guard:** Attempt to check in a patient who already has an active waiting/in-service queue ticket today and verify rejection.
   - **Zero-PHI Public Waiting Display:** Open `/display/{tenantSlug}/{branchSlug}` and `/display/{tenantSlug}/{branchSlug}/state` and verify ticket codes and doctor/chair labels render with **zero PHI**.
5. **Required Fields:** `patient_id` (or `appointment_id`), `is_walk_in` boolean, optional `dentist_user_id`.
6. **Validation Rules:** `INV-LEG-09` & `INV-LEG-10`: Sequential daily ticket code generation per branch; duplicate active ticket prevention; Zero-PHI public display output.
7. **Expected Buttons, Controls, Dialogs & Navigation:** Filter pills (`All`, `Waiting`, `Walk-in`, `Done`, `Scheduled`, `No Show`), `View`, `Check In`, `Cancel`, `Assign`, `+ Add Walk-in`, `#walkinSuccessModal` (`Print Ticket Slip`, `Public Screen`, `Done`).
8. **Backend Operation:** `GET /app/staff/dashboard`, `POST /app/queue/tickets` (`CheckInQueueTicketAction`), `PATCH /app/queue/tickets/{ticket}/assign`, `POST /app/queue/tickets/{ticket}/cancel`, `GET /display/{tenantSlug}/{branchSlug}*`.
9. **Database Entities Affected:** `queue_tickets`, `queue_assignment_logs`, `appointments` (`status = 'checked_in'`), `calendar_change_events`.
10. **Expected State Transitions:** Appointment `confirmed`/`scheduled` -> `checked_in`; Queue Ticket created in `waiting` state; counter `Patients Waiting` increments.
11. **Next Workflow Step:** Workflow 5 (Doctor Command Center & Chair Session).
12. **Failure & Recovery Behavior:** Clicking `Done` on `#walkinSuccessModal` closes the modal without re-submitting; duplicate check-in returns `409`/`422`.
13. **Permissions & Restrictions:** `queue.view`, `queue.manage`, `appointments.check_in`; public display endpoint exposes zero patient PII/PHI.

---

### WORKFLOW 5 — Doctor Command Center (DCC) & Chair Session (`LEGACY-QUE-03`)
1. **Responsible User Role:** Verified `doctor` (or authorized Solo-Practice Clinician in `solo_practice` mode).
2. **Preconditions:** Active verified `DentistProfile` in branch; waiting queue ticket(s) or pending walk-in(s).
3. **Starting Page:** Doctor Command Center (`/app/dcc`) (Doctor Manual pp. 1–5, 10–11; Mobile PDF pp. 1–5, 11–12).
4. **Exact User Actions & Sequence:**
   - Toggle dentist availability status (`Available`, `Idle` / `Busy`, `Break Time`) (`POST /app/dentists/status`) and verify persistence across refresh.
   - In the **Live Queue** section (`Now Serving`, `Next in Queue`, `Waiting`), click `Next Patient` (`POST /app/queue/call-next`) or click `Next Patient` / `Call` on a specific waiting row (`POST /app/queue/tickets/{ticket}/call`).
   - In the **Pending Walk-ins** section, test claiming an unassigned walk-in (`Start` / `Claim` -> `POST /app/queue/tickets/{ticket}/accept-walkin`) and test the floating `+` button (`data-testid="btn-floating-add-walkin"`) which opens the `Add Walk-In` modal (`Select Patient`, `Assign to Primary Doctor` / `Assign to Me`, `+ Add Walk-in`).
   - Verify the **`NOW SERVING`** card displays the patient, ticket code, start time, and the 3 controls: `Workspace`, `Revert`, and `No Show`.
   - Test `Revert` (`POST /app/queue/tickets/{ticket}/revert`) -> confirm patient returns to `waiting` and chair session releases to `available`.
   - Call patient again and test `No Show` (`POST /app/queue/tickets/{ticket}/no-show`) -> confirm ticket/appointment marked `no_show` and chair releases.
   - Call next waiting patient and click `Workspace` to enter `/app/clinical/encounters/{visit_id}`.
5. **Required Fields:** Active `ticket_id` (or non-empty waiting queue for `call-next`).
6. **Validation Rules:** `INV-LEG-11`: Only a verified dentist (or solo-practice clinician) may call patients into a chair session; calling a patient atomically locks the ticket (`lockForUpdate()`), occupies `dentist_chair_sessions`, transitions `queue_tickets.status` to `in_service` (`current`), and initializes/links `patient_visits` (`status = 'open'`).
7. **Expected Buttons, Controls, Dialogs & Navigation:** Availability toggles (`Available`, `Idle`, `Break Time`), `Next Patient`, `Workspace` (`Open Workspace`), `Revert`, `No Show`, Today's Appointments actions (`Check In`, `View Record`, `Reschedule`, `Next Patient`, `Workspace`), `Full Modal List →`, Pending Walk-ins `Claim`/`Start` and floating `+` (`btn-floating-add-walkin`).
8. **Backend Operation:** `GET /app/dcc`, `POST /app/queue/call-next`, `POST /app/queue/tickets/{ticket}/{call,accept-walkin,revert,no-show}`, `POST /app/dentists/status`.
9. **Database Entities Affected:** `queue_tickets`, `dentist_chair_sessions`, `patient_visits`, `appointments`, `dentist_profiles`, `calendar_change_events`.
10. **Expected State Transitions:** `queue_tickets.status`: `waiting` -> `in_service` (`current`); `dentist_chair_sessions.status`: `available` -> `occupied`; `patient_visits.status`: `open`.
11. **Next Workflow Step:** Workflow 6 (Clinical Encounter & SOAP Notes).
12. **Failure & Recovery Behavior:** Concurrent `call-next` requests are serialized via DB row locks so two doctors cannot claim the same unassigned ticket; empty queue returns clean empty state.
13. **Permissions & Restrictions:** Verified dentist standing required (`403` for `staff` or unverified doctors in `team_based` mode).

---

### WORKFLOW 6 — Clinical Encounter & SOAP Notes (`LEGACY-CLN-01`, `LEGACY-CLN-03`)
1. **Responsible User Role:** Verified `doctor` (or authorized Solo-Practice Clinician).
2. **Preconditions:** Active `PatientVisit` encounter (`/app/clinical/encounters/{visit}`).
3. **Starting Page:** Clinical Encounter Workspace (`/app/clinical/encounters/{visit}`) (Doctor Manual pp. 5–9, 64–66; Mobile PDF pp. 5–9).
4. **Exact User Actions & Sequence:**
   - Open `/app/clinical/encounters/{visit}` and verify `Patient Information` (name, ticket #, visit date, contact info, `OPEN` status) and the 4 `Visit Summary` financial KPI cards (`Total Fees`, `Package Discount`, `Total Paid`, `Today's Charges`).
   - In **Clinical SOAP & Consultation Notes**, test the 4 legacy Quick Tags (`+ Complaint`, `+ Findings`, `+ Assessment`, `+ Plan`) and enter `Subjective`, `Objective`, `Assessment`, and `Plan` notes.
   - Verify `Save` and `Autosaved` behavior (`POST /app/clinical/encounters/{visit}/notes`) and verify optimistic locking (`version` increment; stale version returns `409 Conflict`).
   - Test signing and locking the clinical note (`sign: true` -> `is_locked = true`, `locked_at`, `locked_by`).
   - Verify that once locked (or after visit completion), direct edits to SOAP notes are rejected with `422`, and post-lock changes require appending an immutable amendment (`POST /app/clinical/encounters/{visit}/amendments`) with a required `amendment_text` and `reason`.
   - Click `Notes` (`Notes & History`) in the sticky toolbar to inspect the historical SOAP & amendment timeline.
5. **Required Fields:** SOAP draft: `subjective`, `objective`, `assessment`, `plan`, `version`. Amendment: `amendment_text` (`min:3`), `reason` (`min:3`).
6. **Validation Rules:** `INV-LEG-12`: Only a verified dentist (or solo-practice clinician) can author, sign, or amend SOAP notes (`403` for `staff` or unverified dentist); locked notes cannot be overwritten; amendments are append-only in `clinical_note_amendments`.
7. **Expected Buttons, Controls, Dialogs & Navigation:** 4 Visit Summary KPI cards, Quick Tags (`+ Complaint`, `+ Findings`, `+ Assessment`, `+ Plan`), `Autosaved` badge, 8 sticky toolbar buttons (`+ Add Row`, `Save`, `Docs`, `Notes`, `Revert`, `No Show`, `Complete`, `Close`), Amendment modal/form.
8. **Backend Operation:** `GET /app/clinical/encounters/{visit}`, `POST /app/clinical/encounters/{visit}/notes`, `POST /app/clinical/encounters/{visit}/amendments`.
9. **Database Entities Affected:** `clinical_notes`, `clinical_note_amendments`, `patient_visits`, `security_audit_events`.
10. **Expected State Transitions:** `clinical_notes.is_locked`: `false` (draft, version $v \to v+1$) -> `true` (signed/locked) -> immutable `clinical_note_amendments` appended.
11. **Next Workflow Step:** Workflow 7 (Odontogram, Digital Index Card & Attachments).
12. **Failure & Recovery Behavior:** Closing workspace (`Close`) with unsaved SOAP or ledger edits triggers the unsaved-changes confirmation guard (`INV-LEG-12`).
13. **Permissions & Restrictions:** Strict verified clinician authorship and license attribution (`signed_by_name`, `signed_by_license`).

---

### WORKFLOW 7 — Odontogram, Digital Index Card & Attachments (`LEGACY-CLN-02`, `LEGACY-CLN-04`, `LEGACY-CLN-05`)
1. **Responsible User Role:**
   - Odontogram, Procedure Authoring & Attachments: Verified `doctor` (or Solo-Practice Clinician).
   - Payment-Only Allocation on Digital Index Card (`Paid` column): `staff` with `billing.process_payment` capability.
2. **Preconditions:** Active `PatientVisit` encounter (`/app/clinical/encounters/{visit}`).
3. **Starting Page:** Clinical Encounter Workspace (`/app/clinical/encounters/{visit}`) and Patient Record `Treatment Ledger` / `Documents` tabs (Staff Manual pp. 60–65, 69–70; Doctor Manual pp. 6–9, 61–66, 70–71; Mobile PDF pp. 6–9; `save_ledger_rows.php`; `upload_visit_attachment.php`; `digital_index_card.php`).
4. **Exact User Actions & Sequence:**
   - **A. Interactive Odontogram:**
     - Toggle between **FDI Adult Permanent Dentition (32 teeth: `11–18, 21–28, 31–38, 41–48`)** and **FDI Pediatric Deciduous Dentition (20 teeth: `51–55, 61–65, 71–75, 81–85`)**.
     - Select a tooth and surface, record a condition (`POST /app/clinical/encounters/{visit}/odontogram/conditions`), verify condition history, clear a condition (`/clear`), refresh (`F5`), and verify persistence.
   - **B. Digital Index Card (Treatment Ledger):**
     - Click `+ Add Row` in the sticky toolbar.
     - Verify the 11 canonical columns (`Tdy`, `Date`, `Treatment Procedure`, `Tooth`, `Fee`, `Disc`, `Total`, `Paid`, `Bal`, `Status`, `Act`) and active package discount indicator badge (`Pkg: ...`).
     - Enter `Date`, `Tooth #`, `Treatment Procedure` (using procedure catalog autocomplete), `Fee`, `Disc`, `Paid`, `Tdy` checkbox, and `Remarks`, then click `Save` (`POST /app/clinical/encounters/{visit}/ledger`).
     - Verify `Visit Summary` KPIs (`Total Fees`, `Package Discount`, `Total Paid`, `Today's Charges`) and row `Total` / `Bal` recalculate accurately.
     - Click `History` to inspect the `Treatment Audit History` modal (`Date & Time`, `Action`, `Change Summary`, `Recorded By`).
   - **C. Critical Staff Payment-Only Restriction Test (`INV-LEG-13`):**
     - Authenticate as `staff` (`billing.process_payment`) and attempt to add/remove a row or alter `finding`, `tooth_number`, `fee`, or `discount_amount` -> verify `HTTP 403 UNAUTHORIZED_CLINICAL_MODIFICATION`.
     - As `staff`, update only `paid_amount` ($\le \text{net fee}$) on an existing row -> verify `HTTP 200` and audit log entry in `ledger_edit_logs`.
     - Attempt to enter `paid_amount > (fee - discount_amount)` -> verify `HTTP 422 OVERPAYMENT_NOT_ALLOWED`.
     - Verify completed/locked rows cannot be modified or deleted without an explicit `edit_reason` (`HTTP 422 COMPLETED_ROW_LOCKED`).
   - **D. Photos & Clinical Attachments (`INV-LEG-14`):**
     - In `Photos & Clinical Attachments` (`0/5 Max 5 images`), select `Attachment Type` (`xray`, `before`, `after`, `clinical_photo`, `other`), enter `Caption / Description`, and upload 5 valid images (`POST /app/clinical/encounters/{visit}/attachments`).
     - Attempt to upload a 6th attachment to the same visit and verify rejection (`HTTP 422` / `"Maximum 5 attachments per visit"`).
     - Click `Docs` in the sticky toolbar and open the Patient Profile `Documents` tab to verify all 5 uploaded files persist and stream via authorized signed URLs (`Open / Download Original`).
5. **Required Fields:** Odontogram: `tooth_number`, `condition_code`. Ledger Row: `ledger_date`, `finding`, `fee`. Attachment: `file` (image/supported format, max 10MB), `attachment_type`.
6. **Validation Rules:** `INV-LEG-13` & `INV-LEG-14`: FDI tooth numbering validation; staff payment-only lock (`403`); overpayment rejection (`422`); completed-row lock (`422`); immutable `ledger_edit_logs` diff on every change; 5-file per visit attachment cap (`422`); completed-visit attachment upload lock (`403`).
7. **Expected Buttons, Controls, Dialogs & Navigation:** Odontogram Adult/Pediatric toggle, surface selector, `+ Add Row`, `Save`, `Delete Row` (pending rows) / Lock icon (completed rows), `History` (`Treatment Audit History` modal), `Docs` (`Patient Documents` modal), `Upload` button (`0/5 Max 5 images`).
8. **Backend Operation:** `GET/POST /app/clinical/encounters/{visit}/odontogram*`, `GET/POST /app/clinical/encounters/{visit}/ledger`, `POST/GET/DELETE /app/clinical/encounters/{visit}/attachments*`.
9. **Database Entities Affected:** `tooth_conditions`, `tooth_condition_histories`, `visit_treatment_ledgers`, `ledger_edit_logs`, `visit_attachments`, `security_audit_events`.
10. **Expected State Transitions:** Draft ledger rows saved with `signed_by_user_id`; attachment counter increments `0/5` -> `5/5`; audit diffs appended to `ledger_edit_logs`.
11. **Next Workflow Step:** Workflow 8 (Visit Completion, Billing, Packages & POS).
12. **Failure & Recovery Behavior:** Rejected 6th attachment or rejected overpayment leaves existing 5 attachments and ledger balances untouched.
13. **Permissions & Restrictions:** Clinical authoring restricted to verified dentists; staff restricted strictly to `paid_amount` updates; org-admin branch bypass blocked from downloading confidential clinical attachments (`/api/documents/download`).

---

### WORKFLOW 8 — Visit Completion, Billing, Packages & POS (`LEGACY-CLN-01`, `LEGACY-BIL-01` to `LEGACY-BIL-03`)
1. **Responsible User Role:**
   - Complete Visit: Verified `doctor` (or Solo-Practice Clinician).
   - Clinic Package Catalog (`Create Package`, `Edit`, `Archive`) & Invoice Void/Refund (`Void Invoice`): `admin`, `org_owner`.
   - Patient Package Enrollment (`Avail Package Now` -> `Enroll Patient`) & POS Payment / Receipts (`Record Payment`, `Print Receipt`, `Email Receipt`): `staff`, `admin`, `org_owner`, and `doctor` (when authorized).
2. **Preconditions:** Active `PatientVisit` with treatment ledger rows and/or active `PatientPackage`; Pro plan entitlement (`clinic_billing`) for Billing Hub & Packages.
3. **Starting Page:** Clinical Workspace (`Complete` button), Clinic Packages (`/app/billing/packages`), Patient Profile `Package` & `Billing` tabs, and Billing Hub (`/app/billing` & `/app/billing/invoices/{id}`) (Staff Manual pp. 50–60, 66–69, 73–88; Doctor Manual pp. 9–10, 51–61, 67–70, 74–77; Mobile PDF p. 10; `TESTING_CHECKLIST.md`; `packages_list.php`; `staff_void_invoice.php`).
4. **Exact User Actions & Sequence:**
   - **A. Complete Visit Without Unintended Payment (`INV-LEG-15` & `INV-20261124-0001` Regression Check):**
     - In Clinical Workspace, click `Complete` to open `#cwCompleteVisitModal`.
     - Verify `Collect Treatment Fee Payment` and `Collect Package / Subscription Payment` checkboxes are **unchecked (`false`) by default** and payment inputs are **empty (`''`) by default**.
     - Select Follow-Up Decision (`Schedule Follow-Up`, `6-Month Recall`, or `No Follow-Up`) and click `Finalize & Complete Visit` **without** checking any payment box.
     - Verify `show_receipt = false`, zero `payment_transactions` rows are created, invoice is created with `amount_paid = 0.00` and `payment_status = 'unpaid'`, chair session is released to `available`, queue ticket advances to `done`, appointment advances to `completed`, and SOAP note locks (`is_locked = true`).
   - **B. Clinic Package Catalog & Contractual Edit Lock (`INV-LEG-16` & `INV-LEG-17`):**
     - Open `/app/billing/packages` -> click `Create Package` -> enter unique `Package Name`, `Payment Type` (`Installment` or `Full Payment`), `Discount (%)`, `Contract Amount (₱)` -> click `Save Package`.
     - Verify `Date Created & Creator` column displays creator name and timestamp.
     - Before enrollment (`Applied Count = 0`), click `Edit` and verify contract amount is editable.
     - Open a patient's profile (`Package` tab) -> verify `Avail Package` / `Avail Package Now` is visible -> click `Avail Package Now` -> select package -> click `Enroll Patient`.
     - Verify `Avail Package` button in the Patient Header is now hidden (`INV-LEG-05`) and attempting a duplicate active enrollment is blocked unless explicit replacement with a mandatory reason is used.
     - Return to `/app/billing/packages` -> click `Edit` on the enrolled package (`Applied Count >= 1`) -> verify contract price edit lock (`applied_cannot_edit`).
     - In Patient Profile `Package` tab, click `Pay` / `Record Payment` -> enter installment amount -> click `Record Payment` -> verify `Remaining Balance` decreases, `Amount Paid` increases, `Package Payment History` logs `Prev Balance` -> `New Balance`, and a formal package invoice (`INV-YYYYMMDD-XXXX`) + `PaymentTransaction` is created.
   - **C. Billing Hub, Partial/Full POS Payments & Paid vs. Unpaid Receipts (`INV-LEG-18`):**
     - Open `/app/billing`. Test `Search All Billing Records`, `Invoice Status` filters (`All`, `Unpaid`, `Paid`, `Void`), `Billing Source` filters (`All Sources`, `Clinical`, `Package`), date filters (`from_date`, `to_date`), and `Export CSV` (verifying formula-injection sanitization).
     - Open an unpaid invoice (`Details` -> `/app/billing/invoices/{id}`) and verify it displays **`UNPAID`** (`OFFICIAL PAYMENT RECEIPT – UNPAID`, `Paid: ₱0.00`, `Balance Due: Full Total`).
     - Click `Record Payment` -> submit a **partial payment** (e.g., `₱10.00` on `₱30.00`) -> verify status transitions to **`PARTIALLY PAID`** (`partial`), `amount_paid = ₱10.00`, `balance_due = ₱20.00`, and linked `VisitTreatmentLedger` `paid_amount` updates.
     - Submit duplicate payment reference / idempotency key / rapid retry and overpayment (`> balance_due`) -> verify `HTTP 422` rejection without balance mutation.
     - Submit the remaining **full payment** (`₱20.00`) -> verify status transitions to **`PAID`** (`PAID IN FULL`), `amount_paid = ₱30.00`, `balance_due = ₱0.00`.
     - Test `Print Receipt` and `Email Receipt` (`POST /app/billing/invoices/{invoice}/email-receipt`) and verify read-only viewing/printing/emailing never alters financial balances.
   - **D. Refund & Void (`INV-LEG-18`):**
     - As non-admin `staff`, attempt `POST /app/billing/invoices/{invoice}/void` -> verify `HTTP 403` rejection.
     - As `admin` / `org_owner`, click `Void Invoice`, attempt blank reason (verify blocked), enter mandatory reason (`min:5`), and confirm void/refund.
     - Verify invoice transitions to `void` (`VOIDED`), an immutable `void`/`refund` `PaymentTransaction` is recorded, linked `VisitTreatmentLedger` `paid_amount` resets to `0.00`, and linked `PatientPackage` `remaining_balance` is restored.
5. **Required Fields:** Complete Visit: `follow_up_decision`. Create Package: `package_name`, `payment_type`, `contract_amount`. Record Payment: `amount`, `payment_method`. Void Invoice: `reason` (`min:5`).
6. **Validation Rules:** `INV-LEG-15` through `INV-LEG-18` + Financial Incident Tests A–J invariants. Preserved forensic records for `INV-20261124-0001` (`invoices.id = 5`, `payment_transactions.id = 3`, `package_payments.id = 3`, `patient_packages.id = 1`, `patient_visits.id = 25`, `security_audit_events.id = 4451`) must remain untouched.
7. **Expected Buttons, Controls, Dialogs & Navigation:** `#cwCompleteVisitModal`, `Create Package`, `Save Package`, `Edit`, `Archive`, `Avail Package Now`, `Enroll Patient`, `Pay` / `Record Payment`, `View Payment History`, Billing filters (`All Sources`, `Clinical`, `Package`), `Details`, `Print Receipt`, `Email Receipt`, `Void Invoice`.
8. **Backend Operation:** `POST /app/clinical/encounters/{visit}/complete`, `GET/POST/PUT /app/billing/packages*`, `POST /app/patients/{patient}/packages/enroll`, `POST /app/patients/packages/{patientPackage}/payments`, `GET /app/billing*`, `POST /app/billing/invoices/{invoice}/{payments,void,email-receipt}`.
9. **Database Entities Affected:** `patient_visits`, `dentist_chair_sessions`, `queue_tickets`, `appointments`, `clinical_notes`, `clinic_packages`, `patient_packages`, `package_payments`, `invoices`, `invoice_items`, `payment_transactions`, `visit_treatment_ledgers`, `ledger_edit_logs`, `security_audit_events`.
10. **Expected State Transitions:** Visit `open` -> `completed`; Chair `occupied` -> `available`; Invoice `unpaid` -> `partial` -> `paid` -> `void`; Package `ACTIVE` -> `COMPLETED` (and restored to `ACTIVE` if installment invoice is voided).
11. **Next Workflow Step:** Workflow 9 (Follow-Up Center & Notification Audit).
12. **Failure & Recovery Behavior:** Failed/duplicate/overpayment requests roll back cleanly with `HTTP 422`; voiding a package installment atomically restores package balance.
13. **Permissions & Restrictions:** `clinic_billing` Pro entitlement gate; `billing.view`, `billing.write`, `billing.process_payment`, `billing.void_invoice` (Admin/Owner only).

---

### WORKFLOW 9 — Follow-Up Center & Notification Audit (`LEGACY-FUP-01`, `LEGACY-FUP-02`)
1. **Responsible User Role:** `staff`, `doctor`, `admin`, `org_owner`; Public `patient` (on `/portal/availability/{token}`).
2. **Preconditions:** Appointments, recalls, or unpaid balances exist in active branch.
3. **Starting Page:** Follow-Up Center (`/app/follow-ups`) (Staff Manual pp. 25–31; Doctor Manual pp. 26–32; `admin_bulk_resend_pending_confirmations.php`).
4. **Exact User Actions & Sequence:**
   - Open `/app/follow-ups` and verify the 6 exact canonical tabs (Staff Manual p. 25; Doctor Manual p. 26):
     1. `All` (actions: `Remind`, `Reschedule`, `Cancel`, `Patient Record`, `Confirm`, `Send`)
     2. `Pending` (actions: `Confirm`, `Send`, `Reschedule`, `Cancel`, `Patient Record`)
     3. `Confirmed` (actions: `Remind`, `Reschedule`, `Cancel`, `Patient Record`)
     4. `Inactive / Missed` (actions: `Review Availability`, `Send Reminder`, `Reschedule`, `Cancel`, `Patient Record`)
     5. `With Balance` (actions: `Send` [payment reminder], `View Billing`, `Patient Record`)
     6. `Ready to Schedule` (actions: `Review` / `Review Availability` -> `Schedule Appointment`, `Cancel`, `Patient Record`)
   - Test filters (`Date`, `Schedule Status`, `Email Status`, `Search Patient`, `Doctor`) with `Apply` and `Reset`.
   - Test row actions across each queue:
     - `Confirm` a pending appointment.
     - `Send` / `Remind` and inspect `notification_deliveries` audit status (`sent`, `queued`, `failed_terminal`).
     - `Reschedule` and `Cancel` via in-page modals.
     - `Patient Record` -> verify it opens `/app/patients?patient_id={id}` directly on the patient's 7-tab profile modal.
     - `View Billing` (on `With Balance` tab) -> verify it opens `/app/patients?patient_id={id}&tab=billing`.
     - `Review Availability` (on `Ready to Schedule` tab) -> inspect patient's submitted preferred dates (from `/portal/availability/{token}`) and click `Schedule Appointment`.
   - Test `Bulk Resend Confirmation Emails` (`POST /app/follow-ups/bulk-resend` with `confirm_bulk`) and verify 60-second cooldown suppression and missing-email skip accounting.
5. **Required Fields:** Target appointment/follow-up ID; `confirm_bulk = true` for bulk resend; reschedule date/time for `Reschedule` / `Schedule Appointment`.
6. **Validation Rules:** `INV-LEG-19`: Doctor view is strictly scoped to patients assigned to or treated by that doctor (`DEF-S6-01` & `DEF-WS1-012-05`); branch isolation enforced; 60s cooldown prevents bulk email floods; missing patient email returns `422` / `skipped_missing_email` (never fake success).
7. **Expected Buttons, Controls, Dialogs & Navigation:** 6 tabs (`All`, `Pending`, `Confirmed`, `Inactive / Missed`, `With Balance`, `Ready to Schedule`), `Apply`, `Reset`, `Bulk Resend Confirmation Emails`, row buttons (`Confirm`, `Send`, `Remind`, `Send Reminder`, `Reschedule`, `Cancel`, `View Billing`, `Review Availability`, `Patient Record`), Availability Review modal (`Schedule Appointment`).
8. **Backend Operation:** `GET/POST /app/follow-ups*`, `PATCH /app/follow-ups/{id}/status`, `POST /app/follow-ups/{id}/remind`, `POST /app/follow-ups/bulk-resend`, `POST /app/follow-ups/invite-patient`, `POST /app/follow-ups/payment-remind`, `POST /app/follow-ups/email-deliveries/{deliveryId}/retry`, `GET/POST /portal/availability/{token}`.
9. **Database Entities Affected:** `clinical_follow_ups`, `clinical_followup_logs`, `appointments`, `patient_availability_invitations`, `notification_deliveries`, `security_audit_events`.
10. **Expected State Transitions:** Pending appointment -> `confirmed`; Availability invitation -> `scheduled`/`confirmed` appointment; outbound email delivery -> `sent`/`queued`/`failed_terminal`.
11. **Next Workflow Step:** Loops back to Workflow 3 (Calendar) & Workflow 4 (Reception Check-In).
12. **Failure & Recovery Behavior:** Failed email deliveries record terminal/retryable error state and can be retried via `retryEmailDelivery`; expired subscription blocks write/send mutations (`403 READ_ONLY_MODE`).
13. **Permissions & Restrictions:** `follow_up.view`, `follow_up.manage`; doctor-specific patient scope and branch isolation.

---

## 4. Missing or Contradictory Source Items Identified Across Legacy Sources

In accordance with Section 3 (*"Do not invent new requirements when the source documents are silent. Mark those items NEEDS CLARIFICATION"*), our direct inspection of the original DOCX manuals, PDF, and Legacy V1 PHP source identified **4 subtle differences between the legacy manuals and the legacy PHP files**, all of which have documented resolutions:

| # | Item | What the Manual Says | What Legacy V1 PHP Code Says | Current DENTRA V2 Behavior & Disposition |
|---|---|---|---|---|
| **1** | **Release Reason Required vs. Optional** | Staff Manual p. 46 & Doctor Manual p. 47 label `Release Reason (Optional)` in the modal UI description. | [`doctor_release_patient.php:89`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/doctor_release_patient.php#L89) enforces `if ($reason === '')` -> `HTTP 422 "A release reason is required."`, while [`staff_assign_patient.php:121`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/staff_assign_patient.php#L121) defaults empty staff reason to `'Patient Released'`. | **PRESERVED:** V2 requires a release reason when a doctor releases a patient and records the reason in `patient_release_logs`. |
| **2** | **Who Can Void an Invoice & Paid Invoice Voiding** | Staff Manual p. 85 says: *"Void Invoice – Allows authorized users to void the invoice when the transaction should no longer be considered valid."* | [`staff_void_invoice.php:5,49`](file:///home/zendrick/projects/ProjectClinic%20-%20Copy/staff_void_invoice.php#L5) had `require_roles_json(['staff'])` and blocked voiding paid invoices (`if ($inv['payment_status'] === 'paid') throw new Exception("Cannot void a paid invoice.")`). | **MODIFIED WITH APPROVAL (`DEC-08` / `UAT-OWN-02`):** In V2, `Void Invoice` is restricted to `admin` / `org_owner` (`billing.void_invoice`) and supports voiding/refunding paid invoices with a mandatory reason while atomically restoring linked `PatientPackage` and `VisitTreatmentLedger` balances. |
| **3** | **Public Waiting Screen Patient Initial vs. Zero-PHI** | The 119-page desktop PDF (p. 55) showed a patient initial on the public TV screen; Staff Manual p. 9 describes broadcasting queue information. | `public_queue.php` displayed queue ticket status. | **MODIFIED WITH APPROVAL (Privacy Modernization `LEGACY-QUE-04`):** V2's public waiting display (`/display/{tenantSlug}/{branchSlug}`) exposes **strictly Zero PHI** (ticket code and doctor/chair label only, zero patient names or initials) for RA 10173 Data Privacy compliance. |
| **4** | **DCC Pending Walk-Ins Header `+` Button** | Doctor Mobile PDF pp. 4, 11 shows a `+` button inside the Pending Walk-ins card header. | In V2, a floating `+` button (`data-testid="btn-floating-add-walkin"`) was also added to DCC. | **MODIFIED WITH USER REQUEST:** Per your explicit instruction (*"remove the add walkin button in the card in dcc we dont need it we have + button"*), V2 removed the duplicate inline `+ Walk-In` button from the Pending Walk-ins card header while keeping the floating `+` button (`btn-floating-add-walkin`). |
