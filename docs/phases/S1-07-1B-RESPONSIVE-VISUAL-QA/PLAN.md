# S1-07.1B — Master Responsive Visual QA & Security Containment Gate: Plan

## 1. Execution Sequence
1. **Phase 0 — Legacy V1 Data-Safety Containment (`SEC-V1-001`):**
   - Stop `projectclinic_legacy_web` (`127.0.0.1:8090`).
   - Run aggregate metadata-only classification on `clinic_db` (zero PII rows queried).
   - Revoke `dentra_tester` grants on `clinic_db.*` and verify `SHOW GRANTS`.
   - Move all Legacy V1 screenshots, scripts, and markdown out of worktree and active artifacts into `chmod 700` quarantine directory.
2. **Phase 1 — Branch & Checkpoint Setup:**
   - Verify branch SHAs (`sprint0/audit-and-foundation` = `946da52`, `feature/s1-07-1-appointment-foundation` = `ba8d238`, `feature/s1-07-1a-fullcalendar-premium-ui` = `6278440`).
   - Create git bundle backup and checkout `feature/s1-07-1b-responsive-visual-quality`.
3. **Phase 2 — Defect Discovery & Targeted Code Fixes (`CAL-UI-001` through `CAL-UI-009`):**
   - Fix FullCalendar v7 `slotMinHeight={64}` and `eventMinHeight={52}` in `ClinicCalendar.tsx`.
   - Add dedicated `listWeek` Agenda horizontal layout in `AppointmentEvent.tsx`.
   - Refactor `CalendarToolbar.tsx` for `<768px` full-width header title and single `btnNewAppointment`.
   - Replace non-matching FullCalendar v6 CSS selectors and invalid `--fc-classic-border` shorthand in `clinic-calendar.css`.
   - Wire time-slot click pre-selection (`defaultSlot`), Escape key dismissal, focus restoration, `/app/calendar/slots` and `/app/calendar/events` error alerts, WCAG AA contrast fixes, and remove external Google Fonts CSP violation from `app.blade.php`.
4. **Phase 3 — Automated Test & Responsive Matrix Verification:**
   - Run `npm run typecheck`, `npm run lint`, `npx vitest run`, `npm run build`, `pint --test`, `php artisan test`, `npm audit`, and `composer audit`.
   - Execute `tests/e2e/calendar-responsive-visual-qa.spec.ts` and `tests/e2e/appointment-scheduling.spec.ts`.
   - Generate the `4` visual contact sheets and complete all phase documentation.

