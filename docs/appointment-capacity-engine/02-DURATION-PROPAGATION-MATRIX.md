# 02 — Authoritative Duration Propagation Matrix

All layers compute and render duration from the canonical interval `[scheduled_start_at, scheduled_end_at)` and stored `duration_minutes`, using branch-local wall-clock time (`YYYY-MM-DD HH:MM:SS`) without browser UTC shifts.

| Layer / Surface | Source of Truth | 1h Example | 3h Example | Verified By |
|---|---|---|---|---|
| **Database Schema** (`appointments`) | `scheduled_start_at`, `scheduled_end_at`, `duration_minutes` | `60` | `180` | `AppointmentCapacityAndDurationTest` |
| **Eloquent Model** (`app/Models/Appointment.php`) | `getDurationMinutesResolved()`, `formatTimeRangeLabel()` | `09:00 AM – 10:00 AM` | `03:00 PM – 06:00 PM` | `AppointmentCapacityAndDurationTest` |
| **Calendar Endpoints** (`AppointmentCalendarController.php`) | `index()`, `events()`, `store()`, `reschedule()` | `duration_minutes: 60` | `duration_minutes: 180` | `AppointmentCapacityAndDurationTest` |
| **Patient Profile** (`PatientProfileService.php`, `AppointmentsTab.tsx`) | `duration_minutes` + `formatDurationShort()` | `1 hr` | `3 hrs` | `AppointmentCapacityAndDurationTest`, `AppointmentsTabUX` |
| **Shared Frontend Utility** (`resources/js/lib/appointmentDuration.ts`) | `resolveAppointmentDurationMinutes()`, `formatFixedDurationTag()`, `formatAppointmentTimeRange()` | `Fixed 1h` | `Fixed 3h` / `3 hrs (180 min)` | `BranchCapacityAndBookingUi.test.tsx` (Test 30) |
| **Mobile Agenda** (`MobileAgendaView.tsx`) | `formatFixedDurationTag(appt)` + `formatAppointmentTimeRange(appt)` | `Fixed 1h` | `Fixed 3h` (`03:00 PM – 06:00 PM`) | Playwright `390×844` + Vitest Test 30 |
| **Desktop TimeGrid** (`AppointmentEvent.tsx`) | `formatAppointmentTimeRange(ext)` + `formatDurationShort(...)` | `(1 hr)` | `(3 hrs)` | Vitest (`AppointmentCalendar`) |
| **QuickView Drawer** (`AppointmentQuickView.tsx`) | `[data-testid="quickViewDurationBadge"]` | `1 hr (60 min)` | `3 hrs (180 min)` | Playwright `1440×900` + Vitest Test 30 |
| **Patient Directory** (`PatientAllAppointmentsView.tsx`) | Card & List rows use `formatAppointmentTimeRange` + `formatDurationShort` | `1 hr` | `3 hrs` (`03:00 PM – 06:00 PM`) | Vitest Test 30 |
| **Booking / Reschedule / Duplicate** (`CreateAppointmentModal.tsx`) | `slotSelectionSummary.durationMinutes` + wall-clock preservation across dates | `60 min` | `3 hrs (180 min)` preserved across target date changes | Playwright `768×1024` + Vitest Test 31 |
