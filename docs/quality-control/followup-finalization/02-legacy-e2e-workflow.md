# Legacy Follow-Up Center End-to-End Workflow Reconstruction

**Document:** `docs/quality-control/followup-finalization/02-legacy-e2e-workflow.md`  
**Scope:** Complete behavioral, functional, and operational workflow reconstruction of the legacy Follow-Up Center in `/home/zendrick/projects/ProjectClinic - Copy` and `/mnt/c/Users/Zendrick/Downloads/legacy/calendar,dcc,followupcenter.docx`.  
**Audience:** DENTRA V2 Core Engineering, QA / Quality Control, and Workstream 1 Implementation Swarm.  

---

## 1. Executive Summary & Architectural Overview

The legacy Follow-Up Center is an integrated patient engagement, appointment confirmation, re-engagement, and collections suite. In the legacy codebase (`/home/zendrick/projects/ProjectClinic - Copy`), it operates across three distinct user roles (Admin, Staff / Front Desk, Doctor) while exposing tokenized, unauthenticated patient-facing web endpoints for confirmation, reschedule requests, and schedule availability submissions.

### 1.1 Canonical Source Files
| Component | Legacy File Path | Role / Purpose |
| :--- | :--- | :--- |
| **Admin Route** | `admin_pending_confirmations.php` | Full administrative follow-up management suite |
| **Staff Route** | `staff_pending_confirmations.php` | Front desk operational follow-up queue |
| **Doctor Route** | `doctorAppointments.php?view=pending-confirmation` | Practitioner-specific follow-up queue |
| **Toolbar View** | `includes/pending_confirmation_toolbar.php` | 6 Primary filter pills, search input, secondary date/status filters |
| **Table & Agenda View** | `includes/pending_confirmation_table.php` | Dual-mode UI: desktop data table (`#pendingConfirmTable`) + mobile agenda cards (`#pendingConfirmMobileAgenda`) |
| **Bulk Progress View** | `includes/pending_confirmation_progress_modal.php` | Batch execution dialog with progress bar, target counter, error logs |
| **Availability Sheet** | `#availabilityReviewDrawer` (in `pending_confirmation_table.php`) | Apple/iOS grouped table sheet for reviewing submitted patient availability |
| **Reschedule Drawer** | `resources/views/calendar/appointment-editor-drawer.php` | Integrated sliding drawer for scheduling/rescheduling appointments |
| **Frontend Controller** | `assets/js/appointment-followup.js` (2,128 lines) | State store, data fetcher, filter dispatcher, row renderers, bulk manager, SSE sync |
| **Data Fetch API** | `api/fetch_pending_confirmations.php` | Multi-mode query engine and aggregate tab statistics calculator |
| **Action API** | `api/appointment_confirm.php` | Atomic status mutator (`confirm`, `cancel`, `cancel_availability`) |
| **Confirmation Resend API** | `resend_appointment_confirmation.php` | Secure confirmation email dispatcher with cooldown and rate limits |
| **Appointment Reminder API** | `api/send_appointment_reminder.php` | Confirmed patient reminder queue dispatcher |
| **Payment Reminder API** | `api/send_payment_reminder.php` | Outstanding ledger/package balance reminder dispatcher |
| **Availability Invite API** | `api/send_availability_invite.php` | Inactive/missed patient re-engagement invitation generator |
| **Availability Review API** | `api/get_availability_request.php` | Patient availability retrieval and state transition (`submitted` → `reviewed`) |
| **Public Confirmation** | `confirm_appointment.php`, `confirm_appointment_action.php` | Public token validation, confirmation UI, status mutation |
| **Public Availability** | `patient_availability.php`, `patient_submit_availability.php` | Public token intake form for patient availability |
| **Public Reschedule** | `patient_reschedule.php`, `patient_submit_reschedule.php` | Public reschedule request intake form (strictly no-cancel policy) |
| **Specification Doc** | `/mnt/c/Users/Zendrick/Downloads/legacy/calendar,dcc,followupcenter.docx` | Lines 1379–1651: Follow-Up Center specifications & business rules |

---

## 2. High-Level System Architecture & Flow

