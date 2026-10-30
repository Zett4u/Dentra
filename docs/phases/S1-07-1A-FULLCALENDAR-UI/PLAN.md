# DENTRA V2 — Phase S1-07.1A Implementation Plan

### 1. Stage 1 — Dependency & Architecture Verification
- Verify Git state: Branch `feature/s1-07-1a-fullcalendar-premium-ui` branched off `ba8d238`.
- Install `@fullcalendar/react` v7.1.3 and `temporal-polyfill` v1.0.6.
- Verify MIT licenses and npm vulnerability audit (0 vulnerabilities).
- Audit bundle size impact with Vite.

### 2. Stage 2 — Backend Event Feed & Date-Range Querying
- Add `/app/calendar/events` JSON endpoint in `routes/web.php` and `AppointmentCalendarController`.
- Implement bounded date-range logic (with 7-day padding for month view transitions).
- Enforce `Cache-Control: no-store, private` headers and sanitize event titles from unencrypted PHI.
- Add PHPUnit feature test for JSON events feed.

### 3. Stage 3 — Component Hierarchy & CSS Reconstruction
- Create `resources/css/clinic-calendar.css` mapping FullCalendar v7 Classic theme classes to Legacy V1 tokens.
- Build modular React 19 components:
  - `Components/ClinicCalendar.tsx` (FullCalendar v7 engine).
  - `Components/CalendarToolbar.tsx` (Google Calendar navigation & view switcher).
  - `Components/AppointmentEvent.tsx` (custom event rendering with status colors).
  - `Components/AppointmentQuickView.tsx` (Google Calendar detail popover).
  - `Components/CalendarLegend.tsx` (status chips footer).
  - `Calendar.tsx` (page orchestration and modal coordination).

### 4. Stage 4 — Quality Gate & Automated Verification
- Run Pint on all modified PHP files.
- Run `npx tsc --noEmit` and `npm run lint`.
- Update Vitest component suite for view switching, practitioner filtering, and quick-view popover.
- Run Playwright E2E browser tests across Desktop (1440x900), Tablet (768x1024), and Mobile (390x844).
- Capture all 12 synthetic screenshot artifacts.
- Run full cumulative regression suites (PHPUnit 291 passed, Vitest 20 passed, Playwright 6 passed).
