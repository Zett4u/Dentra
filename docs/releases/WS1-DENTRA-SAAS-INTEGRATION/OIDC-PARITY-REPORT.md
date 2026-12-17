# OIDC Parity Report (`WS1-01` & `WS1-02`)

**Change Request:** `CR-2026-12-17-02`
**Branch / Worktree:** `feat/ws1-020-dentra-saas-oidc-entitlement-parity` (`/home/zendrick/projects/Clinic-ws1-020`)

---

## 1. Bounded JWKS Cache & Key Rotation (`WS1-01`)

**File:** `app/Domains/Identity/Services/XoftwareJwtValidator.php`

- Defined `JWKS_CACHE_TTL_SECONDS = 300` and `JWKS_UNKNOWN_KID_COOLDOWN_SECONDS = 15`.
- Bounded Laravel cache writes (`Cache::put("jwks_key:{$currentKid}", $resolvedKey, self::JWKS_CACHE_TTL_SECONDS)`) to 300 seconds rather than 86400 seconds.
- Added `$jwksKeysExpiresAt` tracking per `kid` so remotely discovered keys expire at 300 seconds inside long-lived Octane workers, alongside `flushRemoteJwksMemoryCache()` for explicit eviction while leaving pinned config/test keys intact (`null` expiry).
- Evicts retired remote keys from in-memory cache when a refreshed `jwks_url` payload omits them.
- Added per-URL unknown-`kid` cooldown (`jwks_refresh_cooldown:{sha1($jwksUrl)}`) so an attacker flooding tokens with forged `kid` headers triggers at most one remote JWKS fetch per 15-second cooldown window, while genuine key rotations (`K1 -> K2`) resolve immediately on first encounter.

---

## 2. Secret-Less PKCE `S256` & Multi-Tab State Parity (`WS1-02`)

**File:** `app/Http/Controllers/Auth/XoftwareOAuthController.php`

- Updated `exchangeCode()` (`POST /auth/xoftware-callback`) so `client_secret` is optional: `MISCONFIGURED_INTEGRATION` (`500`) triggers only when `token_url`/`token_endpoint`, `client_id`, or `redirect_uri` is empty.
- Sends `'client_secret' => $clientSecret` to the token endpoint only when `$clientSecret` is non-empty, matching Xoftware X public PKCE `S256` registration (`token_endpoint_auth_method=none`).
- Extracted shared helpers `resolveStoredOAuthState()` and `consumeStoredOAuthState()` used by both `callback()` (`GET`) and `exchangeCode()` (`POST`):
  - Resolves `xoftware_oauth_states[$state]` first, falling back to single-slot `xoftware_oauth` only when matching `$state`.
  - Validates `state` (constant-time `hash_equals`), `code_verifier`, and `nonce`.
  - Consumes only the active `$state` entry on success so concurrent login tabs are not clobbered, and prevents single-code/state replay (`400 INVALID_OAUTH_STATE`).
