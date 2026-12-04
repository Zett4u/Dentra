# 04 — Appointment Statuses & Capacity Matrix

**Authoritative Query Scopes:**
- `Appointment::CAPACITY_CONSUMING_STATUSES` & `Appointment::scopeConsumesBranchCapacity()` in `app/Models/Appointment.php`
- `Appointment::scopeOpenOrInFlight()` for patient same-day & single-chair overlap checks

| Status | Consumes Branch Capacity? | Blocks Single-Chair Slot? | Notes |
|---|---|---|---|
| `pending_confirmation` | Yes | Yes | Reserves all occupied hourly intervals until confirmed or cancelled |
| `confirmed` | Yes | Yes | Primary confirmed booking state |
| `checked_in` | Yes | Yes | Patient checked into reception queue |
| `seated` | Yes | Yes | Active clinical encounter in chair |
| `needs_reschedule` | Yes | Yes | Retains slot reservation until rescheduled or cancelled |
| `in_consultation` / `in_progress` / `in_chair` / `in_treatment` / `started` | Yes (constant coverage) | — | Included in `Appointment::CAPACITY_CONSUMING_STATUSES` defensively |
| `completed` | **No** | **No** | Encounter finished; releases branch capacity & doctor availability |
| `cancelled` | **No** | **No** | Cancelled booking immediately frees all occupied hours |
| `no_show` | **No** | **No** | Released immediately on mark-no-show |

**Scheduling Types:**
- `fixed_one_hour` (1h–5h multi-slot): Consumes branch capacity across every touched hour `[S, E)`.
- `open_time`: Does not consume hourly capacity (`scheduled_start_at` and `scheduled_end_at` are `null`). `StoreAppointmentRequest` / `RescheduleAppointmentRequest` normalize empty `selected_slots: []` to `null` for `open_time` so Laravel validation never rejects Open-Time submissions.
