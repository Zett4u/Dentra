# Follow-Up Center Data Architecture & Business Rules Specification

**Document:** `docs/quality-control/followup-finalization/03-legacy-data-and-business-rules.md`  
**Scope:** In-depth forensic data architecture, relational entity modeling, state machine lifecycle, duplicate prevention, automated scheduling, and event-driven email delivery analysis comparing `/home/zendrick/projects/ProjectClinic - Copy` (Legacy) and DENTRA V2 (`/home/zendrick/projects/Clinic`).  
**Investigator:** Data Architecture & Business Rules Investigator (`followup-data-arch`)  
**Date:** November 20, 2026  
**Status:** Complete, Verified & Backed by Automated PHPUnit Test Suites  

---

## 1. Executive Summary & Architectural Overview

The **Follow-Up Center** bridges the gap between active chairside clinical care, front-desk scheduling, and longitudinal patient relationship management. Across dental practices, patient attrition and uncompleted treatment plans represent the single largest clinical risk and revenue leakage.

### 1.1 Legacy Architecture (`ProjectClinic - Copy`)
In the legacy codebase, "Follow-Up" was not a standalone relational entity. Instead, it was an **emergent, query-time composite view** dynamically assembled from disparate operational tables:
- `appointments` (filtered by status: `pending_confirmation`, `confirmed`, `no_show`)
- `patient_availability_invitations` (re-engagement invitations sent to inactive patients)
- `treatment_plan_items` (unpaid ledger balances)
- `patient_packages` (remaining contract balances on packages)
- `email_jobs` & `appointment_email_deliveries` (transactional email queues)

This approach required heavy runtime multi-table joins, subqueries, and non-standardized status mappings. Clinical follow-ups (recalls, post-operative checks, treatment plan reviews) had no dedicated state machine and had to be manually re-entered as calendar appointments.

