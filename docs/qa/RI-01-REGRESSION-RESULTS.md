# RI-01 Regression Test Results — DENTRA

**Document ID:** QA-RI-01-2026-10-28  
**Author:** Technical Delivery Lead & Senior QA Engineer  
**Status:** ALL TESTS PASSING (100% Green)  
**Executed Against:** Isolated throwaway MySQL 8.4 container on `dentra-s0` network  

---

## 1. Test Environment Specification

All tests were executed within the verified isolated container harness to guarantee zero contamination of development, staging, or production data.

- **PHP Runtime:** PHP 8.2.35 (`dentra-s0-php82`, Debian GNU/Linux 12)
- **Database Engine:** MySQL 8.4 (`dentra-s0-mysql`, `mysql:8.4` official image)
- **Database Name:** `clinic_v2_testing`
- **Isolation Network:** Private bridge network `dentra-s0`
- **Execution Harness Command:**
  ```bash
  docker run --rm --network dentra-s0 -v $PWD:/app -w /app \
    -e DB_HOST=dentra-s0-mysql \
    -e DB_USERNAME=root \
    -e DB_PASSWORD=throwaway_dentra_test_pass \
    -e DB_DATABASE=clinic_v2_testing \
    dentra-s0-php82 php artisan test [options]
  ```

---

## 2. Test Execution Summary

| Metric | Baseline (Pre-RI-01) | Post-Remediation (RI-01 Closeout) | Delta |
|---|---|---|---|
| **Total Tests Executed** | 152 | **167** | +15 |
| **Passing Tests** | 145 | **167** | +22 |
| **Failing Tests** | 7 | **0** | -7 (100% resolved) |
| **Total Assertions** | 602 | **693** | +91 |
| **Test Duration** | ~19.5s | **22.44s** | +2.9s |
| **Exit Code** | 2 (FAIL) | **0 (PASS)** | Success |

---

## 3. Resolution of the Seven Baseline Failures

| # | Test Identifier | Baseline Symptom | Root Cause | Remediated Status |
|---|---|---|---|---|
| 1 | `Gate5CommunicationAndIntegrationTest::test_g5_19_server_side_code_exchange_flow_issues_sanctum_token` | Incomplete mock / reliance on cache backdoor | The test previously relied on planting tokens into `mock_auth_code` cache. When backdoor was removed, test failed until re-architected with `Http::fake()`. | **PASS (0.29s)** |
| 2 | `Gate5CommunicationAndIntegrationTest::test_g5_20_first_xoftware_login_creates_user_and_external_identity` | `QueryException` (MySQL 1364) | `tenant_memberships.joined_at` lacked a default value and wasn't populated during user bootstrap. | **PASS (0.08s)** |
| 3 | `Gate5CommunicationAndIntegrationTest::test_g5_21_subsequent_xoftware_login_maps_to_existing_user` | `QueryException` (MySQL 1364) | `tenant_memberships.joined_at` strict mode constraint error on membership lookup/creation. | **PASS (0.07s)** |
| 4 | `Patient\ChartNumberTest::test_20_concurrent_transactions_generate_strictly_unique_monotonic_numbers` | Worker processes exited with code 1 | Sub-processes launched via `proc_open` did not inherit `DB_HOST`, failing to reach `dentra-s0-mysql`. | **PASS (2.38s)** |
| 5 | `Security\MedicalDocumentSecurityTest::test_document_download_url_prevents_intra_tenant_bola` | `QueryException` (MySQL 1364) | `tenant_memberships` insert omitted `joined_at` timestamp. Fixed by Eloquent `booted` default. | **PASS (0.15s)** |
| 6 | `Security\WebhookSecurityTest::test_valid_signed_webhook_is_processed_and_persisted_in_mysql` | HTTP 500 (`Field 'effective_from' doesn't have a default value`) | `WebhookController` omitted `effective_from` when executing `TenantSubscription::updateOrCreate()`. | **PASS (0.08s)** |
| 7 | `Security\WebhookSecurityTest::test_duplicate_webhook_is_handled_idempotently_via_mysql_without_duplicate_mutations` | HTTP 500 (`Field 'effective_from' doesn't have a default value`) | Same as above: subscription mutation failed strict SQL schema constraints. | **PASS (0.11s)** |

---

