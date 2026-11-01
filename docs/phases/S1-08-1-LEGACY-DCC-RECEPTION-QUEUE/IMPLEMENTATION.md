# DENTRA V2 — S1-08-1 LEGACY DCC & RECEPTION QUEUE IMPLEMENTATION

## 1. Executive Summary

Sprint S1-08-1 recreates the finalized Legacy V1 operational queue and Doctor Command Center (DCC) workflows without inventing new clinic processes or redesigning established architectures.

All functionality directly reflects Legacy V1 behaviors traced from `/home/zendrick/projects/ProjectClinic - Copy`:
- `create_queue_ticket.php` & `staff_dashboard.php` -> Reception Dashboard & Check-In Action (`/app/staff/dashboard`)
- `doctor_dashboard.php`, `doctor_command_center_ajax.php`, `doctor_call_patient.php` -> Doctor Command Center (`/app/dcc`)
- `update_doctor_status.php` -> Doctor Availability Status FSM (`/app/dentists/status`)
- Alternate Dentist Accommodation (`api/assign_walkin_doctor.php`) -> `AssignAlternateDentistAction` (`/app/queue/tickets/{ticket}/assign`)

---

## 2. Additive Persistence Schema

The implementation introduces 6 additive migrations that integrate seamlessly with DENTRA V2's multi-tenant architecture:

1. `2026_01_01_000041_add_queue_status_to_dentist_profiles_table.php`
   - Adds `queue_status` enum (`available`, `idle`, `break_time`, `rest_day`) with default `'available'`.
2. `2026_01_01_000042_create_dentist_status_logs_table.php`
   - Logs every doctor status transition with `previous_status`, `new_status`, `reason`, `changed_by_user_id`.
3. `2026_01_01_000043_create_queue_tickets_table.php`
   - Core operational ticket table: `dentist_user_id`, `scheduled_dentist_user_id` (preserves original dentist on accommodation), `patient_id`, `appointment_id`, `walk_in_intake_id`, `queue_date`, `queue_number`, `queue_code`, `status` (`pending`, `waiting`, `current`, `completed`, `cancelled`), `queue_type`, `is_walk_in`, `idempotency_key`, `revision`.
4. `2026_01_01_000044_create_queue_ticket_counters_table.php`
   - Atomic sequence counter with unique constraint `['tenant_id', 'branch_id', 'prefix', 'counter_date']` for zero-gap, collision-free numbering.
5. `2026_01_01_000045_create_queue_assignment_logs_table.php`
   - Comprehensive audit log for dentist reassignments: `previous_dentist_user_id`, `assigned_dentist_user_id`, `reason`, `assigned_by_user_id`, `revision_before`, `revision_after`.
6. `2026_01_01_000046_add_queue_ticket_id_to_calendar_change_events_table.php`
   - Extends transactional outbox with nullable `queue_ticket_id` for real-time SSE stream delivery.

---

## 3. Domain Services and Actions

Located in `app/Domains/Queue/`:

- **`QueueNumberService`**: Thread-safe queue ticket numbering. Executes atomic MySQL row-locking (`FOR UPDATE`) on `queue_ticket_counters`. Generates formatted codes `DR{id}-{date}-{NNN}` for assigned appointments and `WI-{date}-{NNN}` for walk-ins.
- **`DoctorStatusService`**: Implements the doctor availability FSM (`available`, `idle`, `break_time`, `rest_day`). Blocks `rest_day` if doctor has active consultations. When entering `break_time`, safely pauses the active ticket without erasing clinical history.
- **`CheckInQueueTicketAction`**: Authoritative reception check-in and queue admission. Handles atomic deduplication, checks doctor availability, transitions appointment status to `checked_in`, updates `walk_in_intakes` to `queued`, and publishes transactional outbox events.
- **`AssignAlternateDentistAction`**: Accommodates patients when the scheduled dentist is unavailable. Preserves `scheduled_dentist_user_id`, verifies credentials and branch assignment of the alternate doctor, increments revision, and records audit trail.
- **`CancelQueueTicketAction`**: Cancels waiting tickets with structured reason tracking, preventing cancellation of tickets already in consultation.
- **`CallQueuePatientAction`**: DCC patient calling workflow. Concludes previous consultation, advances called ticket from `waiting` to `current`, or admits unassigned walk-ins.

---

## 4. Frontend Architecture

- **`resources/js/Pages/Staff/Dashboard.tsx`**:
  - Full reception queue cockpit matching Legacy V1 `staff_dashboard.php`.
  - KPI metric cards: Total Today, Waiting Queue, In Consultation, Completed Today.
  - Live Waiting Queue with alternate dentist reassignment and ticket cancellation modals.
  - Today's Appointments with 1-click Check-In.
  - Pending Walk-In Arrivals with queue admission workflow.
  - Dentist Availability table with real-time status indicators.
  - Integrated SSE listener for instant real-time synchronization.
- **`resources/js/Pages/DCC/CommandCenter.tsx`**:
  - Modern Doctor Command Center recreating Legacy V1 `doctor_dashboard.php`.
  - Doctor status selector (`available`, `idle`, `break_time`, `rest_day`).
  - Active Patient Workspace with "Call Next" and patient treatment context.
  - Live Waiting Queue ordered by queue sequence.
  - Available Walk-Ins pool with 1-click "Accept Walk-In".
  - Today's Appointments tabbed filters (`all`, `waiting`, `completed`, `scheduled`, `walk-in`).
  - SSE real-time listener for live queue reactivity.

---

## 5. Architectural Boundaries

- Physical chair allocation hardware management is deferred to Sprint S1-09.
- Long-term `patient_assignments` table is avoided; patient assignment is derived from clinical encounters and appointment history.
- Clinical encounter chart note authoring is deferred to S1-09 clinical encounter documentation.

