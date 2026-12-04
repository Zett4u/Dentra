# DENTRA Calendar Responsive UX & Scrolling Remediation

**Branch:** `fix/calendar-responsive-scroll-ux`  
**Base Branch:** `staging` (`35495b7`)  
**Scope:** Mobile touch/swipe accidental appointment creation, Desktop + Mobile Day/Week vertical scrolling, and Desktop/Responsive Month View 5-row layout without internal scrollbars.

---

## 1. Root Causes Identified

### A. Mobile swipe/drag accidental Create Appointment & Details opening
- In `@fullcalendar/react` `7.1.3` (`PointerDragging` / `DateClicking`), `wasTouchScroll` only trips when a native browser `scroll` event fires, and `touchcancel` is wired to `handleTouchEnd`.
- When users swiped vertically over a non-overflowing grid, swiped horizontally (handled via `swipeContainerRef` JS `transform` in [Calendar.tsx](file:///home/zendrick/projects/Clinic/resources/js/Pages/Appointments/Calendar.tsx#L610-L806)), or triggered `touchcancel`, `initialHit === finalHit` still fired `dateClick` / `eventClick`.
- Additionally, `isSwipingRef` in `Calendar.tsx` was updated during horizontal swipes but never checked inside `handleDateSelect` or `handleEventSelect`.

### B. Day and Week Views unable to scroll vertically (Desktop & Mobile)
- `ClinicCalendar.tsx` used `slotDuration="01:00:00"` and `slotMinHeight={64}` (`.fc-timegrid-slot { height: 64px !important; }`). For standard 8–10 hour branch schedules (`512px–640px`), `scrollHeight === clientHeight` at `1440×900` (`654px` body) and `390×844` (`686px` body), leaving zero vertical scroll headroom.
- On viewports `< 1024px`, [AppShellLayout.tsx](file:///home/zendrick/projects/Clinic/resources/js/Components/ui/AppShellLayout.tsx#L1350-L1359) rendered `MobileBottomNav` (`fixed bottom-0`, `h-16`) over the calendar `<main>` (`p-0`), covering the final evening slot (`5PM`) while keeping `scrollHeight === clientHeight`.
- In [clinic-calendar.css](file:///home/zendrick/projects/Clinic/resources/css/clinic-calendar.css), mobile `overflow-x: hidden` on `.fc-dentra-v7` caused browsers to compute `overflow-y: auto` (`hidden auto`), creating nested scrollable wrappers above the TimeGrid scroller.

### C. Month View 6-row default & unnecessary internal vertical scrollbar
- FullCalendar defaulted to `fixedWeekCount: true`, forcing 6 weeks (`42` cells) even when the month fits in 5 weeks (e.g., November 2026 and December 2026).
- Hardcoded `dayMaxEvents={3}` expanded rows beyond container height when busy cells stacked 3 events plus `+N more`, overflowing the Month body scroller vertically.
- Legacy `.fc-daygrid-body` / `.fc-daygrid-day-frame` rules in `clinic-calendar.css` did not match FullCalendar v7 DOM structure.

---

## 2. Modified Files

- [ClinicCalendar.tsx](file:///home/zendrick/projects/Clinic/resources/js/Pages/Appointments/Components/ClinicCalendar.tsx):
  - Added capture-phase pointer/touch/scroll gesture tracker (`gestureGuardRef`, `MOVEMENT_THRESHOLD_PX = 10`, `SUPPRESS_MS = 450`) guarding both `dateClick` and `eventClick`.
  - Enabled `fixedWeekCount={false}` and `dayMaxEvents={true}` (global + `views.dayGridMonth`).
  - Set `slotMinHeight={72}` for compact Google Calendar-proportioned Day/Week rows that still overflow and scroll naturally across viewports.
- [Calendar.tsx](file:///home/zendrick/projects/Clinic/resources/js/Pages/Appointments/Calendar.tsx):
  - Guarded `handleDateSelect` and `handleEventSelect` with `if (isSwipingRef.current) return;`.
- [clinic-calendar.css](file:///home/zendrick/projects/Clinic/resources/css/clinic-calendar.css):
  - Enforced single deliberate scroll owner per view (`.fc-dentra-v7` and `.fc-dentra-table` set to `overflow: hidden !important;`, Month body scroller set to `overflow-y: hidden !important; overflow-x: hidden !important;`).
  - Set `.fc-timegrid-slot { height: 72px !important; }`, `touch-action: pan-y pinch-zoom` (or `pan-x pan-y pinch-zoom` when 6+ concurrent mobile columns enable horizontal panning), and `::after` `84px` bottom clearance inside the mobile TimeGrid scroller above the floating `+` button.
- [AppShellLayout.tsx](file:///home/zendrick/projects/Clinic/resources/js/Components/ui/AppShellLayout.tsx):
  - Added `pb-[calc(4rem+env(safe-area-inset-bottom,0px))] lg:pb-0` for `activeSection === 'calendar'` when `MobileBottomNav` is shown so the calendar stops cleanly above the mobile/tablet bottom navigation bar.
- [GoogleCalendarOverlap.test.tsx](file:///home/zendrick/projects/Clinic/resources/js/__tests__/GoogleCalendarOverlap.test.tsx):
  - Added Vitest tests verifying 5-row Month layout (Nov 2026), 6-row preservation when required (Aug 2026), and suppression of `dateClick`/`eventClick` on touch drag/`touchcancel` while preserving intentional taps.

---

## 3. Strategy Decisions

- **Month View Row-Height & 6-Week Strategy:** Uses FullCalendar v7 `fixedWeekCount={false}` paired with `dayMaxEvents={true}` (`auto` placement against container row height). Months fitting in 5 calendar weeks (November 2026, December 2026) render 5 rows with zero vertical scrollbar; months genuinely spanning 6 calendar weeks (e.g., August 2026 starting on Saturday) preserve all 6 rows and every date cell (`2026-08-31` verified intact) without clipping.
- **Scroll Container Ownership:** `.dentra-calendar-container`, `.fc-dentra-v7`, and `.fc-dentra-table` stay `overflow: hidden` so only FullCalendar's TimeGrid slot scroller owns vertical scrolling, keeping headers and the `Open Time` row pinned.
- **Touch Gesture Handling:** Capture-phase `pointerdown`/`pointermove`/`pointerup`/`pointercancel`/`touchstart`/`touchmove`/`touchend`/`touchcancel`/`scroll` listeners suppress `dateClick` and `eventClick` whenever pointer travel exceeds `10px`, native scrolling occurs, or the browser cancels the pointer (`touchcancel`/`pointercancel`), while immediately resetting on a new `pointerdown`/`touchstart`/`keydown` so intentional taps and keyboard actions remain responsive.

---

## 4. Before-and-After Screenshots

### Before
- Desktop Month 6-row + overflow (`1280×720`): [before-month-1280x720.png](file:///home/zendrick/projects/Clinic/docs/release-readiness/evidence/calendar-remediation/before-month-1280x720.png)
- Desktop Day View (`1440×900`): [before-day-1440x900.png](file:///home/zendrick/projects/Clinic/docs/release-readiness/evidence/calendar-remediation/before-day-1440x900.png)
- Mobile Day View `5PM` clipped behind bottom nav (`390×844`): [before-day-390x844.png](file:///home/zendrick/projects/Clinic/docs/release-readiness/evidence/calendar-remediation/before-day-390x844.png)

### After
- Desktop Month 5-row zero-scrollbar (`1440×900`): [after-month-nov-desktop-1440x900.png](file:///home/zendrick/projects/Clinic/docs/release-readiness/evidence/calendar-remediation/after-month-nov-desktop-1440x900.png)
- Desktop Month 5-row zero-scrollbar (`1366×768`): [after-month-nov-desktop-1366x768.png](file:///home/zendrick/projects/Clinic/docs/release-readiness/evidence/calendar-remediation/after-month-nov-desktop-1366x768.png)
- Tablet Month 5-row zero-scrollbar above bottom nav (`768×1024`): [after-month-nov-tablet-768x1024.png](file:///home/zendrick/projects/Clinic/docs/release-readiness/evidence/calendar-remediation/after-month-nov-tablet-768x1024.png)
- Desktop Day scrolled to evening `6–8 PM` (`1440×900`): [after-day-desktop-1440x900.png](file:///home/zendrick/projects/Clinic/docs/release-readiness/evidence/calendar-remediation/after-day-desktop-1440x900.png)
- Desktop Day scrolled (`1366×768`): [after-day-desktop-1366x768.png](file:///home/zendrick/projects/Clinic/docs/release-readiness/evidence/calendar-remediation/after-day-desktop-1366x768.png)
- Tablet Day (`768×1024`): [after-day-tablet-768x1024.png](file:///home/zendrick/projects/Clinic/docs/release-readiness/evidence/calendar-remediation/after-day-tablet-768x1024.png)
- Mobile Day scrolled cleanly above bottom nav (`412×915`): [after-day-mobile-412x915.png](file:///home/zendrick/projects/Clinic/docs/release-readiness/evidence/calendar-remediation/after-day-mobile-412x915.png)
- Mobile Day scrolled cleanly (`390×844`): [after-day-mobile-390x844.png](file:///home/zendrick/projects/Clinic/docs/release-readiness/evidence/calendar-remediation/after-day-mobile-390x844.png)
- Mobile Day scrolled cleanly (`375×812`): [after-day-mobile-375x812.png](file:///home/zendrick/projects/Clinic/docs/release-readiness/evidence/calendar-remediation/after-day-mobile-375x812.png)

---

## 5. Automated & Six-Viewport Playwright Verification Results

- **TypeScript (`./node_modules/.bin/tsc --noEmit`):** 0 errors.
- **ESLint (`ClinicCalendar.tsx`, `GoogleCalendarOverlap.test.tsx`):** 0 errors, 0 warnings. *(Note: pre-existing unrelated files `Calendar.tsx` lines 208/1231 `window.localStorage` and `AppShellLayout.tsx` lines 407/414 carry pre-existing lint errors outside the edited hunks.)*
- **Vite Production Build (`./node_modules/.bin/vite build`):** Built cleanly in `30.44s`.
- **Vitest (`GoogleCalendarOverlap.test.tsx` + `AppointmentCalendar.test.tsx`):** `27 / 27` passed (`9` in `GoogleCalendarOverlap.test.tsx`, `18` in `AppointmentCalendar.test.tsx`).
- **Playwright Chromium (`verify_calendar_remediation_playwright.mjs`, 0 consoleErrors, 0 pageErrors, 0 unexpectedHttpErrors):**

| Viewport | Month (Nov 5-row / Aug 6-row, Scrollbar) | Day / Week Scroller (`ch` vs `sh`) | Scroll Top Reached | Overflow / Clipped Chips |
| --- | --- | --- | --- | --- |
| `desktop-1440x900` | 5 rows / 6 rows, `hasVerticalScrollbar: false` | `649px` / `792px` | Day `143px`, Week `143px` | `false` / `0` |
| `desktop-1366x768` | 5 rows / 6 rows, `hasVerticalScrollbar: false` | `517px` / `792px` | Day `275px`, Week `275px` | `false` / `0` |
| `tablet-768x1024` | 5 rows / 6 rows, `hasVerticalScrollbar: false` | `784px` / `792px` | Day `8px`, Week `8px` | `false` / `0` |
| `mobile-412x915` | 5 rows, `hasVerticalScrollbar: false` | `657px` / `948px` | Day `291px` | `false` / `0` |
| `mobile-390x844` | 5 rows, `hasVerticalScrollbar: false` | `586px` / `948px` | Day `362px` | `false` / `0` |
| `mobile-375x812` | 5 rows, `hasVerticalScrollbar: false` | `554px` / `948px` | Day `394px` | `false` / `0` |

**Scenario Checks Passed:**
- **Test A (Month View):** 5 rows rendered for Nov 2026, 6 rows preserved for Aug 2026 (`2026-08-31` present), zero vertical scrollbar, zero horizontal overflow across all 6 viewports.
- **Test B (Desktop Time Grid):** Mouse wheel scrolls Day and Week views smoothly through extended `6–8 PM` hours with zero accidental modals.
- **Test C (Mobile Time Grid):** Touch drag (`180px` vertical swipe) scrolls cleanly across `412×915`, `390×844`, `375×812` with zero accidental `Create Appointment` modals.
- **Test D (Intentional Creation):** `btnMobileFabNewAppointment` (`+`) and `touchscreen.tap` on empty `14:00:00` lane open `appointment-editor-drawer`.
- **Test E (Existing Appointment):** Touch drag directly over an existing appointment chip does NOT open QuickView; intentional tap opens `appointmentQuickViewModal`.
- **Test F (Overlap & Branching):** `5` overlapping blocks (`maxOverlap: "4"`, `mobileDayScroll: "false"`), `Open Time` row, Cluster Inspector popover, Agenda view, and Makati <-> BGC branch switch isolation all passed.

---

## 6. Remaining Limitations

- On very tall monitors (`>= 1080px` height) when a branch only has 8–10 standard operating hours and no evening appointments, `10 * 72px = 720px` fits inside the desktop viewport without needing vertical scroll (scrolling engages automatically whenever operating hours/events exceed viewport height, e.g. `<= 900px` laptop/mobile heights or extended hours).
- Local `dentra-web` serves long-lived SSE endpoints via PHP CLI workers, so the Playwright suite fulfilled `/api/v1/sse` and `/app/calendar/stream` in the test context to prevent worker exhaustion during repeated navigations.
- This branch (`fix/calendar-responsive-scroll-ux`) has **not** been merged to `staging` or deployed to live staging (`https://clinicstaging.xoftwarex.com`), awaiting explicit authorization.
