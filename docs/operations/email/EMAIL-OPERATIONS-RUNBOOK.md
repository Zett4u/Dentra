# DENTRA Email Operations Runbook

**Date:** 2026-12-05

---

## 1. Safe Health-Monitoring Checks (Zero PHI, Zero Secrets)

1. **Public Health Endpoint (`GET /api/health`):**
   - Check `checks.mail_delivery` and `mail_delivery.status`:
     - `ready`: Outbound delivery permitted (`MAIL_DELIVERY_MODE=operational` or non-empty `MAIL_ALLOWED_RECIPIENTS` or non-staging).
     - `blocked_by_staging_policy`: Staging safeguard is actively cancelling all outbound SMTP mail.
2. **Container Environment Parity (`dentra_staging_app`, `worker`, `scheduler`):**
   ```bash
   for c in dentra_staging_app dentra_staging_worker dentra_staging_scheduler; do
     echo "=== $c ==="
     docker exec "$c" php -r "require 'vendor/autoload.php'; \$a=require 'bootstrap/app.php'; \$a->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap(); echo json_encode(['env'=>app()->environment(),'mailer'=>config('mail.default'),'mode'=>config('mail.delivery_mode'),'allow_count'=>count(config('mail.allowed_recipients')),'host'=>config('mail.mailers.smtp.host'),'port'=>config('mail.mailers.smtp.port')]).PHP_EOL;"
   done
   ```
3. **Queue Backlog & Failed Jobs:**
   ```bash
   docker exec dentra_staging_app php artisan queue:monitor redis:high,redis:default,redis:clinical,redis:billing,redis:notifications
   docker exec dentra_staging_app php artisan queue:failed
   ```
4. **Delivery Lifecycle Counts (Zero PHI):**
   ```bash
   docker exec dentra_staging_app php artisan tinker --execute="echo json_encode(App\Models\NotificationDelivery::withoutGlobalScopes()->selectRaw('status, COUNT(*) as total')->groupBy('status')->pluck('total','status'));"
   ```
5. **Log Monitoring (PHI-Redacted):**
   - Watch `storage/logs/laravel.log` for:
     - `Blocked outbound SMTP email in staging` (empty allowlist in `allowlist` mode)
     - `Blocked outbound email outside MAIL_ALLOWED_RECIPIENTS allowlist`
     - `email.transactional_failed` in `security_audit_logs` (SMTP auth, TLS, or transport errors).

## 2. Emergency Kill Switch
- To halt all external patient emails immediately in staging without taking down the web app: set `MAIL_DELIVERY_MODE=allowlist` and `MAIL_ALLOWED_RECIPIENTS=<admin-mailbox>` (or empty) in Dokploy and redeploy.

## 3. Local Async Queue Development (Zero Blocking UI)
- Set `QUEUE_CONNECTION=redis` (with `REDIS_CLIENT=phpredis` or `predis`, matching your local Redis host/port) so HTTP requests return as soon as the DB transaction commits instead of executing SMTP inside the web request (`QUEUE_CONNECTION=sync` causes 5–10s UI waits).
- Start a local worker consuming all clinic queues:
  ```bash
  php artisan queue:work redis --queue=high,default,clinical,billing,notifications --tries=3
  ```
- **Container note:** The legacy `dentra-web` PHP 8.2 container does not include `ext-redis`; use an image built from `docker/php/Dockerfile` (which includes `phpredis`) when running local Redis queue workers in Docker.
