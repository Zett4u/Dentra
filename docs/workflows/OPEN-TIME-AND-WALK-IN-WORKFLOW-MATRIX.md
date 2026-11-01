# DENTRA V2 — OPEN-TIME AND WALK-IN INTAKE WORKFLOW MATRIX
**Milestone:** S1-07.2 (Controlled Integration + Real Scheduling Workflows)  
**Reference Codebase:** Legacy V1 (`/home/zendrick/projects/ProjectClinic - Copy`)  
**Target Codebase:** DENTRA V2 (`/home/zendrick/projects/Clinic`)  
**Security Standard:** ISO 27001 / OWASP ASVS 5.0.x / Multi-Tenant Isolation  
**Date:** October 2026

---

## 1. Executive Summary

Milestone S1-07.2 establishes the operational foundation for **Open-Time Appointments** and **Walk-In Patient Intake** in DENTRA V2. 

In clinical operations:
- A **Fixed-Time Appointment** reserves an exact 1-hour interval for a verified dentist.
- An **Open-Time Appointment** records a scheduled encounter on a specific date where the patient is expected, but without reserving a rigid hourly time slot on the dentist's calendar grid.
- A **Walk-In Intake** records a physical patient arrival at the front desk when the patient has no prior scheduled appointment, initiating reception intake without prematurely fabricating a dental treatment visit or chair assignment.

---

## 2. Legacy V1 vs DENTRA V2 Comparative Matrix

| Workflow Dimension | Legacy V1 Implementation (`ProjectClinic - Copy`) | DENTRA V2 Implementation (`Clinic`) | Clinical & Architectural Rationale |
| :--- | :--- | :--- | :--- |
| **Open-Time Storage** | `appointments.scheduling_type = 'open_time'`. `appointment_date` stores date; `scheduled_start_at` / `scheduled_end_at` are `NULL`. | `appointments.scheduling_type = 'open_time'`, `appointment_day = YYYY-MM-DD`, `scheduled_start_at = NULL`, `scheduled_end_at = NULL`. | Matches Legacy V1 semantic truth. Avoids storing fabricated start timestamps for non-time-bound visits. |
| **Dentist Assignment for Open-Time** | Required `doctor_id` from staff dropdown, but did not occupy time-slot grid. | Requires verified dentist assigned to branch (`dentist_user_id`). Validates dentist active status without hourly conflict locking. | Prevents uncredentialed bookings; preserves dentist relationship without blocking calendar slots. |
| **Open-Time Calendar Placement** | Displayed in all-day "Open Time" header row above FullCalendar timeGrid. | Native all-day Open-Time lane at the top of Week/Day views; rendered as compact badge in Month cells. | Maintains visual parity with approved Google Calendar-style UI while keeping hourly grid unblocked. |
| **Walk-In Storage** | Inserted directly into `queue_tickets` table (`is_walk_in = 1`, `queue_type = 'walk_in'`) generating a ticket `WI-YYYYMMDD-XXX`. | Persisted to dedicated `walk_in_intakes` domain table (`intake_status = 'pending_intake'`), linking `appointment_id` if patient already had an appointment today. | Avoids coupling reception arrival to an unimplemented live queue engine. Preserves historical intake timestamps and audit integrity. |
| **Walk-In Patient Identification** | Front desk searched patients or clicked `staff_create_patient.php` (flagged `is_walk_in = 1`). | Reception searches encrypted patient directory via HMAC blind index. For new patients, hands off to verified registration flow, then completes intake. | Strict data isolation; zero unverified patient creation; prevents duplicate patient charts. |
| **Concurrency & Double Booking** | Relied on MySQL `GET_LOCK('patient_checkin_X')` and transactional `MAX(queue_number)`. | Database transactions (`SERIALIZABLE` / `lockForUpdate`), client idempotency keys, duplicate patient-day uniqueness checks, and outbox SSE. | Modern horizontal scalability; prevents race conditions across multi-worker PHP containers. |
| **SSE Real-Time Broadcast** | `queue_sse.php` polled every 2 seconds streaming raw database rows (PHI leakage risk). | `CalendarChangePublisher` with transactional outbox. Streams only metadata (`id`, `revision`, `day`, `action`), zero PHI plaintext. | HIPAA/GDPR compliance; zero PHI over SSE; event-driven cache invalidation. |
| **Multi-Tenancy & Authorization** | Global single-database, session-based role check (`$_SESSION['role'] === 'staff'`). | Strict `BelongsToTenant` Eloquent trait, `TenantContext`, `BranchContext`, and granular `appointments.create` capability checks. | Absolute tenant isolation; cross-tenant and cross-branch operations strictly blocked with 403. |

