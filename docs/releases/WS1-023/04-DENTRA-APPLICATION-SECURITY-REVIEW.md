# WS1-023 (4) — DENTRA Application Security Review & Remediations

**Target Branch:** `feat/ws1-023-dentra-security-parity` (`/home/zendrick/projects/Clinic-ws1-023`)  
**Audit Method:** Systematic 5-domain static code & Compose review (Auth/OIDC, Authorization/Multi-Tenancy, API/Upload/SSRF, Audit/Cryptography, Infrastructure/Compose) + targeted & full PHPUnit validation.

---

## 1. Remediated Findings (`WS1-023` Commit Scope)

| ID | Severity | Domain | Finding Summary | Fix Implemented | Regression Test |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **SEC-01** | **High** | Auth / Session | `PasswordResetController`, `User::revokeRememberedAccess()`, `setupWorkforceAccount`, and `PlatformAccountManagementService::revokeUserSessionsInternal()` missed Redis-backed sessions (`SESSION_DRIVER=redis`, cache DB `1`) or used blocking Redis `KEYS`. | Added `user_active_sessions:{id}` cache registry tracking, purged DB + session cache store entries in `revokeRememberedAccess()`, replaced blocking `KEYS` with cursor `SCAN` on session cache store, and revoked sessions in `setupWorkforceAccount()`. | `Ws1023SecurityHardeningTest` |
| **SEC-02** | **High** | Auth / Identity | `PlatformAccountManagementService::isCentralIdentity()` only checked subset conditions instead of full `User::hasCentralManagedIdentity()`. | Delegated `isCentralIdentity()` directly to `$user->hasCentralManagedIdentity()`. | `Ws1023SecurityHardeningTest` |
| **SEC-03** | **High** | AuthZ / Tenancy | `ClinicalLedgerController::index()` and `ClinicalOdontogramController::show()` let `isVerifiedDentist()` bypass `!isOrgAdminBypass()` & capability checks; `ClinicalLedgerController::save()` accepted unverified cross-tenant `rows.*.doctor_id`. | Added `! ($branchContext->isOrgAdminBypass() ?? false)` + `CapabilityResolver` parity guard matching `ClinicalAttachmentController`; validated submitted `rows.*.doctor_id` against active `TenantMembership` in `$tenantId`. | `Ws1023SecurityHardeningTest` |
| **SEC-04** | **High** | SSRF / API | `PushSubscriptionController::isValidPushEndpoint()` accepted arbitrary `https://` URLs; `WebPushVapidDriver` followed redirects and had no private/reserved IP block. | Blocked loopback, RFC1918 private, link-local (`169.254.0.0/16`), reserved IPs, internal hostnames, and DNS resolutions inside `FILTER_FLAG_NO_PRIV_RANGE \| FILTER_FLAG_NO_RES_RANGE`; disabled HTTP redirects (`allow_redirects => false`). | `Ws1023SecurityHardeningTest` + `WebPushNotificationTest` |
| **SEC-05** | **High** | Infra / Filesystem | `docker/php/entrypoint.sh` ran `chmod -R 775 /var/www/html/storage` on boot, overriding `0750`/`0640` private PHI clinical attachment permissions. | Updated `entrypoint.sh` (`L107-112`) to apply `0750` (dirs) and `0640` (files) under `/var/www/html/storage` while keeping `storage/app/public` (`0755`/`0644`) Nginx-readable. | Inspected & shell-checked |
| **SEC-06** | **Medium** | Auth / OIDC | `XoftwareOAuthController::callback()` populated `active_tenant_id`/`active_branch_id` on `/app/*` redirect for platform operators; `GET /auth/xoftware-callback` (`routes/web.php:84`) lacked throttling. | Preserved Zero-PHI platform operator session isolation (`no tenant/branch injection`) in callback (`L436-450`); added `throttle:20,1` on `GET /auth/xoftware-callback`. | `Ws1023SecurityHardeningTest` |
| **SEC-07** | **Medium** | Password Policy / JWT | `UserProfileController::updatePassword()` allowed weak 8-char passwords; `XoftwareJwtValidator` accepted non-strict `base64_decode` (`L332`). | Enforced `Password::min(8)->letters()->mixedCase()->numbers()`; switched `base64UrlDecode()` to strict `base64_decode(..., true)`. | Code review & targeted suite |
| **SEC-08** | **Medium** | Crypto / Fail-Closed | `CredentialEncryptionService::resolveMasterKey()` and `ActionTokenService` could hash an empty `APP_KEY` without failing closed. | Threw `RuntimeException` when decoded `APP_KEY` is missing or empty. | `Ws1023SecurityHardeningTest` |
| **SEC-09** | **Medium** | Infra / Redis / SSE / Nginx | Staging Redis (`dokploy.yml`) allowed empty password & lacked `--rename-command`; SSE (`server.mjs`) ignored Redis `AUTH` errors & omitted security headers; Nginx `/fpm-status` exposed to all RFC1918 subnets & missed `client_max_body_size 32m;`, `object-src 'none'`, `base-uri 'self'`, and `/sw.js` CSP. | Enforced mandatory `REDIS_PASSWORD` & `--rename-command` in staging + `SHUTDOWN`/`SLAVEOF`/`REPLICAOF` disabled; validated `+OK` on SSE Redis `AUTH` + added `X-Frame-Options`/`CSP` on SSE streams; restricted `/fpm-status` to `127.0.0.1`, added `client_max_body_size 32m;`, `/sw.js` CSP, and `object-src 'none'; base-uri 'self';` in `SecurityHeaders.php`. | Compose validation + `Ws1023SecurityHardeningTest` |

