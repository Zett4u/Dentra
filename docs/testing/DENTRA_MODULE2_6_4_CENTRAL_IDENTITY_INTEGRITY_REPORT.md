# DENTRA V2 — Module 2.6.4 Central Identity Integrity Report

**Document ID:** `docs/testing/DENTRA_MODULE2_6_4_CENTRAL_IDENTITY_INTEGRITY_REPORT.md`
**Phase:** Module 2.6.4 — Phase 3 (Identity-Origin Classification & Missing/Deleted `ExternalIdentity` Protection)
**Schema / Migration Guard:** **`0` database migrations or schema modifications introduced.**
**Date:** `2026-11-25`

---

## 1. Three-Category Account Origin Distinction (`User::hasCentralManagedIdentity()`)

Implemented cleanly in [`User::hasCentralManagedIdentity()`](file:///home/zendrick/projects/Clinic/app/Models/User.php#L263-L287) and shared across `XoftwareOAuthController::directLogin()`, `FrontendFoundationController::setupWorkforceAccount()`, `FrontendFoundationController::resetMemberPassword()`, and `PasswordResetController::resetPassword()`:

| Category | Account Origin | Authoritative Identification Criteria | Permitted Auth Path |
|---|---|---|---|
| **A. Native Local Workforce** | Invited via `WorkforceInvitation` -> `setupWorkforceAccount()` (`admin`, `branch_admin`, `doctor`, `staff`) | Has password hash, active non-closed workforce membership, `externalIdentities` absent, and **no** historical Central audit events | Option A local password `/login` + local `/reset-password` |
| **B. Active Central-Managed** | Provisioned or linked via Xoftware X OIDC | Active `external_identities` row, `is_platform_operator`, `users.role IN ('system','platform_operator','org_owner','patient')`, or active `org_owner` membership | Xoftware X OIDC **only**; local password login/setup/reset blocked |
| **C. Damaged / Deleted Central Link** | Previously Central-managed account whose `external_identities` row was deleted | `external_identities` absent **AND** `security_audit_events` contains `external_identity.linked`, `external_identity.deleted` (new [`ExternalIdentity::booted()`](file:///home/zendrick/projects/Clinic/app/Models/ExternalIdentity.php#L27-L44) hook), `oauth.callback.succeeded` (new hook), or `oauth.exchange_code.succeeded` for `actor_id = user.id` | **Blocked from silent local-password downgrade & reset;** OIDC callback fails closed with `ACCOUNT_LINKING_REQUIRED` |

---

## 2. Executable Proof & Remaining Architecture Limitation

- **Proven via `DirectLoginAndLogoutTest::test_edge_case_7_deleted_external_identity_behavior_with_password_hash_and_null_password`:**
  - Deleting an `ExternalIdentity` row via Eloquent automatically logs `external_identity.deleted` in `security_audit_events`.
  - Even when the account still held an old password hash + active `doctor` membership, **local password `/login` is rejected (`Invalid email or password.`)**, **local `/reset-password` is rejected (`auth.password_reset.rejected`)**, **admin `resetMemberPassword` returns `422`**, and **OIDC callback fails closed with `ACCOUNT_LINKING_REQUIRED`** (preserving the no-email-auto-link rule).
- **Documented Architectural Limitation (Without Migration):**
  - Because no schema column (`users.auth_origin` or `external_identities.deleted_at`) was added per the no-migration rule, if a legacy or manually seeded `external_identities` row were inserted via raw SQL *with zero audit events* and then deleted via raw SQL *bypassing Eloquent*, no historical row would remain in `security_audit_events`.
  - **Recommended Future Schema Hardening (Requires Separate Owner Approval):** Add an immutable `users.auth_origin` enum (`local_invited` | `central_oidc`) + `external_identities` soft-delete/immutable trigger in a dedicated post-staging migration if raw SQL protection is desired.
