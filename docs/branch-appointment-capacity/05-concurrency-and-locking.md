# Concurrency & Atomic Locking Behavior

## Why Application Validation Alone Is Insufficient

Without database row locking, two concurrent requests checking the final capacity slot (`used = 2 < max = 3`) simultaneously would both read `2` and both insert, creating 4 active appointments in an hour configured for 3.

## Transactional Locking Pattern

Both `CreateAppointmentAction::execute()` and `RescheduleAppointmentAction::execute()` (along with clinical follow-ups and public online bookings) execute inside `DB::transaction(...)`:

1. **Serialize Per-Branch Scheduling Window:**
   - `BranchCapacityService::lockBranchAndAssertHourlyCapacity()` runs `Branch::where('tenant_id', ...)->where('id', $branchId)->lockForUpdate()->first()` (and locks both source & target branch rows deterministically ordered by ID during cross-branch moves to avoid deadlocks).
2. **Lock Overlapping Capacity-Consuming Rows:**
   - Queries `Appointment::withoutGlobalScopes()->where('branch_id', $branchId)->consumesBranchCapacity()->where('scheduled_start_at', '<', $windowEnd)->where('scheduled_end_at', '>', $windowStart)->lockForUpdate()->get()`.
3. **Bucket Evaluation & Atomic Abort:**
   - Every `[H_start, H_end)` hour overlapped by `[startDt, endDt)` is verified against `max_appointments_per_hour`.
   - If any hour exceeds capacity, `HttpResponseException(409 branch_hourly_capacity_exceeded)` aborts the transaction completely — leaving zero partial appointments or `calendar_change_events` outbox rows.
4. **Idempotency Replay:**
   - `appointment_idempotency_keys` stores create/reschedule responses keyed by `(tenant_id, user_id, key_hash, operation)` so network retries return the original resource without consuming capacity twice.
