# 🏛️ XOFTWARE X — GOOGLE OAUTH/OIDC INTEGRATION ARCHITECTURE

## 1. Final Ownership Decision
- **Google OAuth Client Ownership**: **Xoftware X** (Universal Identity Authority).
- **Clinic Ownership**: **None**. Clinic is entirely decoupled from Google OAuth, acting strictly as a Relying Party (RP) that consumes identities exclusively from Xoftware X.

## 2. Trust-Boundary Diagram
```mermaid
flowchart TD
    subgraph Google[Google Cloud]
        G_OAuth[Google OAuth 2.0 / OIDC]
    end

    subgraph XoftwareX[Xoftware X System]
        X_IdP[Universal Identity Provider]
        X_Vault[Secure Secret Vault / KMS]
        X_IdP -- Reads Secret --> X_Vault
        X_IdP -- Authenticates --> G_OAuth
    end

    subgraph Clinic[Xoftware Clinic System]
        C_Auth[Clinic Auth/Session Layer]
        C_Tenant[Tenant Authorization]
    end

    Browser((Browser)) -- 1. Login Request --> X_IdP
    Browser -- 2. Redirected --> G_OAuth
    Browser -- 3. OAuth Callback --> X_IdP
    Browser -- 4. Returns with One-Time Code --> C_Auth
    C_Auth -- 5. Server-to-Server Code Exchange (S2S) --> X_IdP
    C_Auth -- 6. Local Identity + Tenant Resolution --> C_Tenant
```

## 3. Authentication Sequence Diagram
```mermaid
sequenceDiagram
    actor User
    participant Clinic as Clinic (Browser)
    participant C_Backend as Clinic Backend
    participant XoftwareX as Xoftware X (IdP)
    participant Google as Google OAuth
    
    User->>Clinic: Clicks "Login with Google"
    Clinic->>XoftwareX: Redirects to Xoftware X Login
    XoftwareX->>Google: Redirects to Google (OIDC Request + PKCE/State)
    Google->>User: Prompts for Consent
    User->>Google: Grants Consent
    Google->>XoftwareX: Redirects to Xoftware X Callback (auth code + state)
    XoftwareX->>Google: S2S Token Exchange (client_secret)
    Google->>XoftwareX: Returns Google ID Token & Access Token
    XoftwareX->>XoftwareX: Validates Google Identity (iss + sub)
    XoftwareX->>XoftwareX: Resolves Universal Xoftware Identity
    XoftwareX->>Clinic: Redirects to Clinic Callback (One-Time Auth Code)
    Clinic->>C_Backend: Submits Auth Code
    C_Backend->>XoftwareX: S2S Code Exchange (POST /v1/token)
    XoftwareX->>C_Backend: Returns Xoftware JWS/JWT
    C_Backend->>C_Backend: Validates JWT (JWKS, iss, aud, exp, kid, jti)
    C_Backend->>C_Backend: Resolves Local User & Tenant Membership
    C_Backend->>Clinic: Issues Secure HttpOnly Session Cookie
```

## 4. Google OAuth/OIDC Flow
- **Initiation**: Xoftware X initiates the OIDC flow to Google with `response_type=code`, securely generating `state` and PKCE (`code_challenge`).
- **Callback**: Google redirects the browser back to Xoftware X's callback endpoint.
- **Verification**: Xoftware X strictly validates the `state` (CSRF protection) and exchanges the code (using PKCE `code_verifier` and the Google Client Secret) for Google tokens via server-to-server communication.
- **Mapping**: Xoftware X maps the Google `iss` + `sub` to a Universal Xoftware User. 

## 5. Xoftware X ↔ Clinic Server-to-Server Flow
- **One-Time Code**: Xoftware X redirects the browser to Clinic with a short-lived authorization code.
- **Exchange**: Clinic backend makes a direct TLS server-to-server request to Xoftware X's token endpoint to exchange the code.
- **Assertion**: Xoftware X returns a cryptographically signed JSON Web Signature (JWS/JWT) asserting the user's identity.
- **No Browser Leakage**: The JWT never enters the browser URL, history, or `Referer` headers.

## 6. Credential Ownership and Secret Storage
To prevent accidental exposure, this architecture enforces two completely separate credential domains:

