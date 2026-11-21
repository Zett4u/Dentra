# 07 — TEST RESULTS: SUITE EXECUTION & ACCEPTANCE VERIFICATION

**Execution Date:** November 21, 2026  
**Environment:** Linux / Docker (`dentra-web`, `dentra-s0-mysql`, `dentra-s0-redis`)  
**PHP Version:** 8.3.16  
**Node Version:** v20.18.0  

---

## 1. Backend PHPUnit Feature Suites

### A. Workforce & Account Lifecycle Test Suite
Command:
```bash
docker exec dentra-web php artisan test tests/Feature/Workforce/ClinicWorkforceManagementTest.php
```
**Results:** **12 / 12 PASS** (121 assertions) — 52.06s

| Test Method | Description | Status |
|---|---|---|
| `test_scenario_a_first_clinic_setup_branch_creation_and_invitation_lifecycle` | First clinic setup, branch creation, invite dispatch | ✅ PASS |
| `test_scenario_b_doctor_unverified_restrictions_prc_verification_schedules` | Unverified dentist restriction, schedule enforcement | ✅ PASS |
| `test_scenario_c_multi_branch_isolation_branch_switching_and_immediate_access` | Branch isolation and context switching | ✅ PASS |
| `test_scenario_d_permission_boundaries_dental_assistant_delegation_and_owner_protection` | Role boundaries, owner protection, delegation | ✅ PASS |
| `test_scenario_e_existing_central_user_joining_second_clinic_without_duplicate_account` | Cross-clinic membership without duplicate users | ✅ PASS |
| `test_scenario_f_starter_seat_and_branch_quotas_and_subscription_grace_regression` | Plan quota boundaries and seat limits | ✅ PASS |
| `test_scenario_g_get_logout_never_terminates_session_while_post_logout_cleanses` | Safe POST-only logout and prefetch defense | ✅ PASS |
| `test_scenario_h_historical_attribution_preserved_after_member_suspension_or_revocation` | Historical clinical attribution preservation | ✅ PASS |
| `test_scenario_i_invited_doctor_can_setup_account_with_password_and_login_directly` | Complete invitation setup & password login | ✅ PASS |
| `test_scenario_iv_admin_can_edit_staff_member_details_including_email_and_branches` | Admin editing of staff name, email, branches | ✅ PASS |
| `test_scenario_v_admin_can_initiate_password_reset_for_local_credential_staff_member` | Admin password reset dispatch for local user | ✅ PASS |
| `test_scenario_vi_admin_password_reset_for_oidc_only_staff_is_rejected_with_explanatory_guidance` | Reject password reset for OIDC-only user | ✅ PASS |

---

### B. OIDC & Single Sign-On Suite
Command:
```bash
docker exec dentra-web php artisan test tests/Feature/Auth/XoftwareSSOFlowTest.php
```
**Results:** **15 / 15 PASS** (84 assertions) — 43.02s

| Test Method | Description | Status |
|---|---|---|
| `test_redirect_initiates_oauth_with_pkce_s256_state_and_nonce` | OIDC Authorization request construction | ✅ PASS |
| `test_callback_rejects_missing_state_or_state_mismatch` | State validation fail-closed | ✅ PASS |
| `test_callback_handles_error_from_identity_provider` | IdP error handling | ✅ PASS |
| `test_callback_exchanges_code_and_authorizes_doctor_to_dcc` | Doctor OIDC login & workspace routing | ✅ PASS |
| `test_callback_authorizes_staff_and_redirects_to_staff_dashboard` | Staff OIDC login & workspace routing | ✅ PASS |
| `test_callback_fails_closed_when_user_has_no_authorized_tenant_membership` | Unauthorized tenant fail-closed | ✅ PASS |
| `test_logout_terminates_session_and_redirects_to_login` | Session invalidation on logout | ✅ PASS |
| `test_doctor_login_without_admin_provisions_unverified_profile_without_fabricating_admin` | Unverified doctor provisioning | ✅ PASS |
| `test_id_token_with_multiple_audiences_requires_valid_azp` | JWT audience & AZP validation | ✅ PASS |
| `test_callback_authorizes_central_admin_and_redirects_to_foundation_dashboard` | Central admin login to Foundation | ✅ PASS |
| `test_oidc_preserves_intended_destination_and_redirects_to_dentra_clinic_admin` | Destination preservation & return to DENTRA | ✅ PASS |
| `test_callback_fails_closed_when_user_has_unknown_role` | Unknown role fail-closed | ✅ PASS |
| `test_callback_never_binds_tenant_by_matching_slug_or_name_without_verified_xoftware_org_id` | Anti-slug spoofing tenant resolution | ✅ PASS |
| `test_emitted_clinical_role_alone_never_grants_local_clinical_privileges` | Central claim isolation | ✅ PASS |
| `test_public_health_endpoints_return_200_and_runtime_readiness` | System health status | ✅ PASS |

---

### C. Billing Packages Suite
Command:
```bash
docker exec dentra-web php artisan test tests/Feature/Billing/ClinicPackageAndEnrollmentTest.php
```
**Results:** **11 / 11 PASS** (62 assertions) — 46.78s

---

## 2. Frontend Vitest Suites

### A. Stage 7 Regression Suite
Command:
```bash
node node_modules/vitest/vitest.mjs run resources/js/__tests__/Stage7PublicAndUiRegression.test.tsx
```
**Results:** **6 / 6 PASS** (1.30s)

### B. Packages and Billing Parity Suite
Command:
```bash
node node_modules/vitest/vitest.mjs run resources/js/__tests__/ClinicPackagesAndInstallmentsParity.test.tsx
```
**Results:** **5 / 5 PASS** (0.58s)

---

## 3. Production Asset Compilation (Vite)
Command:
```bash
node node_modules/vite/bin/vite.js build
```
**Results:** **SUCCESS (0 errors, built in 14.60s)**