```mermaid
flowchart TD
    subgraph StaffAdminDoctorUI ["Staff / Admin / Doctor UI"]
        A[Load Follow-Up Center] --> B[Fetch Data & Tab Counts\napi/fetch_pending_confirmations.php]
        B --> C{Active Filter Tab}
        C -->|all| D1[All Upcoming Active Appts]
        C -->|pending| D2[Pending Confirmation Appts]
        C -->|confirmed| D3[Confirmed Appts]
        C -->|inactive_missed| D4[No-Show Inactive Patients]
        C -->|with_balance| D5[Patients with Balance]
        C -->|ready_to_schedule| D6[Availability Submitted Requests]
    end

    subgraph StaffActions ["Staff Follow-Up Actions"]
        D1 -->|Remind / Reschedule / Cancel / Confirm| E1[api/appointment_confirm.php]
        D2 -->|Confirm| E1
        D2 -->|Send Confirmation| E2[resend_appointment_confirmation.php]
        D2 -->|Reschedule| E3[appointment-editor-drawer.php]
        D3 -->|Send Reminder| E4[api/send_appointment_reminder.php]
        D4 -->|Send Reminder / Invite| E5[api/send_availability_invite.php]
        D5 -->|Send Payment Reminder| E6[api/send_payment_reminder.php]
        D6 -->|Review Availability| E7[availabilityReviewDrawer]
        E7 -->|Schedule Appt| E3
    end

    subgraph PublicPatientFlow ["Patient Experience (Public Portals)"]
        E2 -.->|Email with Token Link| P1[confirm_appointment.php]
        P1 -->|Patient Clicks Confirm| P2[confirm_appointment_action.php]
        P2 -->|Status = confirmed| DB[(Clinic Database)]

        E2 -.->|Reschedule Link in Email| P3[patient_reschedule.php]
        P3 -->|Selects up to 5 dates| P4[patient_submit_reschedule.php]
        P4 -->|Status = needs_reschedule| D6

        E5 -.->|Email with Availability Link| P5[patient_availability.php]
        P5 -->|Selects Today & Future Slots| P6[patient_submit_availability.php]
        P6 -->|Status = submitted| D6
    end

    subgraph RealTimeSync ["Real-Time Event Bus"]
        P2 --> SSE[QueueEventPublisher::publish]
        P4 --> SSE
        P6 --> SSE
        E1 --> SSE
        SSE -->|clinic:sse:queue.updated\nclinic:sse:calendar.updated| A
    end
```

---

## 3. End-to-End User Journeys

### User Journey 1: Initial Page Load, Tab Statistics, and State Initialization

1. **Route Entry:**
   - Admin accesses `/admin_pending_confirmations.php`.
   - Staff accesses `/staff_pending_confirmations.php`.
   - Doctor accesses `/doctorAppointments.php?view=pending-confirmation`.
2. **Authentication & Role Verification:**
   - Server validates session via `require_roles_page(['admin'])`, `require_roles_page(['staff'])`, or `require_roles_page(['doctor'])`.
   - Active navigation item set to `pending-confirmations`.
   - Page title set to `Follow-Up Center`.
3. **DOM Bootstrapping:**
   - HTML partials included: `pending_confirmation_toolbar.php`, `pending_confirmation_table.php`, `pending_confirmation_progress_modal.php`, and `appointment-editor-drawer.php`.
   - Script `assets/js/appointment-followup.js` initializes in an IIFE.
4. **Initial Data Fetch (`fetchData(false)`):**
   - JavaScript invokes `api/fetch_pending_confirmations.php` via GET with default query parameters (`filter=all&date_filter=all&confirmation_status=all&email_status=all&search_query=`).
   - If user is a Doctor, `doctor_id` parameter is appended to scope appointments.
5. **Aggregate Badge Statistics (`getFollowUpCounts`):**
   - In a single round-trip, the backend executes 6 optimized count queries:
     * `all`: Count of upcoming active appointments (`pending_confirmation`, `confirmed`, `transferred`) where `DATE >= CURDATE()`.
     * `pending`: Count of upcoming appointments where `status = 'pending_confirmation'` and `DATE >= CURDATE()`.
     * `confirmed`: Count of upcoming appointments where `status = 'confirmed'` and `DATE >= CURDATE()`.
     * `inactive_missed`: Count of distinct patients with at least one `no_show` appointment who have **zero** upcoming active appointments.
     * `with_balance`: Count of distinct patients with outstanding ledger balance (`treatment_plan_items.balance > 0`) OR package balance (`patient_packages.remaining_balance > 0`).
     * `ready_to_schedule`: Count of active availability invitations in status `submitted` or `reviewed` with **zero** upcoming active appointments.
   - Frontend updates tab count badges (`#countAll`, `#countPending`, `#countConfirmed`, `#countInactiveMissed`, `#countWithBalance`, `#countReadyToSchedule`).
6. **Rendering View:**
   - While fetching, `#pendingConfirmTableBody` and `#pendingConfirmMobileAgenda` display animated loading spinners.
   - On completion, `renderAll(data, mode)` dispatches records to the designated row renderer.

---

### User Journey 2: Patient Search & Secondary Filtering

