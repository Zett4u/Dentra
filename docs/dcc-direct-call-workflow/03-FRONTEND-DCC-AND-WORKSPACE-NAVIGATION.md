# 03 — Frontend DCC State Synchronization & Workspace Navigation

## Files Modified
- `resources/js/Pages/DCC/CommandCenter.tsx`

## Implemented Behavior
1. **Single-Click Direct Flow (`handleCallNext` & `executeCallTicket`):**
   - Shared helper `promoteTicketToServingAndOpenWorkspace(data)` immediately:
     - Updates `currentPatient` (`NOW SERVING`) with patient name, queue code, type, and `visit_id`.
     - Removes the promoted ticket from `waitingQueue` (`NEXT IN QUEUE`).
     - Synchronizes matching `appointments` row to `queue_status: 'current'` (status badge `Serving` with `Workspace` link) and closes any prior active row for the current doctor.
     - Displays notification `"{PATIENT} ({queue_code}) is now being served. Opening patient workspace..."`.
     - Navigates automatically to `/app/clinical/encounters/{visitId}` (falling back to `/app/clinical/patients/{patientId}/workspace` if `visit_id` is absent).
2. **Active Encounter Protection:**
   - When `currentPatient` is already active (`currentPatient.id !== ticketId`), `handleCallTicket()` opens an **Active Consultation in Progress** dialog (`"Open Active Workspace"` / `"Cancel"`) and never silently closes or overwrites the active patient encounter. The doctor must complete the open encounter in Workspace or revert it cleanly in DCC before calling the next patient.
3. **Failure & Refresh Handling:**
   - On HTTP 422/403/500 responses, `extractAxiosError()` displays the exact server message in the error alert banner without mutating `currentPatient`, `waitingQueue`, or navigating away.
   - Browser refresh or returning via Workspace `Close` re-hydrates `NOW SERVING` directly from server props (`currentPatient` + `Waiting: N`).
4. **Removed Multi-Step UI:**
   - Removed the intermediate `calledQueue` yellow cards (`dcc-called-queue-list`), `handleSeatTicket`, `handleStartConsultation`, and `Seat Patient` / `Start Consultation` / `Call Again` / `Return` buttons under `NEXT IN QUEUE` and `Today's Appointments`.
