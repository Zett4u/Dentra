# 04 — Cross-Module Consistency: DCC, Patient Record, Transfer Guard & Clinical Workspace

## Authoritative Backend Read-Model Synchronization

1. **Patient Record Header & Encounters (`app/Domains/Patient/Services/PatientProfileService.php`)**
   - Computes `$branchToday` and `$branchStartOfTodayUtc` in the active clinic branch timezone.
   - Queries same-day active queue ticket (`queue_date = $branchToday`, status in `['pending','waiting','called','seated','current']`) and today's occupied `DentistChairSession`.
   - Determines `$activeOpenVisit` strictly when `$visit->status === 'open'` AND either `$visit->started_at >= $branchStartOfTodayUtc` OR the visit is tied to an active queue/chair session dated today.
   - Exports:
     - `'has_open_visit' => $activeOpenVisit !== null`
     - `'active_visit_id' => $activeOpenVisit ? (int) $activeOpenVisit->id : null`
     - `'chair_state' => $activeOpenVisit ? 'in_chair' : ($todayActiveTicket ? 'waiting' : 'not_in_chair')`
     - `'today_queue_ticket' => $todayActiveTicket ? ['id', 'queue_code', 'status'] : null`
   - Prior-day unfinalized `'open'` visits are normalized for display to `'interrupted'` cleanly in `encounters` so they never mimic an active session.

2. **Clinical Workspace Resolution & Historical Banner (`ClinicalWorkspaceController.php`, `Clinical/Workspace.tsx`, `WorkspaceHeader.tsx`, `PatientEncounterHeader.tsx`)**
   - `ClinicalWorkspaceController::resolvePatientWorkspace()` checks the active branch's clinic day before reusing an `'open'` visit; stale prior-day open encounters do not reopen as live active sessions when entering a patient workspace.
   - Historical `/app/clinical/encounters/{visitId}` remains readable with full SOAP notes and ledger preservation; `Workspace.tsx` renders `[data-testid="cw-interrupted-banner"]` explaining the paused overnight state, and `WorkspaceHeader` / `PatientEncounterHeader` / `OverviewTab` render distinct `Incomplete / Interrupted` vs `In Chair / Active` vs `Completed` status labels.

3. **Doctor Transfer/Release Guard (`PatientDoctorAssignmentService.php`)**
   - `assertNotInService()` now checks today's active visits/tickets and today's occupied chair sessions in the branch timezone, preventing stale prior-day encounters from blocking clinician reassignment.

4. **Mobile Home Dashboard (`MobileHomeController.php`)**
   - Scopes `$activeVisits` to `$branchStartOfTodayUtc` or today's active queue ticket.

5. **Patient Record Header UI (`PersistentPatientHeader.tsx`)**
   - Consumes canonical `chair_state`:
     - `'in_chair'`: green **In Chair · Open DCC** link button (plus live chair pulse)
     - `'waiting'`: amber **Waiting · `{queue_code}`** badge
     - `'not_in_chair'`: clean neutral **Not In Chair** badge
