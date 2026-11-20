# Legacy Follow-Up Center Codebase Analysis

**Document:** `docs/quality-control/followup-finalization/01-legacy-codebase-analysis.md`  
**Scope:** Deep-dive code analysis of the legacy Follow-Up Center in `/home/zendrick/projects/ProjectClinic - Copy` and the legacy specification `/mnt/c/Users/Zendrick/Downloads/legacy/calendar,dcc,followupcenter.docx`.  
**Target Parity System:** DENTRA V2 Follow-Up Center (`/home/zendrick/projects/Clinic`)  
**Date:** November 20, 2026  
**Status:** Completed & Verified Against Legacy Code  

---

## 1. Executive Summary

The legacy **Follow-Up Center** (also referred to historically as *Pending Confirmations Suite*) is a centralized, role-aware operational command dashboard for clinic front-desk staff, practice administrators, and attending dentists. Its primary mission is patient lifecycle retention, communication compliance, and revenue protection across six distinct patient cohorts:

1. **All Active Appointments (`all`)**: Unified view of all upcoming scheduled appointments requiring tracking.
2. **Pending Confirmations (`pending`)**: Appointments booked by staff or patients that have not yet been confirmed by the patient.
3. **Confirmed Appointments (`confirmed`)**: Patients with confirmed schedules who require upcoming visit reminders or schedule adjustments.
4. **Inactive / Missed Appointments (`inactive_missed`)**: Patients who missed past visits (`no_show`) without an active future appointment, targeted for re-engagement via secure availability invitations.
5. **With Balance (`with_balance`)**: Patients with outstanding financial liabilities across treatment plans and clinic care packages, targeted for payment reminders and ledger review.
6. **Ready to Schedule (`ready_to_schedule`)**: Inactive patients who completed a self-service availability form and are awaiting staff appointment booking.

### Core Architecture Highlights
- **Dual Responsive Layout**: Seamlessly bridges a high-density desktop data table (`#pendingConfirmTable`) with an optimized mobile card agenda (`#pendingConfirmMobileContainer`) backed by a unified floating bulk action bar (`#bulkActionBar`).
- **Context-Strict Row Actions**: Action buttons dynamically alter their iconography, styling, and behavior depending on the active tab (e.g. *Confirm* / *Send* for Pending; *Remind* / *Reschedule* for Confirmed; *Send Reminder* / *Review Availability* for Inactive; *Send* / *Billing* for With Balance; *Review* / *Cancel* for Ready to Schedule).
- **Asymmetric Offcanvas Integration**: Directly embeds the Apple/iOS grouped table view Availability Review Drawer (`#availabilityReviewDrawer`) and bridges seamlessly to the authoritative Appointment Editor Drawer (`appointment-editor-drawer.php`) with pre-filled, locked patient context.
- **Stateless Public Token Flow**: Enables friction-free patient availability submissions via 64-character SHA-256 hashed one-time tokens (`patient_availability.php`), bypassing authentication while enforcing cryptographic integrity, nonces, and expiration.
- **Asynchronous & Idempotent Email Engine**: Backed by `AppointmentNotificationService`, transactional database queuing (`email_jobs`, `appointment_email_deliveries`), daily idempotency keys, and strict cooldown/rate limits (300s cooldown, 5 resends/24h).
- **Real-Time SSE Sync**: Listens to Server-Sent Event channels (`queue.updated`, `calendar.updated`, `queue.action`) to refresh table metrics and badge counters with a 300ms debounce.

---

## 2. Legacy File Inventory & System Responsibilities

The Follow-Up Center spans frontend scripts, view templates, API controllers, database migration schemas, and domain notification services.

