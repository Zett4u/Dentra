# DENTRA Implementation Backlog: RI-02 OIDC Relying-Party Integration

**Document Reference:** `docs/planning/RI-02-IMPLEMENTATION-READY-BACKLOG.md`  
**Author:** Principal Software Architect, OIDC Integration Engineer, Laravel Security Engineer  
**Status:** Implementation Ready (Pending RI-01.1 Gate Approval)  
**Release Iteration:** RI-02  
**Target Repository:** DENTRA (`/home/zendrick/projects/Clinic`)  
**Upstream IdP:** Xoftware X Central Auth (`/home/zendrick/projects/Xoftware_X`)

---

## 1. Scope, Boundaries, and Guiding Principles

The objective of **RI-02** is to implement a production-grade, secure OpenID Connect (OIDC) Relying Party (RP) integration within DENTRA that connects to Xoftware X as the authoritative central Identity Provider (IdP).

### Strict Boundary Rules
1. **Narrow Scope:** Implement only the OIDC Relying Party flow for staff/dentist/administrator authentication. Local patient portal authentication remains untouched.
2. **Read-Only Upstream:** Do not alter Xoftware X in any way. DENTRA must conform to Xoftware's verified contract.
3. **No Clinical Data Egress:** DENTRA must never transmit patient health information (PHI), clinical charting, or appointments to Xoftware X during authentication.
4. **No Privilege Elevation:** Xoftware X authenticates identity; DENTRA authorizes clinical privileges. Never automatically grant `doctor`, `admin`, or `org_owner` roles based solely on external claims.
5. **No Blind Account Linking:** Reject automatic email-based account linking if an existing local account exists without prior verified external subject binding (defense against account takeover via email collision).

---

## 2. Verified Technical Specifications

| Parameter | Specification | Authority Reference |
| :--- | :--- | :--- |
| **Protocol Flow** | Authorization Code Flow with PKCE (`S256`) | RFC 7636 / OpenID Connect Core 1.0 |
| **Authorization Endpoint** | `https://auth.xoftwarex.com/oauth/authorize` | Xoftware X OIDC Discovery |
| **Token Endpoint** | `https://auth.xoftwarex.com/oauth/token` | Xoftware X `OAuthTokenController` |
| **Discovery Endpoint** | `https://auth.xoftwarex.com/.well-known/openid-configuration` | Xoftware X `OidcDiscoveryController` |
| **JWKS Endpoint** | `https://auth.xoftwarex.com/.well-known/jwks.json` | Xoftware X `JwksController` |
| **Signing Algorithm** | `EdDSA` (RFC 8037 OKP / Ed25519 curve) | Xoftware X `SodiumCryptoService` |
| **ID Token Claims** | `iss`, `sub`, `aud`, `exp`, `iat`, `nonce` | Xoftware X Token Generator |
| **ID Token `jti` Policy** | **NOT PRESENT** in ID tokens. Replay prevented via code, state, and nonce. | Verified via Xoftware X codebase audit |
| **Client Authentication** | Client Secret Basic or Post (`client_id` + `client_secret`) | Standard OAuth 2.0 |
| **PKCE Method** | `code_challenge_method: S256`, 128-char high-entropy verifier | RFC 7636 |

---

## 3. Cryptographic & Dependency Strategy

### Evaluated Approaches:
1. **Option A: Full JOSE Framework (`web-token/jwt-framework`)**
   - *Pros:* Fully compliant RFC 7515/7519, modular.
   - *Cons:* Large dependency tree (requires 8+ sub-packages), requires compatibility validation with existing Laravel 10 / PHP 8.2 lockfile.
2. **Option B: Native PHP Sodium Verification Service (Recommended Baseline)**
   - *Pros:* Zero external dependencies; utilizes PHP 8.2 native `sodium_crypto_sign_verify_detached()`; 100% compatible with Xoftware's raw 32-byte Ed25519 public keys published in JWKS (`crv: "Ed25519"`, `kty: "OKP"`).
   - *Cons:* Requires custom Base64URL parsing and JWKS JSON extraction (both trivial and easily unit-tested).

### Decision:
Implement `App\Services\Security\OidcEd25519SignatureVerifier` using native PHP `ext-sodium`. Wrap in an interface `OidcTokenVerifier` so that `web-token/jwt-framework` can be slotted in if advanced JWE or nested tokens are mandated in future phases.

---

## 4. Work Breakdown Structure (WBS) & Implementation Tasks

```
RI-02 Work Breakdown
├── RI-02.1: Cryptographic JWKS & Ed25519 Verifier Service
├── RI-02.2: PKCE Generator & Transient State/Nonce Store
├── RI-02.3: OIDC Authorization Redirect Controller & Route
├── RI-02.4: OIDC Callback Controller & Token Exchange Pipeline
├── RI-02.5: Identity Binding & Subject-to-User Resolver (Anti-Collision)
├── RI-02.6: Tenant Membership & Capability Enforcement
├── RI-02.7: Session Security & Fixation Hardening
└── RI-02.8: Deprecation & Decommissioning of Legacy Auth Stubs
```

