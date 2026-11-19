# 01 — Atomic Legacy Requirements Catalog (Modules A–J & Mobile)

**Extraction Methodology:** Every screen, section, KPI, filter pill, table column, form field, button, modal, status, validation rule, permission boundary, and workflow transition from the three authoritative source manuals (`Staff Command Center Dashboard MANUAL [UPDATED].docx` pp. 1–88, `Doctor Command Center Dashboard MANUAL [UPDATED].docx` pp. 1–77, and `Doctor Command Center Dashboard MOBILE.pdf` pp. 1–12) is decomposed into **180 unique atomic requirements** (`REQ-MODA-001` .. `REQ-MODJ-180`). No distinct user actions or business rules are collapsed.

---

## MODULE A — STAFF COMMAND CENTER (`REQ-MODA-001` .. `REQ-MODA-024`)
*Source: Staff Manual pp. 1–9 (`staff_dashboard.php`, `walk_in_intake.php`)*

| Req ID | Source & Page | Category | Exact Documented Requirement |
| :--- | :--- | :--- | :--- |
| `REQ-MODA-001` | Staff p. 1 | KPI Metric | Display `Patients Waiting` real-time count of patients waiting in the clinic/reception queue. |
| `REQ-MODA-002` | Staff p. 1 | KPI Metric | Display `In Consultation` real-time count of patients actively attended to by doctors. |
| `REQ-MODA-003` | Staff p. 2 | KPI Metric | Display `Completed Visits` count of consultations/visits finished on the current clinic day. |
| `REQ-MODA-004` | Staff p. 2 | KPI Metric | Display `Today's Confirmed` count of confirmed scheduled appointments for the current day. |
| `REQ-MODA-005` | Staff p. 2 | Filter Pill | Appointments filter `All` displays all today's appointment and walk-in records. |
| `REQ-MODA-006` | Staff p. 2 | Filter Pill | Appointments filter `Waiting` filters to patients waiting in the queue (`checked_in` / `waiting`). |
| `REQ-MODA-007` | Staff p. 3 | Filter Pill | Appointments filter `Walk-in` filters to walk-in patients without a prior scheduled appointment. |
| `REQ-MODA-008` | Staff p. 3 | Filter Pill | Appointments filter `Done` filters to completed appointments/visits (`completed` / `done`). |
| `REQ-MODA-009` | Staff p. 3 | Filter Pill | Appointments filter `Scheduled` filters to booked/confirmed appointments not yet checked in. |
| `REQ-MODA-010` | Staff p. 4 | Filter Pill | Appointments filter `No Show` filters to appointments marked missed/no-show. |
| `REQ-MODA-011` | Staff pp. 4–6 | Table Columns | Appointments queue table renders columns: `Code`, `Time`, `Patient`, `Doctor`, `Type`, `Status`, `Action`. |
| `REQ-MODA-012` | Staff p. 5 | Appointment Type | Support classification types: `Fixed` (slotted time), `Walk-in`, and `Open Time` (flexible time). |
| `REQ-MODA-013` | Staff p. 6 | Status Semantics | Render documented statuses: `In Consultation`, `Checked In`, `No Doctor`, `Completed`, `Scheduled`, `Cancelled`. |
| `REQ-MODA-014` | Staff p. 6 | Row Action | `View` action opens the patient's profile/appointment record details for non-check-in rows. |
| `REQ-MODA-015` | Staff p. 6 | Row Action | `Check In` action marks patient as arrived, transitions status to `Checked In`, and creates a `waiting` queue ticket. |
| `REQ-MODA-016` | Staff p. 6 | Row Action | `Cancel` action cancels a scheduled appointment or waiting queue ticket safely with reason capture. |
| `REQ-MODA-017` | Staff p. 7 | Search | `Search` input filters appointments/queue rows by patient name, queue code, doctor, or type. |
| `REQ-MODA-018` | Staff p. 7 | Walk-In Form | `Select Patient` searchable dropdown/selector allows staff to choose an existing registered patient for walk-in intake. |
| `REQ-MODA-019` | Staff p. 8 | Walk-In Toggle | `Assign to Primary Doctor` toggle routes walk-in to patient's primary doctor when enabled, or Unassigned pool when disabled (or explicit doctor chosen). |
| `REQ-MODA-020` | Staff p. 8 | Walk-In Submit | `Add Walk-in` creates a real sequential walk-in queue ticket in the database and opens the confirmation modal. |
| `REQ-MODA-021` | Staff pp. 8–9 | Confirmation Modal | Walk-in Added Successfully modal displays `Queue Number`, `Patient Name`, `Assigned Doctor`, and `Check-in Time`. |
| `REQ-MODA-022` | Staff p. 9 | Ticket Print | `Print Ticket Slip` action launches a clean printable 80mm thermal queue slip containing code, patient, doctor, and position. |
| `REQ-MODA-023` | Staff p. 9 | Public TV Link | `Public Screen` action opens the branch public waiting-room queue display board. |
| `REQ-MODA-024` | Staff p. 9 | Modal Close | `Done` action closes the walk-in confirmation modal without duplicating the queue ticket. |

---