| File Path | Lines | Size | Key Responsibility |
|---|---|---|---|
| `staff_pending_confirmations.php` | 30 | 900 B | Staff/Front Desk page container. Authenticates `staff` role, sets `$saasPageTitle = 'Follow-Up Center'`, and includes toolbar, table, and progress modal. |
| `admin_pending_confirmations.php` | 30 | 920 B | Administrator page container. Authenticates `admin` role, renders the identical suite with administrator layout wrappers. |
| `includes/pending_confirmation_toolbar.php` | 219 | 10.7 KB | Follow-Up Center toolbar: 6 primary filter pills with real-time badges, secondary collapsible filters (patient search, date filter, custom date, email status, doctor selector), and Apply/Reset actions. |
| `includes/pending_confirmation_table.php` | 249 | 9.9 KB | Core UI structure: Desktop table (`#pendingConfirmTable`), Mobile agenda cards (`#pendingConfirmMobileAgenda`), Floating bulk action bar (`#bulkActionBar`), iOS Availability Review drawer (`#availabilityReviewDrawer`), and embeds `appointment-editor-drawer.php`. |
| `includes/pending_confirmation_progress_modal.php` | 63 | 4.1 KB | Bootstrap modal with animated progress bar and logging console for bulk operations. |
| `assets/js/appointment-followup.js` | 2,128 | 116.8 KB | Primary client-side application orchestrator: state management, dynamic tab rendering, contextual button dispatch, bulk execution, drawer controllers, and SSE sync. Replaces legacy `pending_confirmation_bulk.js`. |
| `api/fetch_pending_confirmations.php` | 559 | 23.1 KB | Core JSON API endpoint. Dispatches queries for all 6 tabs, compiles tab badge statistics (`getFollowUpCounts()`), enforces role boundaries, and handles filtering. |
| `api/appointment_confirm.php` | 175 | 5.4 KB | Status mutation endpoint: handles `confirm`, `cancel`, `mark_no_show`, and `cancel_availability` / `dismiss_availability`. Emits SSE `queue.updated`. |
| `resend_appointment_confirmation.php` | 75 | 2.5 KB | Dedicated endpoint for resending appointment confirmation emails. Invokes `appointment_confirmation_email_execute_resend()`. |
| `api/send_appointment_reminder.php` | 142 | 4.7 KB | Thin controller for manual appointment reminders. Routes pending appointments to confirmation resend logic and confirmed appointments to `AppointmentNotificationService`. |
| `api/send_availability_invite.php` | 236 | 7.9 KB | Generates secure 64-char token, inserts record into `patient_availability_invitations`, and queues `INACTIVE_PATIENT_REMINDER` email. |
| `api/send_payment_reminder.php` | 167 | 5.4 KB | Computes authoritative balance (treatment ledger + packages) and queues `BALANCE_REMINDER` email via `AppointmentNotificationService`. |
| `api/get_availability_request.php` | 87 | 2.8 KB | Retrieves submitted patient availability payload for the review drawer. Automatically transitions state from `submitted` to `reviewed`. |
| `patient_availability.php` | 345 | 17.3 KB | Public-facing form for patient availability submission. Validates token hash, renders today slots (morning/afternoon/evening), future date pickers, and notes field. |
| `patient_submit_availability.php` | 217 | 7.8 KB | Public submission handler. Validates CSRF/nonce, updates DB status to `submitted`, creates internal notifications, triggers Web Push, and emits SSE. |
| `includes/appointment_confirmation_resend_service.php` | 464 | 21.9 KB | Resend execution engine. Implements row-level locking (`FOR UPDATE`), 300s cooldown, max 5/24h rate limiting, token creation, and delivery tracking. |
| `includes/appointment_token_service.php` | 320 | 11.1 KB | Secure token service: creates SHA-256 tokens for `confirm` and `reschedule`, computes 72-hour sliding TTL, and handles single-use token revocation. |
| `includes/appointment_confirmation_service.php` | 162 | 5.2 KB | Token and email trigger service for newly scheduled appointments. |
| `includes/appointment_confirmation_email_service.php` | 674 | 29.8 KB | HTML email template builder and PHPMailer SMTP transport engine for confirmation emails. |
| `admin_bulk_resend_pending_confirmations.php` | 129 | 4.3 KB | Admin bulk confirmation worker utilizing MySQL application lock (`GET_LOCK('admin_pending_confirmation_bulk_resend', 0)`). |
| `admin_fetch_pending_confirmations.php` | 57 | 2.0 KB | Legacy admin paginated query endpoint. |
| `includes/admin/admin_pending_confirmation_query_service.php` | 354 | 14.3 KB | Legacy query service providing pagination and summary counts for older admin interfaces. |
| `database/migrations/migrate_availability_invitations.sql` | 55 | 2.6 KB | DDL migration creating table `patient_availability_invitations`. |