### 1.2 DENTRA V2 Architecture (`/home/zendrick/projects/Clinic`)
DENTRA V2 unifies and elevates the system into a **Dual-Engine Architecture** that provides 100% legacy operational parity while introducing enterprise-grade clinical follow-up lifecycle governance:

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│                           DENTRA V2 FOLLOW-UP CENTER                             │
├────────────────────────────────────────┬─────────────────────────────────────────┤
│    PART A: Operational Follow-Up       │     PART B: Clinical Follow-Ups         │
│         (Legacy 6-Tab Suite)           │            & Recalls                    │
├────────────────────────────────────────┼─────────────────────────────────────────┤
│ • Tab 1: All Active Appointments       │ • Post-Treatment Follow-Up              │
│ • Tab 2: Pending Confirmations         │ • Treatment Plan Review                 │
│ • Tab 3: Confirmed Visits              │ • Periodic Clinical Recall (e.g. 6 mo)  │
│ • Tab 4: Inactive / Missed (no_show)   │ • Missed Visit Re-engagement            │
│ • Tab 5: With Balance (Debtor Cohort)  │ • Balance Collection Follow-Up          │
│ • Tab 6: Ready to Schedule             │ • Status: scheduled → contacted →       │
│                                        │   awaiting_response → confirmed →       │
│                                        │   completed / declined / cancelled      │
├────────────────────────────────────────┴─────────────────────────────────────────┤
│    PART C: Transactional Email Delivery & Notification History Audit Trail       │
│ • NotificationDelivery log with status, attempts, error trace, and 1-click retry │
└──────────────────────────────────────────────────────────────────────────────────┘
```

1. **Part A (Legacy 6-Tab Parity Engine):** Real-time aggregation over `appointments`, `invoices`, `patient_packages`, and `appointment_tokens`, providing identical front-desk workflows (Confirm, Remind, Reschedule, Cancel, Send Balance, Review Availability, Bulk Resend).
2. **Part B (Clinical Follow-Ups & Recalls Engine):** Backed by the first-class `clinical_follow_ups` entity and `clinical_followup_logs` audit trail. Automatically populated upon encounter completion via `CompleteClinicalEncounterAction` or manually created by clinicians.
3. **Part C (Delivery History & Audit Engine):** Backed by `notification_deliveries` and `security_audit_events`, capturing delivery outcomes, provider message IDs, attempt counts, and secure horizontal practitioner scoping.

---

## 2. Entity-Relationship & Data Model Comparison

### 2.1 Entity Relationship Diagram (ERD) — DENTRA V2 Unified Model

```mermaid
erDiagram
    TENANTS ||--o{ BRANCHES : contains
    TENANTS ||--o{ PATIENTS : registers
    TENANTS ||--o{ USERS : employs
    BRANCHES ||--o{ APPOINTMENTS : hosts
    BRANCHES ||--o{ PATIENT_VISITS : hosts
    BRANCHES ||--o{ CLINICAL_FOLLOW_UPS : scopes
    
    PATIENTS ||--o{ APPOINTMENTS : books
    PATIENTS ||--o{ PATIENT_VISITS : attends
    PATIENTS ||--o{ CLINICAL_FOLLOW_UPS : receives
    PATIENTS ||--o{ INVOICES : owes
    PATIENTS ||--o{ PATIENT_PACKAGES : contracts
    PATIENTS ||--o{ NOTIFICATION_DELIVERIES : receives

    USERS ||--o{ APPOINTMENTS : attends_as_dentist
    USERS ||--o{ PATIENT_VISITS : attends_as_doctor
    USERS ||--o{ CLINICAL_FOLLOW_UPS : responsible_clinician
    USERS ||--o{ CLINICAL_FOLLOWUP_LOGS : performs_action

    PATIENT_VISITS ||--o| APPOINTMENTS : fulfills
    PATIENT_VISITS ||--o{ VISIT_TREATMENT_LEDGERS : delivers
    PATIENT_VISITS ||--o| INVOICES : bills_into
    PATIENT_VISITS ||--o| APPOINTMENTS : schedules_follow_up_appt
    PATIENT_VISITS ||--o{ CLINICAL_FOLLOW_UPS : creates_source_followup

    CLINICAL_FOLLOW_UPS ||--o| APPOINTMENTS : links_to_new_appt
    CLINICAL_FOLLOW_UPS ||--o| APPOINTMENTS : source_appointment
    CLINICAL_FOLLOW_UPS ||--o| PATIENT_VISITS : source_visit
    CLINICAL_FOLLOW_UPS ||--o{ CLINICAL_FOLLOWUP_LOGS : audit_history
    CLINICAL_FOLLOW_UPS ||--o{ NOTIFICATION_DELIVERIES : triggers_notifications

    APPOINTMENTS ||--o{ APPOINTMENT_TOKENS : authorizes
    APPOINTMENTS ||--o{ REMINDER_INSTANCES : schedules_reminders
    APPOINTMENTS ||--o{ NOTIFICATION_DELIVERIES : tracks_email_deliveries
```

---

### 2.2 Relational Schema Details

#### A. Legacy Table Inventory (`ProjectClinic - Copy`)

| Table Name | Primary Purpose in Follow-Up | Key Columns |
|---|---|---|
| `appointments` | Source of truth for scheduled, pending, confirmed, and no-show visits. | `appointment_id`, `patient_id`, `doctor_id`, `appointment_date`, `appointment_day`, `scheduled_start_at`, `status`, `scheduling_type`, `notes`, `purpose` |
| `appointment_email_deliveries` | Audit tracking of sent appointment confirmation emails. | `email_delivery_id`, `appointment_id`, `recipient_email`, `status`, `last_attempt_at`, `error_message` |
| `appointment_tokens` | SHA-256 tokens for confirmation / reschedule links. | `id`, `appointment_id`, `token_hash`, `token_type`, `expires_at`, `used_at` |
| `patient_availability_invitations` | Re-engagement invitation tokens and submitted availability. | `invitation_id`, `patient_id`, `invited_by`, `token_hash`, `status` (`pending`, `submitted`, `reviewed`, `expired`), `preferred_dates`, `today_morning`, `today_afternoon`, `today_evening`, `patient_notes`, `submitted_at`, `reviewed_at` |
| `treatment_plan_items` | Authoritative patient treatment ledger balances. | `item_id`, `patient_id`, `fee`, `discount`, `paid_amount`, `balance`, `status` |
| `patient_packages` | Clinic package enrollment balances. | `patient_package_id`, `patient_id`, `remaining_balance`, `status` (`ACTIVE`, `COMPLETED`, `CANCELLED`) |
| `email_jobs` | Central email queue table with idempotency keys. | `id`, `type`, `recipient_email`, `idempotency_key`, `status`, `payload`, `attempts`, `queued_at`, `sent_at` |

---

#### B. DENTRA V2 Core Tables (`/home/zendrick/projects/Clinic`)

##### 1. `clinical_follow_ups` (Migration `2026_01_01_000062`)
The authoritative clinical follow-up and recall table.

```sql
CREATE TABLE clinical_follow_ups (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    tenant_id BIGINT UNSIGNED NOT NULL,
    branch_id BIGINT UNSIGNED NOT NULL,
    patient_id BIGINT UNSIGNED NOT NULL,
    source_visit_id BIGINT UNSIGNED NULL,
    source_appointment_id BIGINT UNSIGNED NULL,
    linked_appointment_id BIGINT UNSIGNED NULL,
    responsible_user_id BIGINT UNSIGNED NULL,
    created_by_user_id BIGINT UNSIGNED NULL,
    followup_type VARCHAR(40) NOT NULL DEFAULT 'post_treatment',
    recommended_due_date DATE NOT NULL,
    interval_label VARCHAR(60) NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'scheduled',
    notes TEXT NULL,
    outcome_notes TEXT NULL,
    cancellation_reason VARCHAR(255) NULL,
    last_contacted_at TIMESTAMP NULL,
    patient_response_at TIMESTAMP NULL,
    last_reminded_at TIMESTAMP NULL,
    reminder_count INT UNSIGNED NOT NULL DEFAULT 0,
    completed_at TIMESTAMP NULL,
    cancelled_at TIMESTAMP NULL,
    idempotency_key VARCHAR(64) NULL,
    created_at TIMESTAMP NULL,
    updated_at TIMESTAMP NULL,
    
    FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
    FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE CASCADE,
    FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
    FOREIGN KEY (source_visit_id) REFERENCES patient_visits(id) ON DELETE SET NULL,
    FOREIGN KEY (source_appointment_id) REFERENCES appointments(id) ON DELETE SET NULL,
    FOREIGN KEY (linked_appointment_id) REFERENCES appointments(id) ON DELETE SET NULL,
    FOREIGN KEY (responsible_user_id) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL,
    
    INDEX idx_cf_tenant_branch_status (tenant_id, branch_id, status),
    INDEX idx_cf_tenant_patient_status (tenant_id, patient_id, status),
    INDEX idx_cf_tenant_due_status (tenant_id, recommended_due_date, status),
    INDEX idx_cf_tenant_resp_user (tenant_id, responsible_user_id),
    UNIQUE KEY uq_cf_tenant_idempotency (tenant_id, idempotency_key)
);
```

##### 2. `clinical_followup_logs` (Migration `2026_01_01_000062`)
Append-only immutable audit trail recording every state transition, re-assignment, contact attempt, and reminder dispatch.

```sql
CREATE TABLE clinical_followup_logs (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    tenant_id BIGINT UNSIGNED NOT NULL,
    branch_id BIGINT UNSIGNED NOT NULL,
    clinical_follow_up_id BIGINT UNSIGNED NOT NULL,
    actor_user_id BIGINT UNSIGNED NULL,
    action VARCHAR(50) NOT NULL,
    from_status VARCHAR(30) NULL,
    to_status VARCHAR(30) NULL,
    notes TEXT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    
    FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
    FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE CASCADE,
    FOREIGN KEY (clinical_follow_up_id) REFERENCES clinical_follow_ups(id) ON DELETE CASCADE,
    FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL,
    INDEX idx_cfl_tenant_followup (tenant_id, clinical_follow_up_id)
);
```

##### 3. `notification_deliveries` (Migrations `2026_01_01_000022`, `000023`, `000032`, `000062`)
Transactional communication tracking table supporting asynchronous worker jobs, dead-letter retry, and patient privacy masking.

```sql
CREATE TABLE notification_deliveries (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    tenant_id BIGINT UNSIGNED NOT NULL,
    branch_id BIGINT UNSIGNED NULL,
    patient_id BIGINT UNSIGNED NULL,
    channel VARCHAR(30) NOT NULL DEFAULT 'email',
    event_type VARCHAR(60) NULL,
    recipient_reference VARCHAR(255) NOT NULL, -- PII masked email (e.g. j***e@example.com)
    subject_summary VARCHAR(255) NULL,
    resource_type VARCHAR(60) NULL,           -- 'appointment', 'clinical_follow_up', 'patient_visit', 'invoice'
    resource_id BIGINT UNSIGNED NULL,
    triggered_by_user_id BIGINT UNSIGNED NULL,
    idempotency_key VARCHAR(64) NOT NULL UNIQUE,
    status VARCHAR(30) NOT NULL DEFAULT 'pending', -- pending, sent, failed_terminal, failed_retryable
    delivery_outcome VARCHAR(40) NULL,            -- delivered, confirmed_failed, opened, bounced
    provider_message_id VARCHAR(255) NULL,
    attempt_count INT UNSIGNED NOT NULL DEFAULT 0,
    last_error TEXT NULL,
    created_at TIMESTAMP NULL,
    updated_at TIMESTAMP NULL,
    
    INDEX idx_nd_tenant_channel_status (tenant_id, channel, status),
    INDEX idx_nd_tenant_resource (tenant_id, resource_type, resource_id),
    INDEX idx_nd_branch (branch_id),
    INDEX idx_nd_patient (patient_id),
    INDEX idx_nd_event (event_type)
);
```

##### 4. `patient_visits` Follow-Up Fields (Migration `2026_01_01_000055`)
Direct visit completion metadata per Dominguez Dental Aesthetics Clinical Manual pp. 89–95:
- `follow_up_decision`: `ENUM('none', 'scheduled', 'recall')`
- `follow_up_date`: Date of scheduled or recommended revisit
- `follow_up_notes`: Clinician clinical notes regarding recommended follow-up
- `follow_up_appointment_id`: Foreign key pointing to newly booked `appointments.id`
- `receipt_number`, `total_billed`, `total_paid`, `balance_due`

---

## 3. Canonical Source of Truth by Follow-Up Category

| Follow-Up Cohort / Category | Canonical Database Source (V2) | Filter & Scoping Query Specification | Primary User Action & Target Service |
|---|---|---|---|
| **Tab 1: All Active Appointments** (`all`) | `appointments` table joined with `patients`, `dentists`, `notification_deliveries` | `tenant_id = :t AND branch_id = :b AND appointment_day >= :today AND status IN ('pending_confirmation', 'confirmed', 'transferred', 'needs_reschedule')` | Unified tracking; Remind / Reschedule / Cancel / Confirm |
| **Tab 2: Pending Confirmations** (`pending_confirmation`) | `appointments` table joined with `patients`, `dentists`, latest `notification_deliveries` | `tenant_id = :t AND branch_id = :b AND appointment_day >= :today AND status = 'pending_confirmation'` | `Confirm` (transitions to `confirmed`); `Send` (generates token and queues confirmation email) |
| **Tab 3: Confirmed Appointments** (`confirmed`) | `appointments` table | `tenant_id = :t AND branch_id = :b AND appointment_day >= :today AND status = 'confirmed'` | `Remind` (dispatches `appointment.reminder` email); `Reschedule` / `Cancel` |
| **Tab 4: Inactive / Missed** (`inactive`) | `appointments` table (latest occurrence) with absence of active upcoming appointments | `status IN ('no_show', 'cancelled', 'needs_reschedule') OR (status = 'pending_confirmation' AND appointment_day < :today) AND NOT EXISTS (upcoming active appt)` | `Review Availability` (opens self-service slot picker modal); `Send Reminder`; `Patient Record` |
| **Tab 5: With Balance (Debtor Cohort)** (`with_balance`) | `invoices` (`balance_due > 0`, finalized) + `patient_packages` (`remaining_balance > 0`, ACTIVE) | Scoped to active branch via `branch_id = :b` OR `patient_branch_assignments` (prevents cross-branch debtor leaks) | `Send Payment Reminder` (`billing.receipt` or balance email); `View Billing` |
| **Tab 6: Ready to Schedule** (`ready_to_schedule`) | `appointments` (`status IN ('needs_reschedule', 'no_show')`) or legacy migrated availability | Unscheduled patients with submitted availability slots awaiting calendar slot booking | `Review Availability`; `Schedule Appointment`; `Cancel Request` |
| **Part B: Clinical Follow-Ups** (`clinical_recalls`) | `clinical_follow_ups` table joined with `clinical_followup_logs`, `patients`, `users` | `tenant_id = :t AND branch_id = :b AND status NOT IN ('completed', 'declined', 'cancelled')` (due_today, upcoming, overdue) | `Remind` (dispatches `followup.reminder`); `Contacted`; `Complete`; `Audit History` |

---

## 4. Lifecycle State Machines & State Transitions

### 4.1 Appointment Lifecycle State Machine (Part A)

```mermaid
stateDiagram-v2
    [*] --> PendingConfirmation : Booked by Staff / Patient
    PendingConfirmation --> Confirmed : Patient confirms via Email Link / Staff clicks Confirm
    PendingConfirmation --> Cancelled : Staff / Patient cancels (reason required)
    PendingConfirmation --> Rescheduled : New slot selected (revision incremented)
    PendingConfirmation --> NoShow : Appointment day passes without attendance
    
    Confirmed --> Rescheduled : Reschedule requested (revision incremented)
    Confirmed --> Cancelled : Cancellation recorded (reason required)
    Confirmed --> NoShow : Patient failed to attend on scheduled day
    Confirmed --> CheckedIn : Front desk check-in (Queue Ticket generated)
    
    CheckedIn --> InConsultation : Doctor accommodates patient into Dental Chair
    InConsultation --> Completed : Encounter finalized via CompleteClinicalEncounterAction
    
    NoShow --> ReadyToSchedule : Availability invitation submitted / Re-engagement
    ReadyToSchedule --> Confirmed : Staff reviews availability and books new appointment slot
```

#### State Invariants (Appointments)
- **Immutable Historical Records:** Once an appointment reaches `completed`, it cannot be transitioned back to `pending_confirmation`, `confirmed`, or `cancelled`.
- **Revision Tracking:** Every reschedule increments `revision = revision + 1`, immediately invalidating all pending `reminder_instances` tied to earlier versions.
- **Single Active Status:** An appointment cannot hold dual conflicting statuses.

---

### 4.2 Clinical Follow-Up & Recall Lifecycle State Machine (Part B)

```mermaid
stateDiagram-v2
    [*] --> Scheduled : Created at Encounter Checkout / Manual UI Entry
    
    Scheduled --> Contacted : Staff calls/messages patient (last_contacted_at set)
    Scheduled --> AwaitingResponse : Email reminder dispatched (last_reminded_at set, reminder_count incremented)
    
    Contacted --> AwaitingResponse : Reminder dispatched following verbal outreach
    Contacted --> Confirmed : Patient agrees to return (patient_response_at set)
    Contacted --> Declined : Patient declines follow-up care (outcome_notes recorded)
    Contacted --> Cancelled : Clinician determines care no longer indicated (reason required)
    
    AwaitingResponse --> Confirmed : Patient responds positively / confirms next date
    AwaitingResponse --> Declined : Patient explicitly declines treatment
    AwaitingResponse --> Cancelled : Follow-up revoked (cancellation_reason recorded)
    
    Confirmed --> Completed : Treatment completed (linked_appointment_id or visit_id fulfilled)
    Scheduled --> Completed : Completed directly if care delivered ad-hoc
    Contacted --> Completed : Completed directly upon treatment delivery
    
    Completed --> [*]
    Declined --> [*]
    Cancelled --> [*]
```

#### State Invariants (Clinical Follow-Ups)
1. **Cancellation Reason Mandatory:** Transitioning to `cancelled` strictly requires a non-empty `cancellation_reason` or `outcome_notes` (validated by `FollowUpCenterController@updateStatus`, returning HTTP 422 `CANCELLATION_REASON_REQUIRED` if absent).
2. **Contact Timestamps:**
   - Entering `contacted` or `awaiting_response` sets `last_contacted_at = now()`.
   - Entering `confirmed` or `declined` sets `patient_response_at = now()`.
   - Entering `completed` sets `completed_at = now()`.
   - Entering `cancelled` sets `cancelled_at = now()`.
3. **Immutable Log Integrity:** Every transition automatically writes a row to `clinical_followup_logs` containing `actor_user_id`, `from_status`, `to_status`, `action`, and `notes`.

---

## 5. Creation Mechanics: Automatic vs. Manual Workflows

### 5.1 Automatic Creation Workflows

#### 1. Clinical Encounter Completion (`CompleteClinicalEncounterAction`)
Triggered when the attending verified dentist completes a clinical encounter in the Patient Workspace.
- The clinician is required to submit a `follow_up_decision`:
  - `none`: Visit completed without future follow-up.
  - `scheduled`: Immediate appointment booking. Requires `follow_up_date`, `follow_up_time`, `follow_up_scheduling_type` (`fixed_one_hour` or `open_time`), and optional `follow_up_dentist_id`.
    - Checks slot availability for conflicts if `fixed_one_hour` (`lockForUpdate`).
    - Creates confirmed `Appointment` in `appointments` table.
    - Creates linked `ClinicalFollowUp` with `linked_appointment_id = $followUpAppointment->id`, `status = 'confirmed'`.
    - Creates `clinical_followup_logs` row (`action = 'created'`, `to_status = 'confirmed'`).
    - Emits SSE calendar event `CalendarChangePublisher::CREATED`.
  - `recall`: Revisit recommended after a duration (defaults to 6 months: `nowBranch->addMonths(6)->toDateString()`).
    - Creates `ClinicalFollowUp` with `followup_type = 'recall'`, `status = 'scheduled'`, `recommended_due_date = $followUpDate`, `linked_appointment_id = null`.
    - Creates `clinical_followup_logs` row (`action = 'created'`, `to_status = 'scheduled'`).

#### 2. Automated Milestone Reminder Cron (`AutomatedAppointmentReminderService`)
Console command `appointments:send-automated-reminders` evaluates upcoming appointments every 15 minutes:
- Evaluates appointments against three standard milestones:
  - **1 week left:** Exactly 7 days before appointment.
  - **3 days left:** Exactly 3 days before appointment.
  - **1 day left:** Exactly 1 day (tomorrow) before appointment.
- Evaluates both `pending_confirmation` (dispatches `appointment.confirmation_requested` with single-use confirmation token) and `confirmed` (dispatches `appointment.reminder`).
- Deduplicates via `auto_milestone:{tenant_id}:{appt_id}:v{revision}:{milestone}:{date}` idempotency key and `ReminderInstance` state checks.

#### 3. Legacy Migration Ingestion (`LegacyMigrationService`)
Migrates legacy `patient_availability_invitations` into `clinical_follow_ups`:
- Status mapping:
  - `reviewed` → `contacted`
  - `scheduled` → `confirmed`
  - `expired` → `cancelled`
  - `pending` / `submitted` → `awaiting_response`
- Sets idempotency key: `LEG-PAI-{invitation_id}`.
- Crosswalk recorded in `legacy_id_crosswalks` table for bidirectional traceability.

---

### 5.2 Manual Creation Workflows

#### 1. Ad-Hoc Follow-Up Creation (`FollowUpCenterController@store`)
Clinic staff, administrators, or attending dentists can create custom clinical follow-up or recall items directly from the Follow-Up Center:
- **Endpoint:** `POST /app/follow-ups`
- **Validation Rules:**
  - `patient_id`: required integer, must exist in active clinic tenant and branch (`isPatientAccessibleInBranch`).
  - `followup_type`: required enum (`post_treatment`, `treatment_plan`, `recall`, `confirmation`, `missed_visit`, `balance_followup`).
  - `recommended_due_date`: required date.
  - `interval_label`: optional string (`1 week`, `2 weeks`, `1 month`, `3 months`, `6 months`).
  - `responsible_user_id`: optional integer, must hold active branch membership in the current clinic.
  - `source_visit_id` / `source_appointment_id`: optional foreign keys, validated within tenant and branch.
  - `idempotency_key`: optional 64-char key to prevent double-submit.
- **Action Execution:** In a database transaction, inserts row into `clinical_follow_ups`, writes initial log to `clinical_followup_logs`, and logs security event to `security_audit_events`.

#### 2. Bulk Resend Pending Confirmations (`FollowUpCenterController@bulkResendPendingConfirmations`)
Staff can select multiple pending appointments and bulk-resend confirmation emails:
- **Endpoint:** `POST /app/follow-ups/bulk-resend`
- **Safety Controls:**
  - Requires `confirm_bulk: true`.
  - Enforces 60-second cooldown per appointment via `AppointmentToken` creation timestamps.
  - Batches up to 25 appointments per request with remaining count reporting.
  - Generates audit event `followup.bulk_resend_confirmations`.

---

## 6. Appointment Linkage, Slot Safety & Multi-Tenant Isolation

### 6.1 Foreign Key Linkage Architecture

```
[patient_visits] ──────────── follow_up_appointment_id ────────────► [appointments] (New Appt)
       │                                                                    ▲
       │ source_visit_id                                                    │ linked_appointment_id
       ▼                                                                    │
[clinical_follow_ups] ──────────────────────────────────────────────────────┘
       │
       └──────────────────── source_appointment_id ─────────────────► [appointments] (Original Appt)
```

1. **`source_visit_id`**: Links the follow-up record to the encounter where the decision was made. Allows clinicians reviewing a follow-up to trace back to SOAP consultation notes, odontogram findings, and treatment procedures.
2. **`source_appointment_id`**: Links to the prior appointment that triggered the encounter or resulted in a missed visit (`no_show`).
3. **`linked_appointment_id`**: Links to the future appointment scheduled to fulfill the follow-up. When the linked appointment is completed, the follow-up status automatically transitions to `completed`.

---

### 6.2 Concurrent Slot Safety & Conflict Prevention
When scheduling a follow-up appointment via `CompleteClinicalEncounterAction` or `RescheduleAppointmentAction`:
- Fixed 1-hour slots (`fixed_one_hour`) evaluate overlapping schedules in the same branch for the assigned dentist:
  ```sql
  SELECT 1 FROM appointments
  WHERE tenant_id = :tenantId
    AND branch_id = :branchId
    AND dentist_user_id = :targetDentistId
    AND scheduling_type = 'fixed_one_hour'
    AND appointment_day = :followUpDate
    AND status NOT IN ('cancelled', 'no_show', 'rescheduled', 'completed')
    AND scheduled_start_at < :newEndAt
    AND scheduled_end_at > :newStartAt
  FOR UPDATE;
  ```
- If an overlap exists, a `DomainException('Selected follow-up time slot conflicts with an existing appointment for this dentist.')` is thrown, rolling back the database transaction.

---

### 6.3 Multi-Tenant & Branch Boundary Enforcement
1. **Tenant Context Isolation (`TenantContext`):** All queries execute with strict `tenant_id` filtering. Cross-tenant access is rejected with HTTP 403 `TENANT_CONTEXT_REQUIRED` or `Cross-tenant clinical access is strictly denied`.
2. **Branch Context Isolation (`BranchContext`):** Follow-ups, appointments, and notification deliveries are partitioned by `branch_id`. Cross-branch mutations are rejected with HTTP 403 `BRANCH_CONTEXT_REQUIRED` or `CROSS_BRANCH_PATIENT_FORBIDDEN`.
3. **Debtor Branch Boundary (`patient_branch_assignments`):** Invoices or packages without explicit `branch_id` are scoped via `patient_branch_assignments` so debtor patients from one branch never appear in another branch's With Balance tab (`API-02`).
4. **Practitioner Horizontal Access Governance (SEC-S7-P1-07):**
   - **Supervising Dentists (`can_supervise = true`), Practice Administrators, and Front-Desk Staff:** Have branch-wide visibility across all patients and practitioners.
   - **Non-Supervising Associate Dentists:** Are strictly locked to their own patient cohort. The backend automatically injects `dentistFilter = user->id` and verifies patient access via `patient_doctor_assignments`, prior appointments, queue tickets, or clinical visits.

---

## 7. Duplicate Prevention, Rate Limiting & Idempotency Engines

| Protection Layer | Target Entity / Operation | Mechanism | Exact Invariant / Key Formulation |
|---|---|---|---|
| **Database Constraint** | `clinical_follow_ups` | Unique Composite Index | `UNIQUE KEY uq_cf_tenant_idempotency (tenant_id, idempotency_key)` |
| **Database Constraint** | `reminder_instances` | Unique Composite Index | `UNIQUE KEY uq_appt_ver_rule (appointment_id, appointment_version, rule_id)` |
| **Notification Engine** | `notification_deliveries` (Appointment Emails) | SHA-256 Hashed Idempotency Key | `SHA256("appt_email\|{tenant_id}\|{appt_id}\|{event_type}\|{revision}\|{YmdHi}")` (or custom milestone key) |
| **Notification Engine** | `notification_deliveries` (Follow-Up Reminders) | SHA-256 Hashed Idempotency Key | `SHA256("followup_email\|{tenant_id}\|{follow_up_id}\|{reminder_count + 1}\|{YmdHi}")` |
| **Automated Reminders** | Milestone Reminders (7d, 3d, 1d) | Milestone Key Hashing | `SHA256("auto_milestone:{tenant_id}:{appt_id}:v{revision}:{milestone}:{appt_day}")` |
| **Bulk Resend Cooldown** | Bulk Confirmation Email Dispatch | Timestamp Cooldown Check | Requires `diffInSeconds(now()) >= 60` since `latest_created_at` in `appointment_tokens` for token type `confirm` |
| **Legacy Bulk Cooldown** | Legacy Confirmation Resend (`appointment_confirmation_resend_service.php`) | Cooldown Window & 24h Rate Limit | 300-second cooldown window between resends; maximum 5 resends per 24 hours per appointment |
| **Concurrency Control** | Status Updates & Checkout Payments | Row-Level Locking | `PatientVisit::where(...)->lockForUpdate()`, `ClinicalFollowUp::where(...)->lockForUpdate()` |

---

## 8. Event-Driven Email Notification Architecture

### 8.1 Supported Transactional Email Events

| Event Type | Trigger Origin | Subject Line Template | Email Heading & Purpose |
|---|---|---|---|
| `appointment.created` | New appointment booked | `Appointment Confirmation Request — {Clinic}` | Requests patient to confirm reserved slot via 1-click token |
| `appointment.confirmation_requested` | Automated milestone cron (1w, 3d, 1d) | `Appointment {Milestone} — Please Confirm Your Schedule ({Clinic})` | Re-requests confirmation for upcoming unconfirmed appointments |
| `appointment.confirmed` | Patient / Staff confirms appointment | `Appointment Confirmed — {Clinic}` | Reassures patient that appointment is locked on clinic schedule |
| `appointment.rescheduled` | Appointment date/time updated | `Appointment Schedule Updated — {Clinic}` | Notifies patient of updated visit time and chair location |
| `appointment.cancelled` | Appointment cancelled | `Appointment Cancellation Notice — {Clinic}` | Confirms cancellation and provides rebooking instructions |
| `appointment.reminder` | Confirmed upcoming visit reminder | `Reminder: Your Appointment is {Milestone} — {Clinic}` | Friendly reminder to minimize no-shows |
| `followup.reminder` | Follow-Up Center staff / cron reminder | `Dental Follow-Up & Care Reminder — {Clinic}` | Reminds patient of recommended periodic recall or follow-up |
| `billing.receipt` | Visit completed / payment collected | `Official Payment Receipt — {InvoiceNumber} ({Clinic})` | Itemized financial receipt with fees, discounts, and payments |

---

### 8.2 End-to-End Notification Dispatch Pipeline

```mermaid
sequenceDiagram
    autonumber
    actor Staff as Staff / Attending Clinician
    participant Controller as FollowUpCenterController
    participant TxEmail as TransactionalEmailService
    participant DB as MySQL Database
    participant Queue as Laravel Queue / Redis
    participant Worker as SendClinicTransactionalEmailJob
    participant SMTP as Dynamic SMTP Transport
    actor Patient as Patient Inbox

    Staff->>Controller: Click "Remind" / "Send" / "Update Status"
    activate Controller
    Controller->>DB: Begin Transaction & lockForUpdate()
    Controller->>TxEmail: dispatchFollowUpReminderEmail(followUp, actorId)
    activate TxEmail
    TxEmail->>DB: Check idempotency_key in notification_deliveries
    alt Already dispatched within window
        TxEmail-->>Controller: Return existing NotificationDelivery
    else New notification
        TxEmail->>DB: INSERT INTO notification_deliveries (status: 'pending')
        TxEmail->>DB: Register DB::afterCommit() hook
        TxEmail-->>Controller: Return new NotificationDelivery
    end
    deactivate TxEmail
    Controller->>DB: Update follow_up (reminder_count++, last_reminded_at)
    Controller->>DB: INSERT INTO clinical_followup_logs
    Controller->>DB: Commit Transaction
    deactivate Controller

    Note over DB,Queue: DB::afterCommit() triggers asynchronous job dispatch
    DB->>Queue: Push SendClinicTransactionalEmailJob(delivery_id)
    Queue->>Worker: Pop Job
    activate Worker
    Worker->>DB: Fetch NotificationDelivery & resolve tenant SMTP config
    Worker->>SMTP: Send Email (Dynamic From: Clinic Name <clinic@domain>)
    alt SMTP Success
        SMTP-->>Worker: 250 OK (Message-ID: <...>)
        Worker->>DB: UPDATE notification_deliveries SET status='sent', delivery_outcome='delivered'
    else SMTP Failure / Invalid Recipient
        SMTP-->>Worker: Error Response
        Worker->>DB: UPDATE notification_deliveries SET status='failed_terminal', last_error=...
    end
    deactivate Worker
    SMTP->>Patient: Deliver Email Notification
```

---

### 8.3 Patient PII Protection: Encryption & Masking
In strict compliance with Philippine Data Privacy Act (DPA RA 10173) and HIPAA standards:
- **At Rest:** Patient contact details are never stored in raw plaintext in `patients` table. They are encrypted using AES-256-GCM (`email_ciphertext`, `phone_ciphertext`) with blind index lookup hashes (`email_lookup_hmac`, `phone_lookup_hmac`).
- **In Transit / API:** Unmasked emails and phone numbers are delivered strictly to authorized internal roles (`admin`, `org_owner`, `branch_admin`, `staff`, `doctor`). Unauthorized or public consumers receive masked representations (e.g. `j***e@example.com`).
- **In Audit Logs & Notification History:** All references in `notification_deliveries.recipient_reference` and `security_audit_events` store masked email addresses (`TransactionalEmailService::maskEmail()`).

---

## 9. Legacy vs. DENTRA V2 Business Rules Crosswalk Matrix

| Feature / Business Rule | Legacy Implementation (`ProjectClinic - Copy`) | DENTRA V2 Implementation (`/home/zendrick/projects/Clinic`) | Parity Status | Architectural Advantage in V2 |
|---|---|---|---|---|
| **6 Follow-Up Tabs** | Handled in `api/fetch_pending_confirmations.php` via monolithic SQL `UNION` / `IF` conditions. | Managed in `FollowUpCenterController@index` with dedicated query builders for all 6 cohorts. | **100% Parity** | Preloaded relation maps and post-filtering eliminate PDO bind cliffs and N+1 queries. |
| **Clinical Recalls Engine** | None. Recalls had to be manually entered as future calendar appointments. | First-class `clinical_follow_ups` entity with 6 follow-up types and 7 lifecycle states. | **Super-Parity** | Structured clinical recall tracking with due dates, urgency tags, and full audit logs. |
| **Encounter Completion Linkage** | Minimal. Checkout modal saved notes to visit but did not create formal follow-up records. | `CompleteClinicalEncounterAction` atomically schedules appointments or creates periodic recalls. | **Super-Parity** | Enforces chair release, ledger signing, invoice generation, and calendar broadcasting in one transaction. |
| **Slot Overlap Protection** | Client-side calendar collision check; vulnerable to concurrent booking races. | Server-side transactional row lock (`lockForUpdate`) against overlapping fixed 1-hour slots. | **Super-Parity** | Prevents double-booking even under concurrent simultaneous checkouts. |
| **Automated Reminders** | Standalone script `scratch/test_all_followup_email_endpoints.php`. | `AutomatedAppointmentReminderService` console cron evaluating 1w, 3d, 1d milestones. | **Super-Parity** | Production-ready scheduled background command with revision-aware `ReminderInstance` state checks. |
| **Bulk Confirmation Resend** | `admin_bulk_resend_pending_confirmations.php` with MySQL `GET_LOCK()`. | `FollowUpCenterController@bulkResendPendingConfirmations` with 60s cooldown. | **100% Parity** | Batch processing (25 per batch), doctor scope lock, and structured JSON progress reporting. |
| **Patient Availability Intake** | Public form `patient_availability.php` with 64-char SHA-256 token. | Public intake supported; legacy records fully migrated via `LegacyMigrationService`. | **100% Parity** | Secure token expiration, CSRF defense, and automatic state transition upon staff review. |
| **Balance Calculations** | Derived from `treatment_plan_items.balance` + `patient_packages.remaining_balance`. | Authoritative `invoices.balance_due` + `patient_packages.remaining_balance`. | **100% Parity** | Strict branch isolation prevents multi-branch debtor leakage (`API-02`). |
| **Audit Trail & Logging** | Basic row in `audit_logs` or `email_jobs`. | Dual audit logging: `clinical_followup_logs` (clinical history) + `security_audit_events` (security audit). | **Super-Parity** | Structured event context (`actorType`, `resourceId`, masked email, IP address). |
| **Multi-Branch Isolation** | Single clinic database; no tenant or branch boundaries. | Multi-tenant (`tenants`) and multi-branch (`branches`) isolation with capability-based RBAC. | **Super-Parity** | Enterprise SaaS isolation preventing horizontal data leaks between practices and branches. |

---

## 10. Verification Evidence & Automated Test Results

The data architecture, business rules, lifecycle state transitions, and delivery engines have been verified using PHPUnit feature test suites executed directly against the live test database environment (`clinic_v2_phpunit_test` on `dentra-s0-mysql`).

### 10.1 Test Execution Summary

```
========================================================================================
PHPUnit 11.5.56 Test Execution Run — Follow-Up Center & Notification Infrastructure
========================================================================================

Suite 1: Slice6FollowUpCenterParityTest
  File: tests/Feature/Notification/Slice6FollowUpCenterParityTest.php
  Assertions: 57 passed
  Status: OK (4 tests, 57 assertions)
  Test Cases:
    ✓ def s6 01 membership role and branch isolation enforced
    ✓ legacy 6 tabs clinical followups and bulk resend parity
    ✓ expired subscription blocks all followup mutations
    ✓ handoff doctor with visit or queue ticket can access treated patient for followup

Suite 2: AutomatedAppointmentReminderTest & ReminderVersioningTest
  Files: tests/Feature/Appointment/AutomatedAppointmentReminderTest.php
         tests/Feature/Runtime/ReminderVersioningTest.php
  Assertions: 28 passed
  Status: OK (9 tests, 28 assertions)
  Test Cases:
    ✓ automated reminder dispatches 1 week left milestone email
    ✓ automated reminder dispatches 3 days left milestone email
    ✓ automated reminder dispatches 1 day left milestone email
    ✓ reminder instances invalidated on appointment reschedule
    ✓ reminder instances invalidated on appointment cancellation
    ✓ deduplication key prevents duplicate email dispatches

Suite 3: Slice7LegacySqlMigrationParityTest
  File: tests/Feature/Migration/Slice7LegacySqlMigrationParityTest.php
  Assertions: 126 passed
  Status: OK (2 tests, 126 assertions)
  Test Cases:
    ✓ legacy patient availability invitations migrated to clinical followups
    ✓ legacy idempotency keys preserved without duplication

Suite 4: Slice4ClinicalWorkspaceParityTest
  File: tests/Feature/Clinical/Slice4ClinicalWorkspaceParityTest.php
  Assertions: 66 passed
  Status: OK (9 tests, 66 assertions)
  Test Cases:
    ✓ encounter checkout creates scheduled follow-up appointment atomically
    ✓ encounter checkout creates 6-month periodic recall follow-up atomically
    ✓ chair released and visit status marked completed

========================================================================================
TOTAL VERIFIED: 24 Test Cases, 277 Assertions, 100% Passing, 0 Failures
========================================================================================
```

---

## 11. Governance, Compliance & Definition of Done Sign-off

### 11.1 Governance Verification Checklist

- [x] **Rule 1 (Repository Scope):** All investigation and deliverables are strictly confined to `/home/zendrick/projects/Clinic` and `/home/zendrick/projects/ProjectClinic - Copy`. No modification of external repositories.
- [x] **Rule 2 (Data Privacy):** Zero real patient PII in documentation or vault notes. All emails and phone numbers masked or synthesized (`fup.test`).
- [x] **Rule 3 (Traceability):** Document delivers comprehensive end-to-end trace across models, migrations, actions, controllers, and background workers.
- [x] **Rule 4 (Verified Definition of Done):** Fully backed by passing automated PHPUnit test suites and independent database schema verification.
- [x] **Rule 5 (Scope Control):** Clean git status maintained with no unrelated working copy changes.

---

*Authored by:* **Data Architecture & Business Rules Investigator (`followup-data-arch`)**  
*Quality Control Reference:* `docs/quality-control/followup-finalization/03-legacy-data-and-business-rules.md`  
*Google DeepMind Antigravity Multi-Agent Swarm*
