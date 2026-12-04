# 04 — Multi-Hour Scheduling & Duration Propagation Verification

## 1. Root Fixes Implemented

- **Authoritative Wall-Clock & Duration Utility (`resources/js/lib/appointmentDuration.ts`):**
  - `extractWallClockKey()` avoids browser timezone drift on `scheduled_start_at` / `scheduled_end_at`.
  - `resolveDurationMinutes()`, `formatAppointmentTimeRange()`, `formatFixedDurationTag()`, `formatDurationBadgeLabel()`, `formatDoctorTitle()`, `formatAppointmentStatusLabel()`, `formatSchedulingTypeLabel()`.
- **Backend Propagation:**
  - `Appointment::formatTimeRangeLabel()` emits canonical `hh:mm AM – hh:mm PM` ranges across `AppointmentCalendarController` (`index`, `events`, `store`, `reschedule`).
  - `PatientProfileService::getProfile()` exposes `duration_minutes`, `scheduled_start_at`, `scheduled_end_at`, and `revision` in patient appointment payloads.
  - `BranchCapacityService::resolveSelectedTimeRange()` computes duration authoritatively from consecutive `selected_slots` bounds when multiple slots are submitted, preventing stale `duration_minutes: 60` overrides.
  - `StoreAppointmentRequest` & `RescheduleAppointmentRequest` normalize empty `selected_slots: []` to `null` when `scheduling_type === 'open_time'`, fixing the Open-Time HTTP 422 bug.
- **Cross-Date Reschedule & UI Displays:**
  - `CreateAppointmentModal.tsx` preserves multi-hour checked slot selections (e.g., `15:00`, `16:00`, `17:00` = `3 hrs (180 min)`) when switching dates during rescheduling and omits `selected_slots` for `open_time`.
  - `MobileAgendaView.tsx`, `AppointmentEvent.tsx`, `AppointmentQuickView.tsx`, `PatientAllAppointmentsView.tsx`, `OverviewTab.tsx`, and `AppointmentsTab.tsx` render exact duration tags (`FIXED 3H`, `3 hrs (180 min)`) and human-readable statuses (`Pending Confirmation`, never `PENDING_CONFIRMATION`) across desktop and mobile.
