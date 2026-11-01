# DENTRA V2 — MILESTONE S1-08 RECEPTION QUEUE & CHECK-IN HANDOFF SPECIFICATION

**Author:** Principal Software Architect & Clinical Systems Engineering  
**Handoff Source:** Milestone S1-07.3 (Appointment Status Lifecycle Management)  
**Target Milestone:** Milestone S1-08 (Reception Check-In, Live Patient Queue & Chair Assignment)  
**Execution Status:** Merge-Ready Foundation Established (S1-08 implementation is NOT AUTHORIZED in this phase)  

---

## 1. Executive Summary & Architectural Scope

Milestone S1-07.3 successfully established the pre-treatment appointment lifecycle:
- Appointment confirmation (`pending_confirmation -> confirmed`)
- Structured cancellation with dictionary reasons and notes (`cancelled`)
- Validated no-show detection with separate fixed-time vs Open-Time semantics (`no_show`)
- Optimistic locking, replay defense, and HIPAA PHI data isolation
- FullCalendar Standard v7 visual freeze (desktop week, day, agenda, mobile 7-day week, and open-time lane)

Milestone S1-08 is responsible for **intake arrival, reception check-in, real-time waiting queue orchestration, and operatory chair assignment**. S1-07.3 intentionally froze lifecycle mutations once a patient physically arrives or checks in, preventing calendar staff from bypassing clinical triage or leaving orphaned queue entries.

This specification defines the exact finite state separation, data models, and unapproved clinic policies requiring stakeholder sign-off prior to S1-08 implementation.

---

## 2. Definitive Clinical Journey State Separation

To eliminate ambiguity between scheduling, physical arrival, and clinical care, S1-08 must strictly observe the following 10-stage sequential state boundary:

```
[ 1. Scheduled / Confirmed ]
            │
            ▼
[ 2. Physical Arrival (walk_in_intake record) ]
            │
            ▼
[ 3. Reception Verification (Demographics & Consent) ]
            │
            ▼
[ 4. Check-In (appointment.status = 'checked_in') ]
            │
            ▼
[ 5. Queue Admission (Atomic Ticket Token Allocated) ]
            │
            ▼
[ 6. Waiting Lobby (Monitor Displays Anonymized Ticket) ]
            │
            ▼
[ 7. Practitioner Call (Ticket Called to Operatory/Chair) ]
            │
            ▼
[ 8. Seated / In-Service (appointment.status = 'seated') ]
            │
            ▼
[ 9. Visit Started (appointment.status = 'in_progress') ]
            │
            ▼
[ 10. Visit Completed (appointment.status = 'completed') ]
```

### State Granularity & Ownership Matrix

| Stage | State Key | Domain Owner | Authority & Table | Description |
| :--- | :--- | :--- | :--- | :--- |
| **1** | `pending_confirmation` / `confirmed` | Calendar / Front-Desk | `appointments` | Pre-arrival scheduling. Slot reserved or open-time queued. Governed by S1-07.3. |
| **2** | `physical_arrival` | Front-Desk / Kiosk | `walk_in_intakes` | Patient physically walks through clinic doors. Arrival timestamp and initial triage priority recorded. |
| **3** | `reception_verification` | Front-Desk Reception | Patient Directory | Identity confirmed, insurance/ID verified, emergency contact checked. |
| **4** | `checked_in` | Reception Desk | `appointments.status` | Official check-in event. Transitions scheduled appointment to `checked_in`. Calendar cancellation is now locked. |
| **5** | `queue_admitted` | Live Queue Engine | `patient_queue_entries` | Patient is assigned an atomic sequence token (e.g. `Q-042`) scoped to branch and current date. |
| **6** | `waiting` | Waiting Room Display | `patient_queue_entries` | Anonymized ticket displayed on lobby digital signage. Zero PHI broadcast. |
| **7** | `called` | Dental Assistant / Doctor | `patient_queue_entries` | Operatory calls ticket number to specific chair (e.g. "Ticket Q-042 to Chair 2"). |
| **8** | `seated` | Operatory / Chairside | `appointments.status` | Patient physically seated in dental chair; bib placed, pre-procedure rinse administered. |
| **9** | `visit_started` | Attending Dentist | `treatment_visits` | Attending dentist opens EHR chart; timer begins for procedure. Appointment status moves to `in_progress`. |
| **10** | `completed` | Attending Dentist | `appointments.status` | Treatment completed, dental chart notes signed. Patient escorted to billing checkout. |

---

## 3. Data Integration Contract with S1-07 Foundation