1. **Google OAuth Credentials (`client_id` / `client_secret`)**
   - **Ownership**: Exclusive to **Xoftware X**.
   - **Storage**: Production secrets MUST reside in an approved KMS or secure environment vault on the Xoftware X side. They must never touch Clinic.

2. **Clinic ↔ Xoftware X S2S Credentials (`client_id` / `client_secret`)**
   - **Ownership**: Clinic acts as a Confidential Client to Xoftware X.
   - **Storage**: Stored in Clinic's environment config to authenticate server-to-server requests when calling Xoftware X APIs.

## 7. Redirect URI Model
- The Google OAuth Redirect URI **MUST** belong to Xoftware X.
- **Example Valid URI**: `https://identity.xoftwarex.com/auth/google/callback`
- **Invalid URIs**: `https://clinic.example.com/oauth/google/callback`, `https://*.clinic.example.com/...`
- Google exclusively trusts Xoftware X; Clinic relies on Xoftware X.

## 8. Identity Data Model
- **Xoftware X (IdP)**: Maintains the mapping between external identities (Google `iss` + `sub`) and the universal `xoftware_user_id`.
- **Clinic**: Maintains the mapping between `xoftware_user_id` (the `sub` in the Xoftware JWT) and the local Clinic `User` model via `external_identities`.
- Clinic **does not know or care** that the user authenticated via Google.

## 9. Account-Linking Rules
- **STRICT PROHIBITION**: Automatic account linking based on email matching is explicitly forbidden to prevent account takeover (ATO) vectors.
- **Authoritative Identifier**: The sole authoritative external identifier is the combination of `issuer` and `subject`.
- **Explicit Linking**: Manual linking of an existing local account to a new external identity requires an active authenticated session, fresh authentication, explicit user consent, CSRF protection, and transactional binding.

## 10. Clinic Tenant Authorization Flow
Identity validation is merely the first step. Clinic enforces authorization server-side:
1. **Valid Identity**: Clinic validates the Xoftware JWT.
2. **Local User Resolution**: Clinic maps the JWT `sub` to a local `User`.
3. **Active System Membership**: Clinic verifies the user is active globally.
4. **Tenant Context**: Clinic verifies the `User` has an active `TenantMembership` for the requested `tenant_id`.
5. **Entitlement**: Validates the tenant's subscription/status.
6. **Role/Permission**: Resolves RBAC permissions before granting resource access.
- *The browser is never trusted to assert tenant membership or roles.*

## 11. Session Model
- Clinic manages its session entirely independently of Xoftware X.
- **Cookies**: Sessions utilize secure cookies parameterized with `Secure`, `HttpOnly`, and `SameSite=Lax` (or `Strict` for API routes).
- **Lifecycle**: Sessions are explicitly rotated post-authentication to prevent session fixation.
- **Tokens**: No Google access/refresh tokens or long-lived JWTs are stored in Clinic sessions or URLs.

## 12. Logout/Revocation Model
- **Local Logout**: Terminating the Clinic session destroys the local HttpOnly cookie and invalidates the session server-side.
- **Global Logout (Optional)**: Xoftware X may support global logout by notifying registered RPs via a backend webhook or requiring a redirect through the Xoftware X logout endpoint.
- **Revocation**: If Xoftware X revokes an identity, the Clinic session remains valid until its absolute expiry or idle timeout, unless Clinic actively polls/subscribes to revocation events.

## 13. Failure-Mode Matrix

| Scenario | System Behavior (Fail Closed) |
| :--- | :--- |
| Invalid Google identity | Xoftware X rejects login; no code issued to Clinic. |
| Invalid state/nonce/PKCE | Xoftware X aborts flow; CSRF/Replay prevented. |
| Invalid JWT signature | Clinic rejects JWT; login fails. |
| Expired assertion (JWT) | Clinic rejects JWT; login fails. |
| Replayed authorization code | Xoftware X rejects exchange; invalidates original token. |
| Replayed `jti` | Clinic rejects JWT via cache-based replay protection. |
| Xoftware X unavailable | Clinic login unavailable; existing sessions remain active. |
| Clinic unavailable | Xoftware X succeeds, but Clinic fails to load/exchange. |
| Stale Clinic JWKS | Clinic attempts refresh; if key unfound, signature fails (closed). |
| Revoked Clinic membership | Session authorized, but tenant authorization middleware blocks access. |
| Suspended tenant | Authorization middleware blocks all requests for that tenant. |

