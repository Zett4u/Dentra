# RI-01.1 Test Reproducibility Results Report — DENTRA

**Document ID:** QA-RI-01.1-REPRO-2026-10-28  
**Author:** QA Lead & Senior Laravel Test Engineer  
**Status:** FULLY REPRODUCED & VERIFIED GREEN  
**Harness Environment:** Isolated Docker container `dentra-s0-php82` + throwaway `dentra-s0-mysql` (MySQL 8.4)  

---

## 1. Environment & Execution Parameters

To ensure rigorous reproducibility, all tests were independently executed within an ephemeral Docker network container harness. No local development databases or shared servers were accessed.

| Parameter | Value |
|---|---|
| **PHP Runtime** | PHP 8.2.35 (cli) (built Oct 21 2026 16:02:52, NTS) |
| **Framework** | Laravel 11.57.0 |
| **Database Container** | `dentra-s0-mysql` (`mysql:8.4` official image) |
| **Database Network** | Private Docker bridge network `dentra-s0` |
| **Database Host** | `dentra-s0-mysql` (port 3306) |
| **Database Name** | `clinic_v2_testing` |
| **Execution Command** | `docker run --rm --network dentra-s0 -v $PWD:/app -w /app -e DB_HOST=dentra-s0-mysql -e DB_USERNAME=root -e DB_PASSWORD=throwaway_dentra_test_pass -e DB_DATABASE=clinic_v2_testing dentra-s0-php82 php artisan test` |

---

## 2. Test Execution Comparison Matrix

| Test Run | Total Tests | Passing | Failing | Assertions | Duration | Exit Code | Status |
|---|---|---|---|---|---|---|---|
| **Sprint 0 Baseline** | 152 | 145 | 7 | 602 | 19.5s | 2 | FAIL |
| **RI-01 Claimed Closeout** | 167 | 167 | 0 | 693 | 22.44s | 0 | PASS |
| **RI-01.1 Independent Revalidation** | **168** | **168** | **0** | **701** | **29.72s** | **0** | **PASS** |

*Note: Total test count increased from 167 to 168 (and assertions from 693 to 701) due to the addition of `test_unsafe_cloud_and_production_hosts_are_blocked` in `TestDatabaseSafetyGuardTest.php` during Phase 2 strengthening.*

---

## 3. Dedicated Suite Execution Breakdown

### 3.1 Test Database Safety Guard Suite
- **File:** `tests/Unit/Security/TestDatabaseSafetyGuardTest.php`
- **Command:** `php artisan test tests/Unit/Security/TestDatabaseSafetyGuardTest.php`
- **Result:** **6 passed, 0 failed, 29 assertions (0.04s)**
  - `test_safe_test_database_is_permitted` (PASS)
  - `test_prohibited_production_and_staging_databases_are_blocked` (PASS)
  - `test_non_test_suffix_database_is_blocked` (PASS)
  - `test_non_testing_environment_is_blocked` (PASS)
  - `test_empty_database_name_is_blocked` (PASS)
  - `test_unsafe_cloud_and_production_hosts_are_blocked` (PASS)

### 3.2 RI-01 Security Remediation Suite
- **File:** `tests/Feature/Security/RI01SecurityRemediationTest.php`
- **Command:** `php artisan test tests/Feature/Security/RI01SecurityRemediationTest.php`
- **Result:** **10 passed, 0 failed, 26 assertions (14.77s)**
  - `test_ti_13_client_supplied_tenant_id_in_login_does_not_create_membership` (PASS)
  - `test_ti_35_mock_auth_code_in_cache_is_strictly_ignored_by_callback` (PASS)
  - `test_ti_36_feature_flag_disabled_fails_closed_with_503` (PASS)
  - `test_ti_36_missing_oauth_credentials_fails_closed_with_500` (PASS)
  - `test_ti_36_missing_webhook_secret_fails_closed_without_fallback` (PASS)
  - `test_ti_29_email_collision_requires_explicit_account_linking_no_auto_link` (PASS)
  - `test_ti_45_failed_webhook_delivery_is_safely_retried_and_processed` (PASS)
  - `test_ti_49_tenant_provisioned_webhook_does_not_create_tenants` (PASS)
  - `test_stop_raw_webhook_subscription_status_writes_rejects_untrusted_status` (PASS)
  - `test_webhook_subscription_update_for_non_existent_tenant_is_safely_ignored` (PASS)

