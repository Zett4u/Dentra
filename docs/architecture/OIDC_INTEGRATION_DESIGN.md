# DENTRA ↔ Xoftware X: OIDC Integration Design

**Status:** DRAFT, awaiting approval. **[V]** verified in code · **[D]** documented only · **[P]** proposed.

## 1. Role determination

| Question | Answer | Evidence |
|---|---|---|
| Is Xoftware X an OIDC OP? | **Yes** | `XX: routes/web.php` L45-48 (`/.well-known/openid-configuration`, `/.well-known/jwks.json`, `/oauth/userinfo`); `OidcDiscoveryController`, `OidcUserInfoController`; `OidcTokenService` |
| Is it also an RP? | **Yes, for social login** | `SocialAuthController`, `ExternalIdentity` model **[V]** files exist; flow not read |
| Is DENTRA an RP? | Intended. Current implementation is **not compatible** with the real OP | Audit F4, F5 |

## 2. Verified Xoftware OP behavior

| Item | Behavior | Status |
|---|---|---|
| Endpoints | Discovery, JWKS, `/oauth/authorize`, `/oauth/token`, userinfo at `/oauth/userinfo` and `/api/v1/oauth/userinfo` | routes **[V]**; authorize/token served by Passport **[D]** |
| Grant | Authorization Code (+ refresh) | **[D]** `PHASE-03G-SATELLITE-SSO-INTEGRATION-CONTRACT.md` §3 |
| PKCE | S256 enforced for public clients | **[D]**, Passport config not read |
| State | RP-generated, RP-verified | RP responsibility |
| Nonce | Bound into ID token when supplied | **[V]** `OidcTokenService::generateIdToken` |
| ID token alg | **EdDSA (Ed25519)**, `typ=JWT`, `kid` | **[V]** |
| ID token TTL | **900 s** | **[V]** (docs say 3600, see audit D1) |
| `iss` | `config('hosting.central_issuer')` or `app.url`, trailing slash trimmed | **[V]** |
| `sub` | `usr_{user.uuid}` (opaque, not email) | **[V]** |
| `aud` / `azp` | OAuth client id | **[V]** |
| `jti` | **Not present** in ID token | **[V]** |
| `acr` / `amr` | `2` / `[pwd,mfa,otp]` if user MFA enabled, else `1` / `[pwd]` | **[V]** |
| Scopes → claims | `profile` (name, given/family, locale), `email` (+`email_verified`), `tenant:context` or `organizations` → `organizations[{uuid,name,role,status}]` active memberships only | **[V]** |
| Verification helper | `OidcTokenService::verifyIdToken` (alg whitelist, kid lookup, signature, iss, aud, exp, iat ≤ +skew, nonce) | **[V]** (OP-side) |
| Key publication | `Models/SigningKey`, purpose-scoped, revocable; JWKS `kty=OKP crv=Ed25519 use=sig` | **[V]/[D]** |
| Logout / revocation | `AuthController::logout`, `revokeSession`; `ReconcileOrphanedRevocationJob`; emergency revocation design doc | **[V]** files, behavior **[D]** |
| MFA | `TotpService`, `EnsureMfaVerified`, `MandatoryMfaOnLoginTest` | **[V]** |
| Suspension | Userinfo performs live DB evaluation and excludes suspended orgs | **[D]** `PHASE-03G-TENANT-ISOLATION-AUDIT.md` §3 |
| Client registry | `oauth_clients`, `OAuthClient`, `OidcClientAdminController` (create, rotate secret, revoke) | **[V]** |

## 3. Current DENTRA implementation vs the real OP

| Aspect | DENTRA now | Xoftware actual | Gap |
|---|---|---|---|
| Flow | Browser gets one-time code; `POST /auth/xoftware-callback` exchanges via `POST {token_url}` JSON with `client_secret` | Browser → `/oauth/authorize` → code → backchannel `/oauth/token` with `code_verifier` | Protocol mismatch |
| PKCE/state/nonce | none | all required | Missing |
| Algorithms | RS256, ES256 | EdDSA | Always rejects |
| `jti` | required | absent | Always rejects |
| JWKS | static config map | `/.well-known/jwks.json`, rotation by `kid` | No fetch/refresh |
| `aud` | default `config('app.url')` | client id | Mismatch |
| Tenant | `tenant_id` from request | `organizations[]` claim | Critical (F1) |

Conclusion: **do not extend the current controller/validator.** Replace the RP layer (see §5). Reuse `external_identities`, `Services\Auth\ExternalIdentityService` (the locked, HMAC-lookup version), and the Gate 6 session and revalidation requirements.

## 4. Decision on the Gate 6 prompt

`GATE-6-IDENTITY-IMPLEMENTATION-PROMPT.md` requires `POST /v1/token` with Clinic S2S credentials and a custom JWT with `jti`. **Xoftware does not implement that contract** (and the prompt itself says STOP if the contract is missing). Recommended resolution (OD-ID-1): adopt the standard OIDC flow Xoftware ships, keep all the Gate 6 **security conditions** (session timeouts, privileged re-auth, no email auto-linking, adversarial test list). Needs owner sign-off because it changes a locked prompt.

## 5. Proposed RP design **[P]**

### 5.1 Components

