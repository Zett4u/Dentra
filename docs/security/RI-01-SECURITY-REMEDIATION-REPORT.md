# RI-01 Security Remediation Report — DENTRA

**Document ID:** SEC-RI-01-2026-10-28  
**Author:** Principal Systems Architect & Multi-Tenant Security Engineer  
**Status:** COMPLETE / VERIFIED  
**Scope:** DENTRA Repository Only (`/home/zendrick/projects/Clinic`)  
**Baseline Test Results:** 145 passed, 7 failed  
**Post-Remediation Test Results:** 167 passed, 0 failed (693 assertions)  

---

## 1. Executive Summary

Under directive **RI-01**, critical security vulnerabilities identified during the architecture audit of the DENTRA repository were remediated. All modifications were restricted strictly to the DENTRA repository; the reference repository (`Xoftware X`) remained untouched in a read-only state.

Before modifying code:
1. Working tree source preservation was verified, and a non-destructive checkpoint was established (`checkpoint-pre-ri-01` at commit `82e74f542ce62f8ba76e213a208e34a44a603072`).
2. An isolated MySQL 8.4 test environment (`dentra-s0-mysql` on network `dentra-s0`, database `clinic_v2_testing`) was configured.
3. A mandatory fail-closed test-database safety guard was implemented in `tests/TestCase.php` and verified via positive and negative tests (`TestDatabaseSafetyGuardTest.php`).

All seven baseline failures were systematically diagnosed, resolved, and verified against automated regression suites. Ten new regression tests were added in `tests/Feature/Security/RI01SecurityRemediationTest.php` covering TI-13, TI-35, TI-36, TI-45, TI-49, and TI-29.

---

## 2. Vulnerability Diagnoses and Remediations

### Vulnerability 1 (F1): Client-Controlled Tenant Membership Creation During Login
- **Classification:** Broken Object Level Authorization (BOLA) / Privilege Escalation (CWE-284, CWE-639)
- **Affected Files & Methods:**
  - `app/Http/Controllers/Auth/XoftwareOAuthController.php::callback`
  - `app/Domains/Identity/Services/ExternalIdentityService.php::handleXoftwareLogin`
- **Vulnerability Mechanism:**
  The callback endpoint read `tenant_id` directly from the incoming HTTP request payload (`$request->input('tenant_id')`) and passed it to `ExternalIdentityService::handleXoftwareLogin()`. The service invoked `ensureTenantMembership($user->id, $tenantId)`, creating an active `staff` membership in `tenant_memberships` for whatever tenant ID the client submitted. Any external user could self-assign membership to any arbitrary clinic tenant in DENTRA.
- **Remediation Applied:**
  - Removed `$request->input('tenant_id')` handling in `XoftwareOAuthController`.
  - Removed `ensureTenantMembership()` from `ExternalIdentityService`.
  - Ignored any client-supplied `$tenantId` argument. External identity login maps or provisions only the global `User` and `ExternalIdentity` record.
  - Tenancy membership in DENTRA remains authoritative and is granted exclusively through verified tenant invitation, bootstrap grant, or audited local administration.
- **Regression Test:**
  `Tests\Feature\Security\RI01SecurityRemediationTest::test_ti_13_client_supplied_tenant_id_in_login_does_not_create_membership`

---

### Vulnerability 2 (F2): Mock Authorization-Code Cache Backdoor in Production Paths
- **Classification:** Authentication Bypass / Debug Backdoor (CWE-489, CWE-287)
- **Affected Files & Methods:**
  - `app/Http/Controllers/Auth/XoftwareOAuthController.php::callback`
- **Vulnerability Mechanism:**
  The controller checked `Cache::get("mock_auth_code:{$code}")`. If present, it bypassed all server-to-server HTTP token exchange with the identity provider, parsed the cached JWT directly, and authenticated the user. An attacker with write access to Redis or in an environment where test seams leaked could forge an arbitrary JWT, seed the cache key, and achieve instant administrator impersonation without contacting Xoftware X.
- **Remediation Applied:**
  - Completely excised the `Cache::get("mock_auth_code:{$code}")` logic.
  - Mandated live server-to-server token exchange via `Http::asForm()->post($tokenEndpoint, ...)`.
  - Updated legacy test `test_g5_19_server_side_code_exchange_flow_issues_sanctum_token` to use standard Laravel `Http::fake()` instead of cache manipulation.