## 14. Threat Model
- **Account Takeover (ATO) via Email**: Mitigated by strict anti-auto-linking rules.
- **Token Leakage in URLs**: Mitigated by server-to-server (S2S) code exchange.
- **Session Fixation**: Mitigated by rotating session IDs post-authentication.
- **Replay Attacks**: Mitigated via one-time codes, PKCE, nonces, and JWT `jti` cache tracking.
- **Cross-Tenant Privilege Escalation**: Mitigated by strictly evaluating tenant membership server-side upon every request.

## 15. Replay Protection
- **Google ↔ Xoftware X**: Enforced via OAuth 2.0 `state` parameter and PKCE `code_challenge`/`code_verifier`.
- **Xoftware X ↔ Clinic**: Enforced via short-lived authorization codes and tracking JWT `jti` (JWT ID) in a centralized Cache for the duration of the token's TTL.

## 16. Key/JWKS Rotation
- Xoftware X signs JWTs asymmetrically (RS256/ES256) and exposes public keys via a standard JWKS endpoint (`/.well-known/jwks.json`).
- Clinic caches these keys. If a JWT presents an unknown `kid` (Key ID), Clinic performs a synchronous refresh of the JWKS endpoint before failing.

## 17. Audit Events
- **Xoftware X**: Logs Google OAuth successes, failures, and code issuances.
- **Clinic**: Logs JWT validation successes, validation failures (e.g., expired, wrong audience), local user resolutions, and new user provisioning.

## 18. Required API Contracts
- **Xoftware X JWKS**: `GET https://identity.xoftwarex.com/.well-known/jwks.json`
- **Xoftware X Token Exchange**: `POST https://identity.xoftwarex.com/v1/token` 
  - Accepts: `code`, `client_id`, `client_secret`.
  - **Important:** The `client_id` and `client_secret` passed here are the **Clinic-to-Xoftware-X confidential client credentials**, absolutely NOT the Google OAuth client credentials.

## 19. Required Claims in Xoftware JWT
- `iss`: Must match the strictly configured Xoftware X issuer URL.
- `aud`: Must match the Clinic Client ID.
- `sub`: The Universal Xoftware User ID.
- `exp`: Expiration timestamp (short-lived, e.g., 5 minutes).
- `iat`: Issued at timestamp.
- `jti`: Unique token identifier.
- `kid`: Key ID in header.

## 20. Security Acceptance Criteria
1. Google Client Secret does not exist in the Clinic codebase.
2. Clinic does not redirect directly to `accounts.google.com`.
3. Clinic successfully validates Xoftware X signatures using JWKS.
4. Automatic email-based account merging is strictly blocked.
5. Multi-tenant context is securely resolved server-side post-login.

## 21. Migration Plan for the Existing Google JSON
The file `client_secret_198366835272-ebqlj7oftloj764i9nfkbvbb881tle91.apps.googleusercontent.com.json` is currently inside the Clinic workspace. 

**Migration Steps:**
1. **Leave it temporarily** (do not commit to Git).
2. The `client_secret_*.json` wildcard has already been added to `.gitignore` to prevent accidental commits.
3. The Xoftware X team must consume the `client_id` and `client_secret` from this file and inject it securely into the Xoftware X KMS / Environment configuration.
4. Google Cloud Console must be updated to route authorized redirect URIs to Xoftware X, not Clinic.
5. Once Xoftware X is configured, this JSON file MUST be permanently deleted from the local Clinic filesystem.

## 22. Explicit List of What MUST NOT be Implemented in Clinic
- 🚫 **DO NOT** configure a Google Client Secret in Clinic.
- 🚫 **DO NOT** install Google OAuth SDKs or Socialite Google drivers in Clinic.
- 🚫 **DO NOT** expose a `/auth/google` route in Clinic that redirects to Google.
- 🚫 **DO NOT** accept Google callbacks on Clinic domains.
- 🚫 **DO NOT** store Google access tokens or refresh tokens in Clinic databases.
- 🚫 **DO NOT** automatically merge user accounts based on matching Google emails.
- 🚫 **DO NOT** trust the browser to dictate the `tenant_id` without strict server-side validation.
