# DENTRA — CodeQL Verification Matrix (All 4 Alerts Verified)

**Verification Date:** 2026-12-05 (`+08:00`)  
**Repository:** `Zett4u/Dentra`  
**Security Remediation Branch:** `fix/security-remediation-audit` (commit `d4caf6f` + test enhancement)  
**Base Staging Commit:** `5670fb1b93ae63f9e777d2fbe630a03ffadd8cdb`

---

## 1. GitHub Code Scanning State vs. Branch Remediation State

| Alert # | CWE / Severity | GitHub Status (`Zett4u/Dentra`) | GitHub Target Ref & Line | Remediation Status on `fix/security-remediation-audit` |
|---|---|---|---|---|
| `#1` | CWE-287 Improper Authentication (`High`) | **`open`** | `refs/heads/master` (`03cc66b`) — `app/Services/Auth/ExternalIdentityService.php:51` | **Verified Fixed** |
| `#2` | CWE-770 Allocation of Resources Without Limits or Throttling (`Medium`) | **`open`** | `refs/heads/master` (`03cc66b`) — `routes/api.php:39` | **Verified Fixed** |
| `#3` | CWE-354 Improper Validation of Integrity Check Value (`Medium`) | **`open`** | `refs/heads/master` (`03cc66b`) — `app/Services/Crypto/CryptoService.php:68` | **Verified Fixed** |
| `#4` | CWE-863 Incorrect Authorization (`Low`) | **`open`** | `refs/heads/master` (`03cc66b`) — `app/Http/Middleware/ResolveTenantContext.php:23` | **Verified Fixed** |

*Note:* GitHub Code Scanning (`AI Scan`) last executed on `2026-12-04T00:41:10Z` strictly on `refs/heads/master` (`03cc66b`). Alerts `#1`–`#4` remain `open` on GitHub until `master` receives remediation and GitHub re-scans `master`.

---

## 2. Per-Finding Technical & Test Verification

### Finding 1 — CWE-287: Improper Authentication (`High`)
- **Inspected Files & Callers:**
  - `app/Services/Auth/ExternalIdentityService.php` (`findOrCreateFromExternalIdentity`, `linkAccount`, `unlinkAccount`, `ensureActiveUser`)
  - `app/Domains/Identity/Services/ExternalIdentityService.php` (`handleXoftwareLogin`)
  - `app/Http/Controllers/Auth/XoftwareOAuthController.php` (`callback`, `exchangeCode`, `directLogin`)
- **Verified Security Properties:**
  - Empty/whitespace `$issuer` or `$subject` values are rejected with `InvalidArgumentException`.
  - Existing external identities mapped to inactive/suspended users (`status !== 'active'`) fail closed with `\DomainException('USER_ACCOUNT_INACTIVE')` on fast read path, locked `DB::transaction` path, and duplicate-key retry path in `App\Services\Auth\ExternalIdentityService`, as well as in `App\Domains\Identity\Services\ExternalIdentityService::handleXoftwareLogin()`.
  - OIDC HTTP callback (`/auth/xoftware-callback`) rejects suspended users (`IDENTITY_RESOLUTION_FAILED`), preserves guest state, and never establishes session or Sanctum credentials.
  - Email-based automatic account linking remains blocked (`AccountLinkingRequiredException`), and patient portal accounts remain separated from staff SSO (`PATIENT_PORTAL_SEPARATED_FROM_STAFF_SSO`).
- **Evidence:** `CodeQLAndDependencySecurityTest::test_cwe_287_external_identity_rejects_empty_keys_and_inactive_users`, `test_cwe_287_oidc_http_callback_fails_closed_for_suspended_user`, `AuthenticationTest` (10/10), `DirectLoginAndLogoutTest` (18/18), `Phase86OwnerAccountLinkingTest` (7/7), `ClinicRoleAndCapabilityTest`.
- **Remaining Risk:** Platform operator routes under `EnsurePlatformOperator` validate backchannel operator status against Central rather than checking local `$user->status`; clinic routes (`tenant.context`) reject inactive users at middleware level.

### Finding 2 (Alert #3) — CWE-354: Improper Validation of Integrity Check Value (`Medium`)
- **Inspected Files & Callers:**
  - `app/Services/Crypto/CryptoService.php` (`encryptEnvelope`, `decryptEnvelope`)
  - `app/Domains/Notification/Services/CredentialEncryptionService.php` (`encrypt`, `decryptEnvelope`)
  - `app/Domains/Patient/Services/PatientCryptoService.php`, `User`, `WorkforceInvitation`, `TenantDataExportService`, `FrontendFoundationController::downloadExport`, `ProviderWebhookController`. (Repo-wide `grep` of `openssl_` confirmed zero other `openssl_decrypt` calls.)
