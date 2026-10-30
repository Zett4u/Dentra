# S1-07.1C Pre-Release & Staging Deployment Checklist

## 1. Database Migrations
- [x] Run `2026_01_01_000037_s1_07_1c_realtime_calendar_support.php`:
  - Adds `revision` to `appointments` table.
  - Creates `calendar_change_events` table with index on `[tenant_id, branch_id, id]`.
  - Creates `appointment_idempotency_keys` table.

## 2. Infrastructure & Environment
- [x] Redis connection configured and verified (`REDIS_HOST`, `REDIS_PORT`).
- [x] PHP-FPM / CLI server worker budget allocated (minimum 4 concurrent workers recommended in staging).
- [x] Reverse proxy (Nginx / Dokploy) configured with `proxy_buffering off` for `/app/calendar/stream`.

## 3. Automated Quality Verification
- [x] All 37 PHPUnit RealtimeCalendarTest tests pass (118 assertions).
- [x] All 24 PHPUnit AppointmentSchedulingTest tests pass (82 assertions).
- [x] All 24 Vitest frontend unit tests pass.
- [x] `tsc --noEmit` clean with 0 type errors.
- [x] `npm run lint` clean with 0 warnings/errors.
- [x] `calendar-realtime-multiclient.spec.ts` passes all 5 end-to-end scenarios.
- [x] `appointment-scheduling.spec.ts` passes.
- [x] `verify_popover_and_drilldown.spec.ts` passes.

## 4. Production Deployment Steps
1. Deploy code artifact to staging container.
2. Execute `php artisan migrate --force`.
3. Verify `/app/calendar/stream/status` reports `"status": "healthy"`.
4. Ensure cron worker runs `php artisan schedule:run` to maintain outbox pruning.
5. Perform manual two-browser smoke test on staging front-desk terminals.

