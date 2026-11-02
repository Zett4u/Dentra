# LEGACY V1 COMPLETE FUNCTIONAL INVENTORY
## Grounded Operational Workflow Trace & User Manual (119 Pages) Reconciliation

**Document ID:** `docs/migration/LEGACY-V1-COMPLETE-FUNCTIONAL-INVENTORY.md`  
**Primary User-Workflow Reference:** *Dominguez Dental Aesthetics DESKTOP Manual* (119 PDF Pages)  
**Reference Source Repository:** `/home/zendrick/projects/ProjectClinic - Copy` (Strictly READ-ONLY)  
**Target Migration System:** DENTRA V2 (`/home/zendrick/projects/Clinic`)  
**Audit Date:** 2026-11-02  
**Audit Standard:** Dual Ground Truth — Manual Demonstrated Workflow (UI outcomes) + Source Code Inspection (DB & domain semantics) + Multi-Tenant Boundaries.

---

## 1. Classification & Evidence Taxonomy

Every capability is analyzed through rigorous multi-source verification:
- **MANUAL-DEMONSTRATED [pp. X–Y]:** Explicitly documented in the 119-page user manual with step-by-step UI flows, buttons, and user outcomes.
- **LEGACY-SOURCE-VERIFIED:** Present, active, and verified in the Legacy V1 PHP/MySQL codebase, even where desktop manual screenshots focus on front-office intake rather than backend administrative operations. *Absence from manual does not imply obsolescence.*
- **OWNER-CONFIRMED:** Explicit operational clinic rules clarified directly by the owner (e.g., multi-dentist branch accommodation, patient assignment continuity, Meta Messenger replacement of SMS).
- **INTENTIONAL SECURITY MODERNIZATION:** Legacy operational behavior that was unsafe (e.g. unencrypted contact info, plaintext JSON files, SQL injection vectors, public PHI on waiting room monitors) modernized in DENTRA V2 with fail-closed security, key-per-tenant AES-256-GCM encryption, blind indexing, and tokenized zero-PHI public screens.
- **MULTI-TENANT ENFORCEMENT:** Strict query scoping (`tenant_id`, `branch_id`), prevention of cross-tenant leakage, and isolation across background jobs, exports, and SSE.

---

## 2. Module A: Patient Management & Identity

### A1. Patient Registration & Intake
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 2–18]` (Demographic registration: First Name, Last Name, Birthdate, Gender, Phone, Email, Residential Address, Chart Generation) / `[LEGACY-SOURCE-VERIFIED]` (Source: `patient_registration.php`, `db_connect.php`: medical history disclosures, cardiac/hypertension flags, emergency contacts).
- **User Roles:** `staff` (receptionist), `admin`.
- **Manual Workflow:** Staff inputs demographics -> submitting generates a unique chart number and creates a searchable patient record.
- **Multi-Tenant Invariant:** Tenant-scoped unique chart sequence (`tenant_chart_sequences`). Contact data encrypted using AES-256-GCM with tenant master key.
- **Classification:** **ACTIVE (`[MANUAL-DEMONSTRATED]` / `[SECURITY MODERNIZATION]`)**.

### A2. Patient Demographic & Medical Profile Editing
- **Evidence:** `[LEGACY-SOURCE-VERIFIED]` (Source: `staff_edit_patient.php`, `update_patient.php`, `patient_records_list.php`). *Note: Manual pp. 10–18 demonstrate demographic registration and initial search, not post-creation profile editing.*
- **User Roles:** `staff`, `doctor`, `admin`.
- **Manual Workflow:** Search patient -> Open profile drawer -> Edit contact numbers, residential address, emergency contact, or medical alert badges -> Save changes.
- **Multi-Tenant Invariant:** Tenant-scoped update query (`TenantContext::requireTenantId()`).
- **Classification:** **ACTIVE (`[LEGACY-SOURCE-VERIFIED]`)**.

### A3. Patient Directory & Fast Search
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 17–18]` (Directory search, patient table, last visit date). *Note: pp. 6–9 demonstrate name entry during intake.*
- **User Roles:** `staff`, `doctor`, `admin`.
- **Manual Workflow:** Type-ahead query by patient name, chart number, or phone. Paginated list shows chart number, full name, age/gender, contact number, primary assigned doctor, and last visit date.
- **Multi-Tenant Invariant:** Blind-index HMAC computed with tenant-specific salt to prevent cross-tenant enumeration.
- **Classification:** **ACTIVE (`[MANUAL-DEMONSTRATED]`)**.

