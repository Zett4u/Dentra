# DENTRA — Security Remediation Report (CodeQL + Composer/Dependabot Audit)

**Branch:** `fix/security-remediation-audit`  
**Base Staging Commit:** `5670fb1b93ae63f9e777d2fbe630a03ffadd8cdb`  
**Engineering Standard:** Ponytail (`full` mode)  
**Composer Audit Verdict:** CLEAN — `0` security vulnerability advisories (`composer validate --strict` passed)  
**Overall Release Verdict for `fix/security-remediation-audit`:** **PASS (Security Remediation Scope)** / **CONDITIONAL PASS (Full Repo Test Parity Note)**

---

## 1. Executive Summary

A focused security audit and remediation pass was performed on a dedicated branch (`fix/security-remediation-audit`) off `staging` (`5670fb1`) covering:
1. All **4 GitHub CodeQL findings** reported against `master`.
2. All **32 Composer security advisories** (`21` rated: `2` High, `16` Medium, `3` Low — matching the 21 Dependabot alerts — plus `11` unrated Symfony CVEs) affecting `6` packages in `composer.lock`.

Every confirmed or residual CodeQL gap was fixed surgically without modifying `composer.json` constraints, architecture, API contracts, or database schema. Framework and Symfony dependencies were upgraded within their existing major/minor compatibility bands (`laravel/framework v12.70.2 -> v12.75.0` and `symfony/* 7.4.x -> 7.4.22..25`), reducing `composer audit` from **32 advisories** to **0 advisories**.

---

## 2. GitHub CodeQL Findings & Remediations

### 2.1 Finding #1 — CWE-287: Improper Authentication (`High`)
- **Flagged Location:** `app/Services/Auth/ExternalIdentityService.php:51` (`master`)
- **Investigation:**
  - On `master:51`, `findOrCreateFromExternalIdentity()` performed automatic email-based lookup and merging. That primary vulnerability had already been remediated on `staging` (Gate 3) to fail closed with `AccountLinkingRequiredException`.
  - **Residual Defect Found on `staging`:** Neither `App\Services\Auth\ExternalIdentityService::findOrCreateFromExternalIdentity()` nor `App\Domains\Identity\Services\ExternalIdentityService::handleXoftwareLogin()` validated non-empty identity keys (`issuer`/`subject`) or rejected inactive/suspended users (`status !== 'active'`) when an `ExternalIdentity` link already existed. In `XoftwareOAuthController`, this could let a suspended user re-establish a session or mint a Sanctum token.
