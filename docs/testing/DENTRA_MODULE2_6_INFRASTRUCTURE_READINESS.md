# DENTRA V2 — Module 2.6 Infrastructure & Staging Readiness Audit

**Document ID:** `docs/testing/DENTRA_MODULE2_6_INFRASTRUCTURE_READINESS.md`
**Phase:** Module 2.6 — Phase 5 (Configuration, Security, Runtime, Xoftware X & Dokploy Audit)
**Date:** `2026-11-25`
**Scope Boundary:** Based strictly on local repository inspection and local container checks. **Live staging VPS (`187.124.139.188`), Dokploy secrets, Traefik edge certificates, and live `staging.xoftwarex.com` roundtrips remain `NOT VERIFIED ON STAGING`.**

---

## 1. Application Security Configuration Review

| Control | Source / Evidence Inspected | Verified Local State | Staging Requirement & Status |
|---|---|---|---|
| **Debug & Dev Session Route Block** | `.env.staging.example:13`, [`FrontendFoundationController.php:3675-3678`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/FrontendFoundationController.php#L3675-L3678), [`routes/web.php:82`](file:///home/zendrick/projects/Clinic/routes/web.php#L82) | `APP_ENV=staging` + `APP_DEBUG=false` disables `isDevAuthAllowed()`, causing `POST /dev/session-login` to fail closed with `404`. | **REQUIRED LIVE CHECK:** `POST https://clinicstaging.xoftwarex.com/dev/session-login` must return `404`. *(Not Verified on Staging)* |
| **Session & Cookie Hardening** | [`config/session.php:172-202`](file:///home/zendrick/projects/Clinic/config/session.php#L172-L202), [`.env.staging.example:57-62`](file:///home/zendrick/projects/Clinic/.env.staging.example#L57-L62) | Defaults: `http_only=true`, `secure=true`, `same_site=strict`; `.env.staging.example` sets `SESSION_DRIVER=redis`, `SESSION_SECURE_COOKIE=true`, `SESSION_SAME_SITE=lax` *(required so cross-site OIDC GET callback preserves session cookie)*. | Confirm Dokploy `.env` uses HTTPS + `SESSION_SECURE_COOKIE=true` + `SESSION_SAME_SITE=lax`. *(Not Verified on Staging)* |
| **CORS Origin Allowlist** | [`config/cors.php`](file:///home/zendrick/projects/Clinic/config/cors.php) *(untracked Group 4a)* | Restricts `paths` (`api/*`, `sanctum/csrf-cookie`) to `CORS_ALLOWED_ORIGINS` (defaulting to trimmed `APP_URL`), `supports_credentials => false`. | Set `CORS_ALLOWED_ORIGINS=https://clinicstaging.xoftwarex.com` explicitly in Dokploy env. *(Not Verified on Staging)* |
| **Security Headers & HSTS** | [`SecurityHeaders.php:19-40`](file:///home/zendrick/projects/Clinic/app/Http/Middleware/SecurityHeaders.php#L19-L40), [`docker/nginx/default.conf`](file:///home/zendrick/projects/Clinic/docker/nginx/default.conf) | Laravel emits `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-XSS-Protection: 0`, `Permissions-Policy`, `Content-Security-Policy`, and `Strict-Transport-Security` when `$request->isSecure()`. Nginx static blocks emit matching `DENY` / `nosniff` / `0`. | **Config gap noted:** `docker-compose.dokploy.yml` relies on Traefik TLS + `TRUSTED_PROXIES` so `$request->isSecure()` evaluates true for HSTS (`X-Forwarded-Proto: https`). Verify live HTTPS headers. *(Not Verified on Staging)* |
| **Trusted Proxies** | [`bootstrap/app.php:25-30`](file:///home/zendrick/projects/Clinic/bootstrap/app.php#L25-L30), `docker-compose.dokploy.yml:95` | `trustProxies` reads `TRUSTED_PROXIES` (`10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,127.0.0.1`). | Verify actual Docker internal subnet matches Traefik peer on Dokploy host. *(Not Verified on Staging)* |
| **CSRF & Rate Limiting** | `ValidateCsrfToken.php`, `routes/web.php:51-64`, `routes/api.php:26-27` | OAuth redirect (`20,1`), callback exchange (`10,1`), `login.post` (`20,1`), password reset (`20,1`), challenge (`30,1`), display (`120,1`). | Operational in local app; verify under Traefik IP forwarding (`X-Real-IP` / `X-Forwarded-For`). *(Not Verified on Staging)* |
| **Secret Management** | `.env.staging.example:12-34,46-53,94-96` | `APP_KEY`, 5 clinic crypto keys, 5 patient crypto keys (`AES-256-GCM`/`HMAC-SHA256`), `DB_PASSWORD`, `REDIS_PASSWORD`, `MAIL_PASSWORD`, `XOFTWARE_CLIENT_SECRET`, `XOFTWARE_WEBHOOK_SECRET` are operator-supplied env vars (zero secrets stored in Git). | **OWNER ACTION REQUIRED:** Confirm all Dokploy secrets populated & backed up safely offline before deploy. |

---

## 2. Nginx, PHP-FPM, Entrypoint & Container Readiness

- **Nginx Syntax Check:** Verified locally via `docker run --rm -v .../docker/nginx/default.conf:/etc/nginx/conf.d/default.conf:ro nginx:alpine sh -c "nginx -t"` -> **`syntax is ok` / `test is successful` (exit `0`)**. `fastcgi_buffering off` and `add_header X-Accel-Buffering no` preserved for `/calendar/stream` and `/api/v1/sse`.
- **PHP Runtime Divergence Found:**
  - Local `dentra-web` (`dentra-s0-php82:latest`) runs **PHP 8.2.35** with `bcmath, intl, openssl, pcntl, pdo_mysql, sodium` and **no `phpredis` extension** (`php -m`).
  - Staging [`docker/php/Dockerfile`](file:///home/zendrick/projects/Clinic/docker/php/Dockerfile#L1-L21) builds **`php:8.3-fpm`** and installs `pdo_mysql redis bcmath zip intl pcntl opcache gd`, plus pre-builds Composer `--no-dev` and Vite assets into `/var/www/public-image-dist`.
- **Entrypoint Migration Policy (`docker/php/entrypoint.sh:98-116`):**
  - Only `app` runs `RUN_MIGRATIONS="true"`; `worker` and `scheduler` set `"false"`.
  - Group 4a hardening exits **`exit 1`** if `php artisan db:monitor --max=100` fails after `DB_WAIT_MAX_TRIES` (`default 30`), preventing silent continuation into `php artisan migrate --force --no-interaction` against an unready database.
- **Health Checks:** [`HealthCheckController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Api/V1/HealthCheckController.php) (`/api/health`, `/api/v1/health`) checks PDO connectivity, `migrations`/`tenants` tables, Redis ping when `redis` driver active, and webhook config presence (never claiming live Central pairing from static presence alone). `docker-compose.dokploy.yml` configures container healthchecks for `web`, `app`, `mysql`, and `redis`.

---

## 3. Redis, Queue Worker, Scheduler & Logging Readiness

- **Redis Fallback Stability:** [`RedisStreamService.php`](file:///home/zendrick/projects/Clinic/app/Domains/Realtime/Services/RedisStreamService.php) (`lines 135–168`) limits identical fallback log emissions to once per `300s` (`static` + `file` cache), reducing `storage/logs/laravel.log` noise from `153M` to `<1M` when Redis streams degrade, while falling back cleanly to MySQL (`null`).
- **Logging Configuration Risk Found (`BLK-STG-05`):**
  - [`.env.staging.example:37`](file:///home/zendrick/projects/Clinic/.env.staging.example#L37) sets **`LOG_STACK=single`** (no daily rotation), and `docker-compose.dokploy.yml` does **not** override `LOG_STACK` or `LOG_DAILY_DAYS`.
  - **Required Staging Config:** Set **`LOG_STACK=daily`** and **`LOG_DAILY_DAYS=14`** in Dokploy env before staging go-live; container `json-file` logs already rotate at `50m x 5` (`web`/`app`/`mysql`) and `20m x 3` (`worker`/`scheduler`/`redis`).
- **Worker & Scheduler Definitions:** `docker-compose.dokploy.yml` runs `queue:work redis --queue=high,default,clinical,billing,notifications --sleep=3 --tries=3 --max-time=3600 --timeout=90` and `while true; do php artisan schedule:run --verbose --no-interaction & sleep 60; done`. Live running status on VPS is **`NOT VERIFIED ON STAGING`**.

---

## 4. Xoftware X Staging Integration Verification Checklist *(All Live Checks `NOT VERIFIED`)*

Static inspection confirms client code & middleware exist (`XoftwareOAuthController`, `XoftwareJwtValidator` allowing only `RS256`/`ES256`/`EdDSA` and blocking `none`/`HS256`, `WebhookSecurityService` checking `MAX_TIMESTAMP_DRIFT_SECONDS = 300` + `hash_equals`, `CentralEntitlementClient`, `SatelliteChallengeController`), **but static inspection does not prove live connectivity**. Execute during authorized Module `2.6`/`2.7`:

- [ ] **OIDC Login Roundtrip:** Initiate `/auth/xoftware-redirect` against `https://staging.xoftwarex.com`; verify PKCE `S256` callback returns valid session & links `external_identities`.
- [ ] **JWKS Signature Validation:** Fetch `https://staging.xoftwarex.com/.well-known/jwks.json` from `dentra_staging_app`; confirm `RS256`/`ES256`/`EdDSA` `kid` match succeeds and forged/`alg=none`/`HS256` JWT fails closed.
- [ ] **M2M & Challenge Verification:** Verify `POST /api/v1/integration/challenge` & outbound entitlement sync succeed against `staging.xoftwarex.com`.
- [ ] **Inbound Signed Webhook & Replay Rejection:** Deliver valid HMAC-SHA256 webhook from Central -> verify `ProcessedWebhookEvent` idempotency; verify forged signature (`401`/`403`) & expired `>300s` timestamp rejection.
- [ ] **Tenant Subscription & Feature Sync:** Verify `QA-CLINIC-A` (`Pro`), `QA-CLINIC-B` (`Expired`), and `QA-CLINIC-C` (`Starter`) sync accurately without privilege escalation.
- [ ] **Expired & Cross-Tenant Isolation:** Confirm expired Central payload enforces Read-Only immediately and wrong-tenant claims fail closed.

---

## 5. Dokploy Deployment Architecture & Rollback Profile (`docker-compose.dokploy.yml`)

- **Current Method:** Compose stack `dentra_staging` (`web`, `app`, `worker`, `scheduler`, `mysql`, `redis`) on `187.124.139.188`, Traefik `websecure` (`letsencrypt`), `mysql` & `redis` unexposed on `dentra_staging_backend_net`.
- **Volume Sync Behavior:** `app` shares `app_public` and `app_public_build` with `web`; `entrypoint.sh` syncs `/var/www/public-image-dist/.` on startup. **Risk:** If a release fails mid-boot before syncing or leaves stale `public/build`, verify Vite asset hashes cleanly post-deploy.
- **Missing / Operator-Provided Env Values Required on Dokploy:** `CORS_ALLOWED_ORIGINS`, `LOG_STACK=daily`, `LOG_DAILY_DAYS=14`, all `APP_KEY`/`*_ENC_KEY_V1`/`*_LOOKUP_KEY_V1` secrets, `DB_*`, `REDIS_PASSWORD`, `MAIL_PASSWORD`, `XOFTWARE_CLIENT_ID/SECRET`, `XOFTWARE_WEBHOOK_SECRET`, and confirmed `TRUSTED_PROXIES`.
- **Rollback Procedure:** Stop updated containers -> restore pre-deploy `dentra_staging` MySQL dump & `app_storage` archive -> redeploy prior known-good Git SHA (`91cca38` or last approved SHA) via Dokploy -> verify `/api/v1/health` + smoke login.
