# 05 — Automated Regression Test Results

## TypeScript & Production Build
- `./node_modules/.bin/tsc --noEmit`: **PASS** (0 errors)
- `./node_modules/.bin/vite build`: **PASS** (`✓ built in 26.44s`)

## Frontend Unit & Parity Suites (Vitest)
Command:
```bash
./node_modules/.bin/vitest run \
  resources/js/__tests__/PatientHeaderResponsiveName.test.tsx \
  resources/js/__tests__/PatientOverviewFinancialParity.test.tsx \
  resources/js/__tests__/PatientWorkspaceTabsNavigation.test.tsx \
  resources/js/__tests__/PatientDirectoryDualView.test.tsx \
  resources/js/__tests__/DccDirectCallWorkflow.test.tsx \
  resources/js/__tests__/ClinicalWorkspaceParity.test.tsx \
  resources/js/__tests__/MobileClinicalWorkspaceRefinement.test.tsx \
  resources/js/__tests__/UnifiedClinicalWorkspaceArchitecture.test.tsx \
  resources/js/__tests__/Phase72ClinicalStatusDecoupling.test.ts \
  resources/js/__tests__/HomeRoleExperiences.test.tsx \
  resources/js/__tests__/ConsultationHistoryParity.test.tsx
```
Result: **11 Test Files Passed, 60 Tests Passed (0 failed)** — including new assertions in `PatientHeaderResponsiveName.test.tsx` validating `In Chair`, `Waiting · <code>`, and `Not In Chair` transitions.

## Backend Feature Suites (PHPUnit)

### 1. Queue & Overnight Lifecycle Suites (`20 passed, 227 assertions`)
Command: `docker exec dentra-web php artisan test tests/Feature/Queue/OvernightEncounterLifecycleTest.php tests/Feature/AsyncOperations/AsyncPasswordResetAndQueueReconciliationTest.php tests/Feature/Queue/QueueAppointmentWorkflowCorrectionTest.php tests/Feature/Queue/DccLiveQueueOperationsTest.php`
- `OvernightEncounterLifecycleTest`: **3 passed** (Scenarios 1–8: same-day active workflow, overnight recovery of unfinished open encounters without data fabrication, idempotent repeat execution, preserved clinical notes/ledger, multi-tenant & timezone branch isolation, completed encounter preservation, active same-day protection, next-day check-in & fresh encounter creation)
- `AsyncPasswordResetAndQueueReconciliationTest`: **2 passed**
- `QueueAppointmentWorkflowCorrectionTest`: **4 passed**
- `DccLiveQueueOperationsTest`: **11 passed**

### 2. Clinical, Appointment & Security Suites (`77 passed, 569 assertions; 2 pre-existing unrelated failures`)
Command: `docker exec dentra-web php artisan test tests/Feature/Clinical/ tests/Feature/Appointment/CalendarPatientSearchAndHistoryTest.php tests/Feature/Security/Stage6HardeningRegressionTest.php`
- Passed: `ClinicalEncounterParityTest` (9), `ClinicalWorkspaceTest` (8), `DoctorHonorificDeduplicationTest` (1), `OdontogramTest` (7), `PatientWorkspaceBillingSyncTest` (6), `Phase4IntegrationRegressionsTest` (2), `Phase72WorkflowAndStandaloneActivityTest` (4), `ProcedureTemplateCatalogTest` (4), `Role3DoctorDccAndClinicalSecurityTest` (7), `Slice4ClinicalWorkspaceParityTest` (9), `VisitCompletionTest` (8), `CalendarPatientSearchAndHistoryTest` (2), `Stage6HardeningRegressionTest` (10).
- Pre-existing unrelated test failures in `PatientWorkspaceAndDccIntegrationTest`: `CompleteClinicalEncounterAction.php:103` (`Only a verified dentist may complete a clinical encounter`) and `PatientWorkspaceAndDccIntegrationTest.php:330` (`CheckInQueueTicketAction::execute()` type mismatch in existing fixture). Neither `CompleteClinicalEncounterAction`, `CheckInQueueTicketAction`, nor `PatientWorkspaceAndDccIntegrationTest` was modified by this branch.
