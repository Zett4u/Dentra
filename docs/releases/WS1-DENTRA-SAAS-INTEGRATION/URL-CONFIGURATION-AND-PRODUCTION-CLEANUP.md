# URL Configuration & Production Cleanup Report (`WS1-06`)

**Branch / Worktree:** `feat/ws1-020-dentra-saas-oidc-entitlement-parity` (`/home/zendrick/projects/Clinic-ws1-020`)

---

## 1. Configuration Additions

**File:** `config/services.php`

Added explicit optional keys under `services.xoftware_x`:
- `'billing_url' => env('XOFTWARE_BILLING_URL')`
- `'billing_self_service_enabled' => filter_var(env('BILLING_SELF_SERVICE_ENABLED', false), FILTER_VALIDATE_BOOLEAN)`

Live safety defaults preserve `BILLING_SELF_SERVICE_ENABLED=false` and `MAYA_VAULT_ENABLED=false`.

---

## 2. Backend Changes

- `app/Domains/Subscription/Services/XoftwarePricingClient.php`:
  - Removed `'https://staging.xoftwarex.com'` fallback from `resolveCentralBaseUrl()`.
  - Resolves Central base URL from `SatellitePairingTrust::current()->central_issuer`, then `services.xoftware_x.billing_url`, `services.xoftware_x.identity_url`, or `services.xoftware_x.issuer`.
  - In `production`, rejects non-HTTPS (`http://`) or unconfigured URLs (returning `''` and logging a warning).
  - Removed synthetic PHP pricing fabrication (`getAuthoritativeBaselinePlans()`). Uncached/unavailable Central responses return `['plans' => [], 'is_live' => false, 'unavailable' => true, ...]` while continuing to serve stale cached live catalog snapshots (`is_live: false, stale: true`) if available; frontend `PricingSection.tsx` already renders an empty-catalog retry/walkthrough state.
- `app/Domains/Platform/Services/PlatformAccountManagementService.php`:
  - Removed `'https://staging.xoftwarex.com'` fallback in central recovery and delegation metadata; enforces HTTPS in `production`.
- `app/Http/Middleware/EnsurePlatformOperator.php`:
  - Replaced `'https://staging.xoftwarex.com'` prop fallback with `config('services.xoftware_x.issuer') ?: config('services.xoftware_x.identity_url') ?: ''`.

---

## 3. Frontend Changes

- `resources/js/Pages/Platform/Settings.tsx`: changed `defaultIssuer` default from `'https://staging.xoftwarex.com'` to `''`, `appEnvironment` default to `'production'`, and replaced fallback `'https://clinicstaging.xoftwarex.com'` label with `'Not configured'`.
- `resources/js/Pages/Errors/RestrictedAccess.tsx`: changed `centralIssuer` default prop from `'https://staging.xoftwarex.com'` to `''`.
