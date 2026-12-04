# 01 — Existing Calendar Architecture & Root-Cause Forensic Audit

**Audit Date:** 2026-12-04 (`+08:00`)  
**Repository:** `/home/zendrick/projects/Clinic`  
**Base Commit:** `80b72a1` (`staging`) → working feature branch `feat/google-style-calendar-overlap`

---

## 1. Installed Calendar Stack & Files Audited

- **Packages (`package.json` / `pnpm-lock.yaml`):**
  - `@fullcalendar/react`: `^7.1.3` (resolved `7.1.5`)
  - `@fullcalendar/core`: `7.1.5` (via `@full-ui/headless-calendar@7.1.5`, `temporal-polyfill@1.0.8`)
  - Plugins imported in `resources/js/Pages/Appointments/Components/ClinicCalendar.tsx`:
    - `classicThemePlugin` (`@fullcalendar/react/themes/classic`)
    - `dayGridPlugin` (`@fullcalendar/react/daygrid`)
    - `timeGridPlugin` (`@fullcalendar/react/timegrid`)
    - `listPlugin` (`@fullcalendar/react/list`)
    - `interactionPlugin` (`@fullcalendar/react/interaction`)
- **Core Calendar & Scheduling Files:**
  - `resources/js/Pages/Appointments/Calendar.tsx` — Inertia page, filters, SSE sync (`useRealtimeCalendar`), branch operating hours, mobile/desktop view switching (`listWeek` vs `timeGridDay` vs `timeGridWeek` vs `dayGridMonth` vs `directory`), and drag-drop rescheduling handler (`handleEventDrop`).
  - `resources/js/Pages/Appointments/Components/ClinicCalendar.tsx` — FullCalendar v7 wrapper, event mapping (`formattedEvents`), concurrent slot popover, drag-reschedule confirmation modal.
  - `resources/js/Pages/Appointments/Components/AppointmentEvent.tsx` — View-specific event renderer (`dayGridMonth`, `listWeek`, `timeGridWeek`/`timeGridDay`, Open-Time lane chips).
  - `resources/js/Pages/Appointments/Components/MobileAgendaView.tsx` — Card/list agenda UI for mobile viewports (`< 768px`).
  - `resources/css/clinic-calendar.css` — Theme styles, slot heights, borders, event wrappers, responsive rules.
  - Backend: `AppointmentCalendarController.php`, `DentistAvailabilityService.php`, `BranchCapacityService.php`, `CreateAppointmentAction.php`, `RescheduleAppointmentAction.php`.

---

## 2. FullCalendar v7 Native Capabilities Verified (`@fullcalendar/core@7.1.5`)

Inspecting `node_modules/@fullcalendar/.ignored_react/chunks/ba9d537c.js`, `71e49b82.js`, and `4bb94a70.js`:
- `slotEventOverlap` defaults to `true` (`computeSegHStyle` builds Google Calendar-style cascading overlapping columns using `insetInlineStart`, `insetInlineEnd`, and ascending `zIndex = segRect.stackDepth + 1`).
- `eventOrder` defaults to `'start,-duration,allDay,title'`, automatically placing earlier/longer appointments (`3:00 PM–6:00 PM`) on the primary left column and later/shorter overlapping bookings into deeper columns (`level 1..N`).
- `eventMaxStack` defaults to `undefined` (`Infinity` in `buildTimeGridSegPlacements`), meaning TimeGrid renders all overlapping events cleanly without `+N more` collapsing unless explicitly limited.
- `computeFgSegVerticals` enforces `eventMinHeight` as a hard pixel floor (`if (height < eventMinHeight) height = eventMinHeight; endCoord = startCoord + height`), meaning oversized `eventMinHeight` physically extends short appointments into later hour slots and creates false overlap collisions.

---

## 3. Root Causes Preventing Google Calendar-Style Overlapping Appointments

1. **RC-1 (`ClinicCalendar.tsx:216-328`): Legacy V1 `slotBuckets` Collapsing**
   - In `timeGridWeek` and `timeGridDay`, `formattedEvents` grouped appointments by `"YYYY-MM-DDTHH"`, keeping only `group[0]` (`const primary = group[0]`) and hiding remaining concurrent bookings under `+N more` (`_remainingCount`), preventing same-hour overlapping blocks from rendering as individual Google Calendar columns and masking distinct durations of bucketed events.
2. **RC-2 (`Calendar.tsx:1672`): Mobile `timeGridDay` Replaced by Stacked Card List (`MobileAgendaView`)**
   - `{isMobile && (currentView === 'listWeek' || currentView === 'timeGridDay')}` substituted `MobileAgendaView` whenever a mobile user selected Day View (`timeGridDay`), removing the vertical time axis, duration scaling, and overlapping column layout on phones.
3. **RC-3 (`ClinicCalendar.tsx:347-348` & `clinic-calendar.css:143`): `eventMinHeight={52}` Distorting Sub-Hour Appointments**
   - With `60px` hour slots (`1px/min`), `eventMinHeight={52}` forced 30-minute appointments (`4:15 PM – 4:45 PM`, natural height `30px`) to occupy `52px` (`~52 min`), visually colliding with subsequent slots and distorting overlap calculation.
4. **RC-4 (`AppointmentEvent.tsx:449-544` & `ClinicCalendar.tsx:532-573`): Mobile TimeGrid Tap Hijacking & Micro-Column Formatting**
   - `< 768px` TimeGrid clicks intercepted taps to open `concurrentPopover` instead of opening the clicked appointment's details drawer, and mobile TimeGrid card markup treated all TimeGrid views identically as tiny 7-column Week chips.
5. **RC-5 (`Calendar.tsx:610-715, 1312-1350` & `clinic-calendar.css:485-529`): Late-Day Clipping & Mobile Horizontal Column Scroll**
   - `calendarSlotMaxTime` stopped strictly at branch closing hours, clipping appointments extending later (`6 PM – 8 PM`); and mobile day-swipe touch handling (`swipeContainerRef`) + `.dentra-calendar-container { overflow-x: hidden }` lacked inner horizontal scroll support when `>= 4` simultaneous overlapping columns exceed mobile screen width (`375px` / `390px`).
