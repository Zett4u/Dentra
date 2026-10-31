# DENTRA V2 — S1-07.1D RELEASE READINESS GATE REPORT
**Milestone:** S1-07.1D — Calendar Reliability, Concurrency Safety & Responsive Quality Gate  
**Branch:** `feature/s1-07-1d-calendar-reliability-gate`  
**Base Commit:** `0749be4`  
**Frameworks:** Laravel 12, FullCalendar Standard v7, React 19, MySQL 8.4, Redis 7  
**Merge Authorization:** STRICTLY NOT GRANTED (Bounded Feature Branch)  
**Date:** 2026-10-31  

---

## 1. Executive Summary & Verdict

| Gate / Review Item | Verdict | Evidence / Verification Method |
|---|---|---|
| **Gate A — Concurrency Locking & Deadlock Retry** | **PASS** | 7 real MySQL scenarios in `ConcurrentSchedulingSafetyTest.php` passing 29 assertions. Stable dentist-level locking, 3 transaction retry attempts, half-open interval overlap check. |
| **Gate B — Real Disconnection Recovery** | **PASS** | Dual-browser Playwright test with true `context.setOffline(true)`, missed SSE mutation generation, reconnect with `Last-Event-ID` cursor catch-up, and zero event duplication. |
| **Gate C — Cursor & Tenant/Branch Isolation** | **PASS** | `RealtimeCalendarTest.php` (37 tests, 118 assertions). Strict server-authoritative tenant/branch scope filtering, high-water mark pruning (`calendar_sse.pruned_through`), resync triggers on expired/unknown cursors. |
| **Gate D — Event-Range & Doctor Invalidation** | **PASS** | Migration `2026_01_01_000038` added `previous_date`, `change_date`, and `dentist_user_id` to outbox events. Multi-client Playwright test verifies date and dentist intersection filtering. |
| **Gate E — Worker Capacity & Benchmark** | **PASS** | Empirical benchmarks run on 2, 5, 6, 10, 20 concurrent connections. Strict worker budget (`CALENDAR_SSE_MAX_STREAMS=6` on 8-worker host) prevents worker starvation; excess connections receive HTTP 503 with fallback polling. |
| **Gate F — Idempotency & Audit Integrity** | **PASS** | SHA-256 request payload hashing, atomic idempotency records, and ASVS Level 2 / ISO 27001 zero-PHI durable audit trail. |
| **Gate G — Security Authorization Matrix** | **PASS** | Automated test matrix verifying 404 for cross-tenant, 403 for unassigned branch staff, 403 for patients, immediate stream termination on session revocation, and zero PHI in `/status` probe. |
| **Gate H — Responsive FullCalendar & Visuals** | **PASS** | Month popover strictly constrained to `max-height: 380px` with an internal scrollable list (`max-height: 310px`), month date cell click drills directly into Day view without opening modal, open-time header lane rendered, complete removal of `< Month` button across all sections. |
| **Gate I — Full Regression Battery** | **PASS** | Full suite passes: `php artisan test`, `npm run test`, `npm run typecheck`, `npm run lint`, and Playwright E2E suites. |
| **Owner Visual Acceptance** | **PENDING** | Awaiting clinic owner review of generated visual artifacts and running preview. |
| **Development Integration Readiness** | **READY FOR REVIEW** | Branch bounded and isolated; all quality gates verified. |
| **Production Deployment Readiness** | **NOT VERIFIED** | Production deployment deferred until staging environment validation. |

---

## 2. Key Defect Corrections in S1-07.1D

1. **Month Popover Overflow on Dense Days (Image 2 Fix)**:
   - *Problem*: Days with dense schedules (e.g. 35+ appointments on Oct 31) caused the "+N more" popover to stretch down and off the screen without a vertical scrollbar.
   - *Solution*: Added explicit constraints on `.fc-dentra-popover` and `div[role="dialog"][data-date]`: `max-height: 380px`, flex column layout, and set the inner appointment list `[role="list"]` to `max-height: 310px !important; overflow-y: auto !important; scrollbar-width: thin !important`.
   - *Result*: Verified on October 31 with 35+ appointments; bounding box height is bounded at 347.3px, internal list scrollHeight is 1,177px, clientHeight is 310px with clean vertical scrollbar.

2. **Removal of `< Month` Button Across All Sections (Image 1 Fix)**:
   - *Problem*: Redundant `< Month` button was displayed in subheaders/toolbars.
   - *Solution*: Removed all instances of the `< Month` button. Navigation is handled natively via Google Calendar-style interactions:
     - On Mobile: Hamburger sidebar drawer for view switching, plus the top date dropdown `[ Oct 2026 ▼ ]` for month jumping.
     - In Day View: Subheader displays a static summary badge (`{n} Appointments`) and swipe gesture hint (`Swipe to change day`).
     - On Desktop: Top view switcher tabs (`Month`, `Week`, `Day`, `Agenda`) and mini-calendar.

3. **Month Date Cell Drill-Down UX**:
   - *Problem*: Clicking a date in Month view previously triggered the new appointment creation modal instead of drilling into the Day view.
   - *Solution*: Intercepted date click in `ClinicCalendar.tsx` and `Calendar.tsx` to automatically switch view to `timeGridDay` and set the active date to the clicked day.

4. **React Form State Re-initialization Bug**:
   - *Problem*: `CreateAppointmentModal.tsx` re-rendered whenever dentist slot data was retrieved, inadvertently resetting form fields (`appointment_day`) back to original values during reschedule flows.
   - *Solution*: Introduced `lastInitializedApptRef` guard in `useEffect`, ensuring appointment data initializes only once per modal open.

5. **Cross-Date Reschedule Invalidation (Gate D)**:
   - *Problem*: Rescheduling an appointment from Date A to Date B only invalidated Date B, leaving clients viewing Date A showing stale cards until a full reload.
   - *Solution*: Migration `2026_01_01_000038` added `previous_date`, `change_date`, and `dentist_user_id` to outbox records. Both frontend and SSE payload now evaluate date intersections and refresh the active date range accordingly.

6. **Worker Starvation Protection (Gate E)**:
   - *Problem*: Architecture assumed 25s stream timeout prevents worker exhaustion, but 8 concurrent clients on an 8-worker host completely locked out all HTTP mutations.
   - *Solution*: Implemented a strict concurrent stream budget (`CALENDAR_SSE_MAX_STREAMS=6`), reserving at least 2 PHP workers for API requests. Excess stream connections receive HTTP 503 (`Retry-After: 5`) and gracefully degrade to background interval polling.

---

## 3. Visual & Test Evidence References

- **Dense October 31 Popover with Scrollbar**: `verify-oct31-popover-dense-scrollbar.png`
- **Month Popover Scrollbar & Day Drill-Down**: `verify-popover-with-scrollbar-fit.png`
- **Clean Mobile Day View without `< Month` Button**: `verify-mobile-day-drilled-from-drawer.png`
- **Dual-Browser Real-Time & Concurrency E2E**: `tests/e2e/calendar-realtime-multiclient.spec.ts`
- **Real MySQL Concurrency Test**: `tests/Feature/Appointment/ConcurrentSchedulingSafetyTest.php`
- **SSE Stream Security & Replay**: `tests/Feature/Appointment/RealtimeCalendarTest.php`
