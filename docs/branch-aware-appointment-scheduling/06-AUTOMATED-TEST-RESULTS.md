# 06 — Automated Test Results

All checks below ran after the final application and test edits.

## Backend PHPUnit Verification (Targeted 9 Suites)

Executed via:

```bash
docker exec dentra-web php artisan test \
  tests/Feature/Appointment/BranchAppointmentCapacityTest.php \
  tests/Feature/Appointment/ConcurrentSchedulingSafetyTest.php \
  tests/Feature/Appointment/AppointmentSchedulingTest.php \
  tests/Feature/Appointment/CalendarPatientSearchAndHistoryTest.php \
  tests/Feature/Appointment/Slice2CalendarParityTest.php \
  tests/Feature/Appointment/RealtimeCalendarTest.php \
  tests/Feature/Appointment/AppointmentLifecycleTest.php \
  tests/Unit/Appointment/DentistAvailabilityScheduleResolutionTest.php \
  tests/Feature/Admin/BranchSourceOfTruthTest.php
```

Result: **126 passed (615 assertions)** in `93.41s` (exit code `0`).

| Suite | Passed |
| --- | --- |
| `Tests\Feature\Appointment\BranchAppointmentCapacityTest` | 10 |
| `Tests\Feature\Appointment\ConcurrentSchedulingSafetyTest` | 7 |
| `Tests\Feature\Appointment\AppointmentSchedulingTest` | 25 |
| `Tests\Feature\Appointment\CalendarPatientSearchAndHistoryTest` | 4 |
| `Tests\Feature\Appointment\Slice2CalendarParityTest` | 7 |
| `Tests\Feature\Appointment\RealtimeCalendarTest` | 37 |
| `Tests\Feature\Appointment\AppointmentLifecycleTest` | 24 |
| `Tests\Unit\Appointment\DentistAvailabilityScheduleResolutionTest` | 7 |
| `Tests\Feature\Admin\BranchSourceOfTruthTest` | 5 |

### Note on Pre-Existing Unrelated Failure Outside Targeted Run

When `tests/Feature/Appointment/BranchScheduleAvailabilityTest.php` (unchanged legacy suite from commit `fb31fa6`) was included in an earlier run, all 3 tests in that file failed with `TenantContext is required but has not been resolved` and `Unknown named parameter $tenantId` in `BranchScheduleAvailabilityTest.php:259` due to an older signature predating the current `TenantContext` / `CreateOpenTimeAppointmentAction` architecture.

## Frontend Verification (`task-23364`)

All frontend gates exited with code `0` after the final frontend edit:

1. **TypeScript Type Check**: `./node_modules/.bin/tsc --noEmit` — 0 errors.
2. **Vitest Unit & UI Integration**: 5 files / **45 tests passed** (`BranchCapacityAndBookingUi.test.tsx`, `AppointmentCalendar.test.tsx`, `AdminDashboard.test.tsx`, `ClinicalWorkspaceParity.test.tsx`, `Stage9UiShellRefinement.test.tsx`).
3. **Production Vite Bundle**: `./node_modules/.bin/vite build` — built cleanly in `34.78s`.