### A4. Primary Dentist Assignment & Patient Transfers
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 19–22, 52, 59]` (Assign Doctor modal with clinical reason; Walk-in "Assign to Primary Doctor" toggle).
- **User Roles:** `staff`, `admin`, `doctor`.
- **Manual Workflow:**
  1. *Explicit Assignment (pp. 19–22):* Staff opens patient record -> clicks "Assign Doctor" -> selects attending dentist -> enters optional clinical reason -> confirms.
  2. *Walk-In Primary Doctor Toggle (p. 52):* On walk-in creation, "Assign to Primary Doctor" option defaults to ON, but can be switched OFF to allow any available doctor.
- **Domain Invariant:** Distinguish three dentist relationships:
  - *Permanent Primary Dentist:* `patients.primary_doctor_id` (long-term continuity of care).
  - *Scheduled Dentist:* `appointments.dentist_user_id` (booked for specific date/time).
  - *Treating Dentist:* `patient_visits.treating_doctor_id` / `queue_tickets.dentist_user_id` (conducted active chair session).
- **Classification:** **ACTIVE (`[MANUAL-DEMONSTRATED]`)**.

### A5. Master Clinic Activity & Transfer Feed ("All Activity Logs")
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 98–99]`; Source: `patient_records_list.php` (Activity tab), `activity_logs`.
- **User Roles:** `staff`, `doctor`, `admin`.
- **Manual Workflow:** Centralized timeline feed recording patient transfers, primary dentist reassignments, intake events, and clinical status changes with actor name, timestamp, and audit details.
- **Classification:** **ACTIVE (`[MANUAL-DEMONSTRATED]`)**.

---

## 3. Module B: Appointment Scheduling & Follow-Up

### B1. Fixed-Time Appointment Booking
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 23–35]`; Source: `staff_calendar.php`, `add_appointment.php`.
- **User Roles:** `staff`, `doctor` (role-restricted), `admin`.
- **Manual Workflow:**
  1. Staff selects date/time slot on calendar -> searches registered patient -> selects attending dentist (staff can select any verified dentist; **doctor's booking selector is locked to the logged-in doctor**, p. 28) -> inputs Purpose of Visit & Clinical Notes -> selects 1-hour slot.
  2. Modal displays live "Patient booked on selected day" conflict warning if patient already has an appointment.
  3. On submit, appointment is saved in `pending_confirmation` and an automated confirmation email is queued.
- **Classification:** **ACTIVE (`[MANUAL-DEMONSTRATED]`)**.

### B2. Open-Time (Anytime/Flexible) Appointment Scheduling
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 27–30]`; Source: `staff_calendar.php` (`scheduled_time = NULL`).
- **User Roles:** `staff`, `admin`.
- **Manual Workflow:** Staff toggles "Flexible / Open-Time" mode for patients arriving anytime during clinic hours. No fixed hour slot is reserved.
- **Database Effect:** Inserts row into `appointments` with `scheduling_type = 'open_time'`, `scheduled_start_at = NULL`, `scheduled_end_at = NULL`, and `appointment_day = YYYY-MM-DD`.
- **Classification:** **ACTIVE (`[MANUAL-DEMONSTRATED]`)**.

