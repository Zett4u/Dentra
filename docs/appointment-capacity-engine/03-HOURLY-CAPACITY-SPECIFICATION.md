# 03 — Hourly Capacity & Overlap Mathematical Specification

## Interval Model
Every fixed-time appointment occupies a half-open interval $[S, E)$ in the branch's authoritative IANA timezone (`Branch::getTimezone()`), compared against each open hourly bucket $[H_k, H_{k+1})$:

$$\text{overlaps}(S, E, H_k, H_{k+1}) \iff S < H_{k+1} \;\land\; E > H_k$$

### Key Boundary Guarantees
1. **3-Hour Booking (`09:00 AM – 12:00 PM`) in a `cap = 3` Branch:**
   - Consumes 1 unit in `[09:00, 10:00)`, `[10:00, 11:00)`, and `[11:00, 12:00)`.
   - Does **not** consume capacity in `[12:00, 13:00)` (`12:00 > 12:00` is false).
2. **Same-Doctor & Multi-Doctor Concurrency:**
   - When `branch.max_appointments_per_hour > 1` (e.g., `3 per hour`), bookings consume branch hourly capacity regardless of whether they target the same assigned doctor or different doctors, counting down `3 / 3 remaining` → `2 / 3 remaining` → `1 / 3 remaining` → `Fully Booked` (red badge, checkbox disabled).
   - When `branch.max_appointments_per_hour <= 1`, overlapping same-doctor bookings reject with `409 overlapping_appointment` after locking the branch row (`lockForUpdate()`).
3. **Reschedule Exclusion & Cross-Day Release:**
   - `BranchCapacityService::evaluateIntervalCapacity(..., excludeAppointmentId: $id)` excludes the appointment being moved from its old intervals while checking all target intervals $[S', E')$.
   - Moving an appointment releases every previously occupied hour `[10:00, 13:00)` on Day 1 and reserves target hours `[13:00, 16:00)` on Day 2 without shrinking its `180`-minute duration.
4. **Consecutive Multi-Slot Requirement & Server Enforcement:**
   - Non-consecutive gaps (e.g., `09:00` + `11:00`) are blocked both in `CreateAppointmentModal.tsx` and server-side in `BranchCapacityService::resolveSelectedTimeRange()` (`NONCONSECUTIVE_SLOTS`, HTTP 422).
   - Stale client `duration_minutes` (e.g., `60` sent alongside 3 hourly slots) is ignored when `count($parsedStarts) > 1`.

## Concurrency & Locking Order
In both `CreateAppointmentAction` and `RescheduleAppointmentAction`, all capacity mutations execute inside `DB::transaction()` using consistent lock acquisition (`Branch row -> DentistProfile -> Existing branch/day Appointment rows with FOR UPDATE`), preventing race conditions under parallel PHP workers (`AppointmentCapacityAndDurationTest::test_concurrent_forked_workers_race_for_final_branch_hourly_capacity_unit`).
