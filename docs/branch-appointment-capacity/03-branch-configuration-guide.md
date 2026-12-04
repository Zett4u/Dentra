# Branch Configuration Guide

## Location

**Clinic Admin → Branches → Edit Branch (or Create Branch)** (`resources/js/Components/Admin/BranchFormModal.tsx`), persisted via `FrontendFoundationController::storeBranch` and `FrontendFoundationController::updateBranch`.

## Configurable Fields

| Field | Validation | Default | Notes |
| --- | --- | --- | --- |
| **Maximum Appointments Per Hour** | integer `1..50` | `3` | Enforced across every hourly interval occupied by active/pending appointments in this branch, including multi-hour spans. |
| **Default Appointment Duration** | integer `15..480` min | `60` | Options: 30, 60, 90, 120 min (or custom integer in API). Does not prevent booking longer multi-hour blocks. |
| **Booking Interval Step** | `15`, `30`, or `60` min | `60` | Fallback interval increment when doctor schedule does not override `slot_duration_minutes`. |
| **Min Advance Notice (Minutes)** | `0..43200` | `0` | Prevents bookings closer than X minutes from current branch wall-clock time (`lead_time_restricted`). |
| **Max Booking Horizon (Days)** | `1..1095` | `365` | Blocks bookings further ahead than configured horizon (`beyond_booking_horizon`). |
| **Operating Hours & Breaks** | 7-day structured JSON | Mon–Sat 09–18 | Each day includes `open`, `start`, `end`, optional `break_start` / `break_end`. |
| **Blocked Dates / Holidays** | Array of `{ date, reason }` | `[]` | Normalized `YYYY-MM-DD` entries; blocks slot availability & bookings with specific reason. |

## Authorization

Only authorized organization owners and clinic administrators passing `FrontendFoundationController` branch management checks can create or modify branch scheduling configuration. Branch-level non-admin staff receive `403`.