### B3. Patient Email Confirmation & Reschedule Loop
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 35, 39–49]`; Source: `confirm_appointment_action.php`, `includes/appointment_token_service.php`.
- **User Roles:** `staff`, `patient` (via email).
- **Manual Workflow:**
  1. Appointment created or rescheduled -> transactional email dispatched with clinic branding, date/time, dentist, and unique cryptographically signed confirmation link.
  2. Patient clicks link -> loads public branded landing page (`confirm_appointment_action.php`) -> displays appointment summary and "Confirm Appointment" button.
  3. Patient confirms -> status updates to `confirmed` in clinic Confirmations roster. Replay protection prevents corrupted state on link re-click.
  4. Staff can also manually trigger "Send Reminder / Resend Email" from appointment detail drawer (pp. 38–40).
- **Classification:** **ACTIVE (`[MANUAL-DEMONSTRATED]`)**.

### B4. Appointment Cancellation & Reason Capture
- **Evidence:** `[LEGACY-SOURCE-VERIFIED]` (Source: `cancel_appointment.php`). *Note: Manual pp. 41–43 illustrate appointment rescheduling.*
- **User Roles:** `staff`, `doctor`, `admin`.
- **Manual Workflow:** Staff selects appointment -> clicks Cancel Appointment -> selects structured reason (e.g. Patient Request, Doctor Unavailable, Emergency) -> slot is released immediately.
- **Classification:** **ACTIVE (`[LEGACY-SOURCE-VERIFIED]`)**.

### B5. Elapsed Appointment No-Show Processing
- **Evidence:** `[LEGACY-SOURCE-VERIFIED]` (Source: `mark_no_show.php`, cron jobs).
- **User Roles:** `staff`, `admin`, automated scheduler.
- **Manual Workflow:** Automated cron or manual staff action marks appointments whose scheduled time has lapsed without check-in as `no_show`.
- **Classification:** **ACTIVE (`[LEGACY-SOURCE-VERIFIED]`)**.

### B6. Appointment Rescheduling & History
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 36–40]`; Source: `reschedule_appointment.php`.
- **User Roles:** `staff`, `doctor`, `admin`.
- **Manual Workflow:** Detail drawer -> click Reschedule -> calendar slot selector -> validates conflict -> updates record with incremented version -> dispatches reschedule email to patient.
- **Classification:** **ACTIVE (`[MANUAL-DEMONSTRATED]`)**.

---

## 4. Module C: Reception & Live Queue Operations

### C1. Reception Staff Dashboard
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 50–51]`; Source: `staff_dashboard.php`.
- **User Roles:** `staff`, `admin`.
- **Manual Workflow:** 4 KPI cards (Patients Waiting, In Consultation, Completed Visits, Today's Confirmed) -> Two-column layout: Left column master Appointments table with 7 filter pills rail (`All`, `In Consultation`, `Waiting`, `Walk-in`, `Done`, `Scheduled`, `No Show`); Right column Walk-in intake form with Primary Doctor switch.
- **Classification:** **ACTIVE (`[MANUAL-DEMONSTRATED]`)**.

### C2. Scheduled Appointment Arrival Check-In (Staff & Doctor)
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 50, 62–65]`; Source: `checkin_appointment.php`, `create_queue_ticket.php`.
- **User Roles:** `staff`, `doctor`.
- **Manual Workflow:**
  1. Staff checks in patient from reception dashboard -> generates queue ticket (`Q-XXX`), status `waiting`.
  2. **Doctor checks in patient directly from DCC roster (pp. 62–65)** without requiring staff intermediary.
- **Classification:** **ACTIVE (`[MANUAL-DEMONSTRATED]`)**.

### C3. Walk-In Registration & Immediate Ticket Generation
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 50–56, 57–61]`; Source: `create_queue_ticket.php`.
- **User Roles:** `staff`, `doctor` (doctor adds walk-in from DCC, pp. 57–61), `admin`.
- **Manual Workflow:** Select patient -> toggle "Assign to Primary Doctor" (default ON) -> submit -> instant modal displays Queue Code (e.g. `WI-20261102-001`), "Print Ticket" button, and "Open Public Screen" link.
- **Classification:** **ACTIVE (`[MANUAL-DEMONSTRATED]`)**.

### C4. Public TV Waiting Room Queue Display & Ticket Printing
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 53–56]` / `[INTENTIONAL SECURITY MODERNIZATION]`; Source: `public_display.php`.
- **User Roles:** Public display monitor.
- **Modernization Rule:** The Legacy V1 public screen showed patient initials/names; DENTRA V2 modernizes this to display **sanitized ticket codes only** (`Q-014`, `WI-002`) and attending dentist column to prevent public PHI leakage.
- **Classification:** **ACTIVE (`[MANUAL-DEMONSTRATED]` / `[SECURITY MODERNIZATION]`)**.

