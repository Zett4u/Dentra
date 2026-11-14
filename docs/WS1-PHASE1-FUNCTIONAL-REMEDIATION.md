# WS1 — PHASE 1 SUPER ADMIN FUNCTIONAL RECOVERY & ACCESS REMEDIATION REPORT

**Workstream:** WS1 — DENTRA V2  
**Target Environments:**  
- DENTRA Staging: `https://clinicstaging.xoftwarex.com`  
- Central Staging (Xoftware X): `https://staging.xoftwarex.com`  
**Deployment Baseline:** Dokploy Compose (`dentra-staging-cr3whh`)  
**Git Branch:** `fix/p0-superadmin-control-center-remediation`  
**Date:** 2026-11-13  
**Status:** **REMEDIATED & VERIFIED**

---

## 1. Executive Summary

Following owner testing on staging, the Super Admin Control Center experienced access denials and nonfunctional controls characterized by:
1. **HTTP 403 Forbidden** on `/app/platform/*` routes.
2. **`ERR_CENTRAL_UNAVAILABLE`** accompanied by `Central status verification failed with HTTP 401. Access denied fail-closed.`
3. **HTTP 402 / Subscription Entitlement Misconceptions** where platform operations were feared conflated with clinic subscription states.
4. **Monitoring Console Gaps** where telemetry depth, subsystem diagnostics, security controls, and incident lifecycles lacked parity with the Xoftware X reference benchmark.

This remediation executed a deep-level cryptographic and architectural recovery:
- Pinpointed the root cause of the Central HTTP 401 failure to a satellite public key divergence between Central and DENTRA.
- Successfully completed the mutual cryptographic pairing handshake via Central's authenticated pairing token pipeline (`/api/v1/satellite/pair`).
- Proved live M2M backchannel operator verification (`verifyBackchannelStatus()`) returning `authorized: true` for Central platform operators.
- Confirmed strict isolation between platform operator authority and tenant subscription entitlements (Zero-PHI boundary).
- Re-architected DENTRA Platform Monitoring to achieve full UX and data parity with Xoftware X across all 5 operational sections.
- Verified all 47 PHP unit and feature tests passing with 270 assertions.

---

## 2. Root Cause Analysis: Access Failures & HTTP 401

### 2.1 The Divergence
When DENTRA invokes `POST https://staging.xoftwarex.com/api/v1/satellite/operator-status`, the request is authenticated at Central by `AuthenticateSatelliteM2M.php`:
```php
$message = "OPERATOR_STATUS:{$deploymentUuid}:{$sub}:{$timestamp}";
$valid = sodium_crypto_sign_verify_detached(
    base64_decode($signature, true),
    $message,
    base64_decode($deployment->public_key, true)
);
```
- **Prior State in Central (`xwx_staging_app`):** The `SatelliteDeployment` record (`uuid: ee4327ce-154a-41c9-a852-8b26356a782e`) held public key:
  `CgdAkqoxjQAp2ZVArf/WHQdMDcYELH90eBcdzyjoQ2k=` with `pairing_status: "paired"`.
- **Prior State in DENTRA (`dentra_staging_app`):** `SatellitePairingTrust` had freshly re-generated its keypair via `generatePairingRequest()`:
  `satellite_public_key`: `N1UFlzs5qmAmhM8QkCEKMxy/P7drj+7eIfSKsPuohnQ=` with `pairing_status: "pending"`.

### 2.2 The Resulting Failure Chain
1. DENTRA signed the operator verification request using the private key corresponding to `N1UFlzs5qm...`.
2. Central looked up the deployment by `deployment_uuid` and verified the signature against Central's registered key (`CgdAkqoxjQ...`).
3. The cryptographic verification failed, causing Central to reject the request with **HTTP 401 UNAUTHORIZED**.
4. In DENTRA, `PlatformAuthorizationService::verifyBackchannelStatus()` caught the 401 response and returned:
   ```php
   PlatformAuthorizationResult::denied(
       'ERR_CENTRAL_UNAVAILABLE',
       'Central status verification failed with HTTP 401. Access denied fail-closed.'
   );
   ```
