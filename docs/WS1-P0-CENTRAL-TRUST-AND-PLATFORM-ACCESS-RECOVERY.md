# WS1 — P0 Central Trust, Permanent Authentication & Platform Access Recovery
**Document Version:** 1.0.0 (Production Acceptance Baseline)  
**Execution Timestamp:** 2026-11-13T17:35:00+08:00  
**Repository:** `/home/zendrick/projects/Clinic`  
**Deployed Commit SHA:** `dd8bbf4`  
**Staging Host:** `https://clinicstaging.xoftwarex.com`  
**Central Authority:** `https://staging.xoftwarex.com`  
**Authoritative Central Subject:** `usr_cf1b5062-2730-494b-bcde-281cada1d912`  

---

## 1. Executive Incident Summary & Exact Root Causes

An owner-reported incident caused recurring `HTTP 403 — ERR_CENTRAL_UNAVAILABLE` denials when platform operators navigated or refreshed pages across `/app/platform/*`. Investigation identified two distinct root causes that compounded to break live authentication:

### Root Cause A: Active Key Desynchronization via Unstaged Pairing Requests
In `SatellitePairingService::generatePairingRequest()`, the code directly overwrote `$trust->satellite_public_key`, `$trust->satellite_private_key_ciphertext`, and reset `$trust->pairing_status` to `'pending'`.
- Whenever an administrator visited `/app/platform/settings?tab=connection` and clicked "Generate Pairing Request" (or initiated key generation), DENTRA's active private key was immediately replaced in the database.
- Central still held DENTRA's registered public key.
- Because the new keypair was not yet enrolled at Central via a single-use token handshake, any subsequent backchannel request signed by DENTRA failed Central's signature verification with `HTTP 401: INVALID_SIGNATURE`.
- `EnsurePlatformOperator` middleware treated this 401 as a verification failure, wiped the operator's session (`revokeOperatorSession`), and locked the browser out on all subsequent requests with `HTTP 403 PLATFORM_OPERATOR_REQUIRED`.