- **Regression Test:**
  `Tests\Feature\Security\RI01SecurityRemediationTest::test_ti_35_mock_auth_code_in_cache_is_strictly_ignored_by_callback`

---

### Vulnerability 3 (F3): Hardcoded Credentials, Secret Fallbacks, and Unsafe Default Endpoints
- **Classification:** Hardcoded Cryptographic Key & Secret Defaults (CWE-798, CWE-1188)
- **Affected Files & Methods:**
  - `app/Http/Controllers/Auth/XoftwareOAuthController.php::callback`
  - `app/Services/Webhook/WebhookSecurityService.php::__construct`, `verifySignature`
- **Vulnerability Mechanism:**
  - `XoftwareOAuthController` used null-coalescing fallbacks to hardcoded strings:
    `config('services.xoftware_x.client_id') ?? 'clinic_client'`
    `config('services.xoftware_x.client_secret') ?? 'clinic_secret'`
    `config('services.xoftware_x.token_endpoint') ?? 'https://identity.xoftware.app/v1/token'`
  - `WebhookSecurityService` fell back to hardcoded string:
    `'xoftware_webhook_secret_key_32_bytes_clinic'`
  - If production deployments omitted environment variables, the system silently defaulted to known, publicly committed secrets rather than failing closed.
- **Remediation Applied:**
  - Added feature-flag guard: checks `config('services.xoftware_x.enabled', false)`. If disabled, immediately returns HTTP 503 `XOFTWARE_INTEGRATION_DISABLED`.
  - Added fail-closed configuration validation: if `client_id`, `client_secret`, `token_endpoint`, or `redirect_uri` is null/empty, returns HTTP 500 `MISCONFIGURED_INTEGRATION` without fallbacks.
  - In `WebhookSecurityService`, removed `'xoftware_webhook_secret_key_32_bytes_clinic'`. If no secret is provided via configuration or parameter, `verifySignature` returns `false` (fail-closed) and logs an error.
- **Regression Tests:**
  - `test_ti_36_feature_flag_disabled_fails_closed_with_503`
  - `test_ti_36_missing_oauth_credentials_fails_closed_with_500`
  - `test_ti_36_missing_webhook_secret_fails_closed_without_fallback`

---

### Vulnerability 4 (F6): Webhook Failure Processing Blocked Safe Retries
- **Classification:** Flawed Idempotency State Machine / Delivery Starvation (CWE-362, CWE-755)
- **Affected Files & Methods:**
  - `app/Services/Webhook/WebhookSecurityService.php::claimDurableWebhook`, `checkRedisReplayFilter`, `markRedisProcessed`
  - `app/Http/Controllers/Api/V1/WebhookController.php::handle`
- **Vulnerability Mechanism:**
  When a webhook encountered a transient exception during transactional processing, it was recorded in `processed_webhook_events` with status `'failed'`. However, when Xoftware X subsequently retried delivering the webhook with the same `X-Webhook-ID`, `claimDurableWebhook` caught the duplicate key exception and returned `['status' => 'duplicate']`. The controller then returned HTTP 200 acknowledged ("already recorded"), permanently discarding the failed event without re-attempting business domain mutations.
- **Remediation Applied:**
  - Modified `claimDurableWebhook()` to perform a row lock (`lockForUpdate()`) on duplicate key collision.
  - If existing event is in `'failed'` status (or stuck in `'processing'` for > 300 seconds due to worker crash), it atomically resets the event status to `'processing'` and returns `['status' => 'claimed']`, permitting safe execution retry.
  - If existing event is already `'processed'`, it returns `['status' => 'duplicate']` without re-executing mutations.
  - If currently being processed by another concurrent thread within 300 seconds, it returns `['status' => 'in_flight']`, causing `WebhookController` to return HTTP 409 Conflict.
  - Separated Redis fast-path filter: Redis is only populated via `markRedisProcessed()` *after* business transaction success, ensuring transient failures are not prematurely cached as completed.