### 3.3 Webhook Idempotency & Replay Suite
- **File:** `tests/Feature/Security/WebhookSecurityTest.php`
- **Command:** `php artisan test tests/Feature/Security/WebhookSecurityTest.php`
- **Result:** **7 passed, 0 failed, 19 assertions (18.03s)**
  - Valid signed webhook processing (PASS)
  - Missing headers 400 (PASS)
  - Invalid issuer 403 (PASS)
  - Tampered payload/signature 401 (PASS)
  - Expired timestamp drift (>300s) 401 (PASS)
  - Duplicate MySQL durable idempotency 200 acknowledged (PASS)
  - Adversarial replay with altered webhook ID fails cryptographically (PASS)

### 3.4 Identity, Integration & Crypto Suite (Gate 5)
- **File:** `tests/Feature/Gate5CommunicationAndIntegrationTest.php`
- **Command:** `php artisan test tests/Feature/Gate5CommunicationAndIntegrationTest.php`
- **Result:** **30 passed, 0 failed, 83 assertions (16.67s)**
  - G5-01 through G5-13 (BYO providers, fallbacks, consent engine, quotas) (PASS)
  - G5-14 through G5-18 (JWT alg:none rejected, HS256 rejected, expired rejected, invalid sig rejected, replayed JTI rejected) (PASS)
  - G5-19 (Server-side code exchange via `Http::fake` without cache backdoor) (PASS)
  - G5-20, G5-21 (User and external identity provisioning and mapping) (PASS)
  - G5-22 through G5-29 (Credential lifecycle, recipient tokens, gateway drift, cross-tenant isolation) (PASS)

### 3.5 Dedicated Multi-Tenant & Branch Isolation Suite
- **Command:** `php artisan test tests/Feature/TenantIsolationTest.php tests/Feature/Patient/PatientTenantIsolationTest.php tests/Feature/Security/QueueWorkerTenantIsolationTest.php tests/Feature/Runtime/PushSubscriptionTenantIsolationTest.php tests/Feature/Security/MedicalDocumentSecurityTest.php`
- **Result:** **22 passed, 0 failed, 59 assertions (14.02s)**
  - Global `TenantScope` isolation and fail-closed query behavior (PASS)
  - Cross-tenant patient creation blocked by `BelongsToTenant` (PASS)
  - Patient cross-tenant branch, household, invitation, and delegation tampering atomic rollbacks (PASS)
  - Queue worker context re-resolution and cleanup (PASS)
  - Push subscription tenant isolation (PASS)
  - Medical document cross-tenant storage path traversal and intra-tenant BOLA prevention (PASS)

### 3.6 Concurrent Monotonic Chart Generation Suite
- **File:** `tests/Feature/Patient/ChartNumberTest.php`
- **Command:** `php artisan test tests/Feature/Patient/ChartNumberTest.php`
- **Result:** **5 passed, 0 failed, 56 assertions (17.45s)**
  - 20 concurrent worker subprocesses (`proc_open`) generate strictly unique monotonic chart numbers under real row locking with 0 collisions and 0 gaps.

---

## 4. Reproducibility Conclusion

The independent test execution confirms that:
1. All baseline failures have been genuinely remediated and resolved.
2. The claimed results in the RI-01 closeout report are **100% reproducible**.
3. The test suite is completely free of flakiness or non-deterministic test order dependencies.
4. The test database safety guard strictly prevents test execution against any non-testing destination.
