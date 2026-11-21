# 01 — CURRENT ARCHITECTURE AUDIT: STAFF ACCOUNT LIFECYCLE, OIDC ROUTING & BILLING

**Project:** DENTRA V2 Clinical Platform  
**Target Subsystems:** Staff Onboarding & Authentication Lifecycle, Xoftware X OIDC Delegation, Staff Administration, Billing Packages  
**Audit Date:** November 21, 2026  
**Auditor:** Senior Laravel Architect & Security Engineering Lead  
**Scope:** `/home/zendrick/projects/Clinic`

---

## 1. Executive Summary

This architecture audit evaluates the state of DENTRA V2 across four key functional and security workstreams:
1. **Staff Invitation & Account Activation Lifecycle:** Analysis of invitation tokens, email dispatch, registration state transitions, and local vs federated authentication.
2. **Xoftware X OIDC Integration & Redirection:** Analysis of authorization code initiation, redirect URI contracts, state/nonce preservation, and destination routing between DENTRA and Xoftware X IdP.
3. **Staff Administration & Password Management:** Analysis of `/app/admin/staff`, member detail drawers, email/branch mutation boundaries, and password reset workflows for local vs OIDC-only users.
4. **Billing Packages & CSRF Protection:** Analysis of `/app/billing/packages`, request interceptors, CSRF token extraction (`X-CSRF-TOKEN` vs `X-XSRF-TOKEN`), and session synchronization in Inertia SPAs.

---

## 2. Staff Invitation & Account Creation Lifecycle Audit

### Existing Architecture:
- **Invitation Creation:** Administrators in `/app/admin/staff` trigger `FrontendFoundationController::storeInvitation`, generating a `WorkforceInvitation` record with an Ed25519 or SHA-256 token hash (`token_hash`), assigned clinic, branch, and role.
- **Invitation Delivery:** `TransactionalEmailService` dispatches an onboarding email containing the URL: `https://<domain>/invitations/workforce/{token}`.
- **Token Verification:** Handled by `FrontendFoundationController::showWorkforceInvitation($token)`. It computes `hash('sha256', $token)`, validates status (`pending`), non-expiration, and clinic tenant identity.

### Identified Deficiencies (Prior to Remediation):
1. **Incomplete Self-Service Activation:** Previously, opening an invitation redirected to `/login` but lacked an explicit in-flow credential setup form where invited staff could specify their name, create a password, and immediately finalize their account.
2. **Missing Local Password Verification:** The system attempted to rely exclusively on Central SSO for all workforce logins; however, newly invited staff without pre-existing Central credentials could not establish a password and log in locally.
3. **Incomplete Transition to Usable Account:** Invitations were marked accepted, but user records were not reliably bound to active `TenantMembership` and `BranchMembership` records with local password authentication capability.

---

## 3. Xoftware X OIDC Redirection & Routing Audit

### Intended Architectural Boundary:
- **Xoftware X:** Central Multi-Tenant Identity Provider (IdP) and SaaS billing control plane.
- **DENTRA V2:** Satellite Clinical Platform containing EHR, Odontogram, Pos Billing, and Clinic Administration.
- **SSO Flow Contract:** An authentication transaction initiated from DENTRA must return to DENTRA callback (`/auth/xoftware-callback`) and ultimately land the user in their requested DENTRA destination (e.g. `/app/admin/staff` or `/app/foundation`), **never** marooning the user inside the Xoftware X central application (`https://staging.xoftwarex.com/app`).

### Identified Root Causes of Xoftware X Redirection Hijack:
1. **Loss of Intended Destination in DENTRA:**
   When an unauthenticated user visited `/app/admin/staff`, Laravel redirected them to `/login`. Clicking "Sign in with Xoftware X" navigated to `/auth/xoftware-redirect`. `XoftwareOAuthController::redirect` failed to capture `redirect_to` or `url.intended` into the OAuth session.
2. **Hardcoded Post-Callback Routing:**
   `XoftwareOAuthController::callback` previously ignored intended destinations, routing platform operators unconditionally to `/app/platform/integrations/xoftware` and clinic administrators unconditionally to `/app/foundation`.
3. **IdP Transaction Context Binding (`oidc_txn`):**
   On Xoftware X, if `redirect_uri` does not strictly match registered URIs in `oauth_clients`, Xoftware X fails the OIDC transaction binding, causing the user to perform a direct login to Xoftware X and navigate to Xoftware X's central dashboard (`/app`).

---

## 4. Staff Administration & Password Reset Audit

### Existing Architecture:
- View: `ClinicAdminController::staff()` -> `resources/js/Pages/Admin/Staff.tsx`.
- Component: `MemberDetailDrawer.tsx` handling `PATCH /app/foundation/members/{userId}`.

### Identified Deficiencies (Prior to Remediation):
1. **Missing Email Modification:** `MemberDetailDrawer` and `updateMember` allowed updating first name, last name, phone, workforce code, role, and branch assignments, but omitted email address updates.
2. **Absence of Password Reset Workflow:** There was no administrative mechanism to reset a staff member's password.
3. **Lack of Identity Provider Differentiation:** The interface did not distinguish between local password users and OIDC-only users, risking invalid state mutation if an administrator attempted to reset passwords for accounts managed by Xoftware X.

---

## 5. Billing Packages CSRF Token Mismatch Audit

### Existing Architecture:
- Route: `/app/billing/packages` (`ClinicPackageController`).
- Frontend: `resources/js/Pages/Billing/Packages.tsx`.

### Identified Root Cause of `CSRF token mismatch.`:
1. In `Packages.tsx`, package creation, updating, and archiving utilized `fetch()` with header:
   ```typescript
   'X-CSRF-TOKEN': getCsrfToken()
   ```
2. In `resources/js/lib/csrf.ts`, `getCsrfToken()` fell back to reading the `XSRF-TOKEN` cookie when `<meta name="csrf-token">` was not found or was stale.
3. In Laravel:
   - Header `X-CSRF-TOKEN` must match the unencrypted plaintext session token (`session()->token()`).
   - Header `X-XSRF-TOKEN` contains the encrypted cookie value, which Laravel automatically decrypts via its Encrypter.
4. When `getCsrfToken()` returned the encrypted cookie string under header `X-CSRF-TOKEN`, Laravel executed `hash_equals($request->session()->token(), $header)`. The encrypted string never matched the plaintext session token, producing immediate HTTP 419 `CSRF token mismatch.`.