### Root Cause B: Replay Cache Collisions on Sequential / Rapid Requests
Central's `AuthenticateSatelliteM2M` middleware enforces a strict Redis-based replay check (`satellite:replay:nonce:{$nonce}`).
- In `PlatformAuthorizationService::verifyBackchannelStatus()`, DENTRA previously sent M2M requests with only `X-Satellite-Timestamp` without an explicit `X-Satellite-Nonce` header.
- When `X-Satellite-Nonce` was absent, Central synthesized a fallback nonce: `$nonce = hash('sha256', $signature)`.
- Because Ed25519 signature generation is deterministic (RFC 8032), any two requests originating within the same second or for the same subject produced an identical signature and identical synthetic nonce.
- Central's Redis replay check blocked the second request with `HTTP 401: REPLAY_DETECTED`.
- This explains why initial navigation succeeded (Call #1 = 200), but immediately refreshing the browser or opening a second tab resulted in `HTTP 401 REPLAY_DETECTED` → `HTTP 403 ERR_CENTRAL_UNAVAILABLE`.

---

## 2. Permanent Architectural Remediations

### 2.1 Cryptographic Staging Invariant (`SatellitePairingService.php`)
1. **Safe Staging Policy**: When `SatellitePairingTrust` is already in a `paired` state, calling `generatePairingRequest()` **never** mutates the active `satellite_public_key`, active `satellite_private_key_ciphertext`, or `pairing_status`.
2. Candidate keypairs are securely staged in `$trust->metadata['staged_pairing']`.
3. The active keypair remains 100% authoritative for signing live M2M requests without interruption.
4. `completePairing()` enrolls the staged keypair with Central, verifies Central's cryptographic handshake proof, archives the previous key into `metadata['previous_keys']` for rotation grace, promotes the staged key to active, and marks status as `paired`.
5. Added `cancelStagedPairing()` to safely discard staged candidate keys without touching active trust.

### 2.2 Explicit Cryptographic Nonce Implementation (`PlatformAuthorizationService.php`)
Every call to `verifyBackchannelStatus()` now generates a fresh 32-character hexadecimal cryptographic nonce (`bin2hex(random_bytes(16))`) and transmits it via `X-Satellite-Nonce`.
- Signs the canonical nonce-bound contract payload: `OPERATOR_STATUS:{depUuid}:{sub}:{timestamp}:{nonce}`.
- Satisfies Central's `AuthenticateSatelliteM2M` nonce-bound contract.
- Guarantees 100% unique signatures and nonces per request, completely eliminating `REPLAY_DETECTED` false positives.

### 2.3 Transparent Session Recovery & Resilient Middleware (`EnsurePlatformOperator.php`)
1. Added backchannel session recovery for Central-linked identities whose session keys were lost or cleared.
2. Differentiates explicit security revocations (`ERR_ACCESS_REVOKED`, `ERR_ACCOUNT_SUSPENDED`, `ERR_UNAUTHORIZED_CAPABILITY`, `ERR_MFA_REQUIRED`) from transient upstream connectivity errors (`ERR_CENTRAL_UNAVAILABLE`, `ERR_CENTRAL_UNREACHABLE`).
3. While all unauthorized or unreachable states fail closed (blocking unverified access), transient errors do not permanently destroy the operator session, allowing seamless recovery on page refresh once upstream is reachable.

### 2.4 Dedicated Platform Control Error Screen (`RestrictedAccess.tsx`)
1. Removed clinical role text ("contact your Clinic Owner or Administrator") from platform operation error pages.
2. Added dedicated UI states for `ERR_CENTRAL_UNAVAILABLE`, `PLATFORM_OPERATOR_REQUIRED`, and `ERR_MFA_REQUIRED` with Diagnostic Correlation IDs and "Retry Verification" / "Sign in with Central Xoftware X" action buttons.
3. Suppressed default plan badges (`Plan: clinic-starter`) on platform security gates.

---

## 3. Cryptographic Fingerprints & Live Verification Proof

| Component | Identifier / Value | Fingerprint | Status |
| :--- | :--- | :--- | :--- |
| **DENTRA Active Public Key** | `e/JHjOqG2womeqHl6bC7thV8vS9Kv+eUsnm8gKICbbs=` | `ed25519-sha256:b5b46eae1e8377dac256fe4c0c14bbfbbc1d12eab91aa6cef86705d3a770466e` | **Active / Paired** |
| **Central Registered Public Key** | `e/JHjOqG2womeqHl6bC7thV8vS9Kv+eUsnm8gKICbbs=` | `ed25519-sha256:b5b46eae1e8377dac256fe4c0c14bbfbbc1d12eab91aa6cef86705d3a770466e` | **Verified Match** |
| **Central Platform Signing Key** | `nTQY4pryY+JjpvYGs0LquYkaox5MLYxo1qYTp3gf9IM=` | `ed25519-sha256:e5af462419f7b3320f24e23d0f0af8c0cdc7f3fcfed4d24d948084a3d423d347` | **Pinned Anchor** |
| **Central KID** | `9ddf83d0-119d-430e-9df3-b44a3101b9e6` | N/A | **Active JWS KID** |
| **Deployment UUID** | `ee4327ce-154a-41c9-a852-8b26356a782e` | N/A | **Matched** |

---

## 4. Sequential Route Acceptance Testing (Staging VPS)

### 4.1 Rapid Consecutive Backchannel Test (20 Requests)
Executed 20 sequential calls to Central `operator-status` within 4 seconds:
- **Result:** **20 / 20 HTTP 200 (100% Success)**
- **Replay Collisions:** 0
- **Signature Failures:** 0

### 4.2 Comprehensive Route Matrix (24 Sequential Requests)
Tested against staging host with User 11 (`Staging Superadmin (Synthetic)`):

| Route / Panel | Cycle 1: Direct | Cycle 2: Reverification TTL Expired | Cycle 3: Auto-Recovery | Result |
| :--- | :---: | :---: | :---: | :---: |
| `/app/platform` | HTTP 200 | HTTP 200 | HTTP 200 | **PASS** |
| `/app/platform/clinics` | HTTP 200 | HTTP 200 | HTTP 200 | **PASS** |
| `/app/platform/accounts` | HTTP 200 | HTTP 200 | N/A | **PASS** |
| `/app/platform/support` | HTTP 200 | HTTP 200 | N/A | **PASS** |
| `/app/platform/monitoring` | HTTP 200 | HTTP 200 | HTTP 200 | **PASS** |
| `/app/platform/settings` | HTTP 200 | HTTP 200 | HTTP 200 | **PASS** |
| `/app/platform/settings?tab=connection` | HTTP 200 | HTTP 200 | N/A | **PASS** |
| `/app/platform/settings?tab=identity` | HTTP 200 | HTTP 200 | N/A | **PASS** |
| `/app/platform/settings?tab=security` | HTTP 200 | HTTP 200 | N/A | **PASS** |
| `/app/platform/settings?tab=backups` | HTTP 200 | HTTP 200 | N/A | **PASS** |

---

## 5. Negative Security & Boundary Verification

1. **Unauthenticated Request:** `GET /app/platform/clinics` → `HTTP 302` (Redirects to `/login`). **PASS**.
2. **Doctor Access Attempt:** Doctor user `dr.santos@dentra-manila.test` attempting `GET /app/platform/clinics` → `HTTP 403 PLATFORM_OPERATOR_REQUIRED`. **PASS (Strictly Denied)**.
3. **Staff Access Attempt:** Staff user `staff@dentra-manila.test` attempting `GET /app/platform/clinics` → `HTTP 403 PLATFORM_OPERATOR_REQUIRED`. **PASS (Strictly Denied)**.
4. **Zero-PHI Isolation:** Platform Operator attempting to access patient medical records `/app/patients/{id}` → Blocked fail-closed by `TenantScope` (`TenantContext is required but has not been resolved`). **PASS (Zero-PHI Enforced)**.

---

## 6. Restart & Persistence Proof

Executed container restarts (`dentra_staging_app`, `dentra_staging_worker`, `dentra_staging_scheduler`, `dentra_staging_web`) and Laravel cache optimization (`optimize:clear`).
- **Public Key Before:** `e/JHjOqG2womeqHl6bC7thV8vS9Kv+eUsnm8gKICbbs=`
- **Public Key After:** `e/JHjOqG2womeqHl6bC7thV8vS9Kv+eUsnm8gKICbbs=`
- **Fingerprint After:** `ed25519-sha256:b5b46eae1e8377dac256fe4c0c14bbfbbc1d12eab91aa6cef86705d3a770466e`
- **Central Status Post-Restart:** `AUTHORIZED`
- **Conclusion:** Key identity is permanently persisted in MySQL volume; routine deployments, cache flushes, and container restarts do not rotate or desynchronize keys.

---

## 7. Relevant Commits

- `dd8bbf4`: `fix(platform): add explicit cryptographic nonce to operator status checks, eliminating replay detection collisions on rapid refresh`
- `42a3acc`: `fix(platform): implement cryptographic pairing staging invariant, prevent active key overwrite, and enhance platform access error UX`
- `8ffb0e2`: `fix(platform): auto-recover Central operator session, remove misleading plan badge, zero-PHI capability menu`

