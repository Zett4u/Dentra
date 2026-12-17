# Central Entitlements & Offline Lease Report (`WS1-03` & `WS1-05`)

**Change Request:** `CR-2026-12-17-02`
**Branch / Worktree:** `feat/ws1-020-dentra-saas-oidc-entitlement-parity` (`/home/zendrick/projects/Clinic-ws1-020`)

---

## 1. Bounded Offline Lease & Strict Claim Validation (`WS1-03`)

**File:** `app/Domains/Subscription/Services/CentralEntitlementClient.php`

- Added `fetchOfflineLease(string $organizationUuid, int $leaseHours = 24)` querying `/api/v1/satellite/entitlements/lease` with M2M Ed25519 request signatures (`X-Satellite-Deployment`, `X-Satellite-Timestamp`, `X-Satellite-Nonce`, `X-Satellite-Signature`).
- Extracted shared `requestSignedEntitlementToken()` to enforce strict cryptographic JWT binding on both `/entitlements/assert` (`token_use === 'entitlement_assertion'`) and `/entitlements/lease` (`token_use === 'offline_lease'`):
  - `aud` === `"satellite:{$depUuid}"`
  - `claims['token_use'] === $expectedTokenUse` (`ERR_INVALID_TOKEN_USE`)
  - `claims['x_organization_uuid'] === $organizationUuid` (`ERR_CROSS_TENANT_ASSERTION_MISMATCH`)
  - `claims['x_deployment_uuid'] === $depUuid` (`ERR_DEPLOYMENT_BINDING_MISMATCH`)
- Verified `offline_lease` payloads are cached in `central_entitlement_lease:{$organizationUuid}` up to the JWT's bounded `exp` (`lease_expires_at`).
- Transient Central outage fallback (`5xx` or network exception) returns an unexpired, unrevoked cached offline lease (`getCachedOfflineLease()`).
- Explicit `4xx` denials or `is_authorized === false` immediately clear cached assertions/leases and set a short revocation marker (`revokeCachedEntitlements()`).

---

## 2. Removal of 14-Day Local Trial & Empty-Array Fallback (`WS1-05`)

**Files:**
- `app/Domains/Subscription/Providers/DatabaseEntitlementResolver.php`
- `app/Domains/Subscription/Models/TenantEffectiveAccess.php`
- `app/Http/Controllers/Auth/XoftwareOAuthController.php`

- `DatabaseEntitlementResolver::resolveFromDatabase()`: when no `TenantSubscription` row exists, checks for an active cached Central offline lease on `tenant->xoftware_org_id`; otherwise fails closed immediately (`SubscriptionState::SUSPENDED`, `planCode: 'none'`, `entitlements: []`). Removed the 14-day `created_at + 14d` local trial creation and the permissive fallback entitlement map.
- `TenantEffectiveAccess::hasFeature()`: returns `false` when `planCode === 'none'` or `$this->entitlements === []`, and ends with `return false` instead of `return true`. Historical read-only visibility (`GET` views) remains preserved for `EXPIRED` paid subscribers that hold explicit plan entitlements (`P0ExpiredReadOnlyAndNavigationStabilityTest`).
- `XoftwareOAuthController::reconcileExistingTenantSubscriptionFromLogin()`: removed creation of an unpaired 14-day `SubscriptionState::TRIAL` when `$existingSub === null`.
