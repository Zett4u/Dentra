# 07 — Exhaustive Combination & Acceptance Test Results

## Verified Test Runs (After Last Edit)

| Check Command | Scope | Result | Timing |
|---|---|---|---|
| `php -l` on all modified PHP files | Syntax check across Models, Services, Actions, Requests, Controllers, Tests | 0 syntax errors | Dec 4, 2026 |
| `docker exec dentra-web php artisan test ...` | 17 PHPUnit files (Unit + Feature + 2-worker & 4-worker `pcntl_fork` MySQL concurrency + same-name guard) | **178 passed (938 assertions)** | 225.79s |
| `./node_modules/.bin/tsc --noEmit` | Full TypeScript type check | **0 errors** | — |
| `./node_modules/.bin/vite build` | Production Vite bundle (3,610 modules) | **Built cleanly** | 22.86s |
| `./node_modules/.bin/vitest run --no-file-parallelism --testTimeout=15000 ...` | 8 UI test files (`BranchCapacityAndBookingUi`, `AppointmentCalendar`, `CalendarAppointmentDirectory`, `Phase96CalendarSmartPatientSearch`, `AppointmentsTabUX`, `CorporateWebsite`, `AdminDashboard`, `ClinicalWorkspaceParity`) | **8 files passed, 53 tests passed** | 47.83s |
| `node .../verify_calendar_playwright.mjs` | Live browser E2E on `http://localhost:8000` (`1440×900`, `1366×768`, `768×1024`, `390×844`) | **Passed** (0 console/page/5xx errors; synthetic rows #491 & #492 cancelled on cleanup) | — |

## Browser Acceptance Flows Verified on `http://localhost:8000`
1. **3-Hour Create & Duration Display (`1366×768`, `1440×900`, `390×844`):**
   - Selected `03:00 PM`, `04:00 PM`, `05:00 PM` → Preview showed `03:00 PM - 06:00 PM`, `3 hrs (180 min)`.
   - `POST /app/appointments` returned HTTP `201` (`duration_minutes: 180`, `time_label: "03:00 PM – 06:00 PM"`).
   - Desktop reload persisted appointment; QuickView showed `3 hrs (180 min)`.
   - Mobile `390×844` Agenda card showed `03:00 PM – 06:00 PM` and **`FIXED 3H`** (no `Fixed 1h`).
2. **Cross-Date Reschedule & Capacity Release (`768×1024`):**
   - Changing date from `2026-12-22` to `2026-12-23` preserved all 3 checked intervals (`15:00`, `16:00`, `17:00`) and `3 hrs (180 min)`.
   - `PATCH /app/appointments/{id}/reschedule` returned HTTP `200` (`duration_minutes: 180`, `scheduled_end_at: 2026-12-23 18:00:00`).
   - Day 1 capacity restored (`used: 0, remaining: 3`); Day 2 capacity decremented across `15:00`, `16:00`, `17:00` (`used: 1, remaining: 2`, `available: true` including same doctor `doc1`), leaving `12:00` untouched (`used: 0, remaining: 3`).
3. **Open-Time Booking (`390×844`):**
   - Tapped `Schedule Appointment` from `2026-12-22` empty agenda → preserved `2026-12-22`, selected `Open Time`, submitted → HTTP `201 Created` (`scheduling_type: "open_time"`).
4. **Global Branch Switch (`1440×900`):**
   - `POST /app/context/switch-branch` to Branch 2 returned HTTP `200`; reloaded Calendar badge showed `Branch: BGC Satellite Branch`, then switched back cleanly.

## Pre-Existing Unrelated Suites (Historical Baseline, Untouched)
- Earlier repository-baseline failures noted prior to these fixes in untouched suites (`tests/Feature/Appointment/BranchScheduleAvailabilityTest.php` and `resources/js/__tests__/Stage8MobileExperience.test.tsx`) were not part of the changed scheduling files and were not re-run after final edits.
- `tests/Feature/Notification/BranchReplyToAndEmailWorkflowsTest.php:203` failed on `Carbon::now()->addDays(2)` when today is Friday Dec 4, 2026 (`+2 days = Sunday Dec 6`, closed on default Mon–Sat schedule).
