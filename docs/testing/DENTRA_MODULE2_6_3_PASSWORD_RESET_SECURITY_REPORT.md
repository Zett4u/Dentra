# DENTRA V2 — Module 2.6.3 Password Reset & Uniform Login Security Report (`LOW-02`)

**Document ID:** `docs/testing/DENTRA_MODULE2_6_3_PASSWORD_RESET_SECURITY_REPORT.md`
**Phase:** Module 2.6.3 — Section 3 (`PasswordResetController`, `resetMemberPassword()`, `directLogin()`)
**Date:** `2026-11-25`

---

## 1. Dual-Layer Password Reset Enforcement (Issuance + Redemption)

1. **Issuance Gate ([`FrontendFoundationController::resetMemberPassword()`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/FrontendFoundationController.php#L2460-L2472)):**
   - Rejects (`422`, `is_oidc_only: true`) any target user with `external_identities`, `is_platform_operator`, `users.role IN ('system', 'platform_operator', 'org_owner', 'patient')`, or `tenant_memberships.role = 'org_owner'`.
2. **Redemption Gate ([`PasswordResetController::resetPassword()`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Auth/PasswordResetController.php#L56-L102)):**
   - Even if a valid password broker token was issued prior to policy tightening or SSO linking, redemption revalidates:
     - `! $user->externalIdentities()->exists()`
     - `! (bool) $user->is_platform_operator` and `! in_array($user->role, ['system', 'platform_operator', 'org_owner', 'patient'], true)`
     - No active `org_owner` membership
     - `($user->status ?? 'active') === 'active'`
     - At least one active, non-revoked workforce membership (`admin`, `branch_admin`, `doctor`, `staff`) in a non-closed clinic
   - Rejection deletes the broker token (`Password::broker()->deleteToken($user)`), records `auth.password_reset.rejected` in `security_audit_events`, and returns the generic invalid-token message.

---

## 2. Executable Test Proof & Uniform Login Error Verification (`PASS`)

- **Valid Workforce Reset & Single-Use Token:** `staff` user resets password cleanly (`302 -> /login`), new password hash verifies, and reusing the same token fails (`assertSessionHasErrors('email')`).
- **OIDC-Linked User With Pre-Issued Token & Accidental Password Hash:** Token redemption rejected (`assertSessionHasErrors('email')`), existing hash untouched, `auth.password_reset.rejected` logged.
- **`org_owner` & `platform_operator` Pre-Issued Tokens:** Rejected cleanly without updating password.
- **Admin OIDC Reset Guard:** `ClinicWorkforceManagementTest::test_scenario_vi_...` (`422`) passes.
- **Uniform `/login` External Error Response:** Verified identical `'Invalid email or password.'` error on unknown email, OIDC-linked account, and `org_owner` account when submitting a local password, while email-only `/login` continues redirecting to `/auth/xoftware-redirect?login_hint=...`.
