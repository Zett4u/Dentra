# DENTRA V2 — Module 2.6.1 Authentication Security Test Matrix

**Document ID:** `docs/testing/DENTRA_MODULE2_6_1_AUTHENTICATION_SECURITY_TESTS.md`
**Phase:** Module 2.6.1 — Phase 2 (Comprehensive OIDC & Invited Workforce Security Verification)
**Primary Test File:** [`tests/Feature/Auth/DirectLoginAndLogoutTest.php`](file:///home/zendrick/projects/Clinic/tests/Feature/Auth/DirectLoginAndLogoutTest.php) (`10 passed, 95 assertions` in `34.03s`, exit `0`)
**Complementary Auth Suites:** [`XoftwareSSOFlowTest.php`](file:///home/zendrick/projects/Clinic/tests/Feature/Auth/XoftwareSSOFlowTest.php), [`AutomaticClinicOnboardingTest.php`](file:///home/zendrick/projects/Clinic/tests/Feature/Auth/AutomaticClinicOnboardingTest.php), [`Module1AuthOnboardingSubscriptionTest.php`](file:///home/zendrick/projects/Clinic/tests/Feature/Module1AuthOnboardingSubscriptionTest.php), [`AuthenticationTest.php`](file:///home/zendrick/projects/Clinic/tests/Feature/AuthenticationTest.php), [`ClinicWorkforceManagementTest.php`](file:///home/zendrick/projects/Clinic/tests/Feature/Workforce/ClinicWorkforceManagementTest.php), [`UnifiedSuperAdminSsoTest.php`](file:///home/zendrick/projects/Clinic/tests/Feature/Platform/UnifiedSuperAdminSsoTest.php)
**Date:** `2026-11-25`

---

## 1. Required Phase 2 Security Scenarios Coverage Table

| Required Scenario | Test Suite & Method | Security Invariant Asserted | Status |
|---|---|---|---|
| **Email-Only OIDC Delegation** | `DirectLoginAndLogoutTest::test_email_only_entry_delegates_to_central_oidc_and_never_authenticates_locally` | `POST /login` without password redirects to `web.auth.xoftware.redirect?login_hint=...` and leaves `assertGuest()` | **PASS** |
| **Valid OIDC Login** | `DirectLoginAndLogoutTest::test_oidc_login_enforces_valid_token_state_nonce_signature_and_expiration` (`#5`) & `XoftwareSSOFlowTest` (`15` tests) | EdDSA JWS verified via JWKS, nonce matched, user authenticated, `active_tenant_id` bound cleanly | **PASS** |
| **Invalid OIDC State** | `DirectLoginAndLogoutTest::test_oidc_login_enforces_...` (`#1`) & `XoftwareSSOFlowTest::test_callback_rejects_missing_state_or_state_mismatch` | Tampered `state` fails closed with redirect to `/login`, session error `'INVALID_OAUTH_STATE'`, `assertGuest()` | **PASS** |
| **Invalid Nonce** | `DirectLoginAndLogoutTest::test_oidc_login_enforces_...` (`#2`) | Mismatched JWT `nonce` fails closed with `'NONCE_MISMATCH'` and `assertGuest()` | **PASS** |
| **Invalid Token Signature** | `DirectLoginAndLogoutTest::test_oidc_login_enforces_...` (`#3`) | Forged Ed25519 keypair signature rejected by `XoftwareJwtValidator`, redirects to `/login`, `assertGuest()` | **PASS** |
| **Expired Token** | `DirectLoginAndLogoutTest::test_oidc_login_enforces_...` (`#4`) | Expired JWT (`exp = now - 3600`) fails closed, redirects to `/login`, `assertGuest()` | **PASS** |
| **Valid Invited Workforce Local Login** | `DirectLoginAndLogoutTest::test_valid_invited_workforce_account_can_activate_and_authenticate_locally_with_audit_trail` & `ClinicWorkforceManagementTest` Scenario I | Token setup -> logout -> `POST /login` succeeds, binds `active_tenant_id`/`active_branch_id`, logs `auth.local_login.succeeded` | **PASS** |
| **Central SSO / Owner / Platform / Patient Local Block** | `DirectLoginAndLogoutTest::test_central_oidc_linked_owner_platform_and_patient_accounts_cannot_authenticate_with_local_password` & `ClinicWorkforceManagementTest` Scenario VI | Blocks `external_identities`, `org_owner`, `is_platform_operator`, and `patient` from local password login; logs `auth.local_login.central_sso_required` | **PASS** |
| **Invalid Local Credentials** | `DirectLoginAndLogoutTest::test_invalid_local_credentials_and_disabled_or_uninvited_accounts_are_rejected` | Wrong password & unknown email rejected with session error, `assertGuest()`, and `auth.local_login.failed` audit event | **PASS** |
| **Disabled Workforce Account** | `DirectLoginAndLogoutTest::test_invalid_local_credentials_and_disabled_or_uninvited_accounts_are_rejected` | `user.status = 'inactive'` rejected even with valid password (`assertGuest()`) | **PASS** |
| **Uninvited / Orphan / Closed-Clinic Account** | `DirectLoginAndLogoutTest::test_invalid_local_credentials_and_disabled_or_uninvited_accounts_are_rejected` | Unknown email, user with zero active memberships, and `tenant.status = 'closed'` all rejected (`assertGuest()`) | **PASS** |
| **Cross-Tenant Login Attempt** | `DirectLoginAndLogoutTest::test_cross_tenant_login_and_unauthorized_role_access_are_blocked` | `POST /login` with foreign `tenant_id` fails closed (`assertGuest()`); post-login `/app/patients/{foreign}` returns `404` | **PASS** |
| **Unauthorized Role Access & Intended URL Strip** | `DirectLoginAndLogoutTest::test_cross_tenant_login_and_unauthorized_role_access_are_blocked` | Strips `url.intended=/app/admin/workforce` for `staff`; `GET /app/admin/workforce`, `/app/dcc`, & `/app/platform` return `403` | **PASS** |
| **Session Invalidation on Logout** | `DirectLoginAndLogoutTest::test_logout_terminates_session_records_audit_and_get_logout_does_not_mutate_session` | `GET /logout` preserves session; `POST /logout` invalidates session, regenerates CSRF, redirects `/login`, logs `auth.logout.succeeded` | **PASS** |
| **Rate-Limited Authentication** | `DirectLoginAndLogoutTest::test_login_endpoint_is_rate_limited_after_twenty_attempts` | `21st` `POST /login` request within 1 minute returns HTTP `429 Too Many Requests` (`throttle:20,1`) | **PASS** |
