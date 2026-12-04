# Rollback & Deployment Safety Plan

## Deployment Policy

This feature was implemented and verified locally without automatic deployment (`DO NOT deploy automatically`). Production or shared staging promotion should follow clinic change-control approval.

## Forward Migration

- Additive columns in `2026_12_04_000001_add_branch_scheduling_capacity_settings.php` default safely (`max_appointments_per_hour = 3`, `duration_minutes = 60`, `default_appointment_duration_minutes = 60`), preserving existing 1-hour appointments without data backfill failures.
- Run standard migration during deployment:
  - `php artisan migrate --force` (additive schema only; **never** run `migrate:fresh` or `db:wipe`).

## Rollback Plan

1. **Application Rollback:** Deploy previous build tag if needed; existing 1-hour queries remain backward-compatible because `selected_slot` and `scheduled_start_at`/`scheduled_end_at` contracts are preserved.
2. **Database Rollback (if ever required):** `php artisan migrate:rollback --step=1` drops only the new additive columns and index added by `2026_12_04_000001_add_branch_scheduling_capacity_settings.php` without modifying existing appointment rows or patient records.
