# 01 — Forensic Root Cause Investigation: Stale In-Chair State & Overnight Encounter Lifecycle

## Problem Statement
When a scheduled patient arrives, checks into the queue, is called from the Doctor Command Center (DCC), and opens the clinical workspace, their `QueueTicket` is promoted to `current`, their `DentistChairSession` is marked `occupied`, and their `PatientVisit` is created with `status = 'open'`.

If the clinician leaves the encounter unfinished and the clinic day ends:
1. Next day's DCC hides the old queue ticket because `DoctorCommandCenterController::buildSummary()` filters `queue_date = $today`.
2. However, the patient **remains falsely marked `In Chair · Open DCC` in the Patient Record** (`PersistentPatientHeader`) indefinitely, even on future clinic days.

## Exact Root Causes Found in Codebase

Six interlocking gaps across backend reconciliation, queue actions, scheduler configuration, and read models caused this state corruption:

1. **Neutered Overnight Reconciliation Command (`app/Console/Commands/ReconcileQueueCommand.php:32` & `routes/console.php:35`)**
   - `ReconcileQueueCommand::handle()` hardcoded `$reportOnly = (bool) $this->option('report-only') || true;`.
   - `routes/console.php` scheduled `clinic:reconcile-queue --report-only` at server-timezone `dailyAt('23:59')` using `Carbon::today()` instead of each branch's clinic timezone.
   - As a result, expired prior-day `queue_tickets`, abandoned `patient_visits` (`status = 'open'`), and occupied `dentist_chair_sessions` were never reconciled overnight.

2. **Patient Record Derived "In Chair" From Any Historical `open` Visit (`app/Domains/Patient/Services/PatientProfileService.php:167-169`)**
   - `PatientProfileService` ran `$openVisit = $rawVisits->firstWhere('status', 'open')` with no check on clinic business day (`queue_date = $today`), active same-day chair occupancy (`DentistChairSession`), or active same-day queue ticket (`QueueTicket`).
   - `PersistentPatientHeader.tsx:44-45, 175-183` rendered the green `In Chair · Open DCC` button directly from `patient.has_open_visit`, while `Patients/Workspace.tsx:735` treated `patient.active_visit_id` as an active unlocked chairside encounter.

3. **Incomplete Inline Cleanup in Queue Call Actions (`CallQueuePatientAction.php:73-89`, `ClaimNextQueuePatientAction.php:147-161`)**
   - Calling a new patient today transitioned yesterday's `current` ticket for that same doctor directly to `done` (`completed_time = now()`), falsely marking an unfinished session completed without transitioning `PatientVisit` from `open` to `interrupted`, without releasing unrelated stale `DentistChairSession` rows, and without reconciling other abandoned prior-day visits.

4. **Transfer/Release Guard Blocked by Stale Prior-Day State (`PatientDoctorAssignmentService.php:641-670`)**
   - `assertNotInService()` rejected patient transfers/releases with `409 PATIENT_IN_SERVICE` whenever any `status = 'open'` `PatientVisit` or `status = 'occupied'` `DentistChairSession` existed regardless of clinic business day.

5. **Clinical Workspace Redirect & Historical Banner Gaps (`ClinicalWorkspaceController.php:95-111`, `Clinical/Workspace.tsx:404, 754`)**
   - `resolvePatientWorkspace()` selected `$visitScope->where('status', 'open')->latest('id')` without checking whether the open encounter belonged to the current clinic day, re-entering yesterday's stale encounter as an active workspace.
   - `Clinical/Workspace.tsx` and `WorkspaceHeader.tsx` only displayed historical protection banners for `completed`, omitting dedicated presentation for `interrupted` unfinished encounters.

6. **Mobile Home Active Encounters Query Unscoped by Clinic Day (`MobileHomeController.php:585-595`)**
   - `MobileHomeController` listed `PatientVisit::whereIn('status', ['open', 'checked_in', 'in_progress'])` without verifying same-day activity in the branch's timezone.

## Classification of Database Models Involved
- `queue_tickets`: holds `status IN ('pending','waiting','called','seated','current','done','cancelled')` and `queue_date`.
- `patient_visits`: already includes `status ENUM('open','completed','interrupted','cancelled')` (used in `DoctorStatusService` & `MarkElapsedAppointmentsNoShowCommand`) — **no schema migration required**.
- `dentist_chair_sessions`: holds unique chair state per `(tenant_id, branch_id, dentist_user_id, chair_number)` with `status ENUM('available','occupied')`.
- `appointments`: holds `status` (`checked_in`, `seated`, `needs_reschedule`, etc.) updated via `AppointmentStatusHistory`.
