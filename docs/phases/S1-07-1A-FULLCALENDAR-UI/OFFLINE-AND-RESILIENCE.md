# DENTRA V2 — Phase S1-07.1A Offline & Resilience Specification

### 1. Presentation-Only Calendar Architecture
- FullCalendar Standard v7 functions strictly as a client presentation layer.
- The Laravel backend is the authoritative source for appointment states, practitioner schedules, and conflict detection.

### 2. Failure Recovery & Error States
- If the `/app/calendar/slots` or `/app/calendar/events` endpoint fails due to network disruption or temporary server failure:
  - Error alert banners notify the user without crashing the calendar container.
  - The booking modal remains open and retains user form inputs so receptionists do not lose entered patient data.
  - Concurrency conflict handling (HTTP 409) provides immediate actionable feedback to select alternative available hours.

### 3. Graceful Degraded Layouts
- Mobile viewport layout gracefully collapses navigation into accessible rows without breaking grid geometry.
- If FullCalendar takes time to render, clean skeleton height reservations (`min-h-[550px]`) prevent layout shifts.
