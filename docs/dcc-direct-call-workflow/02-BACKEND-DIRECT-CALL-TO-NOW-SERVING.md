# 02 — Backend Direct Call-to-Now-Serving Transition

## Files Modified
- `app/Domains/Queue/Actions/CallQueuePatientAction.php`
- `app/Domains/Queue/Actions/ClaimNextQueuePatientAction.php`
- `app/Http/Controllers/Web/QueueTicketController.php`
- `app/Http/Controllers/Web/DoctorCommandCenterController.php`
- `app/Models/QueueTicket.php`
- `database/migrations/2026_12_03_000001_add_called_and_seated_states_to_queue_tickets_table.php` (additive schema safety preserved)

## Implemented Behavior
1. **Direct Promotion (`CallQueuePatientAction::execute`):**
   - Validates active clinic/branch membership, verified dentist profile, and practitioner availability (`break_time`/`rest_day` still blocked).
   - Scopes duplicate consultation checks in `assertNoOtherActiveConsultationToday()` strictly to `queue_date = $today` and active open `PatientVisit` records so stale prior-day tickets (such as `DR2-20261202-001`) do not falsely block today's consultations while legitimate same-day active conflicts still return HTTP 422.
   - Enforces **Active Encounter Protection**: if the calling dentist already holds an active same-day consultation (`queue_date = $today`, `status = 'current'`), both `CallQueuePatientAction::execute()` and `ClaimNextQueuePatientAction::execute()` reject with HTTP 422 (`DomainException`) so an unfinished `PatientVisit`, its clinical notes, billing records, or linked `Appointment` can **never** be silently completed or abandoned. Only orphaned prior-date queue holds (`queue_date < $today`) are released without touching historical clinical visits.
   - Reuses or creates **one** open `PatientVisit` (`doctor_id`, `treating_doctor_id`, `queue_ticket_id`, `appointment_id`, `chief_complaint`).
   - Transitions the ticket directly to `status = 'current'` (`called_at`, `seated_at`, `started_at`, `visit_id`), marks any linked `Appointment` as `'seated'`, updates `DentistChairSession` (`status = 'occupied'`), and emits `CalendarChangePublisher::QUEUE_TICKET_CALLED`.
   - Enforces idempotency when the same doctor re-calls their own already-`current` ticket with an existing `visit_id`, while returning HTTP 422 if another dentist owns the consultation or if the ticket is `'done'`/`'cancelled'`, and HTTP 403 on cross-branch attempts.
2. **Controller & DCC Alignment:**
   - `QueueTicketController::callPatient()` returns `ticket`, `visit_id`, `patient_id`, and `"Patient is now being served (Ticket: {queue_code})."` matching `callNext()`.
   - Multi-step `seat` and `startConsultation` endpoints are removed from normal doctor queue transitions in `routes/web.php` and `QueueTicketController.php`.
   - `DoctorCommandCenterController::buildSummary()` keeps `calledQueue` empty and includes any pre-existing waiting/called/seated rows directly inside `waitingQueue` so single-click `Call` can promote any eligible ticket into `NOW SERVING`.
