# DENTRA V2 — Module 2.6.4 Password Reset & Account Recovery Security Report

**Document ID:** `docs/testing/DENTRA_MODULE2_6_4_PASSWORD_RECOVERY_SECURITY_REPORT.md`
**Phase:** Module 2.6.4 — Phase 4 (Issuance, Redemption & Deleted-Identity Recovery Verification)
**Date:** `2026-11-25`

---

## 1. Verified Security Invariants (`PASS`)

All password-reset and local-recovery paths call [`User::hasCentralManagedIdentity()`](file:///home/zendrick/projects/Clinic/app/Models/User.php#L263-L287) directly:

1. **Administrative Password Reset Blocked for Central Accounts:** [`FrontendFoundationController::resetMemberPassword()`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/FrontendFoundationController.php#L2496-L2503) returns HTTP `422` (`is_oidc_only: true`) for active OIDC users, `org_owner`, `platform_operator`, `patient`, `system`, and accounts with deleted `external_identities` (`Category C`).
2. **Redemption-Time Token Revalidation:** [`PasswordResetController::resetPassword()`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Auth/PasswordResetController.php#L62-L89) re-checks `$user->hasCentralManagedIdentity()`, `user.status === 'active'`, and an active non-closed workforce membership (`admin`, `branch_admin`, `doctor`, `staff`) before accepting any token.
3. **Missing `ExternalIdentity` Does Not Grant Local Reset:** Verified by `DirectLoginAndLogoutTest::test_edge_case_7_...` — deleting `ExternalIdentity` leaves `PasswordResetController::resetPassword()` rejecting pre-issued or newly created broker tokens (`auth.password_reset.rejected`).
4. **Inactive & Suspended Users Cannot Reactivate:** Both `setupWorkforceAccount()` and `resetPassword()` reject `status !== 'active'` and suspended memberships cleanly.
5. **Valid Workforce Resets & Single-Use Tokens Preserved:** Legitimate invited `staff`/`doctor` resets succeed (`302 -> /login`), revoke Sanctum tokens and database sessions, log `auth.password_reset_completed` (masked email only), and reject token reuse (`DirectLoginAndLogoutTest::test_low02_...`).
6. **Auditing Without Sensitive PII:** Rejected resets log `auth.password_reset.rejected` (`actor_id`, `central_managed`, `role`, `user_status`, `ip`) without leaking tokens, passwords, or raw email addresses.