## MODULE B — CALENDAR & SCHEDULING (`REQ-MODB-025` .. `REQ-MODB-052`)
*Source: Staff Manual pp. 10–24, Doctor Manual pp. 12–25 (`calendar.php`, `create_appointments.php`)*

| Req ID | Source & Page | Category | Exact Documented Requirement |
| :--- | :--- | :--- | :--- |
| `REQ-MODB-025` | Staff p. 10 / Doc p. 12 | Sidebar Toggle | `Toggle Sidebar / Command Center` collapses/expands the calendar filter sidebar cleanly. |
| `REQ-MODB-026` | Staff pp. 11–12 | Header Action | `New Appointment` and sidebar `Create` button open the Schedule Appointment modal/drawer. |
| `REQ-MODB-027` | Staff p. 11 | Navigation | Calendar navigation controls support `Today`, `Previous` (`<`), and `Next` (`>`) date range stepping. |
| `REQ-MODB-028` | Staff p. 12 | View Modes | Calendar supports `Month`, `Week`, `Day`, and `Agenda` view perspectives. |
| `REQ-MODB-029` | Staff p. 12 | Patient Search | `Search Assigned Patient` filters calendar events / appointment lookup by assigned patient. |
| `REQ-MODB-030` | Staff p. 12 | Doctor Filter | `Doctors` multi/single filter toggles calendar display between `All Doctors` and selected doctor(s). |
| `REQ-MODB-031` | Staff p. 13 | Status Filter | `Status` filter isolates appointments by status (e.g., `Pending Confirmation`, `Confirmed`, `Checked In`, `Completed`, `Cancelled`). |
| `REQ-MODB-032` | Staff p. 13 / Mobile p. 5 | Quick Add | `Quick Add (+)` triggers rapid appointment creation (including mobile floating `+` button). |
| `REQ-MODB-033` | Staff p. 14 / Doc p. 15 | Form Field | `Patient Name` search field locates patients (scoped appropriately for doctor role vs clinic-wide for staff). |
| `REQ-MODB-034` | Staff p. 14 vs Doc p. 16 | Role Rule | `Attending Doctor` selector allows staff to pick/change doctor; **Doctor login locks field strictly to self**. |
| `REQ-MODB-035` | Staff p. 15 | Form Field | `Purpose of Visit` text/suggestion input captures primary reason for visit and persists to appointment & encounter chief complaint. |
| `REQ-MODB-036` | Staff p. 15 | Form Field | `Clinical Notes` textarea captures scheduling instructions or clinical remarks. |
| `REQ-MODB-037` | Staff p. 16 | Live Preview | `Appointment Preview` card displays live Patient Name, Email, Attending Doctor, Date, Time, and Status before submit. |
| `REQ-MODB-038` | Staff pp. 16–17 | Scheduling Type | `Fixed Slot` scheduling validates specific `Start Date & Time` and `End Time (Same Day)` and detects time conflicts. |
| `REQ-MODB-039` | Staff pp. 17–18 | Scheduling Type | `Open Time` (`Duration: Open Time (Flexible Visit)`) books flexible date-only visit without fixed hour slot. |
| `REQ-MODB-040` | Staff p. 18 | Volume Counter | `Patients Booked on This Day` badge dynamically shows existing booking volume for chosen date to prevent overbooking. |
| `REQ-MODB-041` | Staff p. 18 | Form Actions | `Cancel` discards draft cleanly; `Save Appointment` validates, detects conflicts/same-day duplicates, persists row, and closes. |
| `REQ-MODB-042` | Staff pp. 19–20 | Quick View Header | Appointment Details drawer displays `Patient Profile` snapshot (`Patient ID`, Name, Age, Gender, Phone, Email) and `Attending Doctor` (with Specialty & `Available Today` badge). |
| `REQ-MODB-043` | Staff pp. 20–21 | Details Tab | `Appointment Details` tab shows Date, Duration, Purpose/Service, Status, Clinical Notes (or explicit empty state), and `Patient Context`. |
| `REQ-MODB-044` | Staff p. 22 | Quick Action | `Send Reminder` dispatches a real appointment confirmation/reminder email with anti-spam cooldown protection. |
| `REQ-MODB-045` | Staff p. 22 | Quick Action | `Reschedule` opens slot rescheduler, updates scheduled time + revision history, and invalidates stale confirmation tokens. |
| `REQ-MODB-046` | Staff pp. 22–23 | Billing Tab | `Billing & Payments` tab inside Quick View displays `Treatment Total`, `Paid Amount`, `Balance Due`, and `Billing Transactions & Invoices` table (`Invoice #`, `Service/Item`, `Date`, `Amount`, `Status`). |
| `REQ-MODB-047` | Staff p. 24 | Drawer Close | `Close` action cleanly closes Appointment Details drawer. |
| `REQ-MODB-048` | Staff p. 24 | More Options | `More Options` menu provides `Copy Link` (clipboard URL) and `Duplicate` (opens prefilled Create modal). |
| `REQ-MODB-049` | Staff p. 24 | Quick Action | `Check In` action inside Quick View creates today's `waiting` queue ticket and marks appointment `checked_in`. |
| `REQ-MODB-050` | Staff p. 24 | Quick Action | `Start Visit` action starts clinical encounter directly from appointment and navigates to `/app/clinical/encounters/{visit}`. |
| `REQ-MODB-051` | Staff p. 23 / Reg | Self Confirmation | Patient signed single-use confirmation token link (`/confirm-appointment`) confirms booking or requests reschedule safely. |
| `REQ-MODB-052` | Legacy SQL / Admin | Elapsed No-Show | Unarrived elapsed appointments can be marked `no_show` manually, plus legacy cron specification for elapsed-day cleanup. |

