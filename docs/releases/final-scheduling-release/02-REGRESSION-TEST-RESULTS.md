# 02 — Pre-Release Regression Test Results

**Execution Date:** 2026-12-04 (`+08:00`)  
**Environment:** Local Docker (`dentra-web` PHP 8.3 + MySQL `dentra-s0-mysql`) & Host Node (TypeScript / Vitest / Vite / Playwright)

---

## 1. PHP Syntax Validation (`php -l`)

Executed inside `dentra-web` across all 12 modified/new PHP files:

- `app/Models/Appointment.php` — 0 syntax errors
- `app/Domains/Appointment/Actions/CreateAppointmentAction.php` — 0 syntax errors
- `app/Domains/Appointment/Actions/CreateOpenTimeAppointmentAction.php` — 0 syntax errors
- `app/Domains/Appointment/Actions/RescheduleAppointmentAction.php` — 0 syntax errors
- `app/Domains/Appointment/Services/BranchCapacityService.php` — 0 syntax errors
- `app/Domains/Appointment/Services/DentistAvailabilityService.php` — 0 syntax errors
- `app/Domains/Patient/Services/PatientProfileService.php` — 0 syntax errors
- `app/Http/Controllers/Web/AppointmentCalendarController.php` — 0 syntax errors
- `app/Http/Requests/RescheduleAppointmentRequest.php` — 0 syntax errors
- `app/Http/Requests/StoreAppointmentRequest.php` — 0 syntax errors
- `tests/Feature/Appointments/AppointmentCapacityAndDurationTest.php` — 0 syntax errors
- `tests/Feature/Notification/BranchReplyToAndEmailWorkflowsTest.php` — 0 syntax errors

---

## 2. Phase 3 Fix — Sunday Operating Schedule Test (`BranchReplyToAndEmailWorkflowsTest.php`)

- **Root Cause:** `BranchReplyToAndEmailWorkflowsTest.php:202` computed `$day = Carbon::now('Asia/Manila')->addDays(2)->toDateString()`. On Friday Dec 4, 2026, `+2 days` resolved to **Sunday Dec 6, 2026**, where `$this->branch` (`operating_hours: ['timezone' => 'Asia/Manila']`, default Mon–Sat schedule) is closed and correctly returns `409 BRANCH_CLOSED_ON_DAY`.
- **Fix Applied:**
  1. Advanced `$targetDate` by `+1 day` when `$targetDate->isSunday()` in `test_calendar_create_and_reschedule_dispatch_branch_reply_to_reschedule_copy_and_manila_time_label` so email/Manila/reschedule assertions run deterministically on a branch operating day without modifying production branch defaults.
  2. Added `test_default_branch_schedule_rejects_sunday_closed_day_booking` explicitly asserting Sunday closed-day rejection (`HTTP 409`, `error: "BRANCH_CLOSED_ON_DAY"`).
- **Result (`docker exec dentra-web php artisan test tests/Feature/Notification/BranchReplyToAndEmailWorkflowsTest.php`):** **5 passed (30 assertions)**, exit code `0`.

---

## 3. PHPUnit Regression Run (20 Suites)

Command executed (`docker exec dentra-web php artisan test ...` across 20 scheduling, branch capacity, concurrency, admin branch/timezone, notification, doctor honorific, queue, and unit suites):