| Component | New or reuse | Responsibility |
|---|---|---|
| `Domains/Identity/Oidc/OidcClient` | new | Discovery cache, build authorize URL (state, nonce, PKCE S256), code exchange over TLS |
| `Domains/Identity/Oidc/IdTokenVerifier` | new, wraps a maintained JOSE library | EdDSA only, `kid` via JWKS, `iss`, `aud`, `azp`, `exp`, `iat`, `nonce`, `acr` policy |
| `Domains/Identity/Oidc/JwksProvider` | new | HTTP fetch, cache with TTL, one forced refresh on unknown `kid`, fail closed if unavailable |
| `Http/Controllers/Auth/OidcLoginController` (`redirect`, `callback`) | new, replaces `XoftwareOAuthController` | Server-side session holds `state`, `nonce`, `code_verifier` |
| `Services\Auth\ExternalIdentityService` | **reuse** | `findIdentity(issuer, sub)`; **no email auto-link** |
| `Domains/Identity/Services/ExternalIdentityService` | **remove** after migration | Duplicate (F11) |
| `OidcSessionPolicy` | new | Idle 30 min, absolute 8 h, revalidate every 5 min (values from verified reference `SatelliteSessionSecurityService`) |
| `RevalidateIdentityMiddleware` | new | Calls userinfo or token refresh, enforces membership/subscription freshness before privileged actions |

Library choice: do not hand-roll EdDSA JWS parsing. Evaluate a maintained PHP JOSE library with Ed25519 (OKP) support (candidates: `web-token/jwt-framework`, `firebase/php-jwt` with `ext-sodium`). **Needs a verification step**: confirm EdDSA support and current release in `composer` before choosing; do not pin versions from memory. This follows the Xoftware contract that satellites "MUST use an established, maintained JOSE library".

### 5.2 Login sequence

```mermaid
sequenceDiagram
  participant B as Browser
  participant D as DENTRA
  participant X as Xoftware X (OP)
  B->>D: GET /auth/xoftware/login
  D->>D: generate state, nonce, code_verifier; store in session
  D-->>B: 302 /oauth/authorize?client_id&redirect_uri&scope=openid profile email tenant:context&state&nonce&code_challenge(S256)
  B->>X: authenticate + MFA + consent
  X-->>B: 302 redirect_uri?code&state
  B->>D: GET /auth/xoftware/callback?code&state
  D->>D: verify state (constant time), single use
  D->>X: POST /oauth/token (code, code_verifier, client auth)
  X-->>D: access_token, refresh_token, id_token
  D->>D: verify id_token (EdDSA, kid via JWKS, iss, aud, nonce, exp, iat)
  D->>D: resolve external_identity(iss, sub) -> local user (no email linking)
  D->>D: map organizations[] -> mapped tenants -> ACTIVE local tenant_memberships only
  D->>D: load verified entitlement for tenant; policy decision
  D-->>B: establish session (idle/absolute), set active_tenant_id from server decision
```

### 5.3 Identity → tenant → permission

1. `sub` + `iss` → `external_identities` → local `User`. If none and no invitation: **deny** ("account not provisioned"), or start explicit linking after local authentication. Never auto-link by email.
2. `organizations[]` is used **only** to filter: a tenant is eligible if its `xoftware_org_uuid` appears with `status=active`.
3. Eligible tenant is accessible **only if** a local `tenant_memberships` row is `active`. No membership is ever created from claims or from browser input.
4. Role comes from the local row. Xoftware `owner|admin|member` is **not** a source of DENTRA roles. It may only be used to authorize *first-time bootstrap* of the initial `org_owner` when a valid bootstrap grant is consumed (see multi-tenant doc §4).
5. `doctor` (clinician) is granted only locally and audited, matching the Xoftware rule "Zero platform privileges from token claims" and the reference `isExplicitlyVerifiedLocalClinician`.
6. Subscription entitlement is resolved separately (see subscription doc). A valid token does **not** imply entitlement.

### 5.4 Session, refresh, logout, suspension

| Topic | Design |
|---|---|
| Local session | Laravel session for web; Sanctum token only for the SPA/API if kept, with expiry equal to the absolute limit and tied to session id **[P]** (current Sanctum expiry settings not verified) |
| Idle / absolute | 30 min idle, 8 h absolute (reference defaults; Gate 6 allows 15-30 min and 8-12 h) |
| Re-authentication for privileged PHI actions | Require `auth_time` within N minutes **or** synchronous userinfo call; actions: data export, prescribing, role changes, security settings |
| Refresh | Server-side only; refresh token stored encrypted; on `invalid_grant` terminate the session |
| ID token staleness | ID token is an identity assertion only (15 min). Never reuse its `organizations` after login; revalidate via userinfo (live) |
| Logout | Destroy local session and tokens, then redirect to Xoftware logout. **RP-initiated logout support at OP not verified**; fall back to local logout + token revocation |
| Back-channel logout | **Not found** in Xoftware code. Mitigated by 5-min revalidation and short sessions. Gap noted for Xoftware backlog |
| Account suspension at Xoftware | Detected at next revalidation (≤5 min) or webhook `organization.updated`; session invalidated |

### 5.5 Failure behavior

OP/JWKS unreachable at login: **deny**. During an active session: allow up to a bounded `offline_tolerance` only for read operations (reference default exists in `SatelliteSessionSecurityService::DEFAULT_OFFLINE_TOLERANCE`); deny privileged actions.

## 6. Required configuration (names only, no values)

`services.xoftware_x.{issuer,client_id,client_secret,redirect_uri,discovery_url,jwks_url,scopes}` in `config/services.php` (currently absent), validated at boot; **no hard-coded fallbacks**; application refuses to start with integration enabled and a missing key. `client_secret` only from environment/secret store.

## 7. Items needing Xoftware-side confirmation

1. Confirm Passport enforces PKCE S256 and exact `redirect_uri` for the DENTRA client.
2. Confirm RP-initiated logout endpoint existence.
3. Confirm `tenant:context` includes only orgs relevant to the client's deployment.
4. Confirm the `jti` absence is intentional (replay control for ID tokens relies on `state`/`nonce`/single-use code).
5. Register DENTRA as a distinct `oauth_clients` entry via `OidcClientAdminController` per environment.
