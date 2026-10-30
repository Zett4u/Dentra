# S1-07.1C Responsive Visual QA & Parity Manifest

## 1. Visual Verification & Screenshot Artifacts
All scenarios from Milestone S1-07.1C have been verified with high-resolution screenshot captures stored in `docs/phases/S1-07-1C-REALTIME-SSE-DRAGDROP/screenshots/`:

| Artifact Name | Viewport | Scenario / Description |
| :--- | :--- | :--- |
| `s1-07-1c-desktop-receptionist-a-live.png` | 1440x900 | Desktop Receptionist A showing live pulse badge and calendar controls. |
| `s1-07-1c-desktop-receptionist-b-live.png` | 1440x900 | Desktop Receptionist B concurrent session in isolated browser context. |
| `s1-07-1c-mobile-toolbar-live.png` | 390x844 | Mobile PWA single-row toolbar with integrated green live indicator. |
| `s1-07-1c-scenario-a-receptionist-b-auto-updated.png` | 1440x900 | Receptionist B screen automatically reflecting newly booked appointment via SSE. |
| `s1-07-1c-scenario-b-drag-confirm-modal.png` | 1440x900 | Drag Reschedule Confirmation Modal with patient details and proposed time. |
| `s1-07-1c-scenario-b-receptionist-b-rescheduled.png` | 1440x900 | Receptionist B screen automatically reflecting the rescheduled 2:00 PM appointment. |
| `s1-07-1c-scenario-c-concurrency-reversion.png` | 1440x900 | 409 Conflict rejection showing alert banner and reverted event placement. |

## 2. Popover & Overflow Containment Verification
- **Issue Prior**: On days with 30+ appointments (e.g. October dense synthetic seed), FullCalendar month popovers extended past the bottom of the viewport.
- **Resolution**:
  - CSS rule `.fc-dentra-popover` enforces `max-height: min(480px, calc(100vh - 120px))` and `overflow-y: auto`.
  - Added an active `MutationObserver` on `document.body` inside `ClinicCalendar.tsx` to automatically re-clamp popover `top` coordinates if the lower bound exceeds `window.innerHeight - 16`.
- **Automated Verification**: `verify_popover_and_drilldown.spec.ts` passes with verified popover scrollbar and dimensions (`height: 437px`).

## 3. Google Calendar Mobile UX Parity
- **Month Dropdown**: Integrated mobile month picker drawer smoothly opens on tap of `[ Mar 2027 ▼ ]`.
- **Month Drill-Down**: Clicking any day cell in month view navigates directly into the Day view for that date without opening the booking modal.
- **Swipe Gestures**: 1:1 gesture swiping across Day, Week, and Month views enabled via clean touch-action bindings.
- **Button Cleanup**: The redundant `< Month` pill button has been permanently eradicated from all views and toolbars.

