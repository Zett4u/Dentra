# S1-07.3 Defect Log and Resolutions

## Defect 1: FullCalendar v7 Classic Theme Opaque Background Masking Saturday / Today Gridlines
- **Severity**: High (Visual / Operational)
- **Symptom**: In Week view and Day view, Saturday (or whatever day was "Today") rendered with a completely blank white background, masking all horizontal hour gridlines (8 AM - 5 PM).
- **Root Cause**: `@fullcalendar/react/themes/classic/theme.css` applies `.fc-classic-hbn { background-color: var(--fc-classic-today) }`. `--fc-classic-today` was set to `#f8fafc`. Because FullCalendar v7 classic theme uses scoped minified classes rather than standard `.fc-timegrid-col.fc-day-today`, the previous transparency override did not match.
- **Resolution**: Added explicit scoped overrides targeting `.fc-dentra-view-timeGridWeek .fc-classic-hbn`, `.fc-dentra-view-timeGridDay .fc-classic-hbn`, and `[class*="fc-classic-hbn"]` with `background: transparent !important`. Rebuilt production bundle with Vite. Verified gridlines on all 7 days on both desktop and mobile.

## Defect 2: E2E Playwright Modal Submit Locator Mismatch
- **Severity**: Medium (Test Automation)
- **Symptom**: `appointment_lifecycle.spec.ts` timed out waiting for `btnSubmitAppointment`.
- **Root Cause**: The submit button in `CreateAppointmentModal.tsx` defines `id="staffCreateAppointmentSubmitBtn"`, whereas the test queried `getByTestId('staffCreateAppointmentSubmitBtn')`.
- **Resolution**: Updated test locator to `page.locator('#staffCreateAppointmentSubmitBtn')`. Test now passes reliably in ~11s.

## Defect 3: Idempotency Replay on Terminal Cancelled Status
- **Severity**: Low (Domain Service)
- **Symptom**: Cancelling an already cancelled appointment via idempotency key returned 200, but without an idempotency key returned 200 instead of 422.
- **Root Cause**: Terminal state guard was evaluated after checking `fromStatus === toStatus`.
- **Resolution**: Moved terminal state check before idempotency re-evaluation in `AppointmentLifecycleService.php`.

## Defect 4: Cancellation After Physical Arrival Allowed Prematurely
- **Severity**: Medium (Clinical Governance)
- **Symptom**: If a patient had physically arrived and registered a walk-in intake, the calendar allowed staff to cancel the scheduled appointment, leaving an active intake record awaiting care in reception without a corresponding appointment.
- **Root Cause**: Cancellation guard evaluated appointment status (`pending_confirmation`, `confirmed`) but did not inspect active physical intake records.
- **Resolution**: Implemented check blocking cancellation when a patient has an active walk-in intake record (`ACTIVE_ARRIVAL_CANCELLATION_BLOCKED`, 422). Cancellation after physical arrival is blocked pending approved clinical administrative review and queue release.

## Defect 5: Same-Day Open-Time No-Show Inferred During Active Operating Hours
- **Severity**: Medium (Clinical Semantics)
- **Symptom**: Open-Time appointments (which have no fixed hourly intervals) could be marked as no-show during active operating hours.
- **Root Cause**: Time comparison attempted to use 17:00 hardcoded threshold or inferred missing timestamps as no-show eligibility.
- **Resolution**: Implemented explicit check blocking same-day Open-Time no-show during active clinic operating hours (`OPEN_TIME_SAME_DAY_NO_SHOW_DENIED`, 422). Expanded physical arrival verification to inspect both direct `appointment_id` and indirect `(tenant_id, branch_id, patient_id, arrival_day)` in `walk_in_intakes` (`ARRIVAL_ALREADY_REGISTERED`, 422).