```
[ User Types in Search Box ]
            │
            ▼
[ Debounced or Form Submit ]
            │
            ▼
[ buildQueryString() Collects Filter Parameters ]
   ├── filter: 'all' | 'pending' | 'confirmed' | 'inactive_missed' | 'with_balance' | 'ready_to_schedule'
   ├── search_query: trimmed patient name query
   ├── date_filter: 'all' | 'today' | 'tomorrow' | 'next_7_days' | 'custom'
   ├── custom_date: 'YYYY-MM-DD' (if custom date selected)
   ├── email_status: 'all' | 'sent' | 'failed' | 'not_sent'
   └── doctor_id: practitioner ID (if doctor view or filter active)
            │
            ▼
[ api/fetch_pending_confirmations.php Evaluates Parameters ]
   ├── Multi-field patient search: (full_name LIKE ? OR first_name LIKE ? OR last_name LIKE ?)
   ├── Date expressions evaluated dynamically based on table mode
   └── Email subquery filter evaluated against appointment_email_deliveries
            │
            ▼
[ Render Results with Empty State Fallback ]
```

- **Reset Control:** Clicking `#bulkFilterReset` resets the form inputs back to default (`date_filter = 'all'`, `email_status = 'all'`, search input cleared) while preserving the active tab, and re-executes `fetchData(false)`.

---

### User Journey 3: Tab 1 — "All" Overview Workflow

1. **Purpose:** Centralized operational overview of all active, upcoming patient appointments requiring clinic attention.
2. **Records Displayed:** Upcoming appointments in `pending_confirmation`, `confirmed`, or `transferred` status scheduled for `CURDATE()` or later.
3. **Data Columns:**
   - Checkbox (Bulk select eligible)
   - Patient Name & Email + Outstanding Balance Overlay Badge (if `total_balance > 0`)
   - Attending Doctor
   - Scheduled Date & Time (formatted with 12-hour AM/PM and appointment type)
   - Appointment Status Badge
   - Purpose / Service Details
   - Actions Column:
     * If Pending: `Confirm`, `Send`, `Reschedule`, `Cancel`, View Patient Record
     * If Confirmed: `Remind`, `Reschedule`, `Cancel`, View Patient Record
     * If Transferred: `Reschedule`, `Cancel`, View Patient Record

---

### User Journey 4: Tab 2 — "Pending" Confirmation Workflow

```
[ Pending Tab Active ]
          │
          ├── Action A: Confirm Appointment
          │      │
          │      ▼
          │   Confirm Modal: "Confirm this appointment for [Patient]?"
          │      │
          │      ▼
          │   POST api/appointment_confirm.php { action: 'confirm', appointment_id }
          │   - Locks row (FOR UPDATE)
          │   - status = 'confirmed', confirmed_at = NOW(), needs_confirmation_by = 'none'
          │   - Dispatches SSE queue.updated
          │   - UI Toast: "Appointment confirmed." -> Re-fetches data
          │
          ├── Action B: Send Confirmation Email
          │      │
          │      ▼
          │   POST resend_appointment_confirmation.php { appointment_id }
          │   - Enforces 60-second cooldown per appointment
          │   - Enforces max 5 manual attempts per 24 hours
          │   - Revokes older active confirmation tokens
          │   - Generates 64-char hex cryptographically secure token (SHA-256 in DB)
          │   - Creates appointment_email_deliveries record
          │   - Queues email_jobs (type: appointment_confirmation)
          │   - Button transitions to green "Sent" state for 5 seconds
          │
          ├── Action C: Reschedule Appointment
          │      │
          │      ▼
          │   launchRescheduleModal(appointmentId, patientId, patientName)
          │   - Fetches calendar.php?action=get_appointment&id=...
          │   - Pre-populates appointment-editor-drawer.php
          │   - Patient & Doctor fields LOCKED
          │   - User adjusts date/time slot -> Validates conflicts -> Saves
          │
          └── Action D: Cancel Appointment
                 │
                 ▼
              Confirm Modal: "Cancel this appointment?"
                 │
                 ▼
              POST api/appointment_confirm.php { action: 'cancel', appointment_id }
              - status = 'cancelled', cancelled_at = NOW()
              - Dispatches SSE queue.updated
              - UI Toast: "Appointment cancelled." -> Re-fetches data
```

---

### User Journey 5: Tab 3 — "Confirmed" Appointment Reminders Workflow