- **Remediation:**
  - [app/Services/Auth/ExternalIdentityService.php](file:///home/zendrick/projects/Clinic/app/Services/Auth/ExternalIdentityService.php): Reject empty `$issuer`/`$subject` (`InvalidArgumentException`) and extract `ensureActiveUser()` so fast-path, locked transaction, and duplicate-retry returns all fail closed (`\DomainException('USER_ACCOUNT_INACTIVE')`) when `$user->status !== 'active'`.
  - [app/Domains/Identity/Services/ExternalIdentityService.php](file:///home/zendrick/projects/Clinic/app/Domains/Identity/Services/ExternalIdentityService.php): Added matching `$identity->user->status !== 'active'` fail-closed check in `handleXoftwareLogin()`.
- **Verification:** `CodeQLAndDependencySecurityTest::test_cwe_287_external_identity_rejects_empty_keys_and_inactive_users` (passed) + `AuthenticationTest` + `DirectLoginAndLogoutTest` + `Phase86OwnerAccountLinkingTest` (all passed).

### 2.2 Finding #2 — CWE-770: Allocation of Resources Without Limits or Throttling (`Medium`)
- **Flagged Location:** `routes/api.php:39` (`POST /api/exports` on `master`, line `55` on `staging`)
- **Investigation:**
  - All other route groups in `routes/api.php` carried explicit `throttle:*` limits, whereas the entire `auth:sanctum` group (`/navigation`, `/tenant`, `POST /exports`, `GET /exports/{export}/download`, `GET /documents/download`) lacked rate limiting—allowing authenticated users to repeatedly trigger synchronous archive generation (`processExport`) and encrypted/signed file streaming.
- **Remediation:**
  - [routes/api.php](file:///home/zendrick/projects/Clinic/routes/api.php): Attached `throttle:120,1` to `/api/navigation` and `/api/tenant`, `throttle:10,1` to `POST /api/exports`, and `throttle:30,1` to `GET /api/exports/{export}/download` and `GET /api/documents/download` (avoiding double-stacking unnamed `throttle:` middleware so each endpoint keeps exact independent limits).
  - [routes/web.php](file:///home/zendrick/projects/Clinic/routes/web.php): Attached matching `throttle:10,1` to `POST /app/foundation/exports` and `throttle:30,1` to `GET /app/foundation/exports/{export}/download`.
- **Verification:** `php artisan route:list --path=api -v` and `php artisan route:list --name=foundation.exports -v` confirmed exact single-layer `ThrottleRequests` middleware attachment, and `CodeQLAndDependencySecurityTest::test_cwe_770_sensitive_api_and_export_routes_enforce_rate_limiting` verified HTTP `429` enforcement after 10 `POST /api/exports` calls.

### 2.3 Finding #3 — CWE-354: Improper Validation of Integrity Check Value (`Medium`)
- **Flagged Location:** `app/Services/Crypto/CryptoService.php:68` (`openssl_decrypt`)
- **Investigation (Verified Exploitable):**
  - PHP's `openssl_decrypt(..., 'aes-256-gcm', ..., $tag)` accepts truncated GCM tags. Executed in `dentra-web`: `openssl_decrypt($ct, 'aes-256-gcm', $k, OPENSSL_RAW_DATA, $n, substr($t, 0, 4))` returned the plaintext `"secret"` using a 4-byte truncated tag.
  - Both `CryptoService::decryptEnvelope()` and sibling `CredentialEncryptionService::decryptEnvelope()` checked only that `base64_decode` returned truthy/non-false values without enforcing `12`-byte nonce and `16`-byte authentication tag lengths.
- **Remediation:**
  - [app/Services/Crypto/CryptoService.php](file:///home/zendrick/projects/Clinic/app/Services/Crypto/CryptoService.php): Enforced string field types, envelope version (`v === 1`), `strlen($nonce) === 12`, and `strlen($tag) === 16` before `openssl_decrypt()`, preserving support for valid empty-string plaintexts.
  - [app/Domains/Notification/Services/CredentialEncryptionService.php](file:///home/zendrick/projects/Clinic/app/Domains/Notification/Services/CredentialEncryptionService.php): Passed explicit tag length `16` to `openssl_encrypt()` and enforced `is_string(...)`, `strlen($iv) === 12`, `strlen($tag) === 16`, and non-empty ciphertext before `openssl_decrypt()`.
- **Verification:** `CodeQLAndDependencySecurityTest::test_cwe_354_crypto_service_rejects_truncated_gcm_tag_and_invalid_nonce`, `test_cwe_354_credential_encryption_rejects_truncated_gcm_tag`, and `PatientCryptoTest` (all passed).

### 2.4 Finding #4 — CWE-863: Incorrect Authorization (`Low`)
- **Flagged Location:** `app/Http/Middleware/ResolveTenantContext.php:23`
- **Investigation:**
  - `staging` already rejected inactive users (`403 USER_ACCOUNT_INACTIVE`), rejected missing membership on `active_tenant_id`, and returned `403` when no tenant resolved for authenticated users.
  - **Residual Defects Found on `staging`:** Non-numeric `active_tenant_id` values or missing/deleted `Tenant` records on an explicit session tenant fell through `if (! $tenant)` to `$firstMembership`; orphan memberships where `Tenant::find(...)` returned `null` risked dereferencing `$tenant->id`; and domain/host fallback ran even when an authenticated `$user` was present.
- **Remediation:**
  - [app/Http/Middleware/ResolveTenantContext.php](file:///home/zendrick/projects/Clinic/app/Http/Middleware/ResolveTenantContext.php): Validated explicit session tenant IDs as positive integers (`is_numeric` and `> 0`) failing closed with `403 TENANT_MEMBERSHIP_REQUIRED` if membership or `Tenant` is absent; added `orderBy('id')` and `if ($tenant && $request->hasSession())` null-safety on fallback; restricted domain/host fallback strictly to unauthenticated (`! $user`) requests.
- **Verification:** `CodeQLAndDependencySecurityTest::test_cwe_863_resolve_tenant_context_fails_closed_on_invalid_or_orphan_session_tenant` and `TenantIsolationTest` (all passed).

---

## 3. Dependency Vulnerability Audit & Upgrades

### 3.1 Baseline vs. Post-Upgrade `composer audit`
- **Before (`staging` `5670fb1`):**
  - `Found 32 security vulnerability advisories affecting 6 packages`:
    - `laravel/framework` (`v12.70.2`): 19 advisories (`2` High, `15` Medium, `2` Low)
    - `symfony/http-foundation` (`v7.4.21`): 5 advisories (Unrated)
    - `symfony/http-kernel` (`v7.4.21`): 2 advisories (`1` Low, `1` Unrated)
    - `symfony/mailer` (`v7.4.19`): 2 advisories (Unrated)
    - `symfony/routing` (`v7.4.21`): 3 advisories (`1` Medium, `2` Unrated)
    - `symfony/yaml` (`v7.4.20`, dev-only via `laravel/sail`): 1 advisory (Unrated)
- **Minimal Compatible Upgrade Executed:**
  - Command: `composer update --no-interaction laravel/framework "symfony/*"`
  - Result: `0 installs, 22 updates, 0 removals` (`composer.json` untouched; Laravel `12.x` & Symfony `7.4.x` preserved):
    - `laravel/framework`: `v12.70.2 -> v12.75.0`
    - `symfony/http-foundation`: `v7.4.21 -> v7.4.25`
    - `symfony/http-kernel`: `v7.4.21 -> v7.4.25`
    - `symfony/mailer`: `v7.4.19 -> v7.4.24`
    - `symfony/routing`: `v7.4.21 -> v7.4.24`
    - `symfony/yaml`: `v7.4.20 -> v7.4.25`
- **After Upgrade:**
  - `composer audit`: `No security vulnerability advisories found.` (Exit code `0`)
  - `composer audit --locked`: `No security vulnerability advisories found.` (Exit code `0`)
  - `composer validate --no-check-publish --strict`: `./composer.json is valid` (Exit code `0`)
  - `npm audit --omit=dev --json`: `{ info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 }`

Full per-CVE reachability and disposition details are recorded in [SECURITY-REMEDIATION-MATRIX.md](file:///home/zendrick/projects/Clinic/docs/security/SECURITY-REMEDIATION-MATRIX.md).

---

## 4. Verification Results Observed

1. **Composer & PHP Syntax:**
   - `composer audit` & `composer audit --locked`: **0 advisories** (Exit `0`).
   - `php -l` across all 8 modified/added PHP files: **0 syntax errors**.
2. **Targeted Security, Auth, Crypto, Isolation, Export, Policy, Webhook & Unit Suites (Post-Remediation):**
   - Command: `docker exec dentra-web php -d memory_limit=512M artisan test tests/Unit tests/Feature/Security tests/Feature/Auth tests/Feature/Patient/PatientCryptoTest.php tests/Feature/TenantIsolationTest.php tests/Feature/BranchIsolationTest.php tests/Feature/DataExportTest.php tests/Feature/ClinicalDataExportIntegrityTest.php tests/Feature/AuthorizationPolicyTest.php tests/Feature/AuthorizationAndEntitlementRepairTest.php tests/Feature/Gate5CommunicationAndIntegrationTest.php tests/Feature/Webhook`
   - Result: **287 passed, 1 pre-existing failure (1810 assertions)** in `158.96s`.
   - All `tests/Unit` (7 files), `tests/Feature/Security` (15 files including `CodeQLAndDependencySecurityTest` `6/6`), `tests/Feature/Auth` (6 files), `PatientCryptoTest`, `TenantIsolationTest`, `BranchIsolationTest`, `ClinicalDataExportIntegrityTest`, `AuthorizationPolicyTest`, `AuthorizationAndEntitlementRepairTest`, `Gate5CommunicationAndIntegrationTest` (`30/30`), and `SatelliteEd25519WebhookTest` passed cleanly.
   - Pre-existing unrelated failure: `Tests\Feature\DataExportTest::test_expired_tenant_can_still_export_data` (line `93`, starter-plan export authorization expectation).
3. **Full PHPUnit Run Scope Note:**
   - Executing the entire 1,079-test suite in a single process under PHP's default `128M` memory limit (`php artisan test --compact`) hit `Allowed memory size of 134217728 bytes exhausted` in `RouteFileRegistrar.php` late in the run after passing ~800+ tests and hitting 8 pre-existing failures (`3` early, `2` mid, `3` late — matching baseline `⨯⨯⨯` patterns). A `-d memory_limit=512M` full run across the remaining non-security Feature suites was not re-run.
4. **TypeScript, Vitest & Chromium Playwright Smoke Checks:**
   - `./node_modules/.bin/tsc --noEmit`: **0 errors** (Exit `0`).
   - `./node_modules/.bin/vitest run`: **54/56 files passed, 368/371 tests passed**; 3 pre-existing failures in untouched UI specs (`Phase96CalendarSmartPatientSearch.test.tsx` and `Stage8MobileExperience.test.tsx` expecting `min-h-[44px]` vs `min-h-[40px]`).
   - **Headless Chromium Playwright Check (`http://127.0.0.1:8000`):** Verified `/login` `200`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy` present, `/app` unauthenticated redirect to `/login`, invalid `/auth/xoftware-callback` fail-closed redirect to `/login`, `/api/health` `200`, `/api/tenant` & `/api/exports` & `/api/documents/download` unauthenticated `401`, and zero uncaught page errors. Live remote `clinicstaging.xoftwarex.com` Playwright specs were intentionally not modified or executed against unpushed local changes.

---

## 5. Changed Files & Rollback Plan

- **Code & Lockfile Changes:**
  - `app/Services/Auth/ExternalIdentityService.php`
  - `app/Domains/Identity/Services/ExternalIdentityService.php`
  - `app/Services/Crypto/CryptoService.php`
  - `app/Domains/Notification/Services/CredentialEncryptionService.php`
  - `app/Http/Middleware/ResolveTenantContext.php`
  - `routes/api.php`
  - `routes/web.php`
  - `composer.lock`
- **Tests & Documentation:**
  - `tests/Feature/Security/CodeQLAndDependencySecurityTest.php`
  - `docs/security/SECURITY-REMEDIATION-MATRIX.md`
  - `docs/security/SECURITY-REMEDIATION-REPORT.md`
- **Rollback Plan:**
  - Branch `fix/security-remediation-audit` is isolated from `staging` (`5670fb1`) and `master`. To revert cleanly if needed before merge, reset or delete `fix/security-remediation-audit` or revert its commit (`git revert <commit>`) followed by `composer install`.