---

## 3. Status Definitions & Section Tabs

The Follow-Up Center is segmented into 6 tabs defined in `pending_confirmation_toolbar.php` and managed by `appointment-followup.js`:

```
┌─────────────────────────────────────────────────────────────────────────────────────────────┐
│ [All (24)]  [Pending (8)]  [Confirmed (12)]  [Inactive/Missed (15)]  [With Balance (9)]  [Ready to Schedule (3)] │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 3.1 Tab Color Coding & Badge Aesthetics
| Tab Identifier | Display Label | Active Accent Color | Badge Style Class | Domain Entity Mode |
|---|---|---|---|---|
| `all` | **All** | `#0f172a` (Slate-900) | `bg-dark text-white` | All active upcoming appointments (`>= CURDATE()`) |
| `pending` | **Pending** | `#d97706` (Amber-600) | `bg-warning-subtle text-warning-emphasis` | Appointments requiring patient confirmation |
| `confirmed` | **Confirmed** | `#059669` (Emerald-600) | `bg-success-subtle text-success-emphasis` | Confirmed upcoming appointments |
| `inactive_missed`| **Inactive / Missed** | `#4f46e5` (Indigo-600) | `bg-indigo-subtle text-indigo-emphasis` | Patients with past `no_show` and no active booking |
| `with_balance` | **With Balance** | `#dc2626` (Red-600) | `bg-danger-subtle text-danger-emphasis` | Patients with ledger or package balances $> 0$ |
| `ready_to_schedule`| **Ready to Schedule** | `#0891b2` (Cyan-600) | `bg-cyan-subtle text-cyan-emphasis` | Patients with submitted availability forms |

### 3.2 Dynamic Tab Statistics: `getFollowUpCounts()`
In `api/fetch_pending_confirmations.php`, lines 30–100, the `getFollowUpCounts(mysqli $db, ?int $doctorId)` function evaluates real-time counts across the database:
- **Pending**: `SELECT COUNT(*) FROM appointments a WHERE a.status = 'pending_confirmation' AND DATE(COALESCE(a.appointment_date, a.appointment_day, a.scheduled_start_at)) >= CURDATE()`
- **Confirmed**: `SELECT COUNT(*) FROM appointments a WHERE a.status = 'confirmed' AND DATE(COALESCE(a.appointment_date, a.appointment_day, a.scheduled_start_at)) >= CURDATE()`
- **All**: `SELECT COUNT(*) FROM appointments a WHERE a.status IN ('pending_confirmation', 'confirmed', 'transferred') AND DATE(...) >= CURDATE()`
- **Inactive / Missed**: `SELECT COUNT(DISTINCT a.patient_id) FROM appointments a WHERE a.status = 'no_show' AND NOT EXISTS (SELECT 1 FROM appointments a2 WHERE a2.patient_id = a.patient_id AND a2.status IN ('pending_confirmation','confirmed') AND COALESCE(...) > NOW())`
- **With Balance**: `SELECT COUNT(*) FROM users p WHERE p.role = 'patient' AND (EXISTS (SELECT 1 FROM treatment_plan_items tpi WHERE tpi.patient_id = p.id AND tpi.balance > 0 AND tpi.status IN ('pending','scheduled','completed')) OR EXISTS (SELECT 1 FROM patient_packages pp WHERE pp.patient_id = p.id AND pp.remaining_balance > 0 AND pp.status = 'ACTIVE'))`
- **Ready to Schedule**: `SELECT COUNT(*) FROM patient_availability_invitations pai JOIN users p ON p.id = pai.patient_id WHERE pai.status IN ('submitted','reviewed') AND pai.revoked_at IS NULL AND NOT EXISTS (SELECT 1 FROM appointments a WHERE a.patient_id = pai.patient_id AND a.status IN ('pending_confirmation','confirmed') AND (COALESCE(a.scheduled_start_at, a.appointment_date) >= NOW() OR a.appointment_day >= CURDATE()))`