1. **Purpose:** Proactive attendance management for patients who have already confirmed their scheduled visit.
2. **Context:** Displays upcoming confirmed appointments.
3. **Core Action: Send Reminder (`data-action="send_reminder"`):**
   - User clicks `Remind`.
   - Frontend invokes `POST api/send_appointment_reminder.php` with `appointment_id`.
   - Backend evaluates appointment status:
     * If appointment is unexpectedly `pending_confirmation`, it gracefully routes to confirmation resend logic.
     * If `confirmed`, it invokes `AppointmentNotificationService::send(NotificationType::APPOINTMENT_REMINDER, $appointmentId)`.
     * Enforces daily idempotency key: `appointment_reminder:{appointment_id}:{YYYY-MM-DD}`.
     * If already queued today, returns `{ success: true, already_queued: true }` and frontend displays an info toast.
     * Otherwise, queues email in `email_jobs` and returns `{ success: true, queued: true }`.
   - Button turns green (`<i class="bi bi-check2"></i> Sent`) with a 5-second cooldown delay.
4. **Auxiliary Actions:**
   - `Reschedule`: Opens Appointment Editor Drawer in reschedule mode.
   - `Cancel`: Allows canceling confirmed visit with confirmation modal.
   - `Patient Record`: Opens complete dental chart in new window (`patient_records_list.php?patient_id=...`).

---

### User Journey 6: Tab 4 — "Inactive / Missed" Re-engagement Workflow

```
[ Inactive / Missed Tab Active ]
          │
          ▼
[ Query Source: appointments.status = 'no_show' ]
   - Distinct patients who missed their visit
   - Strictly excludes any patient who currently has an upcoming active appointment
   - Evaluates latest invitation status from patient_availability_invitations
          │
   ┌──────┴──────────────────────────────────────────────────────┐
   ▼                                                             ▼
[ Case 1: Patient has NOT submitted availability ]        [ Case 2: Patient HAS submitted availability ]
   - Badge: None or "Invite Sent" (if pending)               - Badge: "Availability Submitted" (green)
   - Action: Send Reminder (Invite Patient)                  - Action: Review Availability (green button)
        │                                                         │
        ▼                                                         ▼
   POST api/send_availability_invite.php                     openAvailabilityReview(patientId, patientName)
   - Checks for existing active invite                       - Opens availabilityReviewDrawer (iOS sheet)
   - Generates 64-char token (SHA-256 hashed)                - Calls api/get_availability_request.php
   - 7-day expiration window                                 - Transitions status: submitted -> reviewed
   - Queues inactive_patient_reminder email                  - Renders Today slots & Future preferred dates
   - Email includes link to patient_availability.php         - Staff selects preferred slot
                                                             - Clicks "Schedule Appointment"
                                                             - Converts directly into confirmed/pending booking!
```

---

### User Journey 7: Tab 5 — "With Balance" Collection Workflow

1. **Authoritative Financial Sources:**
   - **Ledger Balance:** `treatment_plan_items.balance > 0` for procedures in `pending`, `scheduled`, or `completed` status.
   - **Package Balance:** `patient_packages.remaining_balance > 0` for packages in `ACTIVE` status.
   - **Total Balance:** Sum of ledger balance and package balance.
2. **Display Elements:**
   - Outstanding balance highlighted in prominent red typography (`₱XX,XXX.XX`).
   - Detailed breakdown pills:
     * Red pill: `Ledger: ₱XX,XXX.XX`
     * Blue pill: `Package: ₱XX,XXX.XX`
   - Next Appointment Context: Displays date and status of upcoming visit (e.g. `Next: Oct 24, 2026 (Confirmed)` or `No Upcoming Appt`).
3. **Action: Send Payment Reminder (`data-action="send_payment_reminder"`):**
   - Invokes `POST api/send_payment_reminder.php` with `patient_id`.
   - Validates patient has valid email and `totalBalance > 0`.
   - Generates email job via `AppointmentNotificationService::sendToPatient()`:
     * Idempotency key: `patient_balance_reminder:{patient_id}:{YYYY-MM-DD}`.
     * Prevents multiple balance reminder emails to the same patient on the same day.
   - Does **NOT** alter financial ledger or billing status.
4. **Action: View Billing:**
   - Dedicated link opens the patient's billing drawer or ledger history for immediate payment entry.

---

### User Journey 8: Tab 6 — "Ready to Schedule" Intake & Conversion Workflow