### A. Walk-In Intake Record Integration
The `walk_in_intakes` table (introduced in migration `2026_01_01_000039_create_walk_in_intakes_table.php`) serves as the bridge between pre-arrival appointments and live reception queueing:
- **Foreign Key**: `appointment_id` is nullable. When a scheduled patient arrives, reception must link `walk_in_intakes.appointment_id = $appointment->id`.
- **Open-Time Appointments**: For unscheduled or open-time patients, `walk_in_intakes` captures priority (`standard`, `urgent`, `emergency`) and intake notes.
- **Physical Arrival Invariant**: Once `walk_in_intakes` exists with `intake_status = 'pending'`, S1-07.3 automatically blocks calendar-side cancellation (`ACTIVE_ARRIVAL_CANCELLATION_BLOCKED`) and no-show marking (`ARRIVAL_ALREADY_REGISTERED`).

### B. Eventual S1-08 Queue Schema Recommendations
For Milestone S1-08, the recommended queue tracking schema:
```sql
CREATE TABLE patient_queue_entries (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    tenant_id BIGINT UNSIGNED NOT NULL,
    branch_id BIGINT UNSIGNED NOT NULL,
    patient_id BIGINT UNSIGNED NOT NULL,
    appointment_id BIGINT UNSIGNED NULL,
    walk_in_intake_id BIGINT UNSIGNED NULL,
    queue_number VARCHAR(16) NOT NULL, -- e.g. "A-012"
    queue_date DATE NOT NULL,
    status ENUM('waiting', 'called', 'seated', 'departed', 'cancelled') NOT NULL DEFAULT 'waiting',
    priority ENUM('standard', 'senior_pwd', 'urgent', 'emergency') NOT NULL DEFAULT 'standard',
    assigned_dentist_id BIGINT UNSIGNED NULL,
    operatory_chair_id BIGINT UNSIGNED NULL,
    called_at TIMESTAMP NULL,
    seated_at TIMESTAMP NULL,
    departed_at TIMESTAMP NULL,
    created_at TIMESTAMP NULL,
    updated_at TIMESTAMP NULL,
    INDEX idx_tenant_branch_date_status (tenant_id, branch_id, queue_date, status),
    FOREIGN KEY (tenant_id) REFERENCES tenants(id) ON DELETE CASCADE,
    FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE CASCADE
);
```

---

## 4. Clinic Operational Policies Requiring Stakeholder Sign-Off

The following clinical governance questions require explicit clinic owner approval before S1-08 queue automation is activated:

### Policy 1: Late Arrivals & Grace Period Threshold
- **Issue**: If a patient with a 10:00 AM fixed appointment arrives at 10:25 AM:
  - Option A: Retain original slot, but truncate procedure time.
  - Option B: Automatically downgrade to Open-Time / Walk-In queue, releasing the attending doctor to see the next waiting patient.
  - Option C: Require receptionist manual override with physician consent.
- **Requirement**: Clinic owner must define the grace period cutoff (standard: 15 minutes) and system behavior upon expiration.

### Policy 2: Cancellation After Physical Arrival (Walk-Outs & Intake Refusals)
- **Issue**: S1-07.3 currently blocks calendar cancellation if a patient has an active walk-in intake or is `checked_in`.
- **Requirement**: If a patient arrives, checks in, but abruptly leaves due to emergency, long wait times, or medical distress:
  - S1-08 must provide a formal "Walk-Out / Premature Departure" reception workflow.
  - This workflow must release the queue ticket, close the walk-in intake with an audited departure reason, and mark the appointment as `cancelled_after_arrival` rather than silent cancellation.

### Policy 3: Multi-Dentist Queue Distribution & Priority Rules
- **Issue**: Clinics with multiple on-duty dentists (e.g. Dr. Dominguez and Dr. Bautista) require queue routing rules.
- **Requirement**: Owner must approve:
  - Can patients in the general queue be picked up by *any* available doctor, or strictly by their booked provider?
  - Priority hierarchy: How do Walk-Ins with `urgent`/`emergency` priority interrupt pre-scheduled patients?
  - Senior Citizens / PWD (Philippine statutory priority under RA 9994 / RA 7277) queue fast-tracking rules.

### Policy 4: Emergency Escalation Protocol
- **Issue**: Unscheduled acute dental emergencies (e.g., severe facial trauma, acute bleeding, periapical abscess).
- **Requirement**: Approved protocol for immediate chairside bump: which pending appointments are pushed back, and what automated notifications (SMS/Call) are sent to impacted downstream patients.

### Policy 5: Operatory Chair Turnaround & Sanitization Handoff
- **Issue**: Between patient departure and next patient seating, dental operatory guidelines require chair and instrument sanitization (standard: 10–15 minutes).
- **Requirement**: Does the system enforce a mandatory "Sanitization / Cleaning" operatory status before allowing a dental assistant to mark a chair as available for the next waiting patient?

---

## 5. Merge-Readiness Certification

The S1-07.3 feature branch (`feature/s1-07-3-appointment-status-lifecycle`) provides a secure, fully tested, and immutably audited scheduling foundation ready for local baseline merge whenever authorized by the project owner. S1-08 development may proceed only after formal stakeholder sign-off on the above policies.