- **19 / 20 suites completely passed: 184 tests passed (1,012 assertions)**
  - `Tests\Feature\Appointments\AppointmentCapacityAndDurationTest` — 7/7 passed (includes multi-hour boundaries 1h–5h, exhaustive mixed-duration combinations, status lifecycle rules, branch isolation, 2-worker & 4-worker `pcntl_fork` MySQL concurrency races, and same-name same-hour conflict protection)
  - `Tests\Feature\Appointment\AppointmentConfirmationLoopTest` — passed
  - `Tests\Feature\Appointment\AppointmentLifecycleTest` — passed (includes forked concurrent cancel vs reschedule)
  - `Tests\Feature\Appointment\AppointmentSchedulingTest` — passed
  - `Tests\Feature\Appointment\AutomatedAppointmentReminderTest` — passed
  - `Tests\Feature\Appointment\BranchAppointmentCapacityTest` — passed
  - `Tests\Feature\Appointment\CalendarPatientSearchAndHistoryTest` — passed
  - `Tests\Feature\Appointment\ConcurrentSchedulingSafetyTest` — passed
  - `Tests\Feature\Appointment\OpenTimeAppointmentTest` — passed
  - `Tests\Feature\Appointment\RealtimeCalendarTest` — passed
  - `Tests\Feature\Appointment\Slice2CalendarParityTest` — passed
  - `Tests\Feature\Appointment\WalkInIntakeTest` — passed
  - `Tests\Feature\Admin\BranchSourceOfTruthTest` — passed
  - `Tests\Feature\Admin\ClinicAdminConsolidationAndTimezoneTest` — passed
  - `Tests\Feature\Notification\BranchReplyToAndEmailWorkflowsTest` — 5/5 passed (30 assertions)
  - `Tests\Feature\Clinical\DoctorHonorificDeduplicationTest` — passed
  - `Tests\Feature\Queue\DccLiveQueueOperationsTest` — 11/11 passed
  - `Tests\Unit\Appointment\DentistAvailabilityScheduleResolutionTest` — 7/7 passed
  - `Tests\Unit\UserFormatDoctorNameTest` — 1/1 passed

### Pre-Existing Untouched Baseline Failures Documented Separately

1. `tests/Feature/Appointment/BranchScheduleAvailabilityTest.php` (3 failed): Stale test file calling `CreateOpenTimeAppointmentAction::execute(tenantId: ...)` with removed named parameter `$tenantId` and missing `TenantContext` setup before `Patient` factory creation.
2. `tests/Feature/Clinical/PatientWorkspaceAndDccIntegrationTest.php` (2 failed): Stale untouched integration test calling `CheckInQueueTicketAction::execute($int, ...)` (now expects `array $data`) and `CompleteClinicalEncounterAction` as non-verified dentist.

---

## 4. TypeScript, Vitest & Vite Build (Post-Final Edit)

- `./node_modules/.bin/tsc --noEmit`: **0 errors**, exit code `0`.
- `./node_modules/.bin/vite build`: **3,611 modules transformed**, clean production bundle in `17.35s`, exit code `0`.
- `./node_modules/.bin/vitest run --no-file-parallelism --testTimeout=15000 ...` across 12 targeted UI files:
  - **12 / 12 files passed, 88 / 88 tests passed**:
    `AppointmentsTabUX.test.tsx`, `ClinicalWorkspaceParity.test.tsx`, `UnifiedClinicalWorkspaceArchitecture.test.tsx`, `MobileClinicalWorkspaceRefinement.test.tsx`, `ClinicPackagesAndInstallmentsParity.test.tsx`, `BranchCapacityAndBookingUi.test.tsx`, `AppointmentCalendar.test.tsx`, `CalendarAppointmentDirectory.test.tsx`, `Phase96CalendarSmartPatientSearch.test.tsx`, `PatientOverviewFinancialParity.test.tsx`, `Phase95WorkspaceFinancialAndQueueHardening.test.tsx`, `DentistVerificationRemediation.test.tsx`.
  - Earlier baseline note: `Stage8MobileExperience.test.tsx` (`13/14` passed; `1` untouched pre-existing failure on `MobilePatientCard.tsx` expecting `min-h-[44px]` while component uses `min-h-[40px]`).
- `./node_modules/.bin/eslint` on newly created/modified helpers & components (`appointmentDuration.ts`, `OverviewFinancialSummaryCards.tsx`, `PersistentPatientHeader.tsx`, `CredentialReviewCard.tsx`, `LedgerTab.tsx`, `Dashboard.tsx`, `AppointmentsTabUX.test.tsx`): 0 new lint errors (pre-existing errors remain untouched on legacy lines in `Calendar.tsx`, `Workspace.tsx`, `CommandCenter.tsx`, `OverviewTab.tsx`).