---

## MODULE C — FOLLOW-UP CENTER (`REQ-MODC-053` .. `REQ-MODC-072`)
*Source: Staff Manual pp. 25–31, Doctor Manual pp. 26–32 (`admin_pending_confirmations.php`, `appointment-followup.js`)*

| Req ID | Source & Page | Category | Exact Documented Requirement |
| :--- | :--- | :--- | :--- |
| `REQ-MODC-053` | Staff p. 25 | Tab | `All` tab displays all follow-up patients/appointments across statuses with counts. |
| `REQ-MODC-054` | Staff p. 25 | Tab | `Pending` tab isolates appointments awaiting patient confirmation. |
| `REQ-MODC-055` | Staff p. 25 | Tab | `Confirmed` tab isolates appointments already confirmed. |
| `REQ-MODC-056` | Staff p. 25 | Tab | `Inactive / Missed` tab surfaces missed, cancelled, needs-reschedule, or overdue unconfirmed items. |
| `REQ-MODC-057` | Staff p. 25 | Tab | `With Balance` tab surfaces all patients carrying an outstanding unpaid invoice or package balance. |
| `REQ-MODC-058` | Staff p. 25 | Tab | `Ready to Schedule` tab lists patients who submitted preferred availability ready for re-booking. |
| `REQ-MODC-059` | Staff p. 26 | Filter | `Date` filter dropdown/input narrows follow-up records by target date window (default `All Pending`). |
| `REQ-MODC-060` | Staff p. 26 | Filter | `Schedule Status` filter narrows rows by confirmation/schedule state. |
| `REQ-MODC-061` | Staff p. 26 | Filter | `Email Status` filter narrows rows by outbound email delivery state (`Sent`, `Failed`, etc.). |
| `REQ-MODC-062` | Staff p. 27 | Search & Controls | `Search Patient` input, `Apply` button, and `Reset` button filter and restore follow-up tables. |
| `REQ-MODC-063` | Staff p. 27 | Bulk Selection | Per-row `Selection Checkbox` enables choosing specific pending confirmation rows. |
| `REQ-MODC-064` | Staff p. 27 | Bulk Action | `Bulk Resend Confirmation Emails` dispatches real queued emails (not mock toasts) with cooldown and audit log. |
| `REQ-MODC-065` | Staff p. 28 | Row Action | `Confirm` action manually transitions a `Pending` appointment to `Confirmed`. |
| `REQ-MODC-066` | Staff p. 28 | Row Action | `Send` action (re)sends confirmation email (`Pending`) or payment balance reminder (`With Balance`). |
| `REQ-MODC-067` | Staff pp. 28–29 | Row Action | `Remind` / `Send Reminder` triggers upcoming appointment or recall reminder dispatch and logs delivery row. |
| `REQ-MODC-068` | Staff pp. 28–29 | Row Action | `Reschedule` opens appointment reschedule modal directly from `All`, `Pending`, or `Confirmed` rows. |
| `REQ-MODC-069` | Staff pp. 28–29 | Row Action | `Cancel` cancels pending/confirmed appointment or ready-to-schedule request safely. |
| `REQ-MODC-070` | Staff pp. 28–31 | Row Action | `Patient Record` deep-links cleanly to the patient's 7-tab Patient Profile modal. |
| `REQ-MODC-071` | Staff p. 30 | Row Action | `View Billing` inside `With Balance` opens Patient Profile directly to the `Billing` tab. |
| `REQ-MODC-072` | Staff pp. 30–31 | Row Action | `Review Availability` / `Review` opens Patient Availability Review modal to pick date/time and click `Schedule Appointment`. |

---

## MODULE D — PATIENT RECORDS (`REQ-MODD-073` .. `REQ-MODD-104`)
*Source: Staff Manual pp. 31–73, Doctor Manual pp. 32–74 (`patient_records_list.php`, `ajax_get_patient_record.php`)*

