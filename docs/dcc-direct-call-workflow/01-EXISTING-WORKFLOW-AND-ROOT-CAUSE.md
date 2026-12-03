# 01 — Existing Workflow Audit & Root Cause Analysis

**Branch:** `fix/queue-appointment-clinical-workflow` (branched from `c8f15a3b6d7469041a5b2f8be4d0527fdbdcd3c6`)  
**Scope:** DCC queue `Call` / `Next Patient` direct promotion, HTTP 422 root cause, global collapsed sidebar default, walk-in doctor unassignment, and encounter follow-up calendar modal reuse.

## 1. Root Cause of Queue Call HTTP 422
- On local test data (`clinic_v2_testing`), calling Ticket #15 (`DR1-20261203-001`, `patient_id = 3`, `queue_date = 2026-12-03`) previously failed with HTTP 422:
  > `"Patient is already seated in an active consultation (Ticket DR2-20261202-001)."`
- **Cause:** `CallQueuePatientAction` and `ClaimNextQueuePatientAction` queried active `'current'` / `'seated'` tickets across **all dates** without scoping to the branch's current `queue_date` (`$today`) or verifying whether a linked `PatientVisit` was still `'open'`. A stale prior-day ticket (`DR2-20261202-001`, `queue_date = 2026-12-02`) permanently blocked same-patient queue progression on later days.

## 2. Root Cause of Intermediate `Called` Card in DCC
- An intermediate `called` / `seated` multi-step UI placed a yellow `Called` card under `NEXT IN QUEUE` with `Seat Patient`, `Start Consultation`, `Call Again`, and `Return` buttons while leaving `NOW SERVING` displaying `"No Active Patient in Consultation."`
- Per clinical workflow requirements, clicking **Call** or **Next Patient** must **immediately** promote the ticket to `status = 'current'` (**NOW SERVING**), remove it from **NEXT IN QUEUE**, open/link a single `PatientVisit`, and automatically open the patient's Clinical Workspace (`/app/clinical/encounters/{visitId}`).

## 3. Additional Workflow Deficiencies Corrected
1. **Sidebar Default:** Desktop sidebar read an unscoped `dentra_sidebar_open` persistent cookie, keeping the sidebar expanded on fresh logins.
2. **Walk-In Unassignment:** Reception and DCC lacked clean walk-in unassignment (`dentist_user_id: null` -> `'pending'`), and unassignment must never delete tickets or revoke authorized patient record access.
3. **Follow-Up Scheduling in Encounter Completion:** `CompleteVisitModal` rendered an inline date/time form instead of reusing `<CreateAppointmentModal />` (`POST /app/appointments`, `linked_appointment_id`).
