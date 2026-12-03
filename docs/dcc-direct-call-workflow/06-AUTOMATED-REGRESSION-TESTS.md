# 06 — Automated Regression Test Results

All checks below ran after the final edit on branch `fix/queue-appointment-clinical-workflow`.

## 1. Backend PHPUnit (`docker exec dentra-web php vendor/bin/phpunit`)
Executed suites:
- `tests/Feature/Queue/QueueAppointmentWorkflowCorrectionTest.php`
- `tests/Feature/Queue/DccLiveQueueOperationsTest.php`
- `tests/Feature/Queue/SharedDccWorkflowVerificationTest.php`
- `tests/Feature/Queue/QueueManagementTest.php`
- `tests/Feature/Clinical/Role3DoctorDccAndClinicalSecurityTest.php`

**Result:** `OK (34 tests, 347 assertions)` (0 failures, 0 skipped).

Covered assertions include:
- Walk-in `Call` -> direct `'current'` (`NOW SERVING`) + single open `PatientVisit` (`visit_id`) + chair occupied + removed from `waitingQueue`.
- Scheduled appointment `Call` -> direct `'current'`, linked `Appointment` set to `'seated'`, original `scheduled_dentist_user_id` preserved, single open `PatientVisit`.
- `Next Patient` (`POST /app/queue/call-next`) -> direct `'current'`, concludes prior active ticket cleanly, returns `visit_id` + `patient_id`.
- Stale prior-date ticket (`DR2-20261202-001`) ignored cleanly (HTTP 200 on today's `Call`), while legitimate same-day active consultation conflict returns HTTP 422.
- Idempotent same-doctor re-call returns HTTP 200 without duplicate `PatientVisit`; competing doctor `Call` returns 422; cancelled ticket `Call` returns 422; cross-branch `Call` returns 403.
- Walk-in assign/unassign audit trail and cross-tenant patient record isolation.
- Encounter completion linking canonical `linked_appointment_id` without duplicate appointments and blocking double-completion (HTTP 409).

## 2. Frontend TypeScript, Vitest & Vite Build
- **TypeScript (`tsc --noEmit`):** Exit code `0` (0 errors).
- **Vitest (`vitest run`):** `10 passed (10)` test files, `70 passed (70)` tests, `0` errors:
  - `DccDirectCallWorkflow.test.tsx`
  - `Phase1AccountMenuAndSidebar.test.tsx`
  - `Phase2SidebarRedesign.test.tsx`
  - `Stage9UiShellRefinement.test.tsx`
  - `ClinicAdminConsolidation.test.tsx`
  - `ClinicalWorkspaceParity.test.tsx`
  - `ProcedureCatalogAndDccModalParity.test.tsx`
  - `LegacyParityRemediationStage3.test.tsx`
  - `Stage6HardeningRegression.test.tsx`
  - `DoctorAccountParity.test.tsx`
- **Vite Production Build (`vite build`):** Clean build (`3608 modules transformed`, exit code `0`).
