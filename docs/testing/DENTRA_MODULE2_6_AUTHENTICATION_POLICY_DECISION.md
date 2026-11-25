# DENTRA V2 — Module 2.6 Authentication Policy Decision Record

**Document ID:** `docs/testing/DENTRA_MODULE2_6_AUTHENTICATION_POLICY_DECISION.md`
**Phase:** Module 2.6 — Phase 1 (Authentication Policy Evaluation & Owner Decision Gate)
**Branch / Local `HEAD`:** `staging` @ `65bea932a0a6c4f4e816f8250595c2eb3b22de4e`
**Date:** `2026-11-25`
**Code Modification Status:** **`0` auth files or `DirectLoginAndLogoutTest` assertions modified — awaits explicit Project Owner approval.**

---

## 1. Decision Context (`Tests\Feature\Auth\DirectLoginAndLogoutTest`)

Two failures remain isolated inside untouched `tests/Feature/Auth/DirectLoginAndLogoutTest.php` (`lines 73` & `82`):
1. `test_workforce_email_entry_delegates_to_central_and_never_authenticates_locally` (`line 73`): submits `POST /login` with `'email' => 'doctor@clinic.com', 'password' => 'SecurePass123!'` and expects redirect to `web.auth.xoftware.redirect` + `assertGuest()`.
2. `test_local_password_is_never_sufficient_for_any_role` (`line 82`): submits `POST /login` with email + hashed local password for `'doctor'` and `'staff'` and expects `assertGuest()`.

**Observed Authoritative Code Divergence:**
- Earlier commit `6262e28` (reflected in `DirectLoginAndLogoutTest` and the stale PHPDoc comment at `XoftwareOAuthController.php:126-130`) prohibited local passwords for workforce accounts.
- Subsequent implementation in [`XoftwareOAuthController::directLogin()`](file:///home/zendrick/projects/Clinic/app/Http/Controllers/Auth/XoftwareOAuthController.php#L131-L184) explicitly checks `if (! empty($data['password']))` (`lines 138–172`): verifies email HMAC lookup (`WorkforceInvitation::computeEmailHmac`), verifies `Hash::check`, rejects inactive users (`status !== 'active'`), requires active `tenantMemberships` (`status === 'active'`), calls `Auth::guard('web')->login($user)`, regenerates session, binds `active_tenant_id`/`active_branch_id`, and sanitizes `url.intended` for non-admin roles.
- [`ClinicWorkforceManagementTest::test_scenario_i_invited_doctor_can_setup_account_with_password_and_login_directly`](file:///home/zendrick/projects/Clinic/tests/Feature/Workforce/ClinicWorkforceManagementTest.php#L809-L819) (`Scenario I`) and Scenarios IV–VI actively test this invited workforce local-password lifecycle and **PASS** against current code.

---

## 2. Option Comparison Matrix

| Dimension | Option A — Hybrid Authentication *(Recommended)* | Option B — Strict SSO-Only Authentication |
|---|---|---|
| **Authority Model** | Xoftware X remains the central identity provider via OIDC PKCE `S256` (`/auth/xoftware-redirect` + `/auth/xoftware-callback`) for clinic owners/SSO users; invited/activated workforce accounts with local password hashes may authenticate via throttled `POST /login` (`throttle:20,1`). | Every clinic account (`org_owner`, `admin`, `doctor`, `staff`) must complete centralized Xoftware X OIDC login; `POST /login` never accepts passwords. |
| **Security Controls** | Preserves `Hash::check` bcrypt/argon verification, `user->status === 'active'`, active `tenant_memberships` requirement, `session()->regenerate()`, `active_tenant_id`/`active_branch_id` binding, `throttle:20,1`, CSRF, and non-admin `intended` URL sanitization (`XoftwareOAuthController.php:138-172`). Note: adds a second credential surface outside Central MFA unless local-password MFA/lockout policies are governed in app. | Centralizes MFA, account suspension, revocation, and password rotation solely inside Xoftware X (`staging.xoftwarex.com`), eliminating local password surface in DENTRA V2. |
| **Operational Implications** | Invited clinic staff/doctors without existing Central accounts can activate via invitation token and sign in immediately with Clinic email + password (`Scenario I`–`VI`); fallback resilience if Central onboarding isn't completed per-receptionist. | Requires every nurse/front-desk/associate dentist to register and verify a Central Xoftware X account before accessing clinic shifts. |
| **Onboarding & Invitations Compatibility** | **100% compatible** with existing password activation flow, `ClinicWorkforceManagementTest` (`Scenario I`, `IV`, `V`, `VI`), and `/reset-password/{token}`. | **Incompatible with `Scenario I` / `V`** as written; requires removing local password fields from invitation acceptance, disabling `/reset-password/{token}` for SSO accounts, and updating Central user auto-provisioning. |
| **Seeded Dev / Test Compatibility** | Matches seeded clinic fixtures across Slice/Module integration & E2E suites. Empty password on `/login` still redirects cleanly to Xoftware OIDC (`lines 174–183`). | Requires OIDC session helper or Central mock across all E2E flows and breaks direct email+password login tests. |
| **Xoftware X Integration Assumptions** | Central OIDC handles federated clinic owners and SSO-linked members; local workforce accounts operate within DENTRA tenant boundaries and are not synced to Central SSO unless explicitly paired via `external_identities`. | Assumes Central Xoftware X supports provisioning, inviting, suspending, and MFA-enforcing all sub-role clinic staff seats directly. |
| **Required Code & Test Changes** | Leave `XoftwareOAuthController.php` logic intact (optionally refresh stale docblock comment `lines 125–130`); update `DirectLoginAndLogoutTest.php` lines `64–84` to verify: **(a)** email-only entry (empty password) delegates via OIDC `login_hint` and leaves guest, and **(b)** inactive/unhashed/invalid local password fails closed (`assertGuest()`), while valid invited-workforce local login enforces active membership & tenant binding. | Remove `lines 138–172` from `XoftwareOAuthController::directLogin()`, disable password login routes for workforce accounts, update invitation activation flows to mandate Central OIDC linking, and retire/rewrite `ClinicWorkforceManagementTest` Scenarios `I` & `V`. |

---

## 3. Recommendation & Hold Boundary

- **Recommended Option:** **Option A — Hybrid Authentication**, because current production application code (`XoftwareOAuthController::directLogin`), invitation workflows, password reset routes (`/reset-password/{token}`), and `ClinicWorkforceManagementTest` (`Scenarios I–VI`) are built around hybrid OIDC + invited-workforce local password login, whereas `DirectLoginAndLogoutTest` (`lines 73, 82`) reflects an earlier pre-workforce-activation design from commit `6262e28`.
- **Mandatory Hard Stop Guard:** Per Module 2.6 Phase 1 governance, **neither `XoftwareOAuthController.php` nor `DirectLoginAndLogoutTest.php` has been modified.** Execution of either Option A test alignment or Option B code removal awaits explicit Project Owner approval below:
  - **Approved Option:** `[ ] Option A (Hybrid)` | `[ ] Option B (Strict SSO-Only)`
  - **Approver & Timestamp:** `Pending Project Owner Sign-Off`