### Detailed Task Specifications

#### Task RI-02.1: Cryptographic JWKS & Ed25519 Verifier Service
- **Target Files:**
  - `app/Services/Security/Contracts/OidcTokenVerifier.php`
  - `app/Services/Security/OidcEd25519SignatureVerifier.php`
  - `app/Services/Security/JwksClient.php`
- **Responsibilities:**
  - Fetch JWKS from `config('services.xoftware.jwks_url')` with a 1-hour cache TTL (`Cache::remember('oidc_jwks', 3600)`).
  - Support automatic cache eviction and single key re-fetch if a token presents an unknown `kid` (safe key rotation).
  - Verify JWS 3-segment structure (`header.payload.signature`).
  - Verify header: `alg == "EdDSA"`.
  - Extract Base64URL-decoded 32-byte public key `x` from matching JWK.
  - Verify signature over `"{$header}.{$payload}"` using `sodium_crypto_sign_verify_detached()`.
  - Validate core claims:
    - `iss === config('services.xoftware.issuer')`
    - `aud === config('services.xoftware.client_id')`
    - `exp > time()` (with 60-second clock skew allowance)
    - `nbf <= time()` (if present)

#### Task RI-02.2: PKCE Generator & Transient State/Nonce Store
- **Target Files:**
  - `app/Services/Security/PkceService.php`
- **Responsibilities:**
  - Generate cryptographically secure `code_verifier` (128 characters, `[A-Z, a-z, 0-9, -, ., _, ~]`).
  - Calculate `code_challenge = Base64Url(SHA256(code_verifier))`.
  - Generate 32-byte cryptographic random `state` and `nonce`.
  - Store in session: `session(['oidc_pkce_verifier' => $verifier, 'oidc_state' => $state, 'oidc_nonce' => $nonce])` with 10-minute expiry.

#### Task RI-02.3: OIDC Authorization Redirect Controller & Route
- **Target Files:**
  - `app/Http/Controllers/Auth/OidcRedirectController.php`
  - `routes/web.php` (`GET /auth/xoftware/redirect`)
- **Responsibilities:**
  - Construct authorization URL:
    - `client_id`
    - `redirect_uri` (`config('services.xoftware.redirect_uri')`)
    - `response_type=code`
    - `scope=openid profile email organization`
    - `state`
    - `nonce`
    - `code_challenge`
    - `code_challenge_method=S256`
  - Issue 302 Redirect to Xoftware X `/oauth/authorize`.

#### Task RI-02.4: OIDC Callback Controller & Token Exchange Pipeline
- **Target Files:**
  - `app/Http/Controllers/Auth/OidcCallbackController.php`
  - `routes/web.php` (`GET /auth/xoftware/callback`)
- **Responsibilities:**
  - Validate callback parameters: reject immediately if `error` present, or if `code` or `state` missing.
  - Single-use state verification: compare input `state` with `session()->pull('oidc_state')`. Fail closed on mismatch or absence.
  - POST to Xoftware X `/oauth/token` with:
    - `grant_type=authorization_code`
    - `code`
    - `redirect_uri`
    - `client_id`
    - `client_secret`
    - `code_verifier` (retrieved via `session()->pull('oidc_pkce_verifier')`)
  - Parse response (`id_token`, `access_token`, `token_type`, `expires_in`).
  - Verify `id_token` using `OidcTokenVerifier`.
  - Verify nonce: `claims['nonce'] === session()->pull('oidc_nonce')`. Fail closed on mismatch.

#### Task RI-02.5: Identity Binding & Subject-to-User Resolver (Anti-Collision)
- **Target Files:**
  - `app/Domains/Identity/Services/ExternalIdentityService.php`
  - `database/migrations/2026_10_28_000001_create_user_identities_table.php` (if needed, or verify `users.external_id` / `user_external_identities`)
- **Responsibilities:**
  - Lookup local user by `(issuer, sub)`.
  - If found: return local user.
  - If NOT found by `(issuer, sub)`:
    - Check if a local user exists with the claimed `email`.
    - **CRITICAL SECURITY RULE:** If a local user exists with that email but is NOT linked to this `(issuer, sub)`, **REJECT LOGIN** with error `UNLINKED_ACCOUNT_COLLISION`. Never automatically link accounts.
    - If user does not exist: Provision new local `User` record if auto-provisioning is enabled, OR require administrative invite.

#### Task RI-02.6: Tenant Membership & Capability Enforcement
- **Target Files:**
  - `app/Http/Controllers/Auth/OidcCallbackController.php`
  - `app/Models/TenantMembership.php`
  - `app/Domains/Subscription/Services/CapabilityResolverService.php`
- **Responsibilities:**
  - Check whether the authenticated user has an active `TenantMembership` in the active tenant.
  - If no membership exists: redirect to `/access-pending` or return 403 Forbidden.
  - Ensure roles are assigned locally via `tenant_memberships.role_id`. External identity claims must NEVER grant `doctor` or `admin` permissions without explicit local assignment.

