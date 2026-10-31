# S1-07.1B — Offline & Failure Resilience Audit

## 1. Zero External Runtime Dependencies
- FullCalendar Standard v7 (`@fullcalendar/react` `7.1.3`), React 19, Tailwind CSS v4, and Bootstrap Icons WOFF2 fonts are bundled locally by Vite into `public/build/assets/`.
- Removed the external Google Fonts `<link>` tag from `resources/views/app.blade.php` (`CAL-UI-009`) so `/app/calendar` makes zero external network requests.

## 2. Degraded / Failure State Handling
- **Slot Availability Endpoint Failure (`/app/calendar/slots` HTTP `401`/`403`/`500` or Network Error):**
  - `CreateAppointmentModal.tsx` catches non-OK HTTP statuses and network errors, clears stale slots, and renders an explicit alert banner (`data-testid="staffCreateAppointmentModalError"`, `role="alert"`). Verified in Playwright Journey 4 (`failure-slot-endpoint-500.png`) and Vitest unit tests.
- **Calendar Events Feed Failure (`/app/calendar/events` HTTP `401`/`403`/`500` or Network Error):**
  - `Calendar.tsx` catches non-OK responses during Prev/Next/Today range navigation and renders a dismissible top error banner (`data-testid="calendarFeedErrorBanner"`, `role="alert"`). Verified in Playwright Journey 4 (`failure-events-feed-500.png`).
- **Concurrency & Conflict Handling (`HTTP 409`):**
  - Transactional `SELECT ... FOR UPDATE` on `DentistProfile` and `Appointment` prevents double-booking and returns structured `409` conflict payloads rendered in `staffCreateAppointmentConflictWarning`.