- **Verified Security Properties:**
  - Live PHP OpenSSL check confirmed `openssl_decrypt(..., 'aes-256-gcm', ..., substr($tag, 0, 4))` previously succeeded with truncated tags (`string(6) "secret"`).
  - `CryptoService::decryptEnvelope()` now strictly validates `is_array($data)`, optional `v === 1`, string types for `alg`/`kid`/`nonce`/`ct`/`tag`, `strlen($nonce) === 12` (96-bit), and `strlen($tag) === 16` (128-bit) prior to `openssl_decrypt()`.
  - `CredentialEncryptionService::encrypt()` explicitly passes tag length `16` (matching OpenSSL default verified via `php -r`), and `decryptEnvelope()` validates string types, `strlen($iv) === 12`, `strlen($tag) === 16`, and non-empty ciphertext before decryption.
  - Existing valid encrypted envelopes—including empty-string plaintexts in `CryptoService`—continue decrypting normally without changing envelope format.
- **Evidence:** `CodeQLAndDependencySecurityTest::test_cwe_354_crypto_service_rejects_truncated_gcm_tag_and_invalid_nonce`, `test_cwe_354_credential_encryption_rejects_truncated_gcm_tag`, `PatientCryptoTest` (8/8), `ClinicalDataExportIntegrityTest` (5/5).
- **Remaining Risk:** Envelopes preserve `aad = ''` for backward compatibility with existing stored ciphertexts (changing AAD would require data re-encryption).

### Finding 3 (Alert #2) — CWE-770: Allocation of Resources Without Limits or Throttling (`Medium`)
- **Inspected Routes & Middleware:**
  - `routes/api.php` (`api/navigation`, `api/tenant`, `POST api/exports`, `api/exports/{export}/download`, `api/documents/download`)
  - `routes/web.php` (`POST app/foundation/exports`, `app/foundation/exports/{export}/download`)
  - Audited full `artisan route:list` for `export|download|document|attachment`.
- **Verified Limits & Middleware (`route:list -v`):**
  - `GET /api/navigation`: `throttle:120,1` (single stack)
  - `GET /api/tenant`: `throttle:120,1` (single stack)
  - `POST /api/exports`: `throttle:10,1` (single stack)
  - `GET /api/exports/{export}/download`: `throttle:30,1` (single stack)
  - `GET /api/documents/download`: `throttle:30,1` (single stack)
  - `POST /app/foundation/exports`: `throttle:10,1` (single stack)
  - `GET /app/foundation/exports/{export}/download`: `throttle:30,1` (single stack)
  - Double-stacking bug caught and fixed (`api.navigation` and `api.tenant` carry `throttle:120,1` per-route instead of on the parent group so `POST /api/exports` only increments `throttle:10,1` once per request).
- **Evidence:** `CodeQLAndDependencySecurityTest::test_cwe_770_sensitive_api_and_export_routes_enforce_rate_limiting` (verifies HTTP `201` x10 followed by HTTP `429` on request 11), `MedicalDocumentSecurityTest` (6/6), Chromium live check (`401` when unauthenticated).
- **Remaining Risk:** `/api/health`, `/api/v1/health`, and `GET /app/platform/monitoring/audit/export` (strictly `platform.operator`-gated) remain intentionally unthrottled for monitoring/operator tools.

### Finding 4 (Alert #4) — CWE-863: Incorrect Authorization (`Low`)
- **Inspected Files & Paths:**
  - `app/Http/Middleware/ResolveTenantContext.php`
  - `app/Http/Middleware/ResolveBranchContext.php`
  - `app/Http/Middleware/ResolveTenantDomain.php`
  - `app/Listeners/Octane/FlushContextListener.php`
- **Verified Security Properties:**
  - Suspended/inactive authenticated users rejected with `403 USER_ACCOUNT_INACTIVE`.
  - Explicit session `active_tenant_id` validated strictly as positive integer (`is_numeric` and `> 0`); unauthorized, non-numeric, or missing `Tenant` record returns `403 TENANT_MEMBERSHIP_REQUIRED` without falling back to `$firstMembership`.
  - Fallback resolution orders deterministically (`orderBy('id')`) and checks `if ($tenant && $request->hasSession())` to prevent null-object dereference on orphan memberships.
  - Domain/host fallback restricted strictly to unauthenticated (`! $user`) requests.
  - Client headers/params (`X-Tenant-Id`, `?tenant_id=`) remain ignored (`TenantIsolationTest`).
- **Evidence:** `CodeQLAndDependencySecurityTest::test_cwe_863_resolve_tenant_context_fails_closed_on_invalid_or_orphan_session_tenant`, `TenantIsolationTest` (4/4), `BranchIsolationTest` (3/3), `PlatformOperatorIsolationTest`, `ClinicRoleAndCapabilityTest`.
- **Remaining Risk:** None identified on `staging`; context cleanup verified via `terminate()` and Octane `FlushContextListener`.