| Req ID | Source & Page | Category | Exact Documented Requirement |
| :--- | :--- | :--- | :--- |
| `REQ-MODD-073` | Staff p. 35 | Directory KPI | `Registered Patient Count` displays accurate count of clinic/branch registered patients. |
| `REQ-MODD-074` | Staff p. 35 | Directory Tabs | Tabs separate `All`, `Assigned` (Doctor `My Patients`), and `Unassigned` pools accurately. |
| `REQ-MODD-075` | Staff p. 36 | Directory Columns | Patient directory table renders `Patient ID`, `Name`, `Contact Info`, `Assigned Doctor`, `Visits`, `Last Visit` (or `No visits`), and `Open Record`. |
| `REQ-MODD-076` | Staff p. 31 | Directory Search | Search input + `Search` button locates patients by name, Chart ID, phone, or email (blind-index HMAC). |
| `REQ-MODD-077` | Staff pp. 37–41 | Activity Feed | `All Activity Logs` button opens Master Clinic Activity & Transfer Feed modal with `All Events`, `Services Delivered`, `Transfers & Releases`, `Visits & Notes`, live search, Date/Time, Category, Patient Name, Service/Activity, Doctor, and `Open Record`. |
| `REQ-MODD-078` | Staff p. 32 | Modal Trigger | `Patient Registration` button opens Add Patient Record modal. |
| `REQ-MODD-079` | Staff pp. 33–34 | Registration Fields | Captures `First Name` (Req), `Middle Name` (Opt), `Last Name / Surname` (Req), `Suffix` (Opt). |
| `REQ-MODD-080` | Staff p. 34 | Registration Email | Manual documents `Email Address` as Required (note: Dentra V2 currently sets nullable -> flagged `CONFLICT`). |
| `REQ-MODD-081` | Staff p. 34 | Registration Phone | `Phone Number` is Required, normalized/validated, and encrypted at rest. |
| `REQ-MODD-082` | Staff p. 34 | Registration DOB | `Birthday` (Req) captures `Month`, `Day`, `Year` (V2 uses ISO `YYYY-MM-DD` date input). |
| `REQ-MODD-083` | Staff p. 35 | Registration Opts | Manual documents `Gender` as Optional and `Home Address` as Optional (note: V2 requires Gender -> flagged `CONFLICT`). |
| `REQ-MODD-084` | Staff p. 35+ | Duplicate Guard | Patient registration detects hard duplicate email and soft duplicate name/DOB/phone with explicit override reason. |
| `REQ-MODD-085` | Staff p. 41 | Profile Nav | `Back to Patient Directory` closes profile cleanly and returns to patient directory list. |
| `REQ-MODD-086` | Staff pp. 41–42 | Profile Header | Header displays Patient Name, Patient ID (`chart_number`), `Patient Status`, `Package Status`, Gender, Age, Assigned Doctor, Phone, and Clinic Package summary. |
| `REQ-MODD-087` | Staff p. 42 | Header CTA | `Create Appointment` launches appointment scheduler pre-filled with the selected patient. |
| `REQ-MODD-088` | Staff p. 43 | Header Rule | `Avail Package` action button is rendered ONLY when patient has no active clinic package (`[NOTE]` p. 43). |
| `REQ-MODD-089` | Staff pp. 43–45 | Transfer Action | `Transfer Doctor` modal locks Patient & Current Doctor, requires `Transfer To` dropdown, allows optional `Transfer Reason`, and atomically reassigns patient + syncs future appointments & today's active queue ticket (`Cancel` / `Transfer Patient`). |
| `REQ-MODD-090` | Staff pp. 45–47 | Release Action | `Release Patient` modal shows Patient & Current Doctor, captures Release Reason (Manual says Optional; V2 requires min 3 chars -> flagged `CONFLICT`), blocks when active future appts exist, and writes `patient_release_logs`. |
| `REQ-MODD-091` | Staff p. 47 | Profile Tabs | Patient Record renders exact 7 tabs: `Overview`, `Appointments`, `Package`, `Treatment Ledger`, `Billing`, `Documents`, `Timeline & Activity`. |
| `REQ-MODD-092` | Staff pp. 47–48 | Overview KPIs | Overview renders `Patient Status`, `Clinical Visits` (+ latest date), `Treatments Executed`, and `Outstanding Balance` (`₱0.00` formatting). |
| `REQ-MODD-093` | Staff pp. 49–50 | Overview Bio | Displays Demographics & Identity: Name, Gender, Age, Assigned Doctor, Phone Number, Email Address, Home Address. |
| `REQ-MODD-094` | Staff pp. 50–51 | Overview Package | Displays `Clinic Package`, `Enrolled Clinic Package Contract`, `Discount Active`, `Installment Progress` (`Payment Percentage`, `Amount Paid`, progress bar), `Contract Total`, `Remaining Balance`, `Record Payment` CTA, and `View Payment History`. |
| `REQ-MODD-095` | Staff p. 53 | Overview Snapshot | Displays `Recent Lifecycle Snapshot` chronological summary of latest patient milestones. |
| `REQ-MODD-096` | Staff pp. 53–55 | Appointments Tab | Displays Appointments & Visits table (`Visit ID`, `Started At`, `Completed At`, `Type`, `Chief Complaint`, `Findings / SOAP`) and appointment records. |
| `REQ-MODD-097` | Staff pp. 55–60 | Package Tab | Displays `No Active Clinic Package` + `Avail Package Now` or Active Package card + `Pay` / `Record Payment` + `Package Payment History`. |
| `REQ-MODD-098` | Staff pp. 60–65 | Ledger Tab | Displays Package Indicator + Digital Index Card Treatment Ledger, Staff payment-only rule, `History`, `Notes & Remarks`, and `Save`. |
| `REQ-MODD-099` | Staff pp. 66–69 | Billing Tab | Displays Billing & Invoices list (`Invoice #`, `Date Generated`, `Total Amount`, `Payment Status`), `Print Receipt`, `Email Receipt`, `Refresh`, and Official Payment Receipt modal. |
| `REQ-MODD-100` | Staff pp. 69–70 | Documents Tab | Displays clinical uploads card grid (`X-rays`, `Clinical Photos`, `Before/After`, `Payment Proofs`, category, upload date, file size, `Uploaded By`, preview thumbnail, `Open / Download Original`). |
| `REQ-MODD-101` | Staff pp. 71–73 | Timeline Tab | Displays Patient Lifecycle & Activity Stream (`Event Count`, `All Events`, `Services Delivered`, `Transfers & Releases`, `Visits & Notes`, `Search Activity`). |
| `REQ-MODD-102` | Legacy PHP / V2 | Unassigned Pool | Authorized staff (and doctor self-assign) can directly assign an unassigned patient to an active verified doctor (`REQ-MODD-102`). |
| `REQ-MODD-103` | Legacy PHP / V2 | Edit Demographics | Authorized roles can edit patient phone, email, address with concurrency guard and encrypted re-indexing. |
| `REQ-MODD-104` | V2 / Safety | Medical Alerts | Patient Record displays encrypted Allergies & Medical Alerts safety banner, editable by verified clinicians. |