---

## 4. Database Queries & Data Architecture

### 4.1 Table Schema: `patient_availability_invitations`
Defined in `database/migrations/migrate_availability_invitations.sql`:

```sql
CREATE TABLE IF NOT EXISTS `patient_availability_invitations` (
  `invitation_id`     INT(11)      NOT NULL AUTO_INCREMENT,
  `patient_id`        INT(11)      NOT NULL,
  `invited_by`        INT(11)      DEFAULT NULL,
  `token_hash`        CHAR(64)     CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `expires_at`        DATETIME     NOT NULL,
  `used_at`           DATETIME     DEFAULT NULL,
  `revoked_at`        DATETIME     DEFAULT NULL,
  `status`            ENUM('pending','submitted','reviewed','scheduled','expired') NOT NULL DEFAULT 'pending',
  `today_morning`     TINYINT(1)   NOT NULL DEFAULT 0,
  `today_afternoon`   TINYINT(1)   NOT NULL DEFAULT 0,
  `today_evening`     TINYINT(1)   NOT NULL DEFAULT 0,
  `preferred_dates`   JSON         DEFAULT NULL,
  `patient_notes`     TEXT         DEFAULT NULL,
  `submitted_at`      DATETIME     DEFAULT NULL,
  `reviewed_by`       INT(11)      DEFAULT NULL,
  `reviewed_at`       DATETIME     DEFAULT NULL,
  `scheduled_appt_id` INT(11)      DEFAULT NULL,
  `created_at`        TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`        TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`invitation_id`),
  UNIQUE KEY `uq_invitation_token_hash` (`token_hash`),
  KEY `idx_invitation_patient`    (`patient_id`),
  KEY `idx_invitation_status`     (`status`),
  KEY `idx_invitation_expires`    (`expires_at`),
  KEY `idx_invitation_invited_by` (`invited_by`),
  CONSTRAINT `fk_pai_patient` FOREIGN KEY (`patient_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_pai_invited_by` FOREIGN KEY (`invited_by`) REFERENCES `users` (`id`) ON DELETE SET NULL,
  CONSTRAINT `fk_pai_scheduled_appt` FOREIGN KEY (`scheduled_appt_id`) REFERENCES `appointments` (`appointment_id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
```

### 4.2 Supporting Relational Entities
1. **`appointments`**:
   - `appointment_id`, `patient_id`, `doctor_id`, `scheduling_type` (`fixed_one_hour` vs `open_time`), `appointment_day`, `scheduled_start_at`, `scheduled_end_at`, `status` (`pending_confirmation`, `confirmed`, `checked_in`, `in_chair`, `completed`, `cancelled`, `no_show`), `needs_confirmation_by` (`patient`, `staff`, `none`), `confirmed_at`, `no_show_at`, `cancelled_at`, `purpose`.
2. **`appointment_tokens`**:
   - `token_id`, `appointment_id`, `token_hash` (CHAR 64), `token_type` (`confirm` or `reschedule`), `expires_at`, `used_at`, `revoked_at`, `created_by`, `created_at`.
3. **`appointment_email_deliveries`**:
   - `email_delivery_id`, `appointment_id`, `recipient_email`, `email_type` (`appointment_confirmation`, `reschedule_notice`, etc.), `status` (`sent`, `delivered`, `failed`, `skipped`), `last_attempt_at`, `attempts_count`.
4. **`email_jobs`**:
   - Central queue table: `id`, `type`, `recipient_email`, `payload` (JSON), `idempotency_key`, `status` (`pending`, `processing`, `sent`, `failed`), `attempts`, `queued_at`, `sent_at`.
5. **`treatment_plan_items` & `patient_packages`**:
   - Dual sources of patient balance: `tpi.balance` where `tpi.status IN ('pending','scheduled','completed')` and `pp.remaining_balance` where `pp.status = 'ACTIVE'`.

---

## 5. UI-to-Backend Action Traceability Matrix

Every user interface action in the Follow-Up Center maps cleanly to specific backend endpoints, business rules, and database updates:

| UI Button / Control | Filter Tab Context | HTTP Method & Endpoint | Request Parameters | Backend Service Logic | Database Impact | Response / Feedback |
|---|---|---|---|---|---|---|
| **Confirm** | Pending, All | `POST api/appointment_confirm.php` | `action='confirm'`, `appointment_id` | Verifies doctor authorization. Begins transaction. Updates appointment status. Emits SSE `queue.updated`. | `UPDATE appointments SET status='confirmed', confirmed_at=NOW(), needs_confirmation_by='none' WHERE appointment_id=?` | Shows modal alert "Appointment confirmed", triggers `fetchData(false)`. |
| **Cancel** | Pending, Confirmed, All | `POST api/appointment_confirm.php` | `action='cancel'`, `appointment_id` | Reversible cancellation guard. Updates appointment cancellation status. Emits SSE `queue.updated`. | `UPDATE appointments SET status='cancelled', cancelled_at=NOW() WHERE appointment_id=?` | Shows modal alert "Appointment cancelled", triggers `fetchData(false)`. |
| **Send** (Confirmation) | Pending, All | `POST resend_appointment_confirmation.php` | `appointment_id` | Checks doctor ownership, checks appointment is future, verifies patient email, checks 300s cooldown and 5/24h rate limit. Generates confirm and reschedule tokens. Queues email job. | `INSERT INTO appointment_tokens`, `INSERT INTO appointment_email_deliveries`, `INSERT INTO email_jobs`. | Toast: "Confirmation email queued". Button turns green "Sent" for 5 seconds. |
| **Remind** (Appointment) | Confirmed, All | `POST api/send_appointment_reminder.php` | `appointment_id` | Checks status: if pending and needs patient confirmation, delegates to resend. Otherwise delegates to `AppointmentNotificationService::send(NotificationType::APPOINTMENT_REMINDER)`. | Inserts into `email_jobs` with idempotency key `appointment_reminder:{id}:{today}`. | Toast: "Appointment reminder queued". Button turns green "Sent" for 5 seconds. |
| **Send Reminder** / **Invite Patient** | Inactive / Missed | `POST api/send_availability_invite.php` | `patient_id`, `force_resend` (opt) | Validates patient has email. Checks for active pending/submitted invitation. Generates 64-char token. Revokes previous pending invitations. Queues `INACTIVE_PATIENT_REMINDER`. | `INSERT INTO patient_availability_invitations` (status='pending', expires=+7 days), `INSERT INTO email_jobs`. | Toast: "Availability invite queued". Button turns green "Sent" for 5 seconds. |
| **Send** (Payment Reminder) | With Balance | `POST api/send_payment_reminder.php` | `patient_id` | Computes ledger balance (`treatment_plan_items`) + package balance (`patient_packages`). Validates total balance $> 0$. Queues `BALANCE_REMINDER`. | Inserts into `email_jobs` with idempotency key `patient_balance_reminder:{patient_id}:{today}`. | Toast: "Payment reminder queued". Button turns green "Sent" for 5 seconds. |
| **Review Availability** | Inactive/Missed, Ready to Schedule | `GET api/get_availability_request.php` | `patient_id` | Fetches active invitation record. If invitation status is `submitted`, transitions to `reviewed` and logs `reviewed_by` and `reviewed_at`. Decodes `preferred_dates` JSON. | `UPDATE patient_availability_invitations SET status='reviewed', reviewed_by=?, reviewed_at=NOW() WHERE invitation_id=?` | Opens `#availabilityReviewDrawer`. Displays Today options (morning/afternoon/evening) and Future preference pills. |
| **Cancel Availability** / **Dismiss** | Ready to Schedule | `POST api/appointment_confirm.php` | `action='cancel_availability'`, `invitation_id` | Marks invitation as revoked so it drops out of the Ready to Schedule queue. | `UPDATE patient_availability_invitations SET status='revoked', revoked_at=NOW() WHERE invitation_id=?` | Modal alert "Availability request dismissed", triggers `fetchData(false)`. |
| **Schedule Appointment** | Availability Drawer | Internal JS $\rightarrow$ `appointment-editor-drawer.php` | Selected slot, patient data | Injects patient ID, patient name (locked badge), attending doctor (locked), and start date/time into editor drawer. On user save, posts to `calendar.php?action=store`. | `INSERT INTO appointments` + sets `scheduled_appt_id` on invitation. | Toast: "Appointment scheduled successfully". Triggers `fetchData(false)`. |
| **Reschedule** | Pending, Confirmed, All | `GET calendar.php?action=get_appointment` $\rightarrow$ `appointment-editor-drawer.php` | `appointment_id` | Fetches appointment details. Locks patient and doctor fields in editor drawer. Sets status to `pending_confirmation`. On submit, posts to `calendar.php?action=reschedule`. | `UPDATE appointments SET scheduled_start_at=?, ... status='pending_confirmation' WHERE appointment_id=?` | Closes drawer. Toast: "Appointment rescheduled successfully". Triggers `fetchData(false)`. |
| **Patient Record** | All Tabs (Icon link) | Direct link to `patient_records_list.php` | `patient_id` | Opens full patient electronic health record in new tab. | Read-only. | Opens `patient_records_list.php?patient_id={id}`. |
| **View Billing** | With Balance | Direct link to `patient_records_list.php` | `patient_id`, `tab='billing'` | Opens patient chart navigated directly to billing ledger tab. | Read-only. | Opens `patient_records_list.php?patient_id={id}&tab=billing`. |
| **Bulk Action Bar: Send** | Pending, All (Selected rows) | `POST api/send_appointment_reminder.php` | Array of `appointment_id` | Iterates selected appointment IDs sequentially. Calls `api/send_appointment_reminder.php` for each. | Multiple rows queued in `email_jobs` and updated in `appointment_email_deliveries`. | Toast: "N notification(s) queued". Clears selection. Re-fetches data. |
| **Bulk Action Bar: Send** | Confirmed (Selected rows) | `POST api/send_appointment_reminder.php` | Array of `appointment_id` | Iterates selected confirmed appointment IDs. Calls `api/send_appointment_reminder.php`. | Multiple rows queued in `email_jobs`. | Toast: "N reminder(s) queued". Clears selection. Re-fetches data. |
| **Bulk Action Bar: Send** | Inactive/Missed (Selected rows) | `POST api/send_availability_invite.php` | Array of `patient_id` | Iterates selected patient IDs. Creates invitations and queues emails. | Multiple rows in `patient_availability_invitations` and `email_jobs`. | Toast: "N invitation(s) queued". Clears selection. Re-fetches data. |
| **Bulk Action Bar: Send** | With Balance (Selected rows) | `POST api/send_payment_reminder.php` | Array of `patient_id` | Iterates selected balance patient IDs. Queues payment reminders. | Multiple rows in `email_jobs`. | Toast: "N payment reminder(s) queued". Clears selection. Re-fetches data. |

---

## 6. End-to-End Workflow & Notification Lifecycles

### 6.1 Patient Self-Service Availability Workflow
```mermaid
sequenceDiagram
    autonumber
    actor Staff as Front Desk Staff
    participant FC as Follow-Up Center
    participant API as api/send_availability_invite.php
    participant DB as MySQL DB
    participant Mail as Email Worker / SMTP
    actor Patient as Inactive Patient
    participant Pub as patient_availability.php
    participant Sub as patient_submit_availability.php

    Staff->>FC: Clicks [Send Reminder] / [Invite Patient] on Inactive Tab
    FC->>API: POST { patient_id }
    API->>DB: INSERT patient_availability_invitations (token_hash, status='pending', expires=+7d)
    API->>DB: INSERT email_jobs (type=INACTIVE_PATIENT_REMINDER)
    API-->>FC: 200 OK { success: true }
    Mail->>Patient: Delivers Email with link: /patient_availability.php?token=HEX_TOKEN
    Patient->>Pub: Opens link with token
    Pub->>DB: SELECT WHERE token_hash = SHA256(HEX_TOKEN) AND expires_at > NOW()
    Pub-->>Patient: Renders Availability Form (Today slots & Future date picker)
    Patient->>Sub: Submits form (today_morning, preferred_dates JSON, notes)
    Sub->>DB: UPDATE patient_availability_invitations (status='submitted', used_at=NOW())
    Sub->>DB: INSERT notifications (patient_availability_submitted)
    Sub->>Staff: Dispatches Web Push & publishes SSE queue.updated
    FC->>DB: Auto-refreshes: Badge [Ready to Schedule] increments
    Staff->>FC: Opens [Ready to Schedule] tab -> Clicks [Review]
    FC->>DB: GET api/get_availability_request.php (status -> 'reviewed')
    FC->>Staff: Opens iOS Availability Review Drawer
    Staff->>FC: Clicks selected slot -> [Schedule Appointment]
    FC->>Staff: Opens Appointment Editor Drawer (Locked patient, pre-filled slot)
    Staff->>DB: POST calendar.php?action=store -> Appointment Created!
```

### 6.2 Appointment Confirmation & Resend Engine
Implemented in `includes/appointment_confirmation_resend_service.php`:
1. **Row Lock**: `SELECT ... FROM appointments WHERE appointment_id = ? FOR UPDATE`. Prevents concurrent status drift.
2. **Eligibility Validation**:
   - Status must be `pending_confirmation` or `confirmed`.
   - Appointment date/time must be strictly in the future (`> NOW()`). If in the past, returns `HTTP 409` (`appointment_passed`).
   - Patient must possess a valid email. If missing, returns `HTTP 422` (`missing_email`).
3. **Throttling & Abuse Prevention**:
   - **Cooldown Check**: Queries `appointment_email_deliveries` for the latest manual attempt. If under 300 seconds, returns `HTTP 429` with `retry_after_seconds`.
   - **Daily Limit**: Counts attempts in the past 24 hours. If $\ge 5$, returns `HTTP 429` (`daily_limit`).
4. **Token Generation**:
   - `appointment_token_service_calculate_expiry_datetime()`: sets expiry to candidate $+72\text{ hours}$, or the appointment start time if earlier (with a minimum 24-hour grace floor).
   - Generates 32 random bytes $\rightarrow$ 64 hex chars $\rightarrow$ SHA-256 hash.
   - For `pending`: generates both `confirm` token (`confirm_appointment.php?token=...`) and `reschedule` token (`patient_reschedule.php?token=...`). Older unused tokens for this appointment are revoked (`revoked_at = NOW()`).
   - For `confirmed`: generates `reschedule` token only.
5. **Delivery Record & Dispatch**:
   - Records attempt in `appointment_email_deliveries` (`status = 'sent'`, `attempts_count = attempts_count + 1`).
   - Enqueues job in `email_jobs` or dispatches immediately via `clinic_notification_process_deferred($db)`.

---

## 7. Frontend Details & Micro-Interactions (`appointment-followup.js`)

### 7.1 Selection & Bulk Action Bar
- Maintains `selectedMap = new Map()` holding selected IDs and patient names.
- When `selectedMap.size > 0`:
  - Desktop: Floating `#bulkActionBar` animates from `bottom: -120px` to `bottom: 28px` (`transition: cubic-bezier(0.16, 1, 0.3, 1)`).
  - Mobile: `#pendingConfirmMobileHeader` updates the badge to e.g. `3 selected` with blue highlight `#dbeafe`.
- Contextual bulk action buttons rendered inside `#bulkActionButtons`:
  - `pending` / `all` $\rightarrow$ `<button id="bulkSendConfirmBtn"><i class="bi bi-send me-1"></i>Send</button>`
  - `confirmed` $\rightarrow$ `<button id="bulkSendReminderBtn"><i class="bi bi-send me-1"></i>Send</button>`
  - `inactive_missed` $\rightarrow$ `<button id="bulkInviteBtn"><i class="bi bi-send me-1"></i>Send</button>`
  - `with_balance` $\rightarrow$ `<button id="bulkPayRemBtn"><i class="bi bi-send me-1"></i>Send</button>`

### 7.2 Drawer Handlers & Conflict Overrides
- **Reschedule Launcher (`launchRescheduleModal`)**:
  - Fetches appointment data via `calendar.php?action=get_appointment&id=...`.
  - Sets drawer title: `<i class="bi bi-calendar-range me-2 text-warning"></i>Reschedule Appointment`.
  - Locks `#patientSearchInput` with badge `<span id="patientLockBadge">Locked during Reschedule</span>`.
  - Disables `#formDoctorId` dropdown to prevent unintentional doctor reassignment.
  - Supports schedule conflict override: if backend responds with `off_duty_schedule_conflict` and `can_override: true`, prompts `ProjectClinic.Modal.confirm(...)` and retries with `override_off_duty=1`.
- **Availability Review Drawer (`openAvailabilityReview`)**:
  - Apple/iOS styled table view with rounded cards (`.ios-grouped-box`).
  - Renders submitted choices as selectable rows (`.ios-list-row`).
  - Clicking a slot activates `.selected`, displays checkmark `.ios-check-mark`, updates `#availSelectedSlotText`, and enables `#scheduleAppointmentLink`.
  - Clicking Schedule Appointment transfers the payload into `appointment-editor-drawer.php`.

### 7.3 Real-Time SSE Synchronization
```javascript
// Listens to Server-Sent Events from queue_sse.php
window.addEventListener('clinic:sse:queue.updated', triggerFollowUpSync);
window.addEventListener('clinic:sse:calendar.updated', triggerFollowUpSync);
window.addEventListener('clinic:sse:queue.action', triggerFollowUpSync);

function triggerFollowUpSync() {
    clearTimeout(sseSyncTimer);
    sseSyncTimer = setTimeout(() => {
        fetchData(false); // Background refresh without full table skeleton flash
    }, 300);
}
```

---

## 8. Gap Analysis & DENTRA V2 Parity Recommendations

To achieve 100% legacy parity in DENTRA V2 (`/home/zendrick/projects/Clinic`), the following specifications must be preserved or enhanced:

1. **Retain All 6 Section Tabs**: Ensure the V2 navigation preserves `all`, `pending`, `confirmed`, `inactive_missed`, `with_balance`, and `ready_to_schedule` with matching pill indicators and badge counts.
2. **Contextual Action Rendering**: Row action buttons must never cross-contaminate across tabs (e.g., Do NOT show "Confirm" on Confirmed or Inactive rows; Do NOT show "Billing" on Pending rows).
3. **Availability Sheet & Editor Drawer Bridge**: When staff selects a submitted slot from the Availability Review drawer, clicking "Schedule Appointment" must open the V2 appointment modal/drawer with the patient identity locked and the start/end time pre-selected.
4. **Idempotency & Cooldown Parity**: Port the 300-second cooldown and 5/24-hour resend throttling to prevent spamming patient inboxes.
5. **Token Security Model**: Patient-facing availability submission must remain strictly token-based (SHA-256 hashed, 7-day expiration, single-use) without demanding patient login credentials.
6. **Real-Time Reactive Updates**: Wire the V2 Follow-Up Center to the WebSocket / SSE notification bus so that when a patient confirms or submits availability, the count badges update automatically without manual page refresh.
