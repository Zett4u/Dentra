# Xoftware-to-DENTRA M2M Activation Report (Phases E & G)

**Status:** PENDING_IMAGE_PROMOTION_AND_OWNER_M2M_PAIRING

---

## 1. Live Reachability Observed (Read-Only)

- `https://xoftwarex.com/.well-known/openid-configuration`: HTTP `200`
- `https://clinic.xoftwarex.com/up`: HTTP `200`
- `hostinger-dokploy` SSH (`BatchMode=yes`): `Permission denied (publickey)` -> live production containers/env cannot be modified from this session.

---

## 2. Pre-Activation Safety & Rollout Checklist for Owner / WS2

1. **Deploy Hardened WS1 Release Candidate:**
   Promote the tested WS1 parity branch (`feat/ws1-020-dentra-saas-oidc-entitlement-parity` atop `48ec9b3`) into the approved WS1 release image build (excluding `feat/patient-clinic-messenger`).
2. **Configure Required Production Environment Variables on `dentra_prod`:**
   - `XOFTWARE_ISSUER=https://xoftwarex.com`
   - `XOFTWARE_IDENTITY_URL=https://xoftwarex.com`
   - `XOFTWARE_BILLING_URL=https://xoftwarex.com`
   - `XOFTWARE_TOKEN_URL=https://xoftwarex.com/oauth/token`
   - `XOFTWARE_JWKS_URL=https://xoftwarex.com/.well-known/jwks.json`
   - `XOFTWARE_CLIENT_ID=<registered-clinic-public-pkce-client-id>`
   - `XOFTWARE_CLIENT_SECRET=` (empty for public PKCE `S256`)
   - `XOFTWARE_REDIRECT_URI=https://clinic.xoftwarex.com/auth/xoftware-callback`
   - `XOFTWARE_WEBHOOK_SECRET=<matching-xoftware-endpoint-secret>`
   - `BILLING_SELF_SERVICE_ENABLED=false`
   - `MAYA_VAULT_ENABLED=false`
   - Keep `XOFTWARE_INTEGRATION_ENABLED=false` until pairing succeeds, then flip `XOFTWARE_INTEGRATION_ENABLED=true`.
3. **Complete Ed25519 Mutual Satellite Pairing:**
   - Establish `SatellitePairingTrust` (`pairing_status='paired'`) between `xoftwarex.com` and `clinic.xoftwarex.com`.
   - Execute authenticated `/api/v1/satellite/heartbeat`, `/api/v1/satellite/entitlements/assert`, and `/api/v1/satellite/entitlements/lease` probes.
   - Verify OIDC login from `clinic.xoftwarex.com` with Super Admin MFA and zero unintended data seeding (`Tenant #27` untouched).
