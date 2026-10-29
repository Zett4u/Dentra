# S1-05 — Security and Privacy Compliance Report (RA 10173 / OWASP ASVS)

## 1. Authentication & Browser Storage Security

- **Zero Client-Side Token Storage:**
  - DENTRA V2's React 19 + Inertia.js v2 frontend uses Laravel's stateful `web` session cookie (`HttpOnly`, `SameSite=Lax`, `Secure` in production).
  - Static enforcement: [`eslint.config.js`](file:///home/zendrick/projects/Clinic/eslint.config.js) configures `no-restricted-globals` and `no-restricted-properties` to fail the build on any reference to `localStorage` or `sessionStorage`.
  - Dynamic enforcement: [`tests/e2e/frontend-foundation.spec.ts`](file:///home/zendrick/projects/Clinic/tests/e2e/frontend-foundation.spec.ts) asserts `window.localStorage.length === 0` and `window.sessionStorage.length === 0` both before and after authentication.
- **Non-Production Development Harness Protection:**
  - `POST /dev/session-login` (`FrontendFoundationController::establishDevSession`) is double-guarded by `app()->environment(['local', 'testing']) && config('app.debug') === true` and aborts with `404` when `app.debug` is `false` or outside `local`/`testing` (verified by `FrontendFoundationTest::test_dev_session_login_helper_is_strictly_blocked_when_debug_is_false`).

## 2. Public vs. Authenticated Inertia Prop Segregation

- **Unauthenticated Requests (`GET /login`):**
  - `HandleInertiaRequests::share()` verifies `$this->resolveAuthenticatedTenantSession($request)`. When unauthenticated or lacking an active tenant membership, `auth`, `tenant`, `branch`, and `navigation` are strictly `null` and `capabilities` is `[]`.
- **Authenticated Cache Prevention:**
  - `HandleInertiaRequests::handle()` sets `Cache-Control: no-store, no-cache, must-revalidate, private` and `Pragma: no-cache` on all authenticated responses so browser history and intermediary caches cannot retain clinic context after sign-out.

## 3. RA 10173 (Philippine Data Privacy Act of 2012) Safeguards

- **Zero PHI in Global Shared Props:**
  - Global shared Inertia props contain only operational identity (`user.id`, `user.name`), tenant metadata, branch metadata, boolean capability flags, and navigation structure. Patient records are strictly forbidden in `HandleInertiaRequests`.
- **Contact Masking & SPI Medical Alert Gating in S1-06 UI Shell:**
  - The S1-06 Patient Registry UI shell (`Patients/RegistryShell.tsx`) demonstrates masked contact fields (`+63 917 *** **42`, `e***@synthetic-demo.local`) in directory tables and gates the chairside **Allergies & Medical Alerts (RA 10173 SPI)** banner on `clinical_records.read_limited` / `clinical_records.read`.