---

## 5. Module D: Doctor Command Center (DCC)

### D1. DCC Master Operational Interface
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 57–67]`; Source: `doctor_dashboard.php`.
- **User Roles:** `doctor`, `admin`.
- **Manual Workflow:** Hero Area Live Queue Card with "Now Serving" (active patient, queue code, timer, Workspace button, Call Next button) and "Next in Queue" table -> Operations Row: Appointments table (left) + Pending Walk-ins table with `+ Add Walk-In` button (right).
- **Classification:** **ACTIVE (`[MANUAL-DEMONSTRATED]`)**.

### D2. Doctor Availability Status Management
- **Evidence:** `[LEGACY-SOURCE-VERIFIED]` (Source: `doctor_command_center_ajax.php`, `users.availability`). *Note: Manual pp. 58–60 illustrate doctor walk-in intake flow.*
- **User Roles:** `doctor`.
- **Manual Workflow:** Doctor toggles operational status: `Available`, `Idle`, `Break Time`. Toggling to Idle or Break Time pauses automatic queue ticket assignment without destroying the active consultation session.
- **Classification:** **ACTIVE (`[LEGACY-SOURCE-VERIFIED]`)**.

### D3. 3-Tier "Call Next" Priority Algorithm
- **Evidence:** `[LEGACY-SOURCE-VERIFIED]` (Source: `QueueService.php` / `ClaimNextQueuePatientAction.php`). *Note: Manual pp. 60–62 demonstrate Call Next UI button and arrival check-in.*
- **Logic:**
  - *Tier 1:* Doctor's own scheduled appointment currently due (within 15m window or open-time).
  - *Tier 2:* Shared eligible pool (alternate doctors' appointments where assigned doctor is busy/idle + unassigned walk-ins).
  - *Tier 3:* Shared fallback pool (any checked-in waiting patient in branch today).
- **Classification:** **ACTIVE (`[LEGACY-SOURCE-VERIFIED]`)**.

### D4. Alternate Doctor Takeover (Substitution)
- **Evidence:** `[OWNER-CONFIRMED]` (Clinic operational directive) / `[LEGACY-SOURCE-VERIFIED]` (Source: `ClaimNextQueuePatientAction.php` Tier 2).
- **User Roles:** `doctor`.
- **Manual Workflow:** When Doctor A is unavailable or in prolonged procedure, available Doctor B accommodates Doctor A's patient. The record preserves `appointments.dentist_user_id = Doctor A` (scheduled) while recording `patient_visits.treating_doctor_id = Doctor B` (treating).
- **Classification:** **ACTIVE (`[OWNER-CONFIRMED]` / `[LEGACY-SOURCE-VERIFIED]`)**.

---

## 6. Module E: Clinical Encounters & Doctor Workspace

### E1. Five-Tab Master Clinical Workspace Layout
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 68–69]`; Source: `doctor_workspace.php`.
- **User Roles:** `doctor`, `admin`.
- **Manual Workflow:** Master clinical container featuring 5 canonical tabs: `Clinical Workspace`, `Overview`, `Timeline & Activity`, `Packages`, `Invoices`.
- **Classification:** **ACTIVE (`[MANUAL-DEMONSTRATED]`)**.

### E2. SOAP Clinical Notes Editor & Quick Tags
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 78, 86–88]`; Source: `includes/workspace/soap_notes.php`.
- **Manual UI Invariant:** **Page 87 explicitly shows a single Clinical SOAP & Consultation Notes textarea with four quick-tag buttons**:
  - `+ Complaint`
  - `+ Findings`
  - `+ Assessment`
  - `+ Plan`
- **Rule:** Clicking each quick tag inserts the corresponding section label (`Complaint: `, `Findings: `, etc.) directly into the clinical note. Diagnostic hashtags (`#RoutineCheckup`, etc.) are prohibited as replacements for these 4 legacy quick tags.
- **Classification:** **ACTIVE (`[MANUAL-DEMONSTRATED]`)**.