```
[ Ready to Schedule Tab Active ]
                │
                ▼
[ Query Source: patient_availability_invitations.status IN ('submitted', 'reviewed') ]
   - Shows patients who submitted preferred times via web portal
   - Excludes any patient who already got booked with an upcoming active appointment
   - Checkboxes HIDDEN (Ready to Schedule requires individual clinical scheduling)
                │
                ▼
[ Row Displays: Patient, Doctor, Submission Time, Submitted Slots & Patient Notes ]
   - Morning / Afternoon / Evening preferences displayed as green badges
   - Specific future dates (e.g., "Nov 22 (morning)") displayed as pills
   - Patient notes displayed inline with chat bubble icon
                │
                ▼
[ Staff Clicks "Review" Button ]
                │
                ▼
[ #availabilityReviewDrawer Slides In (iOS Style Sheet) ]
   ├── Patient Banner: Name, Email, Phone, Submission Timestamp
   ├── Grouped List Box 1: Today's Slots (Morning 9AM, Afternoon 1PM, Evening 5PM)
   ├── Grouped List Box 2: Future Available Dates (up to 5 dates with time-of-day)
   └── Patient Remarks Box
                │
                ▼
[ Staff Clicks Desired Slot -> Row Highlights with Blue Checkmark ]
   - Selected slot text updates: "Selected: Tue, Nov 24, 2026 · Morning"
                │
                ▼
[ Staff Clicks "Schedule Appointment" Footer Button ]
                │
                ▼
[ launchScheduleDrawerFromAvailability(availData) ]
   1. Hides Availability Review Offcanvas
   2. Opens Appointment Editor Drawer on same page
   3. Pre-populates:
      - Patient ID & Name (LOCKED with Lock Badge)
      - Attending Doctor (LOCKED)
      - Contact phone & Email (READONLY)
      - Date & Start Time set to the selected slot
      - Status set to 'pending_confirmation'
      - Purpose prefilled or empty for clinical entry
      - Notes populated with patient's availability notes
   4. Staff reviews practitioner availability and clicks "Save Appointment"
   5. Appointment saved -> Patient now has an active appointment
   6. Automatic exclusion: Record disappears from "Ready to Schedule" tab!
```

- **Alternative Action — Cancel / Dismiss Request:**
  - If patient request is invalid or no longer needed, staff clicks `Cancel` on the row.
  - Invokes `POST api/appointment_confirm.php` with `{ action: 'cancel_availability', invitation_id }`.
  - Sets `patient_availability_invitations.status = 'revoked'` and `revoked_at = NOW()`.
  - Record dismissed from queue.

---

### User Journey 9: Patient-Facing Confirmation & Reschedule Journeys

#### A. Patient Confirmation Portal (`confirm_appointment.php`)
1. **Email Link:** Patient receives email containing link `https://clinic.domain/confirm_appointment.php?token=<raw_hex_token>`.
2. **Security Headers:** Enforces `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`. No sensitive clinical notes or billing balances are rendered.
3. **Token Validation:**
   - Raw token normalized and hashed via `hash('sha256', $rawToken)`.
   - Looked up in `appointment_tokens` where `token_type = 'confirm'`.
   - Validates `revoked_at IS NULL`, `used_at IS NULL`, and `expires_at > NOW()`.
4. **Interactive Confirmation:**
   - Renders clinic branded page with appointment date, time, practitioner name, and clinic address.
   - Patient clicks "Confirm Appointment".
   - Submits `POST confirm_appointment_action.php` with token and form nonce.
   - Atomically updates `appointments.status = 'confirmed'`, `confirmed_at = NOW()`, `needs_confirmation_by = 'none'`.
   - Marks token `used_at = NOW()` and revokes any other active confirmation tokens.
   - Dispatches real-time SSE event `queue.updated`.

#### B. Patient Reschedule Portal (`patient_reschedule.php`)
1. **Email Link:** Patient clicks "Reschedule Appointment" link in confirmation email.
2. **Absolute Business Rule — Anti-Cancellation Policy:**
   - **Strictly NO cancellation option.** The legacy portal contains zero cancel buttons, zero cancellation links, and zero cancellation endpoints for patients.
   - Patients can only confirm or request a reschedule. Cancellation requires direct clinic staff interaction.
3. **Availability Preference Intake:**
   - Patient selects availability:
     * Checkboxes for Today: Morning, Afternoon, Evening.
     * Dynamic date selector: Up to 5 future calendar dates with time of day (`morning`, `afternoon`, `evening`, or `any`).
     * Optional text remarks (up to 1,000 characters).
4. **Submission (`patient_submit_reschedule.php`):**
   - Validates reschedule token with `FOR UPDATE` lock.
   - Inserts record into `patient_availability_invitations` with status `submitted`.
   - Marks reschedule token `used_at = NOW()`.
   - Updates `appointments.status = 'needs_reschedule'`.
   - **Crucial Race-Condition Safeguard:** Revokes all active confirmation tokens for this appointment so an older confirmation email cannot accidentally re-confirm a rescheduled appointment!
   - Creates in-app notifications for the doctor and front desk staff.
   - Dispatches SSE event `queue.updated`.
   - Item immediately appears in Follow-Up Center under "Ready to Schedule"!

---

### User Journey 10: Bulk Communication & Batch Operations

