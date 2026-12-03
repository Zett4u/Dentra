# 06 — Automated Regression Test Results

All checks below ran after the final edit on branch `fix/queue-appointment-clinical-workflow`.

## 1. Backend PHPUnit (`docker exec dentra-web php vendor/bin/phpunit`)
Executed suites:
- All 7 Queue suites under `tests/Feature/Queue/` (`QueueAppointmentWorkflowCorrectionTest`, `DccLiveQueueOperationsTest`, `SharedDccWorkflowVerificationTest`, `QueueManagementTest`, `QueueConcurrencySafetyTest`, `PublicWaitingScreenAndRoleParityTest`, `Slice3ReceptionAndDccParityTest`)
- `tests/Feature/Appointment/AppointmentLifecycleTest.php`
- `tests/Feature/Clinical/Role3DoctorDccAndClinicalSecurityTest.php`
- `tests/Feature/Clinical/ClinicalWorkspaceTest.php`

**Result:** `OK (92 tests, 624 assertions)` (0 failures, 0 skipped).

Covered assertions include:
- Walk-in `Call` -> direct `'current'` (`NOW SERVING`) + single open `PatientVisit` (`visit_id`) + chair occupied + removed from `waitingQueue`.
- Scheduled appointment `Call` -> direct `'current'`, linked `Appointment` set to `'seated'`, original `scheduled_dentist_user_id` preserved, single open `PatientVisit`.
- **Active Encounter Protection:** Calling another patient or clicking `Next Patient` while the doctor has an open same-day consultation returns HTTP 422 and preserves the open `PatientVisit`, `QueueTicket`, and chair session intact; queue advancement resumes cleanly once completed or reverted.
- Stale prior-date ticket (`DR2-20261202-001`) ignored cleanly (HTTP 200 on today's `Call`), while legitimate same-day active consultation conflict returns HTTP 422.
- Idempotent same-doctor re-call returns HTTP 200 without duplicate `PatientVisit`; competing doctor `Call` returns 422; cancelled ticket `Call` returns 422; cross-branch `Call` returns 403.
- Walk-in assign/unassign audit trail and cross-tenant patient record isolation.
- Encounter completion linking canonical `linked_appointment_id` without duplicate appointments and blocking double-completion (HTTP 409).

## 2. Frontend TypeScript, Vitest & Vite Build
- **TypeScript (`tsc --noEmit`):** Exit code `0` (0 errors).
- **Vitest (`vitest run`):** `11 passed (11)` test files, `88 passed (88)` tests, `0` errors (including `DccDirectCallWorkflow.test.tsx`, `AppointmentCalendar.test.tsx`, sidebar, and clinical workspace suites).
- **Vite Production Build (`vite build`):** Clean build (`3608 modules transformed`, exit code `0`).