- **Regression Test:**
  `Tests\Feature\Security\RI01SecurityRemediationTest::test_ti_45_failed_webhook_delivery_is_safely_retried_and_processed`

---

### Vulnerability 5 (F7): Untrusted Tenant Auto-Creation via Webhooks
- **Classification:** Improper Authentication / Unauthorized Tenant Provisioning (CWE-284, CWE-306)
- **Affected Files & Methods:**
  - `app/Http/Controllers/Api/V1/WebhookController.php::processBusinessEvent`
- **Vulnerability Mechanism:**
  On receiving a `tenant.provisioned` event, `WebhookController` executed:
  `Tenant::firstOrCreate(['slug' => $payload['slug']], ['name' => $payload['name'], 'status' => 'active']);`
  This allowed an entity capable of sending webhooks to create active clinics with arbitrary slugs and names, violating architectural boundary **OD-ID-2**.
- **Remediation Applied:**
  - Completely removed `Tenant::firstOrCreate()` from `tenant.provisioned` handling.
  - Replaced with an audited log notice explicitly documenting that automated tenant creation via webhook is rejected under policy **OD-ID-2**. DENTRA clinics must be provisioned only via verified one-time bootstrap grants or authorized administrative migrations.
- **Regression Test:**
  `Tests\Feature\Security\RI01SecurityRemediationTest::test_ti_49_tenant_provisioned_webhook_does_not_create_tenants`

---

### Vulnerability 6 (F7): Raw Webhook Subscription-Status Writes
- **Classification:** Unvalidated Input to State Machine / SQL Strict-Mode Violation (CWE-20, CWE-1364)
- **Affected Files & Methods:**
  - `app/Http/Controllers/Api/V1/WebhookController.php::processBusinessEvent`
- **Vulnerability Mechanism:**
  - `WebhookController` accepted `$payload['status']` and passed it directly to `TenantSubscription::updateOrCreate()`.
  - It did not verify whether the tenant existed.
  - It did not validate the string against the `SubscriptionState` enum, permitting malicious or invalid statuses to corrupt domain state.
  - It failed to provide the non-null `effective_from` timestamp, causing MySQL strict mode to throw SQLSTATE 1364 (`Field 'effective_from' doesn't have a default value`) and crashing with HTTP 500.
- **Remediation Applied:**
  - Added existence verification: verifies `Tenant::find($tenantId)`. If non-existent, logs a security warning and drops the update.
  - Added strict state validation: sanitizes status through `SubscriptionState::tryFrom($rawStatus)`. Maps upstream lifecycle states (e.g. `past_due` -> `SubscriptionState::GRACE_PERIOD`, `suspended` -> `SubscriptionState::EXPIRED`). Any unrecognized status is rejected without modifying the database.
  - Populates all required schema columns: `effective_from` (defaulting to `now()` for new subscriptions), `expires_at`, and `last_synced_at`.
- **Regression Tests:**
  - `test_stop_raw_webhook_subscription_status_writes_rejects_untrusted_status`
  - `test_webhook_subscription_update_for_non_existent_tenant_is_safely_ignored`
  - `Tests\Feature\Security\WebhookSecurityTest::test_valid_signed_webhook_is_processed_and_persisted_in_mysql`
  - `Tests\Feature\Security\WebhookSecurityTest::test_duplicate_webhook_is_handled_idempotently_via_mysql_without_duplicate_mutations`

---

### Vulnerability 7 (TI-29): Silent Account Linking on Email Collision
- **Classification:** Insecure Account Binding / Account Takeover (CWE-287, CWE-384)
- **Affected Files & Methods:**
  - `app/Domains/Identity/Services/ExternalIdentityService.php::handleXoftwareLogin`
- **Vulnerability Mechanism:**
  If an incoming OIDC identity claim had an email matching an existing local DENTRA user, the previous code bound the external subject to the local user without proving ownership or requiring authentication challenge, permitting account takeover.
- **Remediation Applied:**
  - Added an account linking check in `ExternalIdentityService::handleXoftwareLogin`. If an existing user matches the email lookup HMAC but has no existing `ExternalIdentity` record for that issuer and subject, throws `AccountLinkingRequiredException`.
  - `XoftwareOAuthController` catches `AccountLinkingRequiredException` and returns HTTP 409 Conflict with code `ACCOUNT_LINKING_REQUIRED`.
