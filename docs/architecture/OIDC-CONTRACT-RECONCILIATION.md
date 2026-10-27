# Xoftware X ↔ DENTRA OIDC Contract Reconciliation

**Document ID:** ARCH-OIDC-RECON-2026-10-28  
**Author:** OIDC Integration Engineer & Principal Systems Architect  
**Status:** AUTHORITATIVE SPECIFICATION FOR RI-02  
**Target Application:** DENTRA Relying Party  
**Identity Authority:** Xoftware X OpenID Connect Provider (`https://xoftwarex.com`)  

---

## 1. Executive Summary & Verification Context

An empirical audit of Xoftware X's actual codebase (`/home/zendrick/projects/Xoftware_X`) was performed to reconcile all contract discrepancies between DENTRA's existing prototype integration and Xoftware's live OIDC implementation.

The investigation verified Xoftware X's authoritative files:
- `app/Http/Controllers/Api/V1/Oidc/OidcDiscoveryController.php`
- `app/Http/Controllers/Api/V1/Satellite/SatellitePairingController.php`
- `app/Domains/SatelliteIntegration/Services/SatelliteConnectionService.php`
- `docs/integration/XOFTWARE_X_SATELLITE_INTEGRATION_CONTRACT.md`

---

## 2. Verified Endpoint Matrix

| Parameter / Endpoint | DENTRA Legacy Prototype | Xoftware X Authoritative Reality | Reconciliation for RI-02 |
|---|---|---|---|
| **Discovery Document** | Not used (hardcoded URLs) | `/.well-known/openid-configuration` (RFC 8414) | Dynamically discovered with 1-hour cache. |
| **JWKS Endpoint** | Hardcoded public keys in code | `/.well-known/jwks.json` & `/api/v1/satellite/jwks.json` | Dynamic JWKS client with cache and key rotation handling. |
| **Authorization Endpoint** | Inferred `/oauth/authorize` | `https://xoftwarex.com/oauth/authorize` | Standard browser redirect with PKCE and state/nonce. |
| **Token Endpoint** | Custom `/v1/token` | `https://xoftwarex.com/oauth/token` (RFC 6749) | **CRITICAL FIX:** Supersede `/v1/token` with `/oauth/token`. |
| **Userinfo Endpoint** | Not used | `/api/v1/oauth/userinfo` or `/oauth/userinfo` | Available via Bearer token if profile re-fetch needed. |
| **Logout Endpoint** | Local Sanctum delete only | `POST /logout` (session invalidation) | Front-channel / back-channel RP-initiated logout. |

---

## 3. Cryptographic Signature & Algorithm Specification

### 3.1 Signing Algorithm
- **Xoftware X Implementation:** `EdDSA` using Curve25519 (RFC 8037).
- **DENTRA Prototype Issue:** DENTRA's legacy `XoftwareJwtValidator` implemented `RS256` using OpenSSL RSA public keys.
- **Contract Mandate:** DENTRA must verify ID tokens signed with **EdDSA (Ed25519)**. Any token presenting `alg: "none"`, `alg: "HS256"`, `alg: "RS256"`, or any asymmetric key mismatch must be rejected with HTTP 401.

### 3.2 JWKS Representation
Xoftware X publishes RFC 8037 Octet Key Pair (OKP) representations:
```json
{
  "keys": [
    {
      "kty": "OKP",
      "crv": "Ed25519",
      "alg": "EdDSA",
      "use": "sig",
      "kid": "key_central_ed25519_2026_v1",
      "x": "sO...[base64url-encoded 32-byte public key coordinate]..."
    }
  ]
}
```

---

## 4. ID Token Claim Schema & The `jti` Clarification

### 4.1 Authoritative Claim Schema
The real Xoftware X ID Token issued by `/oauth/token` contains:

```json
{
  "iss": "https://xoftwarex.com",
  "sub": "usr_verified_dentist_001",
  "aud": "dff4ec20-860b-4532-bd35-dea271e1917a",
  "exp": 1729740000,
  "iat": 1729736400,
  "auth_time": 1729736400,
  "nonce": "c2F0ZWxsaXRlX25vbmNlXzk4NzY1",
  "azp": "dff4ec20-860b-4532-bd35-dea271e1917a",
  "acr": "2",
  "amr": ["pwd", "mfa"],
  "name": "Dr. Sarah Smith, DMD",
  "email": "dr.smith@metro-dental.com",
  "email_verified": true,
  "organizations": [
    {
      "id": "org_metro_dental_001",
      "name": "Metro Dental Clinic",
      "slug": "metro-dental",
      "role": "clinic_dentist",
      "license_verified": true,
      "clinical_role": "clinic_dentist"
    }
  ]
}
```