### E3. Immutable Note Amendments
- **Evidence:** `[LEGACY-SOURCE-VERIFIED]` (Source: `includes/workspace/soap_notes.php`) / `[INTENTIONAL SECURITY MODERNIZATION]`.
- **User Roles:** `doctor`, `admin`.
- **Rule:** Once an encounter is finalized, notes are read-only. Corrections must be recorded via append-only signed amendments with actor ID, timestamp, and amendment reason.
- **Classification:** **ACTIVE (`[LEGACY-SOURCE-VERIFIED]` / `[SECURITY MODERNIZATION]`)**.

### E4. Clinical Attachments with Type, Caption & Preview
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 80–85]`; Source: `workspace-attachments.js`.
- **User Roles:** `doctor`, `staff`.
- **Manual Workflow:** Doctor/staff uploads clinical image/PDF -> selects attachment type (e.g. X-Ray, Panoramic, Intraoral Photo, Lab Result) -> inputs clinical caption -> lightbox modal preview.
- **Classification:** **ACTIVE (`[MANUAL-DEMONSTRATED]`)**.

### E5. Visit Completion Coupled with Follow-Up & Accounting
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 89–95]`; Source: `complete_appointment.php`, `includes/workspace/completion_modals.php`.
- **User Roles:** `doctor`.
- **Domain Invariant (Gate C):**
  1. Complete Visit modal summarizes procedure rows and session total.
  2. Doctor makes an **explicit follow-up decision** (Schedule Follow-Up Date or Mark No Follow-Up Needed).
  3. **A completed visit does NOT automatically mean a paid receipt.** A payment receipt is generated only if a payment is genuinely recorded. Patients with an outstanding balance leave with a balance due.
- **Classification:** **ACTIVE (`[MANUAL-DEMONSTRATED]`)**.

---

## 7. Module F: Odontogram & Dental Charting

### F1. FDI 32-Tooth Interactive Odontogram
- **Evidence:** `[LEGACY-SOURCE-VERIFIED]` (Source: `includes/workspace/odontogram.php`, `workspace-odontogram.js`).
- **User Roles:** `doctor`.
- **Manual Workflow:** Adult 32-tooth interactive visual chart. Doctor selects teeth, marks conditions (Sound, Caries, Restored, Missing, Crown, Extraction Indicated), and saves conditions per visit.
- **Classification:** **ACTIVE (`[LEGACY-SOURCE-VERIFIED]`)**.

### F2. Master Treatment Ledger (Digital Index Card)
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 70–77]`; Source: `includes/workspace/treatment_card.php`, `workspace-ledger.js`.
- **User Roles:** `doctor`, `staff`.
- **Manual Workflow:** High-density clinical-financial ledger table: Add Row -> Tooth # -> Procedure Description -> Attending Doctor -> Base Fee -> Package Discount -> Paid Amount -> Balance -> Save -> live running balance calculation.
- **Classification:** **ACTIVE (`[MANUAL-DEMONSTRATED]`)**.

### F3. Procedure Template Catalog Integration
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 72–74]` (Manual row entry, procedure description, tooth selection) / `[LEGACY-SOURCE-VERIFIED]` (Template catalog search with standard fees).
- **User Roles:** `doctor`, `admin`.
- **Classification:** **ACTIVE (`[MANUAL-DEMONSTRATED]` / `[LEGACY-SOURCE-VERIFIED]`)**.

---

## 8. Module G: Financial Transactions, Billing & Packages

### G1. Invoice Generation & Line-Item Charging
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 89–95, 100–104]`; Source: `create_invoice.php`.
- **User Roles:** `staff`, `doctor`, `admin`.
- **Manual Workflow:** Automatically compiles treatment ledger rows into a numbered clinic invoice with itemized procedures, discounts, and tax calculation.
- **Classification:** **ACTIVE (`[MANUAL-DEMONSTRATED]`)**.

### G2. Point-of-Sale Payment Recording (Doctor & Staff)
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 74–77, 100–104]`; Source: `process_payment.php`.
- **User Roles:** `doctor` (in workspace), `staff` (at front desk).
- **Manual Workflow:** Doctor records payment during consultation in workspace; staff records at front desk. Supports Cash, Credit Card, GCash/e-Wallet. Updates patient outstanding balance.
- **Classification:** **ACTIVE (`[MANUAL-DEMONSTRATED]`)**.