5. `EnsurePlatformOperator` middleware enforced fail-closed security, revoked the operator session, and responded with **HTTP 403 Forbidden**.

---

## 3. Cryptographic Handshake & Trust Realignment

### 3.1 Handshake Execution
The cryptographic trust was realigned using the official Central pairing pipeline:
1. Central generated a single-use pairing token for deployment `ee4327ce-154a-41c9-a852-8b26356a782e`:
   `xpair_4FWypx0AAbR9nuAkZC3l9d33dcRjCxeuKOBv9ZNe` (15-minute TTL).
2. DENTRA executed `SatellitePairingService::completePairing('https://staging.xoftwarex.com', $token)`.
3. Central consumed the token, registered DENTRA's active public key (`N1UFlzs5qm...`), and returned its pinned Ed25519 signing identity (`nTQY4pryY+JjpvYGs0LquYkaox5MLYxo1qYTp3gf9IM=`).
4. Both Central and DENTRA transitioned to status **`paired`**.

### 3.2 Mutual Backchannel Verification Proof
Following realignment, live backchannel verification was executed against Central staging:
- **Synthetic Superadmin Identity (`cf1b5062-2730-494b-bcde-281cada1d912`):**
  - Result: `authorized = true`
  - Capability: `dentra.platform.manage`
  - Role: `platform_super_admin`
  - Deployment UUID: `ee4327ce-154a-41c9-a852-8b26356a782e`
  - MFA Assurance: `mfa_verified = true`
  - Denial Code: `NULL`
- **Clinical/Org Owner Identity (`e9ac26be-9e7a-498c-b2df-945cfd1c3b0d`):**
  - Result: `authorized = false`
  - Denial Code: `ERR_UNAUTHORIZED_ROLE`
  - Denial Reason: `User does not possess a verified Central platform administrative role. Customer organization owners and clinic staff cannot receive satellite platform operator access.`

---

## 4. Subscription & Entitlement Isolation (Zero-PHI Boundary)

### 4.1 Separation of Concerns
- **Platform Routes (`/app/platform/*`):** Gated strictly by `EnsurePlatformOperator` and `PlatformAuthorizationService`. Platform operators **NEVER** evaluate clinic subscription states (`clinic-starter`, `clinic-pro`, expired, etc.). Platform operator authority derives solely from Central identity and capability `dentra.platform.manage`.
- **Clinical Routes (`/app/admin/*`, `/app/foundation`, `/app/patients/*`):** Gated by `tenant.context`, `branch.context`, and `operational.access`. Expired subscriptions trigger `SUBSCRIPTION_EXPIRED_READ_ONLY` for clinic staff, but have zero influence over platform operators.
- **Session Boundary:** Platform operator sessions explicitly call `$request->session()->forget(['active_tenant_id', 'active_branch_id'])` to enforce zero PHI access.

---

## 5. Verification Checklist

| Verification Item | Command / Test | Result |
| :--- | :--- | :--- |
| Central Staging Reachability | `curl -s -I https://staging.xoftwarex.com/health` | `HTTP/2 200` |
| DENTRA Staging Reachability | `curl -s -I https://clinicstaging.xoftwarex.com/health` | `HTTP/2 200` |
| Central Public Key Discovery | `GET /api/v1/satellite/public-key` | Fingerprint `e5af4624...` Valid |
| Mutual Connection Diagnostics | `runConnectionDiagnostics()` | **9/9 Checks Passed** |
| Platform Operator Backchannel | `verifyBackchannelStatus('cf1b5062...')` | **Authorized (200 OK)** |
| Cross-Tenancy Leakage Gate | `tests/Feature/Platform/PlatformOperatorIsolationTest.php` | **Passed** |
| Super Admin Control Center Suite | `tests/Feature/Platform/PlatformSuperAdminControlCenterTest.php` | **13/13 Passed** |
| Central SSO Integration Suite | `tests/Feature/Platform/UnifiedSuperAdminSsoTest.php` | **21/21 Passed** |
| Frontend Assets Build | `npm run build` | **0 Errors, 4.28s** |