```
[ User Selects Multiple Rows via Checkboxes ]
                    │
                    ▼
[ Floating Action Bar Appears (#bulkActionBar) ]
   - Fixed bottom-center pill bar with slide-up animation
   - Displays: "[N] Selected"
   - Context-aware bulk action button:
     * Pending / All tabs: [ Send ] (Bulk Confirmation Emails)
     * Confirmed tab:      [ Send ] (Bulk Appointment Reminders)
     * Inactive tab:       [ Send ] (Bulk Re-engagement Invites)
     * With Balance tab:   [ Send ] (Bulk Payment Reminders)
                    │
                    ▼
[ User Clicks Bulk Send ]
                    │
                    ▼
[ Sequential Execution Loop with Rate-Limit Throttling ]
   - Iterates through selected ID array
   - Dispatches postForm to respective API endpoint
   - Tracks: Completed, Skipped, Failed
   - Updates Row UI: Row fades to 60% opacity, pointer-events disabled, checkbox disabled for 15s
   - Shows Toast notification: "[N] notification(s) queued"
```

#### Bulk Resend Progress Modal (`#bulkResendProgressModal`)
- For dedicated administrative bulk jobs, the modal provides:
  * Progress text (`N / Total`) and percentage bar (`0%` to `100%`).
  * "Currently Processing: [Patient Name]" status label.
  * Summary card with Completed (green), Skipped (amber), and Failed (red) counts.
  * Collapsible diagnostic details (`#bulkResendLogs`) detailing skipped/failed reasons (e.g. cooldown active, rate limit reached, invalid email).
  * Post-execution "Refresh Table" button.

---

### User Journey 11: Real-Time Synchronization & SSE Event Handling

1. **Event Sources:**
   - Listens on `clinic:sse:queue.updated`, `clinic:sse:calendar.updated`, and `clinic:sse:queue.action`.
   - Connects to shared `window.clinicSseSource` / `window.staffSseSource` or establishes direct connection to `queue_sse.php`.
2. **Debounced Refresh (`triggerFollowUpSync`):**
   - Incoming SSE events trigger `triggerFollowUpSync()`.
   - Debounce timer of **300ms** batches multiple rapid events into a single `fetchData(false)` network call.
3. **Silent Background Refresh:**
   - Parameter `silent = true` updates table content and badge counts without destroying scroll position or showing full-page loading indicators.
4. **Stale Selection Pruning:**
   - In `renderAll()`, `selectedMap` is checked against incoming records; any selected IDs that were removed or status-shifted are cleanly purged.

---

## 4. Specific Core Workflow Components Deep Dive

### 4.1 Loading Records & Query Optimization
- **Endpoint:** `api/fetch_pending_confirmations.php`
- **Result Capping:** Hard `LIMIT 200` per tab query to protect memory and render performance.
- **Dynamic Columns:**
  * Desktop table header changes dynamically depending on active tab (e.g., hiding Doctor column on "With Balance", showing "Outstanding Balance" header, changing Date header to "Last Appointment" or "Upcoming Visit").
  * Checkbox column is hidden completely on "Ready to Schedule" tab.

### 4.2 Patient Search Implementation
- **Input:** `#bulkFilterSearch` (name: `search_query`).
- **Query Logic:**
  ```sql
  AND (p.full_name LIKE ? OR p.first_name LIKE ? OR p.last_name LIKE ?)
  ```
- **Scope:** Evaluated server-side in all 6 tab modes.

### 4.3 Due Dates & Date Criteria
- **Appointment Dates:** Calculated via `COALESCE(a.appointment_date, a.scheduled_start_at, a.appointment_day)`.
- **Upcoming Filter:** `DATE(...) >= CURDATE()` ensures past appointments are excluded from pending/confirmed/all tabs.
- **Secondary Date Ranges:**
  * `today`: `DATE(...) = CURDATE()`
  * `tomorrow`: `DATE(...) = DATE_ADD(CURDATE(), INTERVAL 1 DAY)`
  * `next_7_days`: `DATE(...) BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL 7 DAY)`
  * `custom`: `DATE(...) = ?` with bound date string.

### 4.4 Recording Contact Attempts & Audit Logs
- **Email Deliveries:** Recorded in `appointment_email_deliveries` table:
  * Fields: `appointment_id`, `email_type`, `recipient_email`, `status`, `dedupe_key`, `attempt_count`, `last_attempt_at`, `created_at`.
- **Dedupe & Idempotency Keys:**
  * Manual resend dedupe key: `appointment_confirmation:{id}:resend:{timestamp}`
  * Appointment reminder key: `appointment_reminder:{id}:{date}`
  * Balance reminder key: `patient_balance_reminder:{patient_id}:{date}`
  * Inactive invite key: `patient_inactive_reminder:{patient_id}:{date}`
