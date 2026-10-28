# Stage 1: First Two Bounded Sprints

Status: **PROPOSED, awaiting approval of the first vertical slice.** Each sprint = 10 working days. Estimates: S ≤ 0.5 d, M ≈ 1–2 d, L ≈ 3–4 d (assumption). Owners TBD. Every ticket needs: positive + negative tenant/branch/role tests, transaction/retry safety, audit, evidence in `TEST-REPORT.md`. Hard rule: no ticket may touch V1 or Xoftware.

Dependency order: S1-01 → S1-02 → (S1-03 ‖ S1-04) → S1-05 → S1-06 → S1-07 → S1-08.

## Sprint 1: Foundation + Patients + Scheduling model (Nov–early Dec 2026)

| ID | Task | V1 evidence | V2 requirement / files | Tests | Size | Rollback | Approval |
|---|---|---|---|---|---|---|---|
| S1-01 | CI repair and allowlist-based test-DB guard: explicit allowed host/db, dedicated low-priv creds; fix ci.yml label/DB name | n/a | R-X-03; `tests/TestCase.php:19-90`, `.github/workflows/ci.yml` | guard unit tests incl. unknown host; CI green run (actual) | M | revert PR | developer |
| S1-02 | Laravel 11→12 (isolated), `composer audit`, drop Octane decision | n/a | STACK ADR §2 | full suite equal/better than baseline; audit | L | revert branch/lock | **owner (framework major)** |
| S1-03 | Role and capability model for 5 roles; capability gates; matrix test | `users.role` | R-M1-01..03; `app/Policies`, `CapabilityResolver` | role×action matrix incl. SysAdmin denied clinical | L | feature-flag, revert | clinic confirms D-05 |
| S1-04 | Dev/test-only auth harness (guarded by env, route absent in production, test proves) | n/a | R-X-02 | prod-env boot test; no route in `route:list` | M | delete | developer |
| S1-05 | Frontend foundation: lockfile, ESLint, tsc, Vitest, Inertia+React on health page (needs ADR-002 approval) | n/a | STACK ADR | `npm ci && npm run build && tsc --noEmit` actual outputs | M | revert | owner (ADR-002) |
| S1-06 | Patient registry API+UI: create/edit/search/duplicate warning/audit | `staff_create_patient.php`, `ajax_get_patients.php` | R-M4-01; `Patient`, `PatientPolicy` | cross-tenant, cross-branch, duplicate, field-visibility, audit | L | additive migrations only | **clinic: chart-number rule, sensitive fields** |
| S1-07 | Scheduling schema: dentist availability/exception/leave, appointment (scheduling_type fixed/open/walk_in, statuses incl. V1 set), branch timezone | `doctor_*` tables, `appointments` | R-M2-01,02,05 | migration up on empty DB, availability calc, timezone Asia/Manila | L | additive; `down()` implemented | **clinic: irreversible clinical schema** |
| S1-08 | Appointment engine (service-layer): create/reschedule/cancel with unique slot constraint + transaction | `create_appointments.php`, `update_appointment_status.php` | R-M2-01,04 | concurrent double-booking test (2 processes), audit | L | revert | clinic: slot length rules |

Sprint 1 exit: CI green (actual run), Laravel 12 branch passing or documented blockers, patient registry + appointment engine API passing negative tests. Demo: seeded synthetic tenant, API-level booking.

## Sprint 2: Calendar, check-in, queue, visits (Dec 2026)

| ID | Task | V1 evidence | Requirement | Tests | Size | Approval |
|---|---|---|---|---|---|---|
| S2-01 | Calendar UI (React): dentist/day/week, branch filter, conflict messages, keyboard accessible | `calendar.php`, `admin_fetch_appointments_calendar.php` | R-M2-01 | Playwright journey + axe | L | none |
| S2-02 | Reschedule/cancel/no-show UI + reminder linkage via existing `ReminderInstance` | `patient_reschedule.php`, `send_appointment_reminder.php` | R-M2-04,06 | state machine + reminder tests | M | clinic: reminder cadence |
| S2-03 | Check-in + queue ticket (daily counter per branch/dentist, states waiting/current/done/cancelled) | `queue_tickets` | R-M3-01 | counter concurrency, cross-branch | L | clinic: queue-number reset rule |
| S2-04 | Walk-in intake → ticket → dentist assignment | `api/assign_walkin_doctor.php` | R-M2-03, R-M3-02 | policy + race | M | none |
| S2-05 | Visit lifecycle linked to appointment/ticket; revert only with reason + audit | `patient_visits`, `doctor_revert_visit.php` | R-M3-03 | traceability, revert audit | M | clinic: revert policy |
| S2-06 | Queue realtime view through existing SSE (`SseStreamController`) | `queue_sse.php` | R-M3-01 | tenant-isolated stream | M | none |
| S2-07 | Sprint demo + parity update + Gate S1-B review | | | full suite actual run | S | owner |

Sprint 2 exit demo (synthetic): patient → appointment (fixed/open) and walk-in → check-in → queue → dentist starts visit → visit completed. Not in these sprints: notes, odontogram, billing (Jan–Feb), OIDC, portal, Smile Studio.

## Risks
Slot semantics unknown (fixed one-hour vs open time details: ask clinic); V1 attachments/chart rules unverified; Laravel 12 upgrade could slip Sprint 1 (fallback: S1-03/06/07 proceed on 11 for development only, never deployed).