---

## 3. Clinic Policy & Authority Classification Matrix

To maintain strict operational clarity between confirmed clinical requirements, legacy code patterns, and transitional development defaults, each operational behavior is explicitly classified:

| Policy Area | Clinic-Approved Rule (Operational Authority) | Legacy V1 Precedent (`ProjectClinic - Copy`) | Development Default (S1-07.2 Scope Boundary) | Technical Guardrail / Enforcement |
| :--- | :--- | :--- | :--- | :--- |
| **Dentist Assignment for Open-Time** | **Clinic-Approved:** Every scheduled appointment must have an assigned responsible dentist for medico-legal supervision. | Selected doctor from dropdown; did not check credentials or branch binding. | **Enforced:** Reception must pick a verified dentist assigned to the branch; pool unassigned is blocked. | `CreateOpenTimeAppointmentAction` checks `DentistProfile::isVerified()` and `BranchMembership`. |
| **Daily Patient Appointment Limit** | **Clinic-Approved:** A patient may hold at most one active booking per calendar day per branch to prevent double reservations. | Allowed unrestricted multi-booking without cross-check. | **Enforced:** Same-day duplicate booking rejected with 409 Conflict. | Unique invariant check in DB transaction with `lockForUpdate()`. |
| **Hourly Grid Availability Impact** | **Clinic-Approved:** Open-Time appointments must not block or decrement hourly booking slots on the dentist's calendar. | Stored in separate row; did not decrement time slots. | **Enforced:** Hourly slots remain 100% available for fixed-time bookings. | `DentistAvailabilityService` only evaluates `fixed_one_hour` records. |
| **Walk-In Intake Initiation** | **Clinic-Approved:** Walk-ins are recorded physically at reception upon patient arrival. | Directly created `queue_tickets` entry with `is_walk_in = 1`. | **Enforced:** Dedicated `walk_in_intakes` record created with status `pending_intake`. | Prevents premature chair allocation or unapproved queue dispatch. |
| **Existing Appointment Correlation** | **Clinic-Approved:** If a walk-in patient already has a booking today, reception acknowledges arrival against that record. | Required separate search and manual check-in script. | **Enforced:** Intake record automatically links `appointment_id` if active appointment exists today. | Correlates records atomically without creating duplicate booking. |
| **Queue / Chair / Treatment Handoff** | **Clinic-Approved:** Walk-in intake strictly ends at reception intake acknowledgment; triage and chair seating occur downstream. | Instantly queued for all available doctors without triage state. | **Development Default:** Out-of-scope for S1-07.2. Handed off in upcoming S1-08 (Live Queue) and S1-09 (Dentist Workspace). | Zero fabrication of treatment encounters, chairs, or billing lines. |
| **New Patient Intake Handoff** | **Clinic-Approved:** Unregistered walk-in patients must complete verified patient registration with chart allocation before booking or intake. | Redirected to `staff_create_patient.php` which generated unencrypted record. | **Enforced:** Deep-links to authorized `/app/patients?action=register` workflow with blind-index duplicate detection. | Modal link opens real registry; zero orphan or placeholder patients. |

---

## 4. Domain States and Transitions

```
[ Scheduled Appointments ]
  Fixed-Time ───────────┐
  Open-Time  ───────────┼──> (Patient Arrives) ──> [ Walk-In / Arrival Intake ] ──> [ Pending Intake ]
                        │                                                                  │
[ Unscheduled Walk-In ] ─┘                                                        (Future Milestone S1-08)
                                                                                           │
                                                                                           ▼
                                                                                  [ Live Patient Queue ]
                                                                                           │
                                                                                  (Future Milestone S1-09)
                                                                                           │
                                                                                           ▼
                                                                                  [ Dentist Workspace ]
```

---

## 5. Security & Privacy Audit Standard
- **PHI Scrubbing:** All audit logs (`appointment.created`, `appointment.open_time_created`, `walk_in.arrival_registered`) scrub patient names, phone numbers, addresses, and notes. Only synthetic foreign keys (`tenant_id`, `branch_id`, `patient_id`, `appointment_id`, `intake_id`) and timestamps are recorded.
- **SSE Stream Security:** Real-time updates push only numeric identifiers and revision counters. Reception UI re-queries authorized endpoints to hydrate patient data under active session credentials.