### 4.2 The `jti` Claim Clarification
- **Observation:** `OidcDiscoveryController::configuration()` lists:
  `claims_supported: ['iss', 'sub', 'aud', 'exp', 'iat', 'auth_time', 'nonce', 'azp', 'acr', 'amr', 'name', 'email', 'email_verified', 'organizations']`.
- **Verdict:** **Xoftware X ID tokens DO NOT contain a `jti` claim.**
- **Architectural Distinction:**
  - `jti` is used extensively by Xoftware X in **M2M Entitlement Assertions**, **Offline Leases**, and **Webhook JWS compact tokens** (where single-use anti-replay at the token level is required).
  - In standard OIDC ID tokens, anti-replay is guaranteed by the **one-time Authorization Code exchange**, **single-use state parameter**, and **ephemeral nonce parameter** matched against the user's browser session.
- **Mandate for DENTRA RI-02:** **Do NOT invent a required `jti` validation check for ID tokens.** Rely on single-use authorization code exchange, state, and nonce verification.

---

## 5. PKCE, State, and Nonce Protocol

### 5.1 Authorization Request Parameters
When redirecting to `/oauth/authorize`:
```http
GET /oauth/authorize?
  response_type=code
  &client_id={services.xoftware_x.client_id}
  &redirect_uri={services.xoftware_x.redirect_uri}
  &scope=openid+profile+email+tenant_context
  &state={cryptographic_session_state}
  &nonce={cryptographic_session_nonce}
  &code_challenge={base64url(sha256(code_verifier))}
  &code_challenge_method=S256
```

### 5.2 Relying Party Verification Invariants
1. **`state` Verification:** Must match the random, cryptographically unguessable value stored in the user's session. Single-use: purged immediately upon callback receipt.
2. **`code_verifier` Delivery:** The plaintext verifier (43–128 random unreserved characters) is sent to `/oauth/token`.
3. **`nonce` Verification:** The `nonce` in the decoded ID token claims must exactly match the `nonce` generated in step 5.1.
4. **`iss` Verification:** Must equal `config('services.xoftware_x.issuer')`.
5. **`aud` Verification:** Must equal `config('services.xoftware_x.client_id')`.
6. **Clock Skew:** Maximum allowable clock skew is 60 seconds (`abs(now - iat) <= 60` and `exp > now - 60`).

---

## 6. PHP JOSE Implementation Selection

DENTRA requires a secure, actively maintained PHP library supporting RFC 8037 EdDSA (Ed25519) and native PHP 8.2+ `ext-sodium`.

### Evaluated Options:
1. **`web-token/jwt-framework` (`spomky-labs/jose`):**
   - **Status:** Industry-standard modular JOSE library for PHP.
   - **Ed25519 Support:** Full RFC 8037 EdDSA support via `web-token/jwt-signature-algorithm-eddsa` using PHP native `sodium_crypto_sign_verify_detached()`.
   - **Compatibility:** Fully compatible with PHP 8.2 and Laravel 11.
   - **Recommendation:** **Primary Choice for RI-02.**

2. **`lcobucci/jwt` (v5.x):**
   - **Status:** Widely used in Laravel ecosystem (used by Laravel Passport).
   - **Ed25519 Support:** Provides sodium support via `Lcobucci\JWT\Signer\Eddsa`.
   - **Recommendation:** Viable secondary alternative.

3. **Hand-Rolled OpenSSL/Sodium:**
   - **Status:** **STRICTLY PROHIBITED.** Hand-rolling JWS parsing, base64url padding, and signature verification introduces high vulnerability risks.

---

## 7. Action Plan for RI-02

1. Install `web-token/jwt-framework` with EdDSA algorithm support.
2. Build an `OidcClientInterface` implementing:
   - `buildAuthorizationUrl(string $redirectUri): array{url: string, state: string, nonce: string, code_verifier: string}`
   - `exchangeAuthorizationCode(string $code, string $codeVerifier, string $redirectUri): array`
   - `validateIdToken(string $rawIdToken, string $expectedNonce): array`
3. Replace `XoftwareOAuthController` with standard OIDC RP callback flow.
4. Enforce **TI-29** (no email auto-link) and **OD-ORG-1** (local roles only, no automatic doctor/admin promotion).
