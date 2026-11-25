# DENTRA V2 — Module 2.6.3 Deleted `ExternalIdentity` Recovery Analysis (Edge Case 7)

**Document ID:** `docs/testing/DENTRA_MODULE2_6_3_EXTERNAL_IDENTITY_RECOVERY_ANALYSIS.md`
**Phase:** Module 2.6.3 — Section 4 (Investigation & Executable Proof of Deleted/Disabled `ExternalIdentity`)
**Date:** `2026-11-25`

---

## 1. Inspected Schema & Implementation Reality

- **`external_identities` Model ([`app/Models/ExternalIdentity.php`](file:///home/zendrick/projects/Clinic/app/Models/ExternalIdentity.php)):** Standard Eloquent model with `user_id`, `issuer`, `subject`, `linked_at`. Has **no `SoftDeletes`** and **no `status` column**.
- **Active OIDC Path (`XoftwareOAuthController` -> `App\Domains\Identity\Services\ExternalIdentityService`):**
  - `handleXoftwareLogin()` (`lines 35–61`) looks up `ExternalIdentity` by `(issuer, subject)`. If not found, checks `User::findByEmail($email)` and **fails closed** with `AccountLinkingRequiredException` (`ACCOUNT_LINKING_REQUIRED`) to prevent email-only account takeover.
  - Note: A legacy helper `App\Services\Auth\ExternalIdentityService::linkAccount()` exists, **but zero web or admin routes in `routes/web.php` expose `linkAccount()` or `unlinkAccount()`**.

---

## 2. Proven Behavior When `ExternalIdentity` Row Is Deleted (`Executable Test Proof`)

Verified in `DirectLoginAndLogoutTest::test_edge_case_7_deleted_external_identity_behavior_with_password_hash_and_null_password`:

| Account State Before `ExternalIdentity` Deletion | Local Password `/login` After Deletion | Central OIDC Callback After Deletion | Security & Operational Implication |
|---|---|---|---|
| **Case A:** Active workforce user (`doctor`/`staff`) who previously had a local password hash | **Succeeds** (`302 -> home`, `Auth::check() === true`) because `$user->externalIdentities()->exists()` is now `false`. *(Still blocked if `org_owner`, `platform_operator`, inactive, or `closed` tenant.)* | **Fails closed** with `/login?error=ACCOUNT_LINKING_REQUIRED` (`ExternalIdentityService:58`), preventing silent email re-merge. | Deleting an `ExternalIdentity` row from a formerly passworded workforce account reverts it to local-password eligibility while blocking OIDC login until re-linked. |
| **Case B:** OIDC-provisioned user (`password = null` per `ExternalIdentityService:73`) | **Fails closed** (`Invalid email or password.`, `assertGuest()`), because `empty($user->password)` is `true`. | **Fails closed** with `/login?error=ACCOUNT_LINKING_REQUIRED`. | **Both paths lock out:** An OIDC-only user whose `external_identities` row is deleted cannot log in via OIDC or local password, and an admin cannot reset their password (`422` if `external_identities` existed; only after deletion could an admin reset if not blocked, though `ExternalIdentity` deletion is DB-level only). |

---

## 3. Recommended Policy (No Unapproved Recovery Flow Invented)

1. **Keep Fail-Closed Email-Merge Block Intact:** Never auto-relink deleted `ExternalIdentity` rows by email on OIDC callback (`AccountLinkingRequiredException` must remain mandatory).
2. **Restrict `external_identities` Deletion:** Treat `external_identities` rows as immutable audit-bound identity links in production/staging (never delete via UI or admin actions).
3. **Future Controlled Recovery Option (Requires Separate Owner Approval Before Implementation):** If intentional OIDC subject migration/re-linking is ever needed, implement an explicit authenticated re-link flow (or platform-audited recovery command requiring Central sub verification) rather than weakening `AccountLinkingRequiredException`.