---

## MODULE E — DOCTOR COMMAND CENTER (`REQ-MODE-105` .. `REQ-MODE-122`)
*Source: Doctor Manual pp. 1–11, Mobile PDF pp. 1–5, 11–12 (`doctor_dashboard.php`, `doctor-command-center.js`)*

| Req ID | Source & Page | Category | Exact Documented Requirement |
| :--- | :--- | :--- | :--- |
| `REQ-MODE-105` | Doc p. 1 / Mob p. 1 | Live Queue | Displays real-time `Now Serving` card (patient currently in consultation with ticket code & start time). |
| `REQ-MODE-106` | Doc p. 1 / Mob p. 2 | Live Queue | Displays `Next in Queue` card and numeric `Waiting` patient counter. |
| `REQ-MODE-107` | Doc p. 2 / Mob p. 2 | Queue Action | `Workspace` button opens `/app/clinical/encounters/{visit_id}` for the currently served patient. |
| `REQ-MODE-108` | Doc p. 2 / Mob p. 2 | Queue Action | `Revert` returns the `Now Serving` patient back to `waiting` queue and frees the chair (blocked if invoiced). |
| `REQ-MODE-109` | Doc p. 2 / Mob p. 2 | Queue Action | `No Show` marks the `Now Serving` patient no-show, closes active ticket/visit, and releases chair. |
| `REQ-MODE-110` | Doc pp. 2–3 | Appointments Card | Renders today's appointments with `Appointment code`, `Appointment time`, `Patient name`, `Appointment type`, and `Appointment status` (`Scheduled`, `Current`, `No show`, `Completed`). |
| `REQ-MODE-111` | Doc p. 3 / Mob p. 3 | Row Action | `Check In` confirms arrival of a `Scheduled` appointment directly from Doctor DCC. |
| `REQ-MODE-112` | Doc p. 3 / Mob p. 3 | Row Action | `View Record` opens patient's 7-tab clinical profile record from DCC appointment row. |
| `REQ-MODE-113` | Doc p. 3 / Mob p. 3 | Row Action | `Reschedule` opens reschedule modal directly from DCC appointment row (`No show` / `Cancelled`). |
| `REQ-MODE-114` | Doc p. 3 / Mob p. 3 | Queue Advance | `Next Patient` claims the next highest-priority eligible waiting patient into `Now Serving` and opens chair/visit. |
| `REQ-MODE-115` | Doc p. 3 / Mob p. 4 | Row Action | `Workspace` action on `Current` appointment row opens Patient Workspace for that visit. |
| `REQ-MODE-116` | Doc p. 4 / Mob p. 4 | Pending Walk-ins | Pending Walk-ins panel shows `Patient Number`, `Doctor`, `Patient Name`, `Check-in Time`, `Waiting Time`, and `Start Action` (`Claim` / `Call`). |
| `REQ-MODE-117` | Doc p. 4 / Mob p. 4 | Empty State | Displays explicit empty state `"No pending walk-ins."` when unassigned walk-in queue is empty. |
| `REQ-MODE-118` | Doc p. 5 / Mob p. 5 | Modal List | `Full Modal List` opens `Today's Appointments` modal with filter pills and row action buttons. |
| `REQ-MODE-119` | Doc pp. 10–11 / Mob pp. 11–12 | Doctor Walk-In | `+` / `+ Add Walk-In` modal lets doctors `Select Patient`, toggle `Assign to Primary Doctor` (`Assign to Me`), and click `Add Walk-in`. |
| `REQ-MODE-120` | Legacy Ajax | Availability | Doctors can update live availability status (`Available`, `Idle`, `Break Time`, `Rest Day`). |
| `REQ-MODE-121` | Legacy Service | 3-Tier Queue | `Next Patient` applies priority queue ordering: own due appts -> eligible shared/alternate pool -> branch waiting pool. |
| `REQ-MODE-122` | Mobile PDF pp. 1–12 | Responsive DCC | All DCC Live Queue, Appointments, Pending Walk-ins, and Today's Appointments modal work cleanly at 390px mobile width. |

