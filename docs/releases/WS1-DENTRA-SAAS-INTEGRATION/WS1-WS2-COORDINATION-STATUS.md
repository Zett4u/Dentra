# WS1–WS2 Coordination Status

**Change Request:** `CR-2026-12-17-02`
**WS1 Branch:** `feat/ws1-020-dentra-saas-oidc-entitlement-parity` (base `48ec9b3aeddbdd43327eff0007f58a3f3e819609`)
**Coordinating WS2 Reference:** `Xoftware_X` `feat/ws2-073-full-production-activation` (`946931aa1b8c47ec6bb2036d80e57150b94e2fc0`)

---

## 1. Contract Alignment Matrix

| Interface | WS2 (`Xoftware_X`) Side | WS1 (`Clinic-ws1-020`) Side | Status |
| --- | --- | --- | --- |
| OIDC JWKS Discovery | Exposes `/.well-known/jwks.json` (`EdDSA`) | `XoftwareJwtValidator` caches bounded to `<=300s`, evicts stale remote keys, rate-limits unknown-`kid` storms | ALIGNED (Code Ready) |
| PKCE S256 Exchange | `POST /oauth/token` accepts secret-less public PKCE | `XoftwareOAuthController::exchangeCode()` makes `client_secret` optional and resolves `xoftware_oauth_states[$state]` | ALIGNED (Code Ready) |
| Offline Entitlement Lease | `/api/v1/satellite/entitlements/lease` emits `offline_lease` JWT bound to `x_organization_uuid` + `x_deployment_uuid` | `CentralEntitlementClient::fetchOfflineLease()` validates claims & `exp`, uses on 5xx/outage only, clears immediately on 4xx/revocation | ALIGNED (Code Ready) |
| Org Member Webhooks | Emits `organization.member.{role_updated,suspended,reactivated,removed}`, `organization.ownership.transferred`, `organization.invitation.*` | `WebhookController` claims durable idempotency first and synchronizes memberships, roles, invitations, and SSE/token revocation | ALIGNED (Code Ready) |
| Deny-by-Default Entitlements | Central subscription authority | `DatabaseEntitlementResolver` & `TenantEffectiveAccess` remove 14d local trial and empty-array bypass | ALIGNED (Code Ready) |
| Prod URLs & Flags | `systems[1].code='clinic'`, `BILLING_SELF_SERVICE_ENABLED=false`, `MAYA_VAULT_ENABLED=false` | Removed hardcoded `staging.xoftwarex.com` fallbacks and synthetic PHP baseline plans; HTTPS enforced in prod | ALIGNED (Code Ready) |

---

## 2. Boundary Compliance

- `Xoftware_X` repository and `02-WS2-XOFTWARE-X` vault notes were inspected read-only and NOT modified.
- `feat/patient-clinic-messenger` / `/home/zendrick/projects/Clinic-messenger` remains excluded and untouched.
- `/home/zendrick/projects/Clinic` dirty working tree and `Clinic-ui-release` remain untouched.
- Staging Dominguez `Tenant #27` data was never copied, migrated, or touched.
- Live VPS Phases D/E/G require owner interactive SSO + MFA + SSH key unlock (`Permission denied (publickey)` observed on `hostinger-dokploy`).