- **Regression Test:**
  `Tests\Feature\Security\RI01SecurityRemediationTest::test_ti_29_email_collision_requires_explicit_account_linking_no_auto_link`

---

### Infrastructure Fix: MySQL 1364 Strict Mode on `tenant_memberships`
- **Classification:** Schema/Fixture Integrity Violation
- **Affected Files:**
  - `app/Models/TenantMembership.php`
- **Root Cause:**
  `tenant_memberships.joined_at` is a NOT NULL timestamp without a database default. Multiple tests creating memberships failed under strict MySQL.
- **Remediation Applied:**
  - Added Eloquent `booted` creating hook in `TenantMembership` setting `joined_at = now()` and `status = 'active'` if empty.
- **Impact:**
  Immediately resolved baseline failures in `MedicalDocumentSecurityTest`, `Gate5CommunicationAndIntegrationTest` (G5-20, G5-21).

---

### Infrastructure Fix: Multi-Process Test Environment Inheritance in `ChartNumberTest`
- **Classification:** Test Harness Environment Propagation
- **Affected Files:**
  - `tests/Feature/Patient/ChartNumberTest.php`
- **Root Cause:**
  The concurrent test spawned 20 sub-processes via `proc_open` but omitted `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD` from the sub-process environment array, causing workers to fall back to `127.0.0.1` and fail inside containerized testing.
- **Remediation Applied:**
  - Updated `ChartNumberTest.php` to pass parent environment database variables to `$workerEnv`.
- **Impact:**
  `ChartNumberTest` passed all 5 tests (56 assertions), confirming 20 simultaneous concurrent transactions generate unique monotonic chart numbers without sequence collision or rollback loss.

---

## 3. Test Database Fail-Closed Safety Guard Implementation

Per Section 4 of the directive, tests must never run against development, staging, or production databases.

- **Implementation:** `tests/TestCase.php::enforceSafeTestDatabase()`
- **Enforcement Points:**
  - `beforeRefreshingDatabase()` (before `migrate:fresh` or transaction reset)
  - `setUp()` (before every test execution)
- **Validation Rules:**
  1. `app()->environment()` must be `'testing'`.
  2. Database name (`config('database.connections.mysql.database')`) must end with `_test` or `_testing`, or contain `testing`.
  3. Database name must not equal `clinic`, `clinic_production`, `clinic_staging`, `dentra`, or `dentra_prod`.
  4. Connection host must not contain `prod`, `production`, `live`, or `staging`.
  5. Any violation immediately aborts test execution with `RuntimeException`.
- **Safety Test Suite:**
  `tests/Unit/Security/TestDatabaseSafetyGuardTest.php` (5 tests, 21 assertions, verified green).

---

## 4. Rollback and Recovery Procedures

A safe Git checkpoint was created prior to code modifications:
- **Checkpoint Tag:** `checkpoint-pre-ri-01`
- **Git Commit/Tree Hash:** `82e74f542ce62f8ba76e213a208e34a44a603072`

To inspect the diff between baseline checkpoint and current remediated state:
```bash
git diff checkpoint-pre-ri-01 -- app/ tests/ config/
```

To rollback all changes non-destructively:
```bash
git checkout checkpoint-pre-ri-01 -- app/ tests/ config/
```

---

## 5. Residual Risks & Next Steps (Gate B / Gate C Transition)

1. **OIDC Standards-Compliant Flow (RI-02 / Gate 6):**
   `XoftwareOAuthController` now fails closed and lacks backdoors, but the legacy custom `/v1/token` exchange will be completely replaced in RI-02 with standard OIDC Authorization Code + PKCE (S256), state, nonce, and EdDSA signature verification using a maintained JOSE library.
2. **Subscription Entitlement Assertion Verification (RI-03):**
   `WebhookController` subscription handling is now sanitized and protected against SQL strict errors and untrusted strings, but authoritative entitlement will transition to signed server-to-server JWT assertion pulls per `SUBSCRIPTION_ENTITLEMENT_DESIGN.md`.
3. **No Framework Upgrade in RI-01:**
   Laravel framework version remains preserved in accordance with the directive.
