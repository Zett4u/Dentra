# DENTRA V2 — Calendar Mobile Responsiveness (Google Calendar Architecture)

**Milestone:** Mobile UI Finalization  
**Component:** `resources/js/Pages/Appointments/Calendar.tsx`, `ClinicCalendar.tsx`, `CalendarToolbar.tsx`

---

## 1. Architectural Strategy: A Real Calendar, Not a Generic List

The project mandate strictly required:
> *The Calendar must look and behave like an actual calendar, similar to Google Calendar — not a generic dashboard with appointment cards replacing the calendar.*

Previously, viewports `< 768px` conditionally replaced FullCalendar with `MobileAgendaView`, stripping away the time grid, day columns, and calendar layout.

### Resolved Implementation:
1. **FullCalendar Preserved on Mobile**:
   - `ClinicCalendar` (FullCalendar v7) remains active across mobile viewports.
   - Mobile users can interact with:
     - **Day View (`timeGridDay`)**: Single-day vertical time grid with 1-hour slots, current time indicator line, and event duration blocks.
     - **Week View (`timeGridWeek`)**: Adapted 7-day columns with responsive day headers (`fc-mobile-week-col-header`) and horizontal swipe/scroll.
     - **Month View (`dayGridMonth`)**: Compact calendar cells with date numbers and colored appointment status chips.
     - **Agenda View (`listWeek`)**: When the user explicitly chooses "Agenda", `MobileAgendaView` renders the touch-friendly agenda list with day strips and detail cards.
2. **Dedicated Mobile Segmented View Switcher**:
   - Integrated touch strip: `[ Day | Week | Month | Agenda ]` positioned directly below the top mobile app bar.
   - Instant reactive view switching with active highlight pill (`#122a50` deep navy).
3. **Google Calendar Date Strip & Month Picker**:
   - Top header displays current month/year pill (`[ Nov 2026 ▾ ]`) which expands the touch `MiniCalendar` drawer with appointment indicator dots.
   - Selecting any date immediately jumps the calendar to that date and drills into `timeGridDay`.
4. **Touch Interactions & Appointments**:
   - Tapping an appointment block opens `AppointmentQuickView` slide-over.
   - Floating Action Button (FAB) `+` docks at the bottom-right for instant appointment booking.
5. **Desktop Protection**:
   - The desktop calendar toolbar, sidebar, and FullCalendar grid remain visually 100% untouched (`hidden md:flex` on desktop controls, `flex md:hidden` on mobile controls).