---

## MODULE F — DOCTOR PATIENT WORKSPACE (`REQ-MODF-123` .. `REQ-MODF-140`)
*Source: Doctor Manual pp. 5–10, Mobile PDF pp. 5–10 (`workspace.php`, `sticky_toolbar.php`)*

| Req ID | Source & Page | Category | Exact Documented Requirement |
| :--- | :--- | :--- | :--- |
| `REQ-MODF-123` | Doc p. 6 / Mob p. 6 | Patient Banner | Patient Information displays `Patient Name`, `Ticket Number`, `Visit Date`, `Contact Information`, and `Current Visit Status`. |
| `REQ-MODF-124` | Doc p. 6 / Mob p. 6 | Financial KPIs | Visit Summary strip displays `Total Fees`, `Package Discount`, `Total Paid`, and `Today's Charges`. |
| `REQ-MODF-125` | Doc p. 6 | Workspace Ledger | Digital Index Card renders inside Workspace with Date, Procedure, Tooth, Fee, Discount, Total, Payment, Balance, Treatment Status. |
| `REQ-MODF-126` | Doc pp. 6–7 / Mob p. 7 | SOAP Notes | Clinical SOAP & Consultation Notes captures `Subjective`, `Objective`, `Assessment`, `Plan` and consultation details. |
| `REQ-MODF-127` | Doc p. 7 / Mob p. 7 | Quick Tags | Clinical SOAP editor provides working Quick Tags (`+ Complaint`, `+ Findings`, `+ Assessment`, `+ Plan`). |
| `REQ-MODF-128` | Doc p. 7 / Mob p. 7 | Autosave & Lock | SOAP notes autosave during active encounter, encrypt at rest, and lock upon visit completion (amendments audited post-lock). |
| `REQ-MODF-129` | Doc p. 7 / Mob p. 7 | Attachments | Photos & Clinical Attachments supports Attachment Type selection, Caption/Description, file upload, persistence, and visit association. |
| `REQ-MODF-130` | Doc p. 7 / Mob p. 7 | Upload Cap | Enforce strict maximum of **5 images per visit** (`Max 5 images`, `0/5` counter badge) with private streaming & delete controls. |
| `REQ-MODF-131` | Doc p. 7 / Mob p. 8 | Sticky Button #1 | `+ Add Row` appends a new editable row to the Digital Index Card in Patient Workspace. |
| `REQ-MODF-132` | Doc p. 8 / Mob p. 8 | Sticky Button #2 | `Save` persists workspace changes (ledger rows and active consultation data). |
| `REQ-MODF-133` | Doc p. 8 / Mob p. 8 | Sticky Button #3 | `Docs` provides quick access to patient clinical documents/attachments modal or section. |
| `REQ-MODF-134` | Doc p. 8 / Mob p. 9 | Sticky Button #4 | `Notes` (`Notes & History`) opens patient past clinical notes and visit history timeline. |
| `REQ-MODF-135` | Doc p. 8 / Mob p. 9 | Sticky Button #5 | `Revert` returns patient visit back to waiting queue cleanly (if no invoice finalized). |
| `REQ-MODF-136` | Doc p. 9 / Mob p. 9 | Sticky Button #6 | `No Show` marks patient visit as `no_show`, updates queue/appointment, and returns to DCC. |
| `REQ-MODF-137` | Doc p. 9 / Mob p. 9 | Sticky Button #7 | `Complete` finalizes visit, locks ledger & clinical notes, releases chair, sets follow-up option, generates invoice/receipt modal. |
| `REQ-MODF-138` | Doc p. 9 / Mob p. 9 | Sticky Button #8 | `Close` warns on unsaved changes (dirty state guard) and returns cleanly to `/app/dcc`. |
| `REQ-MODF-139` | Doc pp. 9–10 / Mob p. 10 | Official Receipt | Completion displays Official Payment Receipt (`Receipt / Invoice #`, `Date & Time`, `Patient`, `Email`, `Item`, `Amount`, `Payment Status` e.g. `Paid in Full`, `Total Paid`, `Email Receipt`, `Print Receipt`). |
| `REQ-MODF-140` | Mobile PDF p. 6 | Responsive Card | On mobile viewports, Digital Index Card adapts cleanly (collapsible card layout or responsive grid without horizontal overflow). |

---

## MODULE G — TREATMENT LEDGER (`REQ-MODG-141` .. `REQ-MODG-152`)
*Source: Staff Manual pp. 60–65, Doctor Manual pp. 61–66 (`save_ledger_rows.php`)*

