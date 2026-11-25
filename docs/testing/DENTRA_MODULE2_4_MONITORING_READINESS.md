# DENTRA V2 — Module 2.4 Monitoring, Logging & Health Readiness (`BLK-STG-05`)

**Document ID:** `docs/testing/DENTRA_MODULE2_4_MONITORING_READINESS.md`
**Phase:** Module 2.4 — Phase E (`BLK-STG-05`)
**Date:** `2026-11-25`
**Classification:** Local log & root-cause audit **COMPLETE** | Live staging logging/alerting implementation **PENDING OWNER & INFRA APPROVAL (`BLK-STG-05` remains OPEN)**

---

## 1. Local & Repository Audit Across Required Monitoring Surfaces

1. **Application Log Channel & Rotation:** `.env` and `.env.staging.example` both set `LOG_CHANNEL=stack`, `LOG_STACK=single`. `single` writes an unbounded `storage/logs/laravel.log` without rotation; `daily` in `config/logging.php` defaults `days => env('LOG_DAILY_DAYS', 14)`.
2. **Local Disk Consumption Finding (`153M` `laravel.log`):** Observed `storage/logs/laravel.log` at **`153M`** (`Nov 25 00:58`). Root cause verified in [`RedisStreamService.php:116`](file:///home/zendrick/projects/Clinic/app/Domains/Realtime/Services/RedisStreamService.php#L116): catches `Class "Redis" not found` in local `dentra-web` (`dentra-s0-php82:latest` missing `phpredis`) and emits `Log::info("Redis stream read fallback to MySQL for tenant {$tenantId}: ...")` on every read poll.
3. **Health Endpoints:** `routes/api.php` exposes `/health` and `/v1/health` (`HealthCheckController`) reporting runtime readiness and webhook secret configuration.
4. **Queue & Worker Health:** `worker` and `scheduler` containers in `docker-compose.dokploy.yml` set `RUN_MIGRATIONS="false"`, but lack Docker `HEALTHCHECK` directives or failed-job alert notifications. Local `.env` uses `QUEUE_CONNECTION=sync`; staging uses Redis.
5. **Webhook & Signature Failure Tracking:** `WebhookController` & `WebhookSecurityService` log failed signatures / issuers / drift and persist valid delivery IDs in MySQL, but there is no external Slack/email alert threshold on repeated `401`/`403` bursts.
6. **Xoftware OIDC & Entitlement Failure Visibility:** `XoftwareOAuthController` and `CentralEntitlementClient` log errors and surface explicit error codes to UI, without external APM aggregation.
7. **Database Connectivity & Lock Health:** `php artisan db:monitor --max=100` works cleanly (`[1] OK`), and MySQL slow-query / deadlock external alerts are not configured in compose.
8. **Redis Health:** `dentra-s0-redis` responds `PONG`; compose uses Redis for staging cache/queue/session.
9. **Backup Job Success/Failure Alerts:** No automated staging backup cron/alerting exists in repo or verified VPS schedule (`BLK-STG-02`).
10. **Host Disk & Container Restart Monitoring:** Host root `/` has `937G` free (`2%` used), while live Hostinger VPS disk/inode usage & container restart alerts are not verified externally.
11. **Scheduled Task Execution (`routes/console.php`):** Registered commands cleanly use `->withoutOverlapping()` (`clinic:evaluate-reminders` every 15m, `appointments:send-automated-reminders` hourly, `calendar:prune-changes` hourly, `exports:prune-expired` daily, `appointments:mark-elapsed-no-show` hourly).
12. **Auth/Tenant Security Anomaly Alerts:** `security_audit_events` persists authoritative audit events in MySQL, though off-host SIEM / Slack alerting is not yet wired.

---

## 2. Recommended Pre-Staging Actions (No Unapproved Paid Tooling / Container Alterations Made)

- **Immediate Free Config Remediation (Staging Dokploy Env):** Set `LOG_STACK=daily`, `LOG_DAILY_DAYS=14`, and `LOG_LEVEL=warning` (or `info` during UAT) in Dokploy staging env — resolves unbounded single-file growth (`laravel.log`).
- **Local Hygiene Suggestion:** Truncate local `storage/logs/laravel.log` (`: > storage/logs/laravel.log`) once reviewed, and rate-limit or downgrade the missing-Redis fallback log in `RedisStreamService.php` in a focused maintenance patch so local dev environments without `phpredis` do not loop-fill logs.
- **Healthchecks & Alerts (Infra Approval Needed):** Add lightweight `HEALTHCHECK` probes to `worker` (`php artisan queue:monitor` / PID check) and `scheduler`, plus a free Uptime Kuma / Dokploy webhook alert hitting `/api/health` + VPS `df -h` threshold (`>80%`).
