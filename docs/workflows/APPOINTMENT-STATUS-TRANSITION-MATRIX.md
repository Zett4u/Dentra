# DENTRA V2 — APPOINTMENT STATUS TRANSITION MATRIX

**Milestone:** S1-07.3 Appointment Lifecycle Management  
**Authority:** Domain-Driven Finite State Machine (`App\Domains\Appointment\Services\AppointmentLifecycleService`)  
**Database Guard:** `appointment_status_histories` immutable audit ledger with optimistic locking (`revision`)  
**Compliance:** Strict HIPAA / PHI-free logging, multi-tenant isolation, branch scoping, zero patient data leakage  

---

## 1. Domain Status Definitions

| Status Key | Status Name | Category | Modifiable via Lifecycle | Description |
| :--- | :--- | :--- | :--- | :--- |
| `pending_confirmation` | Pending Confirmation | Initial / Scheduled | Yes | Appointment created with tentative or open booking requiring clinic staff confirmation. |
| `confirmed` | Confirmed | Scheduled | Yes | Patient schedule verified by clinic staff; slot firmly reserved. |
| `checked_in` | Checked In | Reception Arrival | Read-Only (Stage S1-08) | Patient has arrived at physical reception desk (orchestrated by Walk-In/Reception Queue). |
| `seated` | Seated | Operatory | Read-Only (Stage S1-08) | Patient placed in dental chair awaiting practitioner triage. |
| `in_progress` | In Treatment | Operatory | Read-Only (Stage S1-08) | Active clinical dental procedure underway. |
| `completed` | Completed | Terminal | No | Treatment procedure and clinical chart notes recorded and finalized. |
| `cancelled` | Cancelled | Terminal | Yes (with reason) | Appointment voided prior to arrival/treatment with structured clinical reason code and notes. |
| `no_show` | No Show | Terminal | Yes (past only) | Patient failed to appear for scheduled appointment during operational clinic hours. |
| `transferred` | Transferred | Terminal | Read-Only | Appointment rescheduled or migrated to an alternative branch/slot. |

---

## 2. Authoritative State Transition Table

The table below describes all permitted and blocked transitions evaluated by `AppointmentLifecycleService::canTransition()`:

| From Status | Permitted Target Statuses | Forbidden Target Statuses | Required Action / Validation |
| :--- | :--- | :--- | :--- |
| `pending_confirmation` | `confirmed`, `cancelled`, `no_show` | `checked_in`, `seated`, `in_progress`, `completed`, `transferred` | Confirmation sets status `confirmed`. Cancellation requires structured reason. No-show requires elapsed appointment time. |
| `confirmed` | `cancelled`, `no_show` | `pending_confirmation`, `checked_in`, `seated`, `in_progress`, `completed`, `transferred` | Cancellation releases dentist slot. No-show requires elapsed appointment time and zero physical arrival evidence. |
| `checked_in` | *None via Lifecycle* | All (`cancelled`, `no_show`, etc.) | Patient arrival physically acknowledged; cannot be marked no-show. Cancellation after arrival is blocked pending approved clinical administrative procedure. |
| `seated` | *None via Lifecycle* | All | Active operatory care; managed by Chair/Operatory module in S1-08. |
| `in_progress` | *None via Lifecycle* | All | Active operatory care; cannot be cancelled or marked no-show. |
| `completed` | *None (Terminal)* | All | Terminal clinical record. Immutable. |
| `cancelled` | *None (Terminal)* | All | Terminal cancelled state. Immutable. Cannot transition to any status. |
| `no_show` | *None (Terminal)* | All | Terminal missed state. Immutable. Cannot transition to any status. |
| `transferred` | *None (Terminal)* | All | Terminal transferred state. Immutable. |

---

## 3. Clinical Workflow Guards & Arrival Rules

### A. Cancellation Guards
1. **Active Arrival Guard (`ACTIVE_ARRIVAL_CANCELLATION_BLOCKED`)**:
   - If a patient has physically arrived and possesses an active walk-in intake record (`WalkInIntake::where('appointment_id', $appointment->id)->pending()`), cancellation via the calendar lifecycle is blocked with `422 Unprocessable Entity`.
   - Cancellation after arrival requires clinical administrative review and queue release to prevent leaving orphaned waiting room or queue records.
