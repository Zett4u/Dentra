# DENTRA Notification Queue & Processing Isolation

## Dedicated Worker Topology
- **Config:** `config/notifications.php` routes `EmitDomainNotificationsJob` exclusively onto Redis queue `env('NOTIFICATION_QUEUE', 'notifications')` via `$this->onConnection(...)` + `afterCommit()`, `tries = 3`, `timeout = 60s`, and backoff `[15, 60]`. `SendAppointmentConfirmationEmailJob` enforces `tries = 3, timeout = 30`, and `SendClinicTransactionalEmailJob` uses `backoffSeconds + 15` lease cushion with `DeliveryExecutionService` dispatching terminal delivery failures on max attempts.
- **Container Separation (`docker-compose.dokploy.yml`):**
  - Core `worker` (`dentra_staging_worker`): `--queue=high,default,clinical,billing` (no longer competes with notification fanout).
  - Dedicated `notification_worker` (`dentra_staging_notification_worker`): `--queue=notifications --sleep=2 --tries=3 --max-time=3600 --timeout=60 --max-jobs=500 --memory=256`, container resource limit `cpus: 0.50`, `memory: 512M`, `MAIL_SCHEME`, `MAIL_REPLY_TO_ADDRESS`, `MAIL_REPLY_TO_NAME`, `MAIL_EHLO_DOMAIN` env parity, and `php`-based `/proc/[0-9]*/cmdline` `healthcheck` matching `artisan\0queue:work` + `\0--queue=notifications\0` (avoiding missing `pgrep` in `php:8.3-fpm`).
- **Non-Fatal Transaction Safety:** `DomainNotificationDispatcher` wraps `EmitDomainNotificationsJob::dispatch()` in a `try/catch` post-commit boundary so queue or Redis failures never roll back or slow down appointment, billing, or clinical mutations.
- **Outbox & Scheduler Reliability:** `OutboxRelayService` fallback (`realtime:relay-outbox --once --batch=100 --lease=60`) is scheduled `everyMinute()->withoutOverlapping()`, and `availability:evaluate-followups` / `followups:evaluate-clinical` run under distributed `Cache::lock(..., 300)` + `chunkById(100)`.
- **O(1) Recipient Query Budget:** `NotificationRecipientResolver` batch-loads tenant, branch, `TenantMembership`, `BranchMembership`, `DentistProfile`, `PatientDoctorAssignment`, and `EntitlementResolver` snapshots in constant queries (~10–15 queries total regardless of staff count) instead of ~19 queries/user.

## Separate Deployment Rollout Note (Not Yet Deployed)
When approved for staging rollout after branch review, pre-build and start the new `notification_worker` alongside `app`, `worker`, and `scheduler`:
```bash
docker compose -p dentra-staging-cr3whh --env-file .env -f ./docker-compose.dokploy.yml up -d --build --wait app worker notification_worker scheduler
```
