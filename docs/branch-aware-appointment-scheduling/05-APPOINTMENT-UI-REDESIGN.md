# 05 — Appointment UI Redesign & Responsive Parity

## Calendar Workspace (`Calendar.tsx`)

- Removed the redundant branch status strip above the calendar grid so the active calendar canvas starts cleanly with the date toolbar and month/week/day/agenda/directory views.
- Global Active Branch changes immediately synchronize displayed appointments, patient search suggestions, doctor filter selection, and modal state with zero stale artifacts from the previously selected branch.

## Appointment Creation & Rescheduling Modal (`CreateAppointmentModal.tsx`)

- Displays `[data-testid="modal-active-branch-badge"]` (`Active Branch: <Branch Name>`) synced strictly to the Global Active Branch, with zero secondary branch selector controls inside the modal.
- Preserves a balanced desktop split-pane drawer (`PATIENT DETAILS`, `VISIT INFO`, `CLINICAL NOTES` on the left; `APPOINTMENT PREVIEW` and `SCHEDULE` slot picker on the right) and adapts into a compact rounded-card bottom-sheet modal on mobile viewports (`390×844`) with sticky `Cancel` / `Save Appointment` footer actions.
- Uses half-open interval checkboxes for single-hour and multi-hour consecutive slot booking with live `remaining` capacity pills per hour.

## Responsive Viewports Verified

- Desktop wide (`1440×900`): Profile dropdown active-branch switch, clean calendar grid, side-by-side split-pane creation drawer, multi-hour preview (`3 hrs (180 min)`).
- Laptop (`1366×768`): Balanced dual-column layout without crowding or clipping.
- Tablet (`768×1024`): Clean calendar grid with bottom navigation dock and zero horizontal overflow.
- Mobile (`390×844`): Clinic Navigation Hub branch switch (`#mobile-switch-branch`) and bottom-sheet appointment booking flow with zero horizontal overflow.