| Req ID | Source & Page | Category | Exact Documented Requirement |
| :--- | :--- | :--- | :--- |
| `REQ-MODG-141` | Staff p. 60 / Doc p. 61 | Package Indicator | Treatment Ledger header displays active enrolled clinic package name & discount badge (e.g. `Braces (20% Discount)`). |
| `REQ-MODG-142` | Staff p. 61 / Doc pp. 61–62 | Ledger Columns | Digital Index Card includes exact columns: `TDY` checkbox, `Date`, `Treatment Procedure`, `Tooth`, `Fee`, `Disc`, `Total`, `Paid`, `Bal`, `Status`, `Act`. |
| `REQ-MODG-143` | Staff pp. 61–62 | Status Lifecycle | Distinguishes `Pending` (editable/deletable) vs `Completed` (locked against ordinary editing with lock icon). |
| `REQ-MODG-144` | Staff p. 61 `[NOTE]` | Staff Restriction | **Critical Business Rule:** Staff can ONLY input/process `Paid` (payments) inside Treatment Ledger and must NOT edit procedure name, tooth, fee, discount, or completed rows. |
| `REQ-MODG-145` | Doc p. 62 `[NOTE]` | Doctor Lock Rule | Completed ledger entries lock against silent overwrite; post-completion adjustments require explicit `edit_reason` audit diff. |
| `REQ-MODG-146` | Staff p. 62 / Doc p. 63 | Audit Trigger | `History` action button on Treatment Ledger opens `Treatment Audit History` modal. |
| `REQ-MODG-147` | Staff pp. 62–63 / Doc p. 64 | Audit Modal | `Treatment Audit History` modal displays Patient Reference + table (`Date & Time`, `Action`, `Change Summary`, `Recorded By`). |
| `REQ-MODG-148` | Staff p. 63 / Doc p. 64 | Notes Trigger | `Notes & Remarks` button opens `Clinical Notes, Documents & History` modal. |
| `REQ-MODG-149` | Staff p. 65 / Doc p. 66 | Ledger Save | `Save` persists pending ledger entries/payments atomically to database and updates patient running balance. |
| `REQ-MODG-150` | Legacy / V2 | Procedure Catalog | Autocomplete/template lookup populates standard procedure name and default fee while allowing custom edits by doctor. |
| `REQ-MODG-151` | Legacy / V2 | Multi-Visit Index | Displays historical multi-visit Digital Index Card entries alongside today's visit charges. |
| `REQ-MODG-152` | Legacy SQL | Diff Persistence | Every create, update, delete, or post-completion adjustment writes immutable row to `ledger_edit_logs`. |

---

## MODULE H — CLINICAL NOTES, DOCUMENTS & HISTORY (`REQ-MODH-153` .. `REQ-MODH-161`)
*Source: Staff Manual pp. 63–72, Doctor Manual pp. 65–74*

| Req ID | Source & Page | Category | Exact Documented Requirement |
| :--- | :--- | :--- | :--- |
| `REQ-MODH-153` | Staff p. 64 / Doc p. 65 | Visit History | Displays past visit records with `Attending Doctor`, `Clinical Visit Number`, and `Date & Time`. |
| `REQ-MODH-154` | Staff p. 65 / Doc p. 66 | Visit Notes | Displays structured visit summary: `Chief Complaint`, `Findings`, `Treatment & Progress`, and `Services Performed` entries. |
| `REQ-MODH-155` | Staff p. 69 / Doc p. 70 | Document Grid | Organizes patient documents (X-rays, clinical photos, before/after, payment proofs) in clean card layout. |
| `REQ-MODH-156` | Staff p. 70 / Doc p. 71 | Doc Metadata | Each document card shows file name, `Document category`, `Upload date`, `File size`, `Uploaded By`, and `Preview` thumbnail. |
| `REQ-MODH-157` | Staff p. 70 / Doc p. 71 | Doc Download | `Open / Download Original` securely streams original file via tenant/branch/role-authorized endpoint (zero unauthenticated public URL). |
| `REQ-MODH-158` | Staff p. 71 / Doc p. 72 | Activity Stream | `Patient Lifecycle & Activity Stream` renders chronological timeline + `Event Count` summary. |
| `REQ-MODH-159` | Staff pp. 71–72 / Doc pp. 72–73 | Activity Filters | Filter buttons isolate `All Events`, `Services Delivered`, `Transfers & Releases`, and `Visits & Notes`. |
| `REQ-MODH-160` | Staff p. 73 / Doc p. 74 | Activity Search | `Search Activity` filters patient timeline entries live by keyword. |
| `REQ-MODH-161` | V2 / Medico-Legal | Note Amendments | Locked clinical notes allow immutable append-only amendments recording author, timestamp, and reason. |

---

## MODULE I — CLINIC PACKAGES (`REQ-MODI-162` .. `REQ-MODI-171`)
*Source: Staff Manual pp. 55–60, 73–76, 86–88; Doctor Manual pp. 56–61, 74–77 (`packages.php`, `enroll_package.php`)*

