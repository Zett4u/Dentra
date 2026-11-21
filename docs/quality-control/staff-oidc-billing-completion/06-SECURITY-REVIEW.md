# 06 — COMPREHENSIVE SECURITY REVIEW: AUTHENTICATION, MULTI-TENANCY & CSRF

**Audit Scope:** Staff Lifecycle, OIDC PKCE Boundaries, Admin Permissions & CSRF Protection  
**Compliance Standard:** Zero-Trust Clinical Architecture, OWASP ASVS Level 2, Zero-PHI Boundary  
**Date:** November 21, 2026  

---

## 1. Authentication & Identity Boundaries

### A. Strict Separation of Identity Providers
- **Local Credentials:** Staff members who complete onboarding via DENTRA set a password stored exclusively in DENTRA's `users` table as a bcrypt/Argon2id hash. Passwords are never sent to or required by Xoftware X.
- **Xoftware X OIDC:** Users authenticating via Xoftware X utilize RFC 7636 Authorization Code Flow with PKCE S256 and Ed25519 asymmetric token signatures. External identities are recorded in `external_identities`. DENTRA never attempts to set, mutate, or reset local passwords for OIDC-only users.

### B. Anti-Open-Redirect Controls
- In `XoftwareOAuthController::redirect` and `callback`, any user-supplied `redirect_to` or session-supplied `url.intended` is sanitized:
  1. Extracted using `parse_url($url, PHP_URL_PATH)`.
  2. Verified that it starts with `/app/`.
  3. Verified that it does **not** start with `//` (preventing protocol-relative redirects such as `//attacker.com`).
  4. Role-checked before navigation (e.g. non-admins cannot be redirected to `/app/admin/*`).

### C. Anti-CSRF Protection
- CSRF protection remains strictly enabled across all web routes.
- Cookies are transmitted with `SameSite=Lax`, `HttpOnly`, and `Secure` (in HTTPS environments).
- `X-XSRF-TOKEN` headers are decrypted and verified by Laravel's encrypter on every mutation.

---

## 2. Multi-Tenancy & Authorization Invariants

1. **Fail-Closed Tenant Isolation:**
   Every clinical resource mutation enforces `TenantContext::require()`. A user cannot view, edit, or reset credentials for a user belonging to another tenant without an active, authorized membership.
2. **Clinic Owner Protection:**
   Non-owners (including administrators) are strictly barred from suspending, revoking, or altering the role of a Clinic Owner (`org_owner`).
3. **Branch Scope Isolation:**
   Branch managers can only view and modify staff members who share their assigned branch.
4. **Self-Escalation Barrier:**
   An authenticated user cannot change their own role, operational preset, or capability overrides.

---

## 3. Cryptography & PHI Protection

- **HMAC Lookups:** Emails and phone numbers are encrypted with AES-256-GCM (`email_ciphertext`), while search/duplicate detection uses blind SHA-256 HMACs (`email_lookup_hmac`).
- **Token Entropy:** Invitation tokens and OAuth state/nonce parameters use `random_bytes(16)` and `random_bytes(32)` (min 128 to 256 bits of cryptographically secure pseudo-random entropy).
- **Single-Use Envelopes:** Invitation tokens and password reset tokens are single-use and expire within documented TTLs (7 days for invitations, 60 minutes for password reset).