2. **Availability Release**:
   - Cancellation releases doctor slot availability **only** if the appointment is a fixed-hour booking (`scheduling_type === 'fixed'`). Open-Time appointments do not reserve specific hourly slots, so slot availability counters are not impacted.

### B. No-Show Policies: Fixed-Time vs. Open-Time Semantics
1. **Fixed-Time Appointments**:
   - An appointment can only be marked as `no_show` after its scheduled start time has elapsed in the authoritative branch timezone (`scheduled_start_at <= now`). Future appointments reject no-show attempts with `422 Unprocessable Entity` (`FUTURE_APPOINTMENT_NO_SHOW_DENIED`).
2. **Open-Time Appointments**:
   - Open-Time appointments have no fixed hour intervals.
   - For past days (`appointment_day < today`), no-show transitions are permitted.
   - For same-day Open-Time appointments (`appointment_day === today`), marking as no-show during active clinic hours is strictly **blocked** with `422 Unprocessable Entity` (`OPEN_TIME_SAME_DAY_NO_SHOW_DENIED`), pending an explicit, approved clinic end-of-day closure policy.
3. **Physical Arrival Evidence (`ARRIVAL_ALREADY_REGISTERED`)**:
   - Before allowing a `no_show` transition, the system verifies physical arrival evidence in `walk_in_intakes` by checking:
     1. Direct link: `appointment_id === $appointment->id`
     2. Indirect link: `branch_id === $branchId AND patient_id === $appointment->patient_id AND arrival_day === $appointment->appointment_day`
   - If either check finds an arrival record, the no-show transition is rejected with `422 Unprocessable Entity`.

---

## 4. Structured Cancellation Reasons

All cancellations require a valid `cancellation_reason` selected from the authoritative domain dictionary:

| Reason Code | Display Label | Description |
| :--- | :--- | :--- |
| `patient_request` | Patient Requested | Patient contacted clinic to cancel scheduled appointment. |
| `patient_illness` | Patient Illness | Patient reported sickness, medical inability, or contagion. |
| `dentist_unavailable` | Doctor / Dentist Unavailable | Attending dentist called in emergency, sickness, or surgery delay. |
| `clinic_emergency` | Clinic Emergency / Closure | Facility maintenance, power outage, weather emergency, or unexpected closure. |
| `duplicate_booking` | Duplicate Booking | Redundant appointment scheduled inadvertently. |
| `financial_insurance` | Financial / Insurance Barrier | Patient unable to clear insurance coverage or financial pre-authorization. |
| `other` | Other Reason | Free-text operational notes mandatory when selecting Other. |

---

## 5. Concurrency, Optimistic Locking & Audit Model

1. **Optimistic Locking (`revision`)**:
   - Every status transition checks `$appointment->revision === $expectedRevision`.
   - On mismatch, a `409 Conflict` (`OPTIMISTIC_LOCK_CONFLICT`) is returned, notifying staff to refresh state.
   - On commit, `$appointment->revision` is atomically incremented by 1 inside an exclusive database transaction (`SELECT ... FOR UPDATE`).
2. **Idempotency**:
   - Every mutation accepts an optional or generated `Idempotency-Key` header.
   - Keys are recorded in `appointment_idempotency_keys` with a SHA-256 request fingerprint and cached response.
   - A valid retry of a previous cancellation returns the committed outcome (200) without creating duplicate audit rows.
   - Independent attempts to cancel an already-cancelled appointment return `422 Unprocessable Entity` (`TERMINAL_STATUS_MUTATION_DENIED`).
3. **Audit Ledger & PHI Governance**:
   - Schema: `(tenant_id, branch_id, appointment_id, from_status, to_status, actor_user_id, revision, reason_code, notes, created_at, updated_at)`.
   - Notes and reason codes stored in MySQL are recognized as IIHI/PHI under HIPAA and protected behind strict tenant/branch isolation and role capability checks.
   - Filesystem logs (`storage/logs/laravel.log`) and SSE broadcast events (`GET /app/calendar/stream`) strictly enforce Zero PHI (only opaque IDs).