- **Cooldown & Limits:**
  * Cooldown: 60 seconds between resends for the same appointment.
  * Daily Cap: Maximum 5 manual attempts per 24 hours per appointment.

### 4.5 Handling Unanswered Attempts & Inactive Patients
- When a patient does not confirm, the appointment remains in `pending_confirmation`.
- If the appointment time passes without confirmation, it transitions to `no_show` or `missed`.
- The patient then automatically moves to the **Inactive / Missed** tab.
- Re-engagement via `api/send_availability_invite.php` gives the patient a fresh 7-day token to submit convenient times.
- If the invitation expires, `expires_at < NOW()` is enforced, marking the invite `expired` and prompting staff to re-engage.

### 4.6 Empty & Error States

| Scenario | Desktop Presentation | Mobile Presentation | Toast / Feedback |
| :--- | :--- | :--- | :--- |
| **Zero Records in Tab** | Centered table row spanning all columns: *"No records found for the selected filters."* | White rounded card with `bi-calendar-x` icon: *"No records found. Try a different filter or date range."* | N/A |
| **Rate Limit Exceeded (429)** | Button re-enabled to original state | Button re-enabled to original state | Amber Warning Toast: *"Rate limit reached. Please wait before retrying."* |
| **Cooldown Active (409)** | Button re-enabled to original state | Button re-enabled to original state | Amber Warning Toast: *"Cooldown active. Please wait 60 seconds."* |
| **Expired Link (410)** | Public page displays alert banner: *"This confirmation link has expired. Please contact the clinic."* | Public mobile page displays warning alert | N/A |
| **Used Token (409)** | Public page displays info banner: *"This confirmation link has already been used."* | Public mobile page displays info alert | N/A |
| **Server Error (500)** | Desktop table displays retry prompt | Mobile card displays retry prompt | Red Error Toast: *"Unable to complete request."* |

---

## 5. Permissions & Role-Based Access Control Matrix

| Feature / Action | Administrator | Staff / Front Desk | Doctor | Patient (Public) |
| :--- | :---: | :---: | :---: | :---: |
| **View All Clinic Follow-Ups** | Yes | Yes | Yes (Can filter by doctor) | No |
| **Confirm Appointment (In-App)** | Yes | Yes | Own Appointments Only | No |
| **Confirm Appointment (Email Token)** | N/A | N/A | N/A | Yes (Via Token) |
| **Reschedule Appointment (Drawer)** | Yes | Yes | Yes | No |
| **Request Reschedule (Email Token)** | N/A | N/A | N/A | Yes (No Cancel) |
| **Cancel Appointment** | Yes | Yes | Own Appointments Only | No |
| **Send Confirmation Email** | Yes | Yes | Yes | No |
| **Send Appointment Reminder** | Yes | Yes | Yes | No |
| **Send Payment Reminder** | Yes | Yes | Yes | No |
| **Send Availability Invite** | Yes | Yes | Yes | No |
| **Review Patient Availability** | Yes | Yes | Yes | No |
| **Submit Availability Preferences** | N/A | N/A | N/A | Yes (Via Token) |
| **Dismiss / Revoke Availability** | Yes | Yes | Yes | No |
| **Bulk Batch Communication** | Yes | Yes | Yes | No |
| **View Patient Full Medical Record**| Yes | Yes | Yes | No |

---

## 6. Comprehensive Data Model & State Transitions

### 6.1 Database Tables Architecture

```mermaid
erDiagram
    APPOINTMENTS {
        int appointment_id PK
        int patient_id FK
        int doctor_id FK
        datetime appointment_date
        date appointment_day
        datetime scheduled_start_at
        datetime scheduled_end_at
        string status
        string needs_confirmation_by
        datetime confirmed_at
        datetime cancelled_at
        datetime no_show_at
        string purpose
    }

    PATIENT_AVAILABILITY_INVITATIONS {
        int invitation_id PK
        int patient_id FK
        int invited_by FK
        string token_hash
        string status
        tinyint today_morning
        tinyint today_afternoon
        tinyint today_evening
        json preferred_dates
        text patient_notes
        datetime submitted_at
        datetime reviewed_at
        int reviewed_by FK
        datetime expires_at
        datetime used_at
        datetime revoked_at
    }

    APPOINTMENT_TOKENS {
        int token_id PK
        int appointment_id FK
        string token_type
        string token_hash
        datetime expires_at
        datetime used_at
        datetime revoked_at
    }

    APPOINTMENT_EMAIL_DELIVERIES {
        int email_delivery_id PK
        int appointment_id FK
        string email_type
        string recipient_email
        string status
        string dedupe_key
        int attempt_count
        datetime last_attempt_at
    }

    EMAIL_JOBS {
        int id PK
        string type
        string recipient_email
        string status
        int attempts
        string idempotency_key
        datetime queued_at
        datetime sent_at
    }

    APPOINTMENTS ||--o{ APPOINTMENT_TOKENS : has
    APPOINTMENTS ||--o{ APPOINTMENT_EMAIL_DELIVERIES : tracks
    PATIENT_AVAILABILITY_INVITATIONS }o--|| APPOINTMENTS : resolves_to
```

