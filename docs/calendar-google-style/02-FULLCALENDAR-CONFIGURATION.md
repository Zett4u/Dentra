# FullCalendar Configuration Specification (`feat/google-style-calendar-overlap`)

## Installed Package Versions

- `@fullcalendar/react`: `^7.1.3` (resolved `7.1.5`)
- `@fullcalendar/core`: `7.1.5` (with `@fullcalendar/classic` v7 bundle in FullCalendar v7 runtime)
- Styling classes: FullCalendar v7 renders scoped classic classes (`fc-dentra-v7`, `fc-dentra-view`, `fc-dentra-view-timeGridDay`, `fc-dentra-event`, `fc-dentra-event-inner`).

## Configuration Changes

### 1. Removed Legacy Slot-Bucketing (`resources/js/Pages/Appointments/Components/ClinicCalendar.tsx`)

- Removed the `slotBuckets` `YYYY-MM-DDTHH` grouping transformation that merged concurrent TimeGrid appointments into a single event with `_remainingCount` and hid overlapping appointments behind a `+N more` popover button.
- Every timed and open-time appointment (`fixed_one_hour`, `walk_in`, `open_time`) is now passed individually to FullCalendar with its authoritative persisted `scheduled_start_at` and `scheduled_end_at` timestamps.

### 2. FullCalendar TimeGrid & Ordering Options (`ClinicCalendar.tsx`)

| Option | Value | Purpose |
|---|---|---|
| `slotEventOverlap` | `true` | Enables Google Calendar-style cascading overlapping event positioning across available columns (`insetInlineEnd` expansion where right-adjacent lanes are open) |
| `eventOrder` | `"start,-duration,allDay,title"` | Sorts earlier starts first, then longest duration first (rendering long background spans behind shorter foreground overlays) |
| `snapDuration` | `"00:15:00"` | Preserves 15-minute visual snapping granularity (aligned with `4:15 PM – 4:45 PM`, `4:30 PM – 5:30 PM`, `10:00 AM – 11:30 AM` events) |
| `slotMinHeight` | `64` | 64px per 1-hour slot, giving proportional pixel fidelity (`32px = 30m`, `64px = 1h`, `96px = 90m`, `128px = 2h`, `192px = 3h`) |
| `eventMinHeight` | `24` | Allows 30-minute events (`~32px`) to render proportionally at 30 minutes without inflating to ~52 minutes |
| `eventShortHeight` | `40` | Triggers FullCalendar `isShort` compact layout cleanly for `< 40px` event blocks |
| `dayMaxEvents` (Month View) | `3` | Month View (`dayGridMonth`) keeps compact cell popover behavior, while Day (`timeGridDay`) and Week (`timeGridWeek`) never collapse overlapping events |
| `slotMinTime` / `slotMaxTime` (`Calendar.tsx`) | Dynamic from branch hours + visible events | Expands automatically when appointments start before branch open or end past branch close (e.g., `06:00 PM – 08:00 PM`) |

### 3. Event Visual Styling (`AppointmentEvent.tsx` & `resources/css/clinic-calendar.css`)

- Added crisp Google Calendar separation around overlapping TimeGrid blocks: `border border-white/95 ring-1 ring-slate-900/10 shadow-[0_1px_2px_rgba(15,23,42,0.08)]`.
- Compact blocks (`isShort || duration <= 45`) prioritize patient name truncation before timestamp (`shrink-0 max-w-[65%] truncate` on desktop/tablet, `max-w-[62%]` on mobile Day View) so patient names remain legible even on narrow 5-column blocks.
- `.fc-timegrid-slot` height locked to `64px !important`, and hover/focus elevates overlapping TimeGrid blocks to `z-index: 40 !important`.