### G3. Treatment Packages, Enrollment & Edit-Lock
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 105–119]`; Source: `admin_manage_packages.php`, `patient_package_enroll.php`.
- **User Roles:** `staff`, `doctor`, `admin`.
- **Manual Invariant:**
  - *Package Enrollment (pp. 105–108):* Patient enrolled in orthodontic/aesthetic plan with agreed terms and amortization schedule.
  - *Reusable Package Catalog (pp. 109–118):* Admin creates, edits, and archives package definitions.
  - ***Package Edit-Lock (Page 119):* Once a package has active patient enrollments, its financial terms, procedure inclusions, and pricing are locked from editing** to protect contractual integrity.
- **Classification:** **ACTIVE (`[MANUAL-DEMONSTRATED]`)**.

### G4. Invoice Voiding & Financial Auditing
- **Evidence:** `[LEGACY-SOURCE-VERIFIED]` (Source: `api/packages/void_payment.php`).
- **User Roles:** `admin`.
- **Manual Workflow:** Administrative invoice voiding requiring mandatory supervisor override reason and permanent audit log entry.
- **Classification:** **ACTIVE (`[LEGACY-SOURCE-VERIFIED]`)**.

---

## 9. Module H: Clinic Administration & Schedules

### H1. Dentist Profile, Specialty & Chair Allocation
- **Evidence:** `[LEGACY-SOURCE-VERIFIED]` (Source: `admin_manage_doctors.php`).
- **User Roles:** `admin`.
- **Manual Workflow:** Create doctor profiles, license numbers, specialties, operating branch memberships, and dental chair assignments.
- **Classification:** **ACTIVE (`[LEGACY-SOURCE-VERIFIED]`)**.

### H2. Clinic Services & Fee Catalog
- **Evidence:** `[LEGACY-SOURCE-VERIFIED]` (Source: `admin_manage_services.php`).
- **User Roles:** `admin`.
- **Manual Workflow:** Manage clinic procedures, standard pricing, durations, and category groupings.
- **Classification:** **ACTIVE (`[LEGACY-SOURCE-VERIFIED]`)**.

---

## 10. Module I: Notifications, Printing & Communications

### I1. Transactional Email Gateway & Patient Confirmation Links
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 35, 39–49]`; Source: `includes/appointment_confirmation_email_service.php`.
- **User Roles:** Automated queue worker, `staff`.
- **Manual Workflow:** Branded transactional emails with cryptographically signed confirmation URLs, reschedule links, and reminders.
- **Classification:** **ACTIVE (`[MANUAL-DEMONSTRATED]`)**.

### I2. Meta Facebook Messenger Platform Gateway
- **Evidence:** `[PERMANENT OWNER DIRECTIVE]` (Replaces Legacy SMS with Meta Facebook Messenger Platform API).
- **User Roles:** Automated queue worker.
- **Operational Requirement:** Tenant-specific Facebook Page connection, recipient user linking, 24-hour messaging window compliance / message tags, consent tracking, and webhook signature verification.
- **Classification:** **ACTIVE (`[OWNER DIRECTIVE]`)**.

### I3. Medical Record, Official Receipt & Thermal Ticket Print Engine
- **Evidence:** `[MANUAL-DEMONSTRATED pp. 53, 93–95, 103–104]`; Source: `print_ticket.php`, `print_receipt.php`.
- **User Roles:** `staff`, `doctor`, `admin`.
- **Manual Workflow:** Thermal queue slip printing (80mm width), BIR-compliant official payment receipts, and clinical dental chart print layouts.
- **Classification:** **ACTIVE (`[MANUAL-DEMONSTRATED]`)**.