*(Code formatting verified cleanly via Laravel Pint: `18` files clean; targeted security suite `27 tests, 283 assertions` PASS prior to full PHPUnit run.)*

---

## 2. Verified Controls & Low/Deferred Residual Backlog

### Confirmed Existing Controls
- **Zero SQLi / XSS Sinks:** Parameterized queries throughout `app/`; zero `{!!` unescaped Blade output in `resources/views/`; zero `dangerouslySetInnerHTML`/`innerHTML`/`eval(` in `resources/js/`.
- **App-Layer + DB-Layer Audit Immutability:** `SecurityAuditEvent` model guards + MySQL `BEFORE UPDATE` / `BEFORE DELETE` triggers (`AUDIT_IMMUTABLE`).
- **Mandatory Key Presence:** `CryptoService::resolveKey()` enforces strict 32-byte keys & 12-byte/16-byte GCM nonce/tag validation; `docker-compose.production.yml` requires all 11 crypto/app keys via `:?`.

### Residual / Tracked Items (Non-Blocking or Deferred with Justification)
1. **`InitializeClinicalEncounterAction` (`L62-75`) `branch_admin` branch check & `?? 1` branch fallbacks (`PatientDocumentController:134`, `BillingInvoiceController:1338`):** Tracked for cleanup where single-branch legacy paths touch branch fallback defaults.
2. **`PlatformConnectionController::completePairing()` / exception flash messages & `CentralEntitlementClient` raw exception prefixes (`L235, 276`):** Operator-only (`is_platform_operator`) or logged internal error strings; recommended static error code mapping in next hygiene pass.
3. **Direct `SecurityAuditEvent::create()` in `TenantDataExportService` (`L543-561`), `FrontendFoundationController` (`L3741-3757`), `LegacyMigrationService` (`L3363`), `ReconcilePhase10CDataCommand`:** Current payloads contain non-PHI metadata (`export_id`, `scope`, `checksum`); routing through `SecurityAuditService::logSecurityEvent()` recommended as structural hardening.
4. **`WebhookSecurityService::verifyEd25519Signature()` (`L134-138`) `$msg2` timestamp-less fallback:** Mitigated by `webhook_id` replay deduplication; deprecate once Central enforces signed timestamps exclusively (`WS2` coordination).
5. **Non-root `app` / container `cap_drop` for core FPM/Nginx/MySQL (`docker-compose.production.yml`) & `ES256` P1363->DER JWK support:** Central OIDC currently uses `EdDSA` (`Ed25519`); full non-root `www-data` FPM image refactor (`chown`/port `80` in `web`) requires dedicated WS2+WS1 container lifecycle test before altering production compose entrypoints.
6. **`style-src 'unsafe-inline'` & Tailwind CSS:** Inherited UI requirement (`nonce`-based CSP migration tracked post-cutover) and `FrontendFoundationController` modular decomposition (`RSK-13` backlog).
