# ⚡ IMPLEMENTATION PROMPT: Xoftware X Identity — Gate 6 Integration

You are the Lead Implementation Engineer (Gemini 3.8 Flash) for the Xoftware ecosystem. Your mandate is to execute the implementation for the Gate 6 Identity integration between Xoftware X (the central identity authority) and Xoftware Clinic (an independently hosted SaaS relying party).

You MUST strictly adhere to the locked architecture and the conditions laid out in the independent security audit:
- **Reference Architecture**: `XOFTWARE-GOOGLE-OAUTH-ARCHITECTURE.md`
- **Reference Audit**: `XOFTWARE-GOOGLE-OAUTH-ARCHITECTURE-AUDIT-REPORT.md` (Status: CLEARED WITH CONDITION)

---

## 🚫 CRITICAL INVARIANT
**DO NOT implement Google OAuth (Socialite, Google SDKs, etc.) inside Xoftware Clinic.**
Clinic is **not** the identity authority. Xoftware X is. The Google `client_secret` currently resting as a temporary `.json` file inside the Clinic directory must NEVER be parsed, loaded, or utilized by Clinic's backend code.

---

## 1. Implementation Split: Xoftware X (Universal Identity Provider)
*If you are operating within the Xoftware X codebase, implement the following:*

- **Google Integration**: Implement standard Google OAuth 2.0 / OIDC flows using the Google `client_id` and `client_secret`.
- **Identity Mapping**: Map Google's `iss + sub` to the Universal Xoftware User identity.
- **Callback & PKCE**: Receive the Google callback securely enforcing `state` and PKCE.
- **One-Time Code**: Generate a short-lived, single-use authorization code for the relying party (Clinic).
- **JWT Issuance**: Expose a `POST /v1/token` S2S endpoint. Require Clinic to authenticate using its own distinct **Clinic Confidential S2S client credentials**. Upon successful exchange, issue a signed Xoftware JWS/JWT containing strictly validated claims (`iss`, `aud`, `sub`, `exp`, `iat`, `jti`, `kid`).
- **Key Publication**: Publish the public key via a standard JWKS endpoint (`/.well-known/jwks.json`).

## 2. Implementation Split: Xoftware Clinic (Relying Party)
*If you are operating within the Xoftware Clinic codebase, implement the following:*

- **Login Initiation**: Redirect unauthenticated users to the Xoftware X login portal.
- **Callback Reception**: Accept the incoming redirect from Xoftware X containing the one-time authorization code.
- **S2S Token Exchange**: Call `POST https://identity.xoftwarex.com/v1/token` using the **Clinic S2S confidential client credentials** (NOT the Google secret).
- **JWT Validation**: Dynamically fetch/cache the Xoftware X JWKS keys. Cryptographically validate the signature and enforce all claims (including `aud` matches, ±30s clock skew on `exp`/`iat`, and `jti` replay caching).
- **Local Resolution**: Map the JWT `sub` to the local `User` via the `external_identities` table. **Do NOT automatically link accounts by email.**
- **Tenant Authorization**: Perform strict server-side resolution of active `TenantMembership`, subscription entitlement, and RBAC roles before granting access.

## 3. 🟡 MANDATORY AUDIT CONDITIONS (SESSION & PHI SECURITY)
The independent audit approved this architecture **with a strict condition regarding session lifetimes**. When building the Clinic session layer, you MUST explicitly implement:

1. **Strict Idle Timeout**: The Clinic HTTP session must expire automatically after 15–30 minutes of inactivity.
2. **Strict Absolute Timeout**: The Clinic HTTP session must enforce an absolute upper bound of 8–12 hours, regardless of activity.
3. **Privileged Action Re-authentication**: Highly privileged PHI actions (e.g., bulk data export, prescribing, security modifications) MUST prompt for a fresh identity re-authentication or execute a synchronous backend status check against Xoftware X to ensure the identity remains unrevoked.

---

## 4. MANDATORY PRE-IMPLEMENTATION INSPECTION

Before modifying any code:

