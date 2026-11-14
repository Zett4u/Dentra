# DENTRA V2 — Central Identity Boundary Review & Security Audit

**Document Reference:** `docs/WS1-CENTRAL-IDENTITY-BOUNDARY-REVIEW.md`  
**Date:** 2026-11-14  
**Workstream:** WS1 (DENTRA V2)  
**Status:** `implemented_and_verified`

---

## 1. Architectural Boundary Principles

Xoftware X Central is the authoritative provider (`issuer = xoftware_x`) for:
- User passwords & credential storage.
- Multi-Factor Authentication (MFA / 2FA) enrollment.
- Identity recovery and token dispatch.
- Single Sign-On (SSO / OIDC) authorization claims.

DENTRA V2 is authoritative for:
- Operational clinic tenants and branch assignments.
- Clinical roles and workforce permissions (`org_owner`, `admin`, `doctor`, `staff`).
- Patient charts, odontograms, scheduling, and billing records.
- Local session termination.

---

## 2. Implemented Governance Rules in DENTRA

In `app/Domains/Platform/Services/PlatformAccountManagementService.php` and `resources/js/Components/platform/UserAccessManagementDrawer.tsx`:

1. **Central Identity Detection:**
   `isCentralIdentity(User $user)` checks:
   - `is_platform_operator === true`
   - `role === 'system'`
   - `externalIdentities()->where('issuer', 'xoftware_x')->exists()`

2. **Direct Local Password Overrides Prohibited:**
   - Attempting a direct password override on a Central identity fails closed with HTTP 422 `code: CENTRAL_IDENTITY_GOVERNED`.
   - Security audit event recorded: `platform.account.password_override_denied_central_boundary`.
   - Admin UI disables the direct password override form and displays an informational Central Identity banner with the Central subject UUID.

3. **Standard Password Reset Email Delegation:**
   - Standard password reset (`force = false`) for Central identities is delegated directly to Central's public recovery endpoint: `POST {central_issuer}/api/v1/auth/forgot-password`.
   - DENTRA never creates local reset tokens for Central users.
   - Raw tokens (`token`) and usable reset URLs (`reset_url`) are **never** returned in API responses, browser displays, or audit logs.

4. **Force-Resend Disabled Pending Central M2M Contract:**
   - Force-resend (`force = true`) for Central users is rejected with HTTP 422 `code: CENTRAL_API_UNAVAILABLE`.
   - Formal Change Request submitted: `CR-2026-11-14-WS2-CENTRAL-IDENTITY-RECOVERY-M2M.md`.

5. **Local MFA Reset Prohibited for Central Identities:**
   - Attempting to reset MFA for a Central user fails closed with HTTP 422 `code: CENTRAL_MFA_GOVERNED`.
   - The UI disables the MFA reset button and explains that MFA factors are governed by Central.

6. **Permitted Local DENTRA Operations:**
   - Tenant membership activation/suspension.
   - Role updates (`admin`, `doctor`, `staff`) and branch assignments.
   - Local session revocation (`revokeUserSessions`) clears local sessions and cached operator authorization without altering Central credentials.

7. **Legacy Local-Auth Exception:**
   - Accounts without an `issuer = xoftware_x` external identity use standard local auth.
   - Password reset tokens are dispatched strictly via transactional email; raw tokens and URLs remain strictly redacted from UI and audit logs.