### 6.2 Lifecycle State Transition Table

| Entity | Initial State | Triggering Event | Target State | Secondary Side Effects |
| :--- | :--- | :--- | :--- | :--- |
| **Appointment** | `pending_confirmation` | Staff clicks Confirm or Patient confirms via link | `confirmed` | `confirmed_at = NOW()`, `needs_confirmation_by = 'none'`, active confirm tokens revoked, SSE emitted |
| **Appointment** | `pending_confirmation` | Staff clicks Cancel | `cancelled` | `cancelled_at = NOW()`, active tokens revoked, SSE emitted |
| **Appointment** | `pending_confirmation` | Patient requests reschedule via link | `needs_reschedule` | New row in `patient_availability_invitations`, confirm tokens revoked, SSE emitted |
| **Appointment** | `confirmed` | Patient no-shows at appointment time | `no_show` | `no_show_at = NOW()`, patient moves to Inactive/Missed tab |
| **Invitation** | None | Staff clicks Invite Patient / Send Reminder | `pending` | Token generated (SHA-256), email queued, 7-day expiry set |
| **Invitation** | `pending` | Patient submits availability online | `submitted` | `used_at = NOW()`, staff notified via push/SSE, moves to Ready to Schedule |
| **Invitation** | `submitted` | Staff opens Availability Review Drawer | `reviewed` | `reviewed_at = NOW()`, `reviewed_by = staff_id` |
| **Invitation** | `reviewed` | Staff schedules appointment via editor drawer | Resolved | New appointment created; patient excluded from Ready to Schedule |
| **Invitation** | `submitted` / `reviewed` | Staff clicks Cancel / Dismiss | `revoked` | `revoked_at = NOW()`, dismissed from Ready to Schedule |
| **Token** | `active` | Patient confirms or submits reschedule | `used` | `used_at = NOW()`, subsequent attempts return 409 |
| **Token** | `active` | Appointment confirmed or rescheduled | `revoked` | `revoked_at = NOW()`, subsequent attempts return 410 |

---

## 7. Quality Control Verification Checklist for DENTRA V2 Parity

To achieve 100% parity with legacy Follow-Up Center, the DENTRA V2 implementation must verify:
- [ ] **Tab Parity:** All 6 primary tabs (`All`, `Pending`, `Confirmed`, `Inactive / Missed`, `With Balance`, `Ready to Schedule`) present with live dynamic badge counters.
- [ ] **Dual Layouts:** High-density desktop data table + responsive touch-friendly mobile agenda card list.
- [ ] **Secondary Filters:** Search by patient name, date dropdown (`Today`, `Tomorrow`, `Next 7 Days`, `Custom Date`), email status filter (`All`, `Sent`, `Failed`, `Not Sent`).
- [ ] **Single Actions:** Confirmation (`Confirm`), Reminder (`Remind`), Availability Invite (`Send Reminder`), Payment Reminder (`Send`), Reschedule Drawer (`Reschedule`), Cancel (`Cancel`), Patient Records jump (`Patient Record`).
- [ ] **Bulk Actions:** Multi-select checkboxes, floating action bar with dynamic button (`Send`), batch execution with rate limiting, and progress feedback dialog.
- [ ] **Apple/iOS Availability Review Sheet:** Offcanvas drawer displaying today's slots, future preferred dates, patient notes, slot selection, and direct conversion to appointment editor.
- [ ] **Public Patient Portals:**
  * One-click confirmation portal (`confirm_appointment.php`).
  * Dedicated reschedule portal (`patient_reschedule.php`) with **strict anti-cancellation policy** (no cancel option).
  * Inactive availability intake portal (`patient_availability.php`).
- [ ] **Security & Cryptography:** 64-character hexadecimal tokens stored as SHA-256 hashes; automatic revocation on state change; strict CSRF and security headers.
- [ ] **Audit & Idempotency:** Daily idempotency keys on reminder jobs; 60s cooldown and 24h quotas on confirmation resends.
- [ ] **Real-Time SSE:** Debounced event listener refreshing badge counts and queues upon status mutations.

---
*Document compiled and verified against `/home/zendrick/projects/ProjectClinic - Copy` and legacy documentation by Antigravity Follow-Up Quality Control Swarm.*
