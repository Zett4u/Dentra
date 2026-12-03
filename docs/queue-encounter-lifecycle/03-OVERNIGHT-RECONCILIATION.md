# 03 — Overnight Queue & Encounter Reconciliation Engine

## Core Service: `App\Domains\Queue\Services\OvernightQueueEncounterReconciler`
Implemented idempotent, branch-timezone-aware, concurrency-safe reconciliation with row-level `lockForUpdate()` inside `DB::transaction`:

1. **`reconcileAll(?int $tenantId, ?int $branchId, bool $dryRun, bool $force, int $graceMinutes = 120)`**
   - Iterates active branches across active tenants (scoping strictly by `$tenantId` / `$branchId` when specified).
   - Evaluates each branch using `$branch->getTimezone() ?: ($tenantTimezone ?: 'Asia/Manila')` to derive that branch's local clinic day (`$today`) and UTC boundary (`$branchStartOfTodayUtc`).
   - Example: when an Asia/Manila branch enters 00:15 local time while UTC is still the previous date (16:15 UTC), Manila evaluates against its local calendar date without terminating branches in later western timezones (e.g., `America/New_York`) that are still in the same clinic day.

2. **Midnight-Crossing Grace Window (`isWithinMidnightGrace`)**
   - Active late-night charting is protected when `--force` is not passed: any prior-day open encounter with recent activity (`visit.started_at`, `visit.updated_at`, `ticket.started_at`, `chair.occupied_at`, `clinical_notes.updated_at`, or `visit_treatment_ledgers.updated_at` >= `now()->subMinutes($graceMinutes)`) is skipped and counted under `protected_active`.
   - Same-day open visits (`queue_date >= $today` or `started_at >= $branchStartOfTodayUtc`) are NEVER interrupted.
   - Completed visits (`status = 'completed'`) are NEVER touched.

3. **Reconciliation Sequence (`reconcileBranch`)**
   - Pass 1: Stale prior-day `'open'` `PatientVisit` rows (`completed_at IS NULL`, prior `started_at` or `queue_ticket.queue_date < $today`) -> `'interrupted'`, closes linked active ticket, frees chair, moves `'seated'`/`'checked_in'` appointment to `'needs_reschedule'`.
   - Pass 2: Remaining prior-day active `QueueTicket` rows -> `'done'` if linked visit completed, else `'cancelled'` (also cancels `pending_intake`/`queued` `WalkInIntake` rows), releases chair, moves appointment to `'needs_reschedule'`.
   - Pass 3: Any leftover `'occupied'` `DentistChairSession` rows whose ticket/visit has closed or belongs to prior days -> `'available'` with `chair.stale_session_released` security audit event.

## Command & Scheduler (`ReconcileQueueCommand` & `routes/console.php`)
- Removed the hardcoded `|| true` dry-run override in `app/Console/Commands/ReconcileQueueCommand.php`.
- Supported flags: `--report-only`, `--tenant=`, `--branch=`, `--grace-minutes=120`, `--force`.
- Security audit (`queue.reconciliation_audit`) is logged in report-only mode or when findings exist, preserving strict idempotency on repeat runs.
- `routes/console.php` now schedules `Schedule::command('clinic:reconcile-queue')->hourly()->withoutOverlapping();` so overnight transitions run within the first hour after each branch's local midnight rollover.
