# 02 — Authoritative Queue, Chair & Encounter Lifecycle Design

## Lifecycle Model Without Schema Disruption
No destructive database migrations or enum changes were needed. All required lifecycle states already existed across V2 tables:
- `queue_tickets.status`: `'pending' | 'waiting' | 'called' | 'seated' | 'current' | 'done' | 'cancelled'`
- `patient_visits.status`: `'open' | 'completed' | 'interrupted' | 'cancelled'` (`database/migrations/2026_01_01_000047_create_patient_visits_table.php`)
- `dentist_chair_sessions.status`: `'available' | 'occupied'`
- `appointments.status`: includes `'checked_in'`, `'seated'`, `'completed'`, `'needs_reschedule'`

## End-to-End Business Day Transitions

1. **Same-Day Arrival -> Queue Check-In -> Direct DCC Call**
   - Reception checks in a scheduled appointment or walk-in via `CheckInQueueTicketAction` (`queue_date` computed in the branch timezone).
   - Doctor calls a specific ticket (`CallQueuePatientAction`) or clicks **Next Patient** (`ClaimNextQueuePatientAction`) from DCC.
   - Before promoting a ticket today, both call actions invoke `OvernightQueueEncounterReconciler::reconcileStaleDoctorQueueHolds()` so any prior-day `'current'` ticket left open by that dentist is paused cleanly (`patient_visits.status = 'interrupted'`, ticket cancelled, chair released, appointment `needs_reschedule`) instead of being falsely marked `'done'`.
   - The current day's ticket promotes directly to `'current'` (`NOW SERVING`), `DentistChairSession` occupies cleanly for today's ticket/visit, `PatientVisit` is created or reused (`status = 'open'`), and the clinician navigates straight to `/app/clinical/encounters/{visitId}`.

2. **Normal Same-Day Completion**
   - `CompleteClinicalEncounterAction` transitions `patient_visits.status` -> `'completed'` with `completed_at`, updates the linked `queue_tickets` row -> `'done'`, updates the appointment -> `'completed'`, and releases `dentist_chair_sessions` -> `'available'`.

3. **Unfinished Encounter Left Past Clinic Day End**
   - Incomplete encounters NEVER get auto-completed (`completed_at` stays `NULL`), clinical SOAP notes are never locked/altered, and ledger entries are untouched.
   - Reconciliation transitions `patient_visits.status` from `'open'` -> `'interrupted'` with `[Interrupted: Clinic day ended before encounter completion]` appended once to `notes` and an audit event (`encounter.overnight_interrupted`) recorded via `SecurityAuditService`.
   - Linked prior-day active `QueueTicket` (`pending`/`waiting`/`called`/`seated`/`current`) transitions to `'cancelled'` (unless its visit is already `'completed'`, in which case it closes as `'done'`).
   - Linked `DentistChairSession` transitions to `'available'` cleanly with `released_at = now()`.
   - Linked `'checked_in'`/`'seated'` prior-day `Appointment` transitions to `'needs_reschedule'` with `AppointmentStatusHistory` (`reason_code = 'ENCOUNTER_INTERRUPTED_OVERNIGHT'`) and outbox sync via `CalendarChangePublisher::RESCHEDULED`.
   - Crucially, `MarkElapsedAppointmentsNoShowCommand` already lists `'interrupted'` inside `BLOCKING_VISIT_STATUS`, so reconciled interrupted encounters do not trigger false `'no_show'` marks on past appointments.
