# DENTRA V2 — Module 2.6.1 Authentication Audit & Remediation Report

**Document ID:** `docs/testing/DENTRA_MODULE2_6_1_AUTHENTICATION_REMEDIATION.md`
**Phase:** Module 2.6.1 — Phases 1 & 2 (Option A Hybrid Authentication Audit & Security Hardening)
**Approved Policy Direction:** **Option A — Hybrid Authentication** *(Project Owner approved locally; `0` commits/pushes/deploys)*
**Date:** `2026-11-25`

---

## 1. Root-Cause Audit of `DirectLoginAndLogoutTest.php:73,82` & Provisioning Rules

Independent inspection of [`XoftwareOAuthController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Auth/XoftwareOAuthController.php), [`ExternalIdentityService.php`](file:///home/zendrick/projects/Clinic/app/Domains/Identity/Services/ExternalIdentityService.php), [`FrontendFoundationController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/FrontendFoundationController.php), [`PasswordResetController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Auth/PasswordResetController.php), [`LoginNotice.tsx`](file:///home/zendrick/projects/Clinic/resources/js/Pages/Auth/LoginNotice.tsx), and [`DirectLoginAndLogoutTest.php`](file:///home/zendrick/projects/Clinic/tests/Feature/Auth/DirectLoginAndLogoutTest.php) established **both** findings below:

1. **Obsolete Strict-SSO Assertions in `DirectLoginAndLogoutTest.php:73,82`:**
   - Authored under commit `6262e28` when `POST /login` never accepted passwords and forwarded every submission to Central OIDC.
   - Later workforce invitation onboarding (`POST /invitations/workforce/setup` & `ClinicWorkforceManagementTest` Scenario I) intentionally enabled local password login for invited clinic workforce roles (`admin`, `branch_admin`, `doctor`, `staff`), while email-only entry (`empty($password)`) continues delegating to Xoftware X Central OIDC (`login_hint`).
2. **Real Implementation Hardening Gaps Uncovered & Remediated:**
   - Although Option A permits invited workforce local login, `directLogin()`, `setupWorkforceAccount()`, `resetMemberPassword()`, `ExternalIdentityService::handleXoftwareLogin()`, and `logout()` lacked strict boundary guards preventing Central SSO / privileged accounts from using or acquiring local passwords:
     - **Gap 1 — Central SSO / Privileged Bypass Risk in `directLogin()`:** Previously checked only `Hash::check` + `status === 'active'` + any `tenantMemberships()`, allowing an account with `external_identities`, `is_platform_operator = true`, `users.role = 'system'|'patient'`, or `tenant_memberships.role = 'org_owner'` to bypass Central Xoftware X SSO/MFA if a password hash existed.
     - **Gap 2 — OIDC Provisioning Dummy Password (`ExternalIdentityService.php:73`):** `App\Domains\Identity\Services\ExternalIdentityService::handleXoftwareLogin` set `'password' => Hash::make(Str::random(40))` instead of `'password' => null`, causing `resetMemberPassword()` (`if ($hasExternal && ! $hasLocalPassword)`) to misclassify OIDC-provisioned users as local-password resettable.
     - **Gap 3 — `setupWorkforceAccount()` Account/Membership Overwrite (`FrontendFoundationController.php:1790-1810`):** Did not block existing Central OIDC-linked, `org_owner`, `platform_operator`, inactive (`status !== 'active'`), or suspended-membership (`BE-DB-P1-06`) accounts from overwriting credentials or reactivating status via an invitation setup POST.
     - **Gap 4 — Tenant, Cross-Tenant & Branch Binding Hardening (`directLogin()`):** Did not reject `tenant.status = 'closed'`, explicit unauthorized `tenant_id` cross-tenant login attempts, `/app/platform` intended URLs, or cross-tenant/inactive `primary_branch_id` references (nor fall back cleanly to active `BranchMembership` when `primary_branch_id` is null).
     - **Gap 5 — Missing Security Audit Events (`directLogin()` & `logout()`):** Local login successes, local login failures/denials, and `POST /logout` previously emitted `0` `security_audit_events` rows.

---

## 2. Authoritative Account Category Policy Matrix (Before vs. After)

| Account Category | Provisioning Source | Before Module 2.6.1 | After Module 2.6.1 (Option A Enforced) |
|---|---|---|---|
| **Central OIDC-Linked Users** (`external_identities` exists) | Xoftware X OIDC (`handleXoftwareLogin`) | Provisioned with random password hash; `directLogin` & `resetMemberPassword` did not strictly block if hash existed | Provisioned with `password = null`; **blocked** on local password `/login`, `/invitations/workforce/setup`, and admin `reset-password`; must use Xoftware X OIDC |
| **Clinic Owners** (`tenant_memberships.role = 'org_owner'`) | Xoftware X Central OIDC + Commercial Subscription | Not invitable via `storeInvitation`, but `directLogin` did not block `org_owner` if password hash existed | **Blocked** from local password `/login`, invitation setup, and admin password reset; must authenticate via Xoftware X OIDC |
| **Platform Operators** (`is_platform_operator = true` / `role = 'system'`) | Xoftware X Central Platform Claims | Allowed through `directLogin` if holding a clinic membership + password hash | **Strictly blocked** on local `/login`, invitation setup, and admin password reset; `/app/platform` stripped from `url.intended` |
| **Patient Accounts** (`users.role = 'patient'`) | Patient Portal / Delegation | Blocked only indirectly if lacking workforce membership | **Explicitly blocked** on workforce `/login`, invitation setup, and admin password reset |
| **Invited Local Workforce** (`admin`, `branch_admin`, `doctor`, `staff` without `external_identities`) | `WorkforceInvitation` -> `POST /invitations/workforce/setup` (or local admin reset) | Permitted local password login (`no audit trail`, `no Argon2id rehash`, `no closed-tenant check`) | **Permitted** only when `user.status = 'active'`, `membership.status = 'active'`, `revoked_at IS NULL`, `tenant.status != 'closed'`, with Argon2id opportunistic upgrade, tenant-verified branch binding, role-safe `url.intended` stripping, and full `security_audit_events` logging |
| **Email-Only Submissions on `/login`** (`password` empty) | Public `/login` form | Redirected (`302` / `Inertia::location`) to `/auth/xoftware-redirect?login_hint=...` | **Preserved unchanged** (`assertGuest()`) |

---

## 3. Exact Code Files Modified for Phase 2 Remediation (`3` App Files + `1` Test File)

1. [`app/Http/Controllers/Auth/XoftwareOAuthController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Auth/XoftwareOAuthController.php): Hardened `directLogin()` (timing-safe unknown-email dummy check, Central/owner/platform/patient local-password block, active non-closed tenant & explicit cross-tenant `tenant_id` rejection, Argon2id `needsRehash` upgrade, tenant-verified active branch resolution, `/app/platform` + `/app/admin` + `/app/foundation` intended-URL sanitization, and `auth.local_login.*` audit logging) and added `auth.logout.succeeded` audit logging in `logout()`.
2. [`app/Domains/Identity/Services/ExternalIdentityService.php`](file:///home/zendrick/projects/Clinic/app/Domains/Identity/Services/ExternalIdentityService.php): Changed OIDC new-user creation from random hash to `'password' => null`.
3. [`app/Http/Controllers/Web/FrontendFoundationController.php`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Web/FrontendFoundationController.php): Hardened `setupWorkforceAccount()` (role allowlist, Central SSO / owner / platform / patient block, inactive user block, `MEMBERSHIP_SUSPENDED` block) and `resetMemberPassword()` (unconditional block when `external_identities` exists or target is `org_owner` / `platform_operator` / `patient` / `system`).
4. [`tests/Feature/Auth/DirectLoginAndLogoutTest.php`](file:///home/zendrick/projects/Clinic/tests/Feature/Auth/DirectLoginAndLogoutTest.php): Reconciled with Option A and expanded to `10` comprehensive security tests (`95` assertions).
