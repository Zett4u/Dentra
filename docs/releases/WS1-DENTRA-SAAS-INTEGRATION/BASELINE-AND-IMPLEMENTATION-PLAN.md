# WS1-020 — DENTRA Complete SaaS Integration Baseline & Implementation Plan

- **Worktree:** `/home/zendrick/projects/Clinic-ws1-020`
- **Branch:** `feat/ws1-020-dentra-saas-oidc-entitlement-parity`
- **Base Commit:** `48ec9b3aeddbdd43327eff0007f58a3f3e819609` (isolated atop `Clinic-ui-release`, excluding `feat/patient-clinic-messenger` and leaving `Clinic` dirty worktree and `Tenant #27` untouched)
- **Change Request:** `CR-2026-12-17-02`
- **Coordinating WS2 Baseline:** `Xoftware_X` `feat/ws2-073-full-production-activation` (`946931aa1b8c47ec6bb2036d80e57150b94e2fc0`); production `xoftwarex.com` Phase 1 live (`systems[1].code='clinic'`, `BILLING_SELF_SERVICE_ENABLED=false`, `MAYA_VAULT_ENABLED=false`)

---

## 1. Cross-Repo Discovery Findings (`Clinic` vs `Xoftware_X`)

| Area | CR Item | Observed Gap in `48ec9b3` (`Clinic-ws1-020`) | Authoritative `Xoftware_X` Contract |
| --- | --- | --- | --- |
| OIDC JWKS Cache & Key Rotation | `WS1-01` | `XoftwareJwtValidator` caches `jwks_key:{$kid}` for `86400s` (24h) and retains `self::$jwksKeys` indefinitely in Octane workers without TTL or unknown-`kid` rate-limited refresh. | `/.well-known/jwks.json` publishes active signing keys (`RS256` / `EdDSA`) with short key rotation cadence. |
| PKCE S256 & Multi-Tab State | `WS1-02` | `XoftwareOAuthController::exchangeCode()` requires `client_secret` (`400 OIDC_CONFIG_MISSING` if unset), always posts `client_secret`, and reads only single-slot `session('xoftware_oauth')` rather than `xoftware_oauth_states[$state]`. | `POST /oauth/token` accepts public PKCE (`code_verifier`, `S256`) without requiring `client_secret`; `redirect()` already writes `xoftware_oauth_states[$state]`. |
| Central Entitlement Lease & Claims | `WS1-03` | `CentralEntitlementClient` calls `/api/v1/satellite/entitlements/assert` only; does not consume `/api/v1/satellite/entitlements/lease` for bounded offline resilience and does not validate `token_use`, `x_organization_uuid`, or `x_deployment_uuid`. | `SatelliteAssertionController::issueLease()` returns signed JWT with `token_use='offline_lease'`, `x_organization_uuid`, `x_deployment_uuid`, bounded `exp`. `issueAssertion()` returns `token_use='entitlement_assertion'`. |
| Webhook Member Sync & Idempotency Order | `WS1-04` | `WebhookController` creates tenant before `claimDurableWebhook()` and ignores `organization.member.*`, `organization.ownership.transferred`, and `organization.invitation.*` events (logged as unhandled). | `TenantMemberService` emits `organization.member.{role_updated,suspended,reactivated,removed}` and `organization.ownership.transferred`; `InvitationService` emits `organization.invitation.{created,resent,revoked,accepted}`. |
| Unauthorized 14-Day Trial & Empty Fallback | `WS1-05` | `DatabaseEntitlementResolver` grants 14-day `SubscriptionState::TRIAL` when `! $subscription` and uses permissive defaults on empty entitlements; `TenantEffectiveAccess::hasFeature()` returns `true` when `$this->entitlements === []`; `XoftwareOAuthController::reconcileExistingTenantSubscriptionFromLogin()` creates 14-day `TRIAL` on unpaired OIDC claim fallback. | Zero free/unpaid local access: subscription and commercial entitlements come solely from central subscription / webhook / M2M assertion or bounded signed lease. |
| Hardcoded Staging URLs & Fallback Pricing | `WS1-06` | `XoftwarePricingClient::resolveCentralBaseUrl()`, `PlatformAccountManagementService`, `EnsurePlatformOperator`, `Platform/Settings.tsx`, and `Errors/RestrictedAccess.tsx` fall back to `https://staging.xoftwarex.com`; `XoftwarePricingClient` returns hardcoded PHP baseline prices when unconfigured/unreachable. | Platform/billing base URLs come from `services.xoftware_x.*` / `SatellitePairingTrust` with HTTPS required in production; self-service billing stays disabled when `BILLING_SELF_SERVICE_ENABLED=false`. |

---

## 2. Implementation Sequence

1. **`WS1-01`:** Update `app/Domains/Identity/Services/XoftwareJwtValidator.php` for bounded `300s` JWKS caching (persistent cache + in-process Octane worker cache TTL tracking) and cooldown-protected unknown-`kid` refresh.
2. **`WS1-02`:** Update `app/Http/Controllers/Auth/XoftwareOAuthController.php::exchangeCode()` to support secret-less PKCE `S256` (`client_secret` optional), resolve `xoftware_oauth_states[$state]` first, prevent state/code replay, and remove unpaired OIDC 14-day trial creation.
3. **`WS1-03`:** Extend `app/Domains/Subscription/Services/CentralEntitlementClient.php` with `/api/v1/satellite/entitlements/lease` consumption, cached offline lease verification/expiration handling, and strict claim validation (`token_use`, `x_organization_uuid`, `x_deployment_uuid`).
4. **`WS1-04`:** Update `app/Http/Controllers/Api/V1/WebhookController.php` so durable webhook claiming runs prior to mutations and `organization.member.*`, `organization.ownership.transferred`, and `organization.invitation.*` sync local `TenantMembership` / `BranchMembership` / `WorkforceInvitation` safely with session/SSE revocation.
5. **`WS1-05`:** Update `app/Domains/Subscription/Providers/DatabaseEntitlementResolver.php`, `app/Domains/Subscription/Models/TenantEffectiveAccess.php`, and `XoftwareOAuthController` to enforce deny-by-default when unsubscribed/unprovisioned and eliminate empty-array permissive bypasses.
6. **`WS1-06`:** Update `app/Domains/Subscription/Services/XoftwarePricingClient.php`, `config/services.php`, backend controllers/services, and frontend React components (`Settings.tsx`, `RestrictedAccess.tsx`) to remove hardcoded staging URLs and enforce HTTPS in production while preserving `BILLING_SELF_SERVICE_ENABLED=false` and `MAYA_VAULT_ENABLED=false`.
7. **Verification & Live Status:** Run full PHPUnit, Pint, TypeScript/Vitest, and Chromium Playwright E2E; re-check live VPS/owner gates and publish the full 10-document release package under `docs/releases/WS1-DENTRA-SAAS-INTEGRATION/`.