#### Task RI-02.7: Session Security & Fixation Hardening
- **Target Files:**
  - `app/Http/Controllers/Auth/OidcCallbackController.php`
- **Responsibilities:**
  - Call `session()->regenerate()` immediately upon successful identity resolution.
  - Establish authenticated guard: `Auth::login($user)`.
  - Initialize tenant/branch context based on membership default branch.
  - Audit log successful authentication event.

#### Task RI-02.8: Deprecation & Decommissioning of Legacy Auth Stubs
- **Target Files:**
  - `routes/api.php`
  - `app/Http/Controllers/Api/AuthController.php`
- **Responsibilities:**
  - Remove all legacy endpoints referencing `/v1/token` or mock authorization exchanges.
  - Ensure any remaining legacy tests are updated or superseded by authentic OIDC test cases.

---

## 5. Adversarial Testing Matrix (TI-20 Through TI-34)

The implementation must be test-first. The following test cases must pass before RI-02 is accepted:

| Test ID | Test Name | Scenario / Adversarial Injection | Expected Behavior |
| :--- | :--- | :--- | :--- |
| **TI-20** | `test_valid_oidc_authorization_code_flow` | Valid authorization code, correct PKCE verifier, valid state and nonce, authentic Ed25519 signature. | Authenticates user, regenerates session, redirects to dashboard (HTTP 302). |
| **TI-21** | `test_tampered_id_token_signature_rejected` | Alter 1 character in the ID token payload or signature. | Fails closed (HTTP 401 Unauthorized, security audit log recorded). |
| **TI-22** | `test_expired_id_token_rejected` | ID token with `exp` timestamp in the past (> 60s skew). | Fails closed (HTTP 401 Unauthorized, TokenExpired exception). |
| **TI-23** | `test_mismatched_nonce_rejected` | ID token containing a nonce different from the session-stored nonce. | Fails closed (HTTP 401 Unauthorized, NonceMismatch exception). |
| **TI-24** | `test_state_parameter_csrf_tampering_rejected` | Callback receives a state string not matching the session or missing. | Fails closed (HTTP 403 Forbidden, CsrfStateMismatch). |
| **TI-25** | `test_pkce_verifier_tampering_rejected` | Token exchange attempts code exchange with invalid `code_verifier`. | Xoftware X rejects token request (HTTP 400 Bad Request). DENTRA fails closed. |
| **TI-26** | `test_missing_id_token_jti_is_accepted` | Authentic ID token from Xoftware X without `jti` claim. | Token is successfully verified and accepted (proves no bogus `jti` requirement). |
| **TI-27** | `test_kid_rotation_triggers_cache_refresh` | ID token signed with a new `kid` not in local JWKS cache. | Cache is invalidated, fresh JWKS is retrieved, token verifies successfully. |
| **TI-28** | `test_invalid_kid_fails_closed` | ID token signed with a unknown `kid` that does not exist in refreshed JWKS. | Fails closed (HTTP 401 KeyNotFound). |
| **TI-29** | `test_email_collision_account_takeover_blocked` | New OIDC user with `sub: "xyz"` claims email matching existing local user without prior link. | Login rejected; prevents pre-account takeover (HTTP 403 / Conflict). |
| **TI-30** | `test_unassigned_tenant_membership_denied` | Authenticated user lacks `TenantMembership` in current tenant. | Access denied (HTTP 403 Forbidden). |
| **TI-31** | `test_external_claims_cannot_grant_doctor_role` | OIDC payload asserts administrative claims; local membership is `staff`. | Capability resolver enforces local `staff` permissions; clinical write denied. |
| **TI-32** | `test_authorization_code_replay_rejected` | Attacker replays previously used `code`. | Token endpoint rejects reused code; DENTRA handles error safely. |
| **TI-33** | `test_session_fixation_protection` | Attacker establishes session ID before OIDC redirect. | Post-login session ID is regenerated; pre-login session is invalidated. |
| **TI-34** | `test_clinical_data_never_sent_to_idp` | Audit outgoing HTTP requests during OIDC flow. | Zero patient or clinical parameters present in any outbound authorization or token request. |

---

## 6. Execution Order & Rollback Strategy

1. **Step 1:** Implement `OidcEd25519SignatureVerifier` and `JwksClient` with unit tests (TI-21, TI-22, TI-26, TI-27, TI-28).
2. **Step 2:** Implement `PkceService` with unit tests (TI-24, TI-25).
3. **Step 3:** Implement `OidcRedirectController` and `OidcCallbackController` with integration tests (TI-20, TI-23, TI-32, TI-33, TI-34).
4. **Step 4:** Implement `ExternalIdentityService` anti-collision and membership gates (TI-29, TI-30, TI-31).
5. **Step 5:** Run full test suite to guarantee 100% pass rate.
6. **Rollback Plan:** If unexpected integration issues occur, revert to `checkpoint-pre-ri-01` or disable OIDC routes via `config('features.oidc_enabled', false)`.