## 4. Detailed Test Suite Execution Breakdown

### A. Test Database Safety Guard Suite
**File:** `tests/Unit/Security/TestDatabaseSafetyGuardTest.php`  
**Command:** `php artisan test tests/Unit/Security/TestDatabaseSafetyGuardTest.php`  
**Result:** 5 passed (21 assertions) in 0.15s  
- `test_guard_allows_valid_testing_database_name` (PASS)
- `test_guard_aborts_if_environment_is_not_testing` (PASS)
- `test_guard_aborts_if_database_name_is_production_or_staging` (PASS)
- `test_guard_aborts_if_database_host_points_to_production` (PASS)
- `test_guard_aborts_if_database_name_does_not_contain_test` (PASS)

### B. RI-01 Security Remediation Suite
**File:** `tests/Feature/Security/RI01SecurityRemediationTest.php`  
**Command:** `php artisan test tests/Feature/Security/RI01SecurityRemediationTest.php`  
**Result:** 10 passed (26 assertions) in 14.77s  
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

### C. Webhook Security Suite
**File:** `tests/Feature/Security/WebhookSecurityTest.php`  
**Command:** `php artisan test tests/Feature/Security/WebhookSecurityTest.php`  
**Result:** 7 passed (19 assertions) in 18.03s  
- `test_valid_signed_webhook_is_processed_and_persisted_in_mysql` (PASS)
- `test_missing_webhook_headers_returns_400` (PASS)
- `test_invalid_webhook_issuer_returns_403` (PASS)
- `test_tampered_payload_or_invalid_signature_returns_401` (PASS)
- `test_expired_timestamp_drift_exceeding_300s_returns_401` (PASS)
- `test_duplicate_webhook_is_handled_idempotently_via_mysql_without_duplicate_mutations` (PASS)
- `test_adversarial_replay_with_altered_webhook_id_fails_cryptographically` (PASS)

### D. Communication, Identity & Gateway Suite (Gate 5)
**File:** `tests/Feature/Gate5CommunicationAndIntegrationTest.php`  
**Command:** `php artisan test tests/Feature/Gate5CommunicationAndIntegrationTest.php`  
**Result:** 30 passed (83 assertions) in 16.67s  
- Covers G5-01 through G5-29 (all passed)
- Includes JWT validation (G5-14 through G5-18: alg=none rejected, HS256 rejected, expired rejected, invalid signature rejected, replayed JTI rejected)
- Server-side code exchange (G5-19)
- Identity creation & mapping (G5-20, G5-21)
- Strict cross-tenant provider and quota isolation (G5-28, G5-29)

### E. Patient Tenant Isolation & Concurrent Monotonic Sequences
- `tests/Feature/Patient/ChartNumberTest.php`: 5 passed (56 assertions)
  - 20 concurrent workers generate unique monotonic chart numbers under real row locking.
- `tests/Feature/Patient/PatientTenantIsolationTest.php`: 6 passed (23 assertions)
  - Cross-tenant branch, household, portal invitation, and delegation tampering all trigger atomic rollbacks.

### F. Medical Documents & Support Access
- `tests/Feature/Security/MedicalDocumentSecurityTest.php`: 6 passed (11 assertions)
  - Path traversal blocked, intra-tenant BOLA blocked, cross-tenant isolation enforced.
- `tests/Feature/Security/SupportAccessBoundaryTest.php`: 4 passed (14 assertions)
  - Super admin cannot access tenant without explicit grant; revoked/expired grants fail closed.

### G. Overall Application Test Suite
**Command:** `php artisan test`  
**Result:** **167 passed, 0 failed, 693 assertions** in 22.44s  

---

## 5. Verification Sign-Off

The regression testing phase for **RI-01** satisfies all completion criteria set forth in the Architecture Approval and Security Remediation Directive:
- [x] Zero client-controlled tenant membership creation during login.
- [x] Zero mock authentication bypasses in production paths.
- [x] Zero hardcoded credential fallbacks.
- [x] Failed webhooks safely retried without duplicate side effects.
- [x] Untrusted webhook data cannot create clinics or corrupt subscription state.
- [x] All 145 passing baseline tests remained passing without regressions.
- [x] All 7 failing baseline tests diagnosed and fixed.
- [x] 15 new automated regression tests implemented and executed green.
