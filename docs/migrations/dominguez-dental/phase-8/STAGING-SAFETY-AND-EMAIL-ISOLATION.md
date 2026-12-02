# Staging Safety and Email Isolation Report

**Target Environment:** `https://clinicstaging.xoftwarex.com` (`dentra-staging-cr3whh`)  
**Previous Finding:** `MAIL_MAILER=smtp` (`mail5009.site4now.net`) was active with Redis queue and a running minute/hourly scheduler.

## 1. Remediation Implemented (Persistent Across Container Recreation)
1. **Compose Specification Hard-Lock (`docker-compose.dokploy.yml`, commit `943d97f`):**
   - Set `MAIL_MAILER: log` directly in environment blocks of all three PHP services:
     - `app` (`dentra_staging_app`)
     - `worker` (`dentra_staging_worker`)
     - `scheduler` (`dentra_staging_scheduler`)
2. **Host `.env` Alignment:**
   - Updated `MAIL_MAILER="log"` in `/etc/dokploy/compose/dentra-staging-cr3whh/.env` and `/etc/dokploy/compose/dentra-staging-cr3whh/code/.env` (without exposing or disturbing existing non-mail secrets).

## 2. Runtime Verification Across All Processes

| Process / Runtime | Verified `mail.default` | Verified Queue / Scheduler State |
|---|---|---|
| `dentra_staging_app` | `log` | `APP_ENV=staging`, `APP_DEBUG=false`, `QUEUE=redis`, `CACHE=redis` |
| `dentra_staging_worker` | `log` | `JOBS_PENDING=0`, `DELIVERIES_PENDING=0` |
| `dentra_staging_scheduler` | `log` | Checked after `up -d --force-recreate --no-deps scheduler`: `RECREATED_SCHEDULER_MAIL_DEFAULT=log` |
| SMS / Gateway Drivers (`TenantProviderConfig`) | `N/A` (`0` rows) | `TENANT_PROVIDER_CONFIGS=0`; `XoftwareGatewayService` & `PlatformDefaultSmsDriver` run in-process stubs |
| Email Dispatch Jobs (`Mail::to(...)`) | `log` | `SendClinicTransactionalEmailJob`, `SendStaffPasswordResetEmailJob`, `SendAppointmentConfirmationEmailJob` all route through `config('mail.default')` |

## 3. Non-Delivery Proof
- Executed `Mail::raw("Phase 8 staging log mailer verification probe", ...)` inside `dentra_staging_app`: succeeded without touching any external SMTP host (`MAIL_LOG_PROBE_SENT_TO_LOG=OK`; suppressed at `LOG_LEVEL=info` since Symfony LogTransport emits `debug`).
- `dentra_staging_scheduler` executes `routes/console.php` commands safely under `MAIL_MAILER=log` and `DELIVERIES_PENDING=0`, and zero legacy notifications/email jobs are imported.

**Result:** **PASS**
