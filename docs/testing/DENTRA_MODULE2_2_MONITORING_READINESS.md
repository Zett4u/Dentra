# DENTRA V2 — Module 2.2 Monitoring, Logging & Health Readiness

**Document ID:** `docs/testing/DENTRA_MODULE2_2_MONITORING_READINESS.md`
**Phase:** Module 2.2 — Phase F
**Date:** 2026-11-25
**Overall Monitoring Verdict:** **`PARTIAL — GAPS IDENTIFIED (Operational Health Endpoints Ready; App Log Rotation & External Error Alerting Missing)`**

---

## 1. Existing Health, Logging, Queue & Restart Assessment

| Area | Configuration & Implementation Inspected | Current Status | Findings & Assessment |
|---|---|---|---|
| **Framework Health (`/up`)** | [`bootstrap/app.php:20`](file:///home/zendrick/projects/Clinic/bootstrap/app.php#L20) | **`PASS`** | Built-in Laravel lightweight HTTP health route `/up` enabled. |
| **Operational Health (`/health`, `/api/health`)** | [`routes/web.php:48`](file:///home/zendrick/projects/Clinic/routes/web.php#L48), [`routes/api.php:23`](file:///home/zendrick/projects/Clinic/routes/api.php#L23), [`HealthCheckController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Api/V1/HealthCheckController.php) | **`PASS`** | Checks PDO DB connectivity, schema readiness (`migrations` + `tenants`), Redis `PING`, and webhook/JWKS config presence (`200 ok` vs `503 degraded`) without exposing secret values or asserting live Central pairing falsely. |
| **Docker Health Checks** | [`docker-compose.dokploy.yml:44-49,120-125,297-302,329-334`](file:///home/zendrick/projects/Clinic/docker-compose.dokploy.yml#L44-L49) | **`PASS`** | `web` checks `/robots.txt` (`15s`); `app` checks PHP-FPM socket `9000` + `php artisan db:monitor --max=100` (`20s`); `mysql` checks `SELECT 1`; `redis` checks `PING PONG`. **Gap:** `worker` and `scheduler` containers have no dedicated `healthcheck` block in compose (only `restart: unless-stopped`). |
| **Container Restart Behavior** | `docker-compose.dokploy.yml` (`web`, `app`, `worker`, `scheduler`, `mysql`, `redis`) | **`PASS`** | All 6 staging services specify `restart: unless-stopped`. |
| **Queue Health & Scheduler** | `docker-compose.dokploy.yml:135-267`, [`routes/console.php`](file:///home/zendrick/projects/Clinic/routes/console.php) | **`PASS` (Runtime `NOT VERIFIED`)** | Dedicated `worker` (`php artisan queue:work redis --queue=high,default,clinical,billing,notifications --sleep=3 --tries=3 --max-time=3600 --timeout=90`) and `scheduler` (`schedule:run` every 60s for reminders, `calendar:prune-changes`, `exports:prune-expired`, `appointments:mark-elapsed-no-show`). |
| **Docker Stdout Log Rotation** | `docker-compose.dokploy.yml:50-54,126-130,194-198,262-266,303-307,335-339` | **`PASS`** | `json-file` driver capped at `50m x 5` (250 MB/service max) for `web`/`app`/`mysql` and `20m x 3` (60 MB/service max) for `worker`/`scheduler`/`redis`. |
| **Laravel File Logs & Retention** | [`config/logging.php:55-75`](file:///home/zendrick/projects/Clinic/config/logging.php#L55-L75), [`.env.staging.example:36-38`](file:///home/zendrick/projects/Clinic/.env.staging.example#L36-L38) | **`GAP` (`Medium`)** | `.env.staging.example` sets `LOG_CHANNEL=stack`, **`LOG_STACK=single`**, `LOG_LEVEL=info`. `single` writes an unrotated `storage/logs/laravel.log` file onto persistent volume `app_storage`, risking unbounded disk growth over long runs (`daily` driver with `days: 14` exists in `config/logging.php` but is unused by default). |
| **Disk Capacity Monitoring** | Local/Compose config audit | **`GAP` (`Medium`)** | No VPS disk threshold alert script or automated monitoring check is configured in repository compose/scripts (`df -h` on `dentra_staging_mysql_data` & `app_storage` volumes). |
| **External Error Monitoring & Alerting** | `config/logging.php`, `.env.staging.example`, `bootstrap/app.php` | **`GAP` (`Medium`)** | No APM / exception tracker (e.g., Sentry, Bugsnag, OpenTelemetry) or automated Slack/email critical-alert hook configured in staging `.env` (`LOG_SLACK_WEBHOOK_URL` exists in `config/logging.php:78` only if added to `LOG_STACK`). |
| **Sensitive Info in Logs** | [`XoftwareOAuthController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Auth/XoftwareOAuthController.php), [`WebhookSecurityService.php`](file:///home/zendrick/projects/Clinic/app/Services/Webhook/WebhookSecurityService.php), `APP_DEBUG=false` | **`PASS` (Code Audit; Live `NOT VERIFIED`)** | Staging disables debug pages (`APP_DEBUG=false`). Webhook/auth logs capture event IDs, user IDs, denial reasons, timestamps — never printing secrets/private keys. Recommend periodic audit of `laravel.log` filters. |

---

## 2. Prioritized Practical Recommendations *(No Packages Installed or Prod Logging Changed in Module 2.2)*

1. **Priority P1 (Before Prolonged Staging / Production):** Switch staging `LOG_STACK=daily` (and set `LOG_DAILY_DAYS=14` or `30`) in Dokploy environment variables / `.env.staging.example` (after explicit authorization) so `storage/logs/laravel-*.log` auto-rotates cleanly instead of growing unbounded under `single`.
2. **Priority P1 (Pre-Deploy Host Check):** Verify available VPS disk capacity (`df -h`) on Hostinger VPS (`187.124.139.188`) and set a cron/Dokploy host disk alert (< 20% free).
3. **Priority P2 (Observability Hardening):** Add container healthchecks or `queue:monitor` / failed-job alerting for `dentra_staging_worker` and `dentra_staging_scheduler`, plus connect a critical error channel (`sentry` or `LOG_SLACK_WEBHOOK_URL` inside `LOG_STACK`) if approved by Project Owner.
4. **Priority P2 (Security Header Alignment):** Consider aligning Nginx static-asset security headers (`docker/nginx/default.conf`) with PHP `SecurityHeaders.php` (`X-Frame-Options: DENY` + HSTS) in a future separate infra PR.
