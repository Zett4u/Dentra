# 05 — Branch Isolation & Timezone Guarantees

1. **Global Active Branch Context:**
   - Both desktop Profile switcher and mobile Clinic Navigation Hub dispatch `POST /app/context/switch-branch` to update the authoritative session/active branch context.
   - `DentistAvailabilityService`, `BranchCapacityService`, `CreateAppointmentAction`, `RescheduleAppointmentAction`, and `AppointmentCalendarController` resolve active branch strictly from server context (`BranchContext`), never trusting client-supplied `branch_id`.
2. **Branch-Isolated Capacity & Schedules:**
   - Hourly usage queries filter strictly by `branch_id` and `tenant_id`.
   - Updating `max_appointments_per_hour` on Branch A (e.g. Makati `3/hr` in `Asia/Manila`) never alters Branch B (e.g. BGC or Tokyo `2/hr` in `Asia/Tokyo`).
   - Reducing a branch's `max_appointments_per_hour` (e.g. `5 -> 1`) never corrupts or deletes already-booked appointments; remaining capacity reports `0` (`Fully Booked`) until existing bookings clear or complete.
3. **IANA Timezone Handling:**
   - Server slot evaluation and day-boundary validation use `Branch::getTimezone()`.
   - Frontend formatting (`resources/js/lib/appointmentDuration.ts`) extracts `YYYY-MM-DD HH:MM:SS` wall-clock substrings cleanly without local browser timezone shifts when running in UTC or other zones.
4. **Frontend Branch Switch Refresh:**
   - `CreateAppointmentModal.tsx` clears cached `slots`, `selectedSlots`, `branchConfig`, and `dayCountInfo` whenever `activeBranchId` changes.
