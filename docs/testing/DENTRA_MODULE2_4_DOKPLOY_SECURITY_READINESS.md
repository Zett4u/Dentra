# DENTRA V2 — Module 2.4 Dokploy & Deployment Security Readiness (`BLK-STG-04`)

**Document ID:** `docs/testing/DENTRA_MODULE2_4_DOKPLOY_SECURITY_READINESS.md`
**Phase:** Module 2.4 — Phase D (`BLK-STG-04`)
**Date:** `2026-11-25`
**Classification:** Local code & Docker/Nginx config audit **VERIFIED** *(with actionable findings)* | Live Dokploy / Traefik VPS state **NOT VERIFIED — REQUIRES EXTERNAL VPS ACCESS**

---

## 1. Local Config, Middleware, Network & Container Audit Matrix

| Area | Source Inspected | Observed Finding | Classification |
|---|---|---|---|
| **Env & Debug Guard** | `.env.staging.example`, [`FrontendFoundationController.php:3675-3678`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/FrontendFoundationController.php#L3675-L3678) | `isDevAuthAllowed()` returns `app()->environment(['local', 'testing']) && config('app.debug') === true`. Route `POST /dev/session-login` returns `404` when `APP_ENV=staging` & `APP_DEBUG=false`. | **VERIFIED SAFE IN STAGING** *(Live Dokploy env values unverified)* |
| **Session Cookies & CSRF** | [`config/session.php:166-210`](file:///home/zendrick/projects/Clinic/config/session.php#L166-L210), `ValidateCsrfToken.php` | `http_only = env('SESSION_HTTP_ONLY', true)`, `secure = env('SESSION_SECURE_COOKIE', true)`, `same_site = env('SESSION_SAME_SITE', 'strict')`. `SecurityHeadersTest` passes `2/2` (`secure` & `strict`). | **VERIFIED** *(Requires HTTPS in staging or cookies won't persist)* |
| **Trusted Proxies** | [`bootstrap/app.php:27-29`](file:///home/zendrick/projects/Clinic/bootstrap/app.php#L27-L29) | Configures `$middleware->trustProxies(at: ...)` from env string/CSV. | **VERIFIED** *(Live `TRUSTED_PROXIES` env must be set for Traefik on Dokploy)* |
| **CORS Policy** | `php artisan config:show cors` | **Finding:** No custom `config/cors.php` published; Laravel default `cors` sets `allowed_origins: ['*']`, `allowed_methods: ['*']`, `allowed_headers: ['*']`, `supports_credentials: false` on `api/*` and `sanctum/csrf-cookie`. | **INVESTIGATED OPEN GAP** *(Recommend tightening `allowed_origins` on `api/*` before production)* |
| **Rate Limiting** | `routes/web.php`, [`routes/api.php`](file:///home/zendrick/projects/Clinic/routes/api.php) | Explicit `throttle` middleware applied to auth/OAuth (`xoftware-redirect` `20,1`, `xoftware-callback` `10,1`, `login.post` `20,1`), password resets, public portals (`confirm-appointment`, `portal/availability`, `display`), workforce invites, `api/v1/integration/challenge` (`30,1`), and `v1` API (`120,1`). | **VERIFIED** |
| **Security Headers vs. Nginx Overlap** | [`SecurityHeaders.php:19-42`](file:///home/zendrick/projects/Clinic/app/Http/Middleware/SecurityHeaders.php#L19-L42), [`docker/nginx/default.conf:10-62`](file:///home/zendrick/projects/Clinic/docker/nginx/default.conf#L10-L62) | **Defect Found in Nginx Config:** Nginx `default.conf` sets `X-Frame-Options "SAMEORIGIN"` and `X-XSS-Protection "1; mode=block"`, whereas Laravel `SecurityHeaders` sets `X-Frame-Options: DENY`, `X-XSS-Protection: 0`, and `Content-Security-Policy`. Additionally, Nginx `location ~ ^/(calendar/stream|api/v1/sse)` uses `add_header X-Accel-Buffering no;`, which suppresses parent `server`-level `add_header` directives in Nginx. | **INVESTIGATED OPEN CONFIG DEFECT** *(Low/Med priority: harmonize `default.conf` headers with `SecurityHeaders.php` under staging/infra PR)* |
| **Container Entrypoint Migration** | [`docker/php/entrypoint.sh:98-115`](file:///home/zendrick/projects/Clinic/docker/php/entrypoint.sh#L98-L115), `docker-compose.dokploy.yml:96` | `app` sets `RUN_MIGRATIONS="true"` (`worker`/`scheduler` set `"false"`). If DB wait (`60s`) times out, `entrypoint.sh` logs error but continues to `php artisan migrate --force --no-interaction`. | **INVESTIGATED OPEN CONFIG RISK** |
| **PHP Extensions (`redis` vs local)** | `dentra-web` (`openssl pdo_mysql sodium`) vs `docker/php/Dockerfile:21` | `Dockerfile` installs `redis` extension via `install-php-extensions`; local `dentra-web` image lacks `phpredis`, causing local `RedisStreamService` MySQL fallback loop (`153M` `laravel.log`). | **VERIFIED STAGING DOCKERFILE HAS `redis`** *(Live staging container php -m unverified)* |

---

## 2. Required Live Dokploy / Traefik / Xoftware X Verification (Authorized Operator Only)

The following items **cannot** be checked without VPS/Dokploy credentials and remain **`NOT VERIFIED`**:
1. Verify live Dokploy env vars (`APP_ENV=staging`, `APP_DEBUG=false`, `TRUSTED_PROXIES`, `LOG_STACK=daily`, `SESSION_DOMAIN`, `SESSION_SECURE_COOKIE=true`, `XOFTWARE_INTEGRATION_ENABLED=true`, valid KMS encryption keys & webhook secrets — without printing secret values).
2. Confirm Traefik TLS termination + HTTPS certificate validity for `clinicstaging.xoftwarex.com`.
3. Verify `curl -i -X POST https://clinicstaging.xoftwarex.com/dev/session-login` returns HTTP `404`.
4. Verify live `php -m` inside staging `app`, `worker`, and `scheduler` containers includes `redis`, `pdo_mysql`, `sodium`, and `openssl`.
5. Verify live OIDC PKCE handshake, Central JWKS fetch, `satellite_pairing_trusts` pairing, M2M assertions, and signed webhook delivery between Central `staging.xoftwarex.com` and DENTRA staging.