| Req ID | Source & Page | Category | Exact Documented Requirement |
| :--- | :--- | :--- | :--- |
| `REQ-MODI-162` | Staff pp. 73–74 | Catalog Table | Clinic Packages table renders: `Package Name`, `Applied Count`, `Payment Type`, `Discount`, `Contract Amount`, `Date Created & Creator`, `Status` (`ACTIVE`/`ARCHIVED`), and actions `Edit`, `Archive`. |
| `REQ-MODI-163` | Staff pp. 75–76 | Create Package | `Create Package` -> `Create New Package` modal configures unique `Package Name`, `Payment Type` (`Installment`/`Full Payment`), `Discount (%)`, `Contract Amount (₱)`, with `Save Package` & `Cancel`. |
| `REQ-MODI-164` | Staff p. 74 / Manual p. 119 | Edit Lock | Once `Applied Count >= 1`, contractual terms (`Contract Amount`, `Payment Type`, `Discount`) are locked (`applied_cannot_edit`) while preventing retroactive mutation of existing contracts. |
| `REQ-MODI-165` | Staff p. 74 | Archive | `Archive` transitions package to `ARCHIVED` preventing new enrollments while preserving existing enrolled patient contracts cleanly. |
| `REQ-MODI-166` | Staff pp. 55–56 | Enrollment CTA | Patient Package tab shows `No Active Clinic Package` + `Avail Package Now` when un-enrolled -> `Enroll in Clinic Package` modal (`Select Package`, `Choose Package Dropdown`, `Cancel`, `Enroll Patient`). |
| `REQ-MODI-167` | Staff pp. 57–58 | Active Package | Enrolled state displays `Active Package Information` (`Package Name`, `Discount`, `Contract Amount`, `Remaining Balance`), snapshotted at enrollment. |
| `REQ-MODI-168` | Staff pp. 58–59 | Installment Pay | `Pay` / `Record Payment` modal shows current `Remaining Balance`, inputs `Amount to Pay (₱)` (overpayment prevented) and optional `Remarks` (`Cancel`, `Record Payment`). |
| `REQ-MODI-169` | Staff pp. 59–60 | Payment History | `Package Payment History` table displays `Date`, `Amount Paid`, `Prev Balance`, `New Balance`, `Remarks`, and `Recorded By` (`PackageCompleted` when balance = 0). |
| `REQ-MODI-170` | Staff pp. 86–88 | Billing Packages Hub | Staff Billing Hub documents a `Clinic Packages` summary view (`Showing Items`, `Active Balance`, clinic-wide list of patient enrollments with `Patient`, `Package`, `Contract`, `Paid`, `Remaining`, `Status`, `Last Payment`, `Record Payment`, `Details`). |
| `REQ-MODI-171` | V2 Security | Subscription Gate | Starter clinics (`clinic-starter`) are gated out of Pro packages with clean 403/upgrade prompt; Expired clinics enforce read-only continuity. |

---

## MODULE J — BILLING AND INVOICES (`REQ-MODJ-172` .. `REQ-MODJ-180`)
*Source: Staff Manual pp. 77–86 (`billing.php`, `staff_billing_transactions.php`, `staff_void_invoice.php`)*

| Req ID | Source & Page | Category | Exact Documented Requirement |
| :--- | :--- | :--- | :--- |
| `REQ-MODJ-172` | Staff pp. 77–78 | Search & Filters | Billing page provides `Search All Billing Records`, `Invoice Status` filter (`Paid`, `Unpaid`, `Void`), `Billing Source` filter (`Clinical` vs `Package`), and `Apply Filters`. |
| `REQ-MODJ-173` | Staff pp. 79–80 | Invoices Table | Invoices & Receipts table lists: `Invoice` number, `Patient` (name + ID), `Source / Doctor`, `Total`, `Status`, `Date`, `Details` / actions. |
| `REQ-MODJ-174` | Staff pp. 81–83 | Paid Receipt | Clicking Paid invoice displays `Official Payment Receipt - PAID`: `Receipt / Invoice #`, `Date & Time`, `Patient`, `Contact / Email`, `Item Breakdown` (`Description`, `Qty`, `Unit Price`, `Total`), `Transaction History` (`Date`, `Action`, `Amount`, `Recorded By`), `Payment Status` (`Paid in Full`), `Total Paid`. |
| `REQ-MODJ-175` | Staff p. 83 | Receipt Actions | Paid/Unpaid receipts support `Email Receipt` (actual transactional mailer dispatch, logged) and `Print Receipt` (clean print window/stylesheet). |
| `REQ-MODJ-176` | Staff pp. 83–85 | Unpaid Receipt | Unpaid invoice displays `UNPAID` / `PARTIAL` status badge, `Total Paid`, `Record Payment`, and `Void Invoice`. |
| `REQ-MODJ-177` | Staff p. 85 | Record Payment | `Record Payment` modal records POS multi-tender payment atomically, updates `amount_paid` & `balance_due`, transitions `unpaid` -> `partial` -> `paid`, and prevents duplicate double-submission. |
| `REQ-MODJ-178` | Staff p. 85 | Void Invoice | `Void Invoice` modal (restricted strictly to `admin`/`org_owner`) voids invoice with mandatory reason, logs immutable `SecurityAuditEvent`, and restores package balance if voiding a linked package invoice. |
| `REQ-MODJ-179` | V2 / Parity | Visit Generation | Visit completion / billing generation compiles clinical `visit_treatment_ledgers` into itemized sequential tenant `invoices` (`INV-YYYYMMDD-XXXX`). |
| `REQ-MODJ-180` | V2 Financial Audit | Export Safety | Billing CSV export neutralizes CSV formula injection (`=`, `+`, `-`, `@`, `\t`, `\r` prefixed safely) and scopes strictly to active tenant & branch. |
