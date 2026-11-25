# DENTRA V2 — Module 2.4.1 CORS Policy Review & Remediation

**Document ID:** `docs/testing/DENTRA_MODULE2_4_1_CORS_REVIEW.md`
**Phase:** Module 2.4.1 — Priority 5
**Date:** `2026-11-25`
**Status:** **IMPLEMENTED AND LOCALLY VERIFIED**

---

## 1. Root Cause Analysis

`config/cors.php` was absent from the repository, causing Laravel 11's built-in `HandleCors` defaults (`php artisan config:show cors`) to allow wildcard origins (`allowed_origins: ['*']`, `allowed_methods: ['*']`, `allowed_headers: ['*']`, `supports_credentials: false`) across `api/*` and `sanctum/csrf-cookie`.

---

## 2. Endpoint & Integration Audit

Reviewed [`routes/web.php`](file:///home/zendrick/projects/Clinic/routes/web.php) and [`routes/api.php`](file:///home/zendrick/projects/Clinic/routes/api.php):
- **Web App / Inertia / SSE / Public Availability & Confirmation Portals / Waiting Room TV Display:** Same-origin web routes served from the DENTRA origin itself; no cross-origin browser CORS required.
- **Xoftware X OIDC (`/auth/xoftware-redirect`, `/auth/xoftware-callback`):** Full browser top-level GET/POST navigation + server-side backchannel token exchange; not cross-origin XHR.
- **Webhooks & Provider Callbacks (`v1/webhooks/xoftware`, `v1/webhooks/provider/*`, `v1/integration/challenge`, `/health`, `/v1/health`):** Server-to-server HTTP requests without browser `Origin` preflight enforcement.
- **Sanctum / Authenticated APIs (`/api/tenant`, `/api/navigation`, `/api/exports/*`, `/api/documents/download`):** Should only allow explicit trusted frontend origin(s), never arbitrary third-party web origins (`*`).

---

## 3. Correction Applied (`config/cors.php`)

Published explicit [`config/cors.php`](file:///home/zendrick/projects/Clinic/config/cors.php):
- `paths`: `['api/*', 'sanctum/csrf-cookie']`
- `allowed_origins`: env-driven `CORS_ALLOWED_ORIGINS` CSV list defaulting safely to `[rtrim((string) env('APP_URL', 'http://localhost'), '/')]` — **no wildcard `*`**, and no invented production/Central origins.
- `allowed_methods`: explicit `['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']`
- `allowed_headers`: explicit `['Accept', 'Authorization', 'Content-Type', 'X-CSRF-TOKEN', 'X-Requested-With', 'X-XSRF-TOKEN']`
- `supports_credentials`: `false` (no credentialed wildcard CORS possible)

---

## 4. Verification & Evidence

- `docker exec dentra-web php -l config/cors.php` -> **`No syntax errors detected`**, exit `0`.
- `docker exec dentra-web php artisan config:show cors` -> Verified `allowed_origins: [http://localhost]`, explicit methods/headers, `supports_credentials: false`.
- `SecurityHeadersTest::test_unauthenticated_sse_and_cors_config_preserve_strict_security_boundaries` -> Asserts `'*'` is absent from `config('cors.allowed_origins')` and `supports_credentials === false` (**`3/3` passed**, exit `0`).
- **Operational Note for Staging:** If any external browser origin (not server-to-server) later requires API CORS access, add it explicitly via `CORS_ALLOWED_ORIGINS` in Dokploy staging env rather than re-enabling `*`.
