# DENTRA V2 — Module 2.6.3 Invitation Concurrency & Lifecycle Tests (`LOW-01`)

**Document ID:** `docs/testing/DENTRA_MODULE2_6_3_INVITATION_CONCURRENCY_TESTS.md`
**Phase:** Module 2.6.3 — Section 2 (`FrontendFoundationController::setupWorkforceAccount()`)
**Date:** `2026-11-25`

---

## 1. Transactional Locking Implementation

In [`FrontendFoundationController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/FrontendFoundationController.php#L1751-L1900):
- Entire validation + account provisioning + `DentistProfile` creation + `$invitation->update(['status' => 'accepted'])` executes inside a single `DB::transaction(...)`.
- Row-level pessimistic locks (`->lockForUpdate()`) are acquired in deterministic order on:
  1. `WorkforceInvitation` (`where('token_hash', $tokenHash)->lockForUpdate()->first()`)
  2. Existing `User` (`where('email_lookup_hmac', $emailHmac)->lockForUpdate()->first()`)
  3. Existing `TenantMembership` (`where('tenant_id', $tenantId)->where('user_id', $user->id)->lockForUpdate()->first()`)
- Inside the lock, `revoked`, `accepted`, `expired`/`isExpired()` (persisting `'expired'` commit cleanly before returning), non-`pending`, closed/suspended tenant, disallowed role, Central OIDC/owner/platform/patient guard, inactive user, and `MEMBERSHIP_SUSPENDED` are all revalidated atomically.

---

## 2. Executable Regression Test Matrix (`PASS`)

| Scenario Tested | Test Method | Observed Outcome | Status |
|---|---|---|---|
| **Successful First-Time Acceptance** | `ClinicWorkforceManagementTest::test_scenario_i_...` & `DirectLoginAndLogoutTest::test_valid_invited_workforce_account_...` | Sets name/password, marks invitation `'accepted'`, creates active `TenantMembership` & `BranchMembership`, logs `workforce.invitation.setup_completed`, redirects `home` | **PASS** |
| **Two Setup Attempts (Concurrent / Sequential Race)** | `DirectLoginAndLogoutTest::test_low01_invitation_setup_...` (`#1`) | 1st `POST /invitations/workforce/setup` succeeds (`302 -> home`); 2nd fails with redirect `/login?error=INVITATION_ACCEPTED`, `assertGuest()` | **PASS** |
| **Expiration During Setup** | `DirectLoginAndLogoutTest::test_low01_invitation_setup_...` (`#2`) | Expired `expires_at` redirects `/login?error=INVITATION_EXPIRED`, transitions DB row `status='expired'`, `assertGuest()` | **PASS** |
| **Revoked Invitation** | `DirectLoginAndLogoutTest::test_low01_invitation_setup_...` (`#3`) | Redirects `/login?error=INVITATION_REVOKED`, `assertGuest()` | **PASS** |
| **Suspended Membership** | `DirectLoginAndLogoutTest::test_low01_invitation_setup_...` (`#4`) | Existing user with suspended clinic membership redirects `/login?error=MEMBERSHIP_SUSPENDED`, cannot reactivate, `assertGuest()` | **PASS** |
