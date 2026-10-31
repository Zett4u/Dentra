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

## 3. Clinic Policy Decision Matrix

| Policy Question | Confirmed Clinic Rule (S1-07.2) | Pending Clinic Decision (S1-08+) | Architectural Guardrail |
| :--- | :--- | :--- | :--- |
| **Must an Open-Time appointment specify a dentist?** | **YES.** Front desk selects a verified dentist for the branch who will oversee the patient. | Whether clinics can enable "Any Available Dentist" pool. | Enforced in `CreateOpenTimeAppointmentAction`; dentist must be verified and branch-assigned. |
| **Can multiple Open-Time appointments exist on the same day?** | **YES for different patients.** A patient may only have **one active appointment per day** (Fixed or Open-Time). | Whether specialty follow-up procedures allow multiple encounters on one day. | Uniqueness invariant: duplicate active appointment for the same patient on `appointment_day` returns 409 Conflict. |
| **Does an Open-Time appointment block dentist hourly availability?** | **NO.** Open-Time appointments do not decrement hourly slot availability in `DentistAvailabilityService`. | Dynamic daily clinic capacity limits (e.g. max 15 open-time visits/day). | Slots endpoint only checks `fixed_one_hour` appointments for overlap. |
| **Who is authorized to record a Walk-In arrival?** | Authorized staff holding `appointments.create` or `reception.walk_in` capability within the active branch. | Self-service kiosk check-in by patient. | Authenticated user branch membership check; cross-branch intake rejected with 403. |
| **What happens if a walk-in patient already has an appointment today?** | The walk-in arrival record links directly to the existing appointment (`appointment_id`), acknowledging arrival without creating a duplicate booking. | Automatic status change to `checked_in` upon arrival. | Both records remain correlated; audit trail tracks physical arrival timestamp. |
| **Does Walk-In Intake assign a treatment chair or dentist immediately?** | **NO.** Walk-in records enter `pending_intake`. | Live Queue dispatch to dentist chair (Milestones S1-08 / S1-09). | No fake chair/treatment assignment created. Front desk sees verified pending walk-ins list. |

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
