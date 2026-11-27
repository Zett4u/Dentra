# DENTRA V2 — Phase 9.4 Branch Schedule, Doctor Hours & Appointment Availability Report

**Branch:** `development/module-3`  
**Environment:** Local development only (`clinic_v2_testing` / `dentra-web`)  
**Status:** Implementation & live Branch A/B verification **PASS**; DB-migrating PHPUnit feature tests **BLOCKED** by local MySQL `1419` trigger privilege limit.

---

## 1. Root Causes Identified

Tracing from Branch Management persistence through Calendar/Booking UI and backend availability validation exposed six disconnects:

1. **Hardcoded `09:00–17:00` Fallback in Backend Scheduling Services/Actions:**  
   `DentistAvailabilityService` and `RescheduleAppointmentAction` fell back to `'09:00:00'–'17:00:00'` (`$dayCode !== 'sun'`) whenever a doctor had no custom `DentistSchedule` row (and applied a hidden `12:00–13:00` lunch break). Since `dentist_schedules` was empty in the active clinic dataset, configured branch hours such as `10:00–18:00` or `08:00–17:00` were ignored.
2. **Legacy String Branch Operating Hours Ignored:**  
   `Branch::getStructuredOperatingHours()` only read array keys under `$operatingHours['mon']` and ignored legacy string summaries (e.g. `"Mon–Fri • 10:00 AM – 7:00 PM"` on Branch #2), falling back to default `Mon–Sat 09:00–18:00`.
3. **Unenforced Branch Operating Hours in Open-Time Bookings:**  
   `CreateOpenTimeAppointmentAction` blocked `past_date` but did not reject `BRANCH_CLOSED_ON_DAY`, `DENTIST_OFF_DUTY`, or non-overlapping `OUTSIDE_BRANCH_OPERATING_HOURS`.
4. **Hardcoded `08:00–18:00` Calendar Grid & `09:00` Default Slot:**  
   `HandleInertiaRequests` did not expose `structured_hours` on `branch` / `available_branches`, and `Calendar.tsx` / `ClinicCalendar.tsx` rendered static `08:00–18:00` hours and defaulted mobile/FAB clicks to `09:00:00`.
5. **Stale Modal State, UTC Today Calculation & Missing Reason Feedback:**  
   `CreateAppointmentModal.tsx` computed `today` in UTC rather than `branchTimezone`, did not include active `branch.id` in slot-fetch dependencies, did not clear stale slots on branch/date changes or display closed/off-duty reason strings from `/app/calendar/slots`, and left `Save Appointment` active when a branch was closed.
6. **Doctor Schedule Modal Hardcoded Initialization:**  
   `DentistScheduleModal.tsx` initialized new branch doctor schedules with `09:00–17:00` defaults instead of inheriting the selected branch's `structured_hours`.

---

## 2. Implemented Changes

### Backend

- [Branch.php](file:///home/zendrick/projects/Clinic/app/Models/Branch.php): Updated `getStructuredOperatingHours()` (including `getRawOriginal` / attribute fallback) and added `parseLegacyHoursSummary()` so legacy operating-hours summaries parse into the 7-day structured format.
- [DentistAvailabilityService.php](file:///home/zendrick/projects/Clinic/app/Domains/Appointment/Services/DentistAvailabilityService.php): Added `resolveEffectiveDaySchedule(?Branch $branch, ?DentistSchedule $schedule, string $dayCode)` returning effective start/end (`Branch Operating Hours ∩ Doctor Hours`, or inheriting branch hours and open state when `$schedule === null`), normalized break windows (including branch break intervals), and explicit unavailability reasons (`branch_closed`, `off_duty`, `outside_branch_hours`, `on_leave`); updated `getAvailableSlots()` to return `branch_timezone`, `slot_duration_minutes`, and `effective_hours`.
- [CreateAppointmentAction.php](file:///home/zendrick/projects/Clinic/app/Domains/Appointment/Actions/CreateAppointmentAction.php), [CreateOpenTimeAppointmentAction.php](file:///home/zendrick/projects/Clinic/app/Domains/Appointment/Actions/CreateOpenTimeAppointmentAction.php), [RescheduleAppointmentAction.php](file:///home/zendrick/projects/Clinic/app/Domains/Appointment/Actions/RescheduleAppointmentAction.php): Refactored schedule enforcement onto `DentistAvailabilityService::resolveEffectiveDaySchedule()`, enforcing closed-day (`BRANCH_CLOSED_ON_DAY`), off-duty (`DENTIST_OFF_DUTY`), leave (`DENTIST_ON_LEAVE`), and operating-hours (`OUTSIDE_BRANCH_OPERATING_HOURS`) across fixed-slot, open-time, and reschedule flows.
- [HandleInertiaRequests.php](file:///home/zendrick/projects/Clinic/app/Http/Middleware/HandleInertiaRequests.php): Selected `operating_hours` and exposed `structured_hours` on shared `branch` and `available_branches` props.

### Frontend & Types

- [inertia.ts](file:///home/zendrick/projects/Clinic/resources/js/types/inertia.ts): Added `BranchStructuredDay` and `structured_hours` to `BranchSharedContext`.
- [ClinicCalendar.tsx](file:///home/zendrick/projects/Clinic/resources/js/Pages/Appointments/Components/ClinicCalendar.tsx) & [Calendar.tsx](file:///home/zendrick/projects/Clinic/resources/js/Pages/Appointments/Calendar.tsx): Derived FullCalendar `slotMinTime`, `slotMaxTime`, `businessHours`, and `getBranchDefaultSlotForDate()` from `branch.structured_hours`.
- [CreateAppointmentModal.tsx](file:///home/zendrick/projects/Clinic/resources/js/Pages/Appointments/CreateAppointmentModal.tsx): Computed `today` in branch timezone, added `activeBranchId` to slot-fetch dependencies, cleared stale slots before fetch, surfaced `UNAVAILABLE_REASON_MESSAGES`, guarded `handleSubmit`, and disabled `Save Appointment` when no fixed slots are available due to a closed/off-duty/leave reason.
- [DentistScheduleModal.tsx](file:///home/zendrick/projects/Clinic/resources/js/Components/Admin/DentistScheduleModal.tsx): Added `buildDefaultScheduleForBranch()` so creating a new doctor schedule inherits the selected branch's `structured_hours`.

---

## 3. Automated Verification Results

| Check | Scope | Result | Notes |
| :--- | :--- | :--- | :--- |
| TypeScript (`./node_modules/.bin/tsc --noEmit`) | Entire frontend TS project | **PASS** | `0` errors |
| Production build (`./node_modules/.bin/vite build`) | Vite client assets | **PASS** | Built cleanly after last app code edit (`CreateAppointmentModal.tsx`) |
| Vitest (`./node_modules/.bin/vitest run --no-cache --maxWorkers=2 --testTimeout=15000`) | All **44** test files (**310** tests) | **PASS** | Includes new tests in [AppointmentCalendar.test.tsx](file:///home/zendrick/projects/Clinic/resources/js/__tests__/AppointmentCalendar.test.tsx) and [ClinicAdminConsolidation.test.tsx](file:///home/zendrick/projects/Clinic/resources/js/__tests__/ClinicAdminConsolidation.test.tsx) |
| PHP syntax lint (`php -l`) | All 6 modified PHP files + 2 test files | **PASS** | `0` syntax errors |
| PHPUnit Unit (`./vendor/bin/phpunit tests/Unit/Appointment/DentistAvailabilityScheduleResolutionTest.php`) | Pure unit schedule resolution & legacy summary parsing | **PASS** | **7/7** tests, **28** assertions |
| PHPUnit Feature (`./vendor/bin/phpunit tests/Feature/Appointment/BranchScheduleAvailabilityTest.php`) | Full DB-migrating `RefreshDatabase` feature suite | **BLOCKED** | MySQL error `1419`: binary logging enabled without `SUPER` / `log_bin_trust_function_creators` when executing pre-existing trigger migration `2026_11_25_000002_enforce_immutable_central_auth_origin_trigger.php:28` in `clinic_v2_phpunit_test` |

---

## 4. Live Browser & Backend Proof (Isolated Synthetic Branches A vs B)

Verified against `http://127.0.0.1:8000` with temporary synthetic branches on `tenant_id = 1` (Branch A `10:00–18:00` Mon–Sat; Branch B `08:00–17:00` Mon–Fri, Sat/Sun closed; doctor with no custom `DentistSchedule`):

- **Branch A (`10:00–18:00`) Monday `2026-12-07`:**
  - `GET /app/calendar/slots` returned `['10:00:00', '11:00:00', '12:00:00', '13:00:00', '14:00:00', '15:00:00', '16:00:00', '17:00:00']` (excluded `08:00` and `09:00`).
  - `POST /app/appointments` bypassing `selected_slot: '08:00:00'` returned HTTP `409` (`OUTSIDE_BRANCH_OPERATING_HOURS`).
- **Branch B (`08:00–17:00`, Sat closed) Monday `2026-12-07` & Saturday `2026-12-12`:**
  - `GET /app/calendar/slots` for Monday returned `['08:00:00', '09:00:00', '10:00:00', '11:00:00', '12:00:00', '13:00:00', '14:00:00', '15:00:00', '16:00:00']` (excluded `17:00`).
  - `GET /app/calendar/slots` for Saturday returned `is_working_day: false`, `reason: 'branch_closed'`, `count: 0`.
  - `POST /app/appointments` with `scheduling_type: 'open_time'` on closed Saturday returned HTTP `409` (`BRANCH_CLOSED_ON_DAY`).
  - Modal closed-day UI displayed `This branch is closed on the selected date.` with `Save Appointment` disabled.
- **Screenshots Captured (artifact directory):**
  - `p94-screenshots/branch-a-week-grid.png`
  - `p94-screenshots/branch-a-modal-slots.png`
  - `p94-screenshots/branch-b-week-grid.png`
  - `p94-screenshots/branch-b-modal-slots.png`
  - `p94-screenshots/branch-b-closed-saturday.png`

---

## 5. Data Safety Confirmation

- Temporary synthetic Branches (`8`, `9`) and temporary synthetic Patient (`14`) + memberships/assignments were deleted after verification (`branch_ids` restored to `[2, 1, 3]`, `patient_ids_gt12 = []`).
- Patient ID `12` (`patient12_exists = true`) and all pre-existing real/test records were preserved untouched.
