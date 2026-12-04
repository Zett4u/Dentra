# Mobile Day View Time-Grid & Gesture Behavior (`docs/calendar-google-style`)

## Preserving Time-Grid on Mobile (`390×844`, `375×812`)

Previously, `resources/js/Pages/Appointments/Calendar.tsx` routed `isMobile && (currentView === 'listWeek' || currentView === 'timeGridDay')` into `<MobileAgendaView />`, replacing the vertical time-grid with stacked agenda cards whenever a phone user selected Day View.

### Changes Applied

1. **View Routing (`Calendar.tsx`)**:
   - Narrowed `<MobileAgendaView />` to `isMobile && currentView === 'listWeek'` (Agenda view).
   - Mobile Day View (`timeGridDay`) and Week View (`timeGridWeek`) now render `<ClinicCalendar />` directly with FullCalendar v7 TimeGrid and `initialDate={activeDate}`.
2. **Horizontal Scroll on Dense Overlap Columns (`ClinicCalendar.tsx` & `resources/css/clinic-calendar.css`)**:
   - Added `computeMaxDayOverlapColumns(events)` to detect the active day's peak concurrent fixed/walk-in overlap count (`data-max-overlap`).
   - When peak concurrency exceeds 3 columns (`data-mobile-day-scroll="true"`), sets `--dentra-day-grid-min-width` proportionally (`120px` per extra column + `80px` time-axis gutter, e.g., `560px` for 5 simultaneous columns).
   - Scoped FullCalendar v7 CSS in `@media (max-width: 767px)`:
     - `.dentra-calendar-container[data-mobile-day-scroll="true"] .fc-dentra-v7 { overflow-x: auto !important; -webkit-overflow-scrolling: touch; touch-action: pan-x pan-y pinch-zoom; }`
     - `.dentra-calendar-container[data-mobile-day-scroll="true"] .fc-dentra-view-timeGridDay` expands to `min-width: var(--dentra-day-grid-min-width, 100%) !important` inside `.fc-dentra-v7` so headers, open-time bar, and time-grid columns pan together without causing outer page horizontal overflow (`document.documentElement.scrollWidth <= window.innerWidth`).
3. **Swipe Gesture Compatibility (`Calendar.tsx`)**:
   - Updated `swipeContainerRef` `onTouchStart` handler to inspect ancestor elements for horizontal scrolling (`overflowX === 'auto' || overflowX === 'scroll'` where `scrollWidth > clientWidth + 2`) so horizontal pan gestures inside dense Day View columns do not trigger accidental previous/next day swipes.
4. **Dedicated Mobile Day Card Typography & Direct Tap (`AppointmentEvent.tsx` & `ClinicCalendar.tsx`)**:
   - Mobile `timeGridDay` cards render clear Patient Name, formatted Time Range + Duration (`03 PM - 06 PM (3 hrs)`), and Doctor Name rather than `timeGridWeek` 45px micro-chips.
   - Tapping any Day View event directly calls `onEventSelect` to open `AppointmentQuickView` (`appointmentQuickViewModal`) instead of redirecting through a legacy slot-bucket popover.
