# Desktop & Responsive Mobile Google Calendar Overlap (`docs/appointment-package-calendar-polish`)

## Solving Mobile Width & Horizontal Panning Without Losing Google Calendar Overlap

### Root Cause Addressed
- Previously, `ClinicCalendar.tsx` set `--dentra-day-grid-min-width: ${maxDayOverlap * 112}px` (`560px` for 5 events) on `.fc-dentra-view-timeGridDay` whenever concurrency reached `>= 4` on mobile (`< 768px`), forcing horizontal panning even on single-column afternoon rows and clipping cards off the viewport right edge.
- Simultaneously, `allDayText="Open Time"` expanded FullCalendar v7's time-axis gutter to `80px`, leaving ~295px on a 375px screen.

### Applied Responsive Solutions
1. **Reclaimed Axis Gutter (`ClinicCalendar.tsx`, `clinic-calendar.css`)**:
   - Uses `allDayText={isMobile ? 'Open' : 'Open Time'}` and compact `.fc-dentra-slot-header` horizontal padding on `< 768px` viewports, reducing axis width from `80px` down to `~44px` (`+36px` reclaimed across all mobile phones).
2. **Pan-Free Viewport Fit (`1–5` Simultaneous Columns)**:
   - Disabled forced `min-width` horizontal expansion for `<= 5` columns (`enableMobileDayHorizontalScroll` applies only at extreme `>= 6` concurrency), locking `1–5` simultaneous Google Calendar overlapping blocks strictly within `100%` of `375px`, `390px`, and `412px` viewports with `0px` outer horizontal overflow.
3. **Dense Multi-Column Adaptive Card Formatting (`AppointmentEvent.tsx`)**:
   - When `isDenseMobileDay` (`isMobile && timeGridDay && maxDayOverlap >= 4`), blocks automatically render crisp compact patient last names and condensed hour markers (`10a–01p (3 hrs)`), styled with `border-[1.5px] border-white ring-1 ring-slate-900/12` separation.
4. **Overlap Cluster Inspector Strip (`ClinicCalendar.tsx`)**:
   - On dense mobile days (`>= 4` simultaneous columns), renders a non-intrusive top strip (`mobile-overlap-cluster-bar`) showing peak concurrency and a one-tap `View List` trigger opening the bottom-sheet cluster list, complementing direct individual card tapping.
5. **Floating Button Clearance**:
   - Added `padding-bottom: 84px` to the mobile Day View scroll container so bottom evening time slots scroll clear of the floating `+` create button.