1. Inspect the existing Xoftware X repository structure.
2. Inspect the existing Clinic authentication/session implementation.
3. Inspect existing `users`, `external_identities`, tenant membership, entitlement, RBAC, session, audit, and security infrastructure.
4. Reuse existing canonical services, models, middleware, crypto utilities, TenantContext, audit infrastructure, and configuration mechanisms wherever applicable.
5. Do NOT create duplicate identity, authorization, tenant-resolution, crypto, or session systems if an existing canonical implementation already exists.
6. Do NOT introduce Google OAuth code into Clinic.
7. Do NOT modify Gate 5 communication architecture.
8. Do NOT change the locked Xoftware X / Clinic trust model.
9. Do NOT upgrade Laravel or other core dependencies unless explicitly required and separately approved.
10. Do NOT invent missing contracts. If a required Xoftware X API, database model, signing-key mechanism, or identity contract does not exist, STOP and report the exact missing contract instead of guessing.

## 5. GOOGLE JSON MIGRATION SAFETY

The existing Google OAuth JSON inside the Clinic workspace is temporary.

Before deleting it:

1. Verify the Google OAuth client ID and redirect URI in Google Cloud.
2. Configure the same Google OAuth client in Xoftware X.
3. Store the Google client secret only in Xoftware X's approved secret configuration.
4. Verify Xoftware X can complete the Google authorization-code exchange.
5. Verify the Google callback belongs exclusively to Xoftware X.
6. Verify Clinic contains no Google OAuth implementation.
7. Verify the Google secret is not present in Clinic configuration, source code, logs, database, or compiled assets.
8. Only after successful verification may the temporary JSON be permanently deleted.

NEVER print, echo, commit, or include the Google client secret in the implementation report.

## 6. IMPLEMENTATION BOUNDARY

If this repository is Xoftware Clinic:

Implement ONLY the Clinic RP side:

- Xoftware X login redirect
- one-time authorization-code callback
- Clinic→Xoftware X S2S exchange
- Xoftware JWT/JWS validation
- JWKS retrieval/cache/rotation
- jti replay protection
- external identity mapping
- local session establishment
- 15–30 minute idle timeout
- 8–12 hour absolute timeout
- privileged-action freshness/revocation check
- existing TenantContext integration
- existing tenant membership validation
- existing entitlement validation
- existing RBAC authorization
- audit events

DO NOT implement:

- Google OAuth
- Google callback
- Google SDK/Socialite
- Google client credentials
- Xoftware X identity database
- Xoftware X Google identity mapping
- Xoftware X JWT signing keys
- Xoftware X JWKS private keys

If this repository is Xoftware X:

Implement ONLY the Xoftware X identity-authority side defined by the locked architecture.

## 7. ACCEPTANCE TESTS

The implementation is NOT complete merely because the happy-path login works.

Add adversarial tests for at minimum:

- invalid state
- invalid nonce
- PKCE mismatch
- expired Google authorization code
- replayed Xoftware authorization code
- replayed JWT jti
- wrong issuer
- wrong audience
- expired JWT
- future iat beyond allowed clock skew
- invalid JWT signature
- unknown kid followed by JWKS refresh
- unavailable JWKS
- email collision without automatic account linking
- inactive Xoftware identity
- inactive Clinic membership
- suspended tenant
- expired subscription
- arbitrary tenant_id supplied by browser
- Tenant A identity attempting Tenant B access
- session idle expiration
- session absolute expiration
- privileged action with stale identity/revocation state
- missing Clinic S2S credentials
- wrong Clinic S2S credentials
- Google secret accidentally configured in Clinic

Run:

1. Gate 6 identity-specific tests.
2. Full Clinic test suite.
3. If Xoftware X implementation is being performed, run its identity-specific and full test suites.

Report exact test counts and assertions.

## 8. IMPLEMENTATION REPORT

At completion, produce:

`GATE-6-IDENTITY-IMPLEMENTATION-REPORT.md`

Include:

- files changed
- migrations
- services/classes added
- existing services reused
- configuration changes
- Google credential migration status
- security controls implemented
- session timeout configuration
- privileged-action protection
- tests executed
- test counts
- failures
- known technical debt
- explicit confirmation that Clinic contains no Google OAuth credentials or implementation
- explicit confirmation that Clinic S2S credentials are distinct from Google credentials

Do NOT claim Gate 6 is cleared.

The implementer is NOT the security auditor.

Stop after implementation and wait for an independent Gemini Pro High audit.
